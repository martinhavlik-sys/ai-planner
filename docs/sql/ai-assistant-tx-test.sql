-- Run only against an isolated TEST database with a reserved synthetic schema.
-- The planner_ai_test_worker role must be NOLOGIN and NOBYPASSRLS.
-- Do not run these statements against public or production tables.
CREATE SCHEMA planner_ai_tx_test;
REVOKE ALL ON SCHEMA planner_ai_tx_test FROM PUBLIC, anon, authenticated;
CREATE TABLE planner_ai_tx_test.grants (
  id text PRIMARY KEY, user_id text NOT NULL, client_id text NOT NULL, workspace_id text NOT NULL,
  scopes text[] NOT NULL CHECK (scopes <@ ARRAY['tasks:read','tasks:write','tasks:delete','reports:export']::text[]),
  expires_at timestamptz NOT NULL, revoked_at timestamptz
);
CREATE TABLE planner_ai_tx_test.blocks (
  workspace_id text NOT NULL, id text NOT NULL, owner_id text NOT NULL,
  start_at timestamptz NOT NULL, duration_minutes integer NOT NULL CHECK(duration_minutes > 0),
  row_version integer NOT NULL DEFAULT 0 CHECK(row_version >= 0),
  fixed boolean NOT NULL DEFAULT false, archived boolean NOT NULL DEFAULT false,
  PRIMARY KEY(workspace_id,id)
);
CREATE TABLE planner_ai_tx_test.operations (
  grant_id text NOT NULL REFERENCES planner_ai_tx_test.grants(id),
  key text NOT NULL, body text NOT NULL, result jsonb,
  PRIMARY KEY(grant_id,key)
);
CREATE TABLE planner_ai_tx_test.events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  grant_id text NOT NULL REFERENCES planner_ai_tx_test.grants(id),
  operation_key text NOT NULL, record jsonb NOT NULL,
  FOREIGN KEY(grant_id,operation_key) REFERENCES planner_ai_tx_test.operations(grant_id,key)
);
REVOKE ALL ON ALL TABLES IN SCHEMA planner_ai_tx_test FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA planner_ai_tx_test TO planner_ai_test_worker;
GRANT SELECT ON planner_ai_tx_test.grants,planner_ai_tx_test.blocks,planner_ai_tx_test.operations TO planner_ai_test_worker;
GRANT UPDATE(start_at,row_version) ON planner_ai_tx_test.blocks TO planner_ai_test_worker;
GRANT INSERT(grant_id,key,body), UPDATE(result) ON planner_ai_tx_test.operations TO planner_ai_test_worker;
GRANT INSERT(grant_id,operation_key,record) ON planner_ai_tx_test.events TO planner_ai_test_worker;
ALTER TABLE planner_ai_tx_test.grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE planner_ai_tx_test.blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE planner_ai_tx_test.operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE planner_ai_tx_test.events ENABLE ROW LEVEL SECURITY;
CREATE POLICY grant_for_actor ON planner_ai_tx_test.grants FOR SELECT TO planner_ai_test_worker
USING (id=current_setting('planner_ai.grant',true) AND user_id=current_setting('planner_ai.user',true) AND client_id=current_setting('planner_ai.client',true));
CREATE VIEW planner_ai_tx_test.active_writer WITH (security_invoker=true) AS
 SELECT id,user_id,client_id,workspace_id FROM planner_ai_tx_test.grants
 WHERE revoked_at IS NULL AND expires_at>statement_timestamp() AND 'tasks:write'=ANY(scopes);
GRANT SELECT ON planner_ai_tx_test.active_writer TO planner_ai_test_worker;
CREATE POLICY owned_block_read ON planner_ai_tx_test.blocks FOR SELECT TO planner_ai_test_worker
USING (EXISTS (SELECT 1 FROM planner_ai_tx_test.active_writer w WHERE w.user_id=blocks.owner_id AND w.workspace_id=blocks.workspace_id));
CREATE POLICY owned_block_move ON planner_ai_tx_test.blocks FOR UPDATE TO planner_ai_test_worker
USING (NOT fixed AND NOT archived AND EXISTS (SELECT 1 FROM planner_ai_tx_test.active_writer w WHERE w.user_id=blocks.owner_id AND w.workspace_id=blocks.workspace_id))
WITH CHECK (NOT fixed AND NOT archived AND EXISTS (SELECT 1 FROM planner_ai_tx_test.active_writer w WHERE w.user_id=blocks.owner_id AND w.workspace_id=blocks.workspace_id));
CREATE POLICY current_operation_read ON planner_ai_tx_test.operations FOR SELECT TO planner_ai_test_worker
USING (EXISTS (SELECT 1 FROM planner_ai_tx_test.active_writer w WHERE w.id=operations.grant_id));
CREATE POLICY current_operation_add ON planner_ai_tx_test.operations FOR INSERT TO planner_ai_test_worker
WITH CHECK (result IS NULL AND EXISTS (SELECT 1 FROM planner_ai_tx_test.active_writer w WHERE w.id=operations.grant_id));
CREATE POLICY current_operation_finish ON planner_ai_tx_test.operations FOR UPDATE TO planner_ai_test_worker
USING (result IS NULL AND EXISTS (SELECT 1 FROM planner_ai_tx_test.active_writer w WHERE w.id=operations.grant_id))
WITH CHECK (result IS NOT NULL AND EXISTS (SELECT 1 FROM planner_ai_tx_test.active_writer w WHERE w.id=operations.grant_id));
CREATE POLICY own_audit_insert ON planner_ai_tx_test.events FOR INSERT TO planner_ai_test_worker
WITH CHECK (EXISTS (
 SELECT 1 FROM planner_ai_tx_test.active_writer w WHERE w.id=events.grant_id
 AND w.user_id=events.record#>>'{actor,userId}' AND w.client_id=events.record#>>'{actor,clientId}'
 AND w.workspace_id=events.record#>>'{actor,workspaceId}'
));
-- Revocation is a first-party authenticated operation, never an assistant tool.
-- This helper is available only to the fixture owner. The real settings flow must
-- check auth.uid() against the grant's owner before calling a restricted equivalent.
CREATE FUNCTION planner_ai_tx_test.revoke_fixture_grant(grant_key text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('planner-ai-grant:'||grant_key,0));
 UPDATE planner_ai_tx_test.grants SET revoked_at=statement_timestamp() WHERE id=grant_key AND revoked_at IS NULL;
END $$;
REVOKE ALL ON FUNCTION planner_ai_tx_test.revoke_fixture_grant(text) FROM PUBLIC,anon,authenticated,planner_ai_test_worker;
