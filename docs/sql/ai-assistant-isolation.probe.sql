-- TEST only. Ephemeral objects and synthetic identities; rollback always.
-- This tests a proposed boundary, not the production tables/Auth gateway.
BEGIN;
SET LOCAL statement_timeout = '8s';
CREATE SCHEMA ai_assistant_isolation_probe_20261213;
CREATE TABLE ai_assistant_isolation_probe_20261213.grants (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  client_id text NOT NULL,
  can_read boolean NOT NULL,
  can_write boolean NOT NULL,
  revoked_at timestamptz
);
CREATE TABLE ai_assistant_isolation_probe_20261213.blocks (
  id text PRIMARY KEY, owner_id uuid NOT NULL, version bigint NOT NULL, start_minute int NOT NULL
);
ALTER TABLE ai_assistant_isolation_probe_20261213.grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_assistant_isolation_probe_20261213.blocks ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_grant ON ai_assistant_isolation_probe_20261213.grants FOR SELECT TO authenticated
 USING (owner_id = (select auth.uid()));
CREATE POLICY own_block ON ai_assistant_isolation_probe_20261213.blocks FOR SELECT TO authenticated
 USING (owner_id = (select auth.uid()) AND EXISTS (
   SELECT 1 FROM ai_assistant_isolation_probe_20261213.grants AS g
   WHERE g.owner_id = blocks.owner_id AND g.id::text = (select auth.jwt() ->> 'assistant_grant_id')
   AND g.client_id = (select auth.jwt() ->> 'client_id') AND g.can_read AND g.revoked_at IS NULL
 ));
CREATE POLICY own_active_grant_block ON ai_assistant_isolation_probe_20261213.blocks FOR UPDATE TO authenticated
 USING (owner_id = (select auth.uid()) AND EXISTS (
   SELECT 1 FROM ai_assistant_isolation_probe_20261213.grants AS g
   WHERE g.owner_id = blocks.owner_id AND g.id::text = (select auth.jwt() ->> 'assistant_grant_id')
   AND g.client_id = (select auth.jwt() ->> 'client_id') AND g.can_write AND g.revoked_at IS NULL
 )) WITH CHECK (owner_id = (select auth.uid()));
GRANT USAGE ON SCHEMA ai_assistant_isolation_probe_20261213 TO authenticated;
GRANT SELECT ON ALL TABLES IN SCHEMA ai_assistant_isolation_probe_20261213 TO authenticated;
GRANT UPDATE (start_minute,version) ON ai_assistant_isolation_probe_20261213.blocks TO authenticated;
INSERT INTO ai_assistant_isolation_probe_20261213.grants VALUES
 ('00000000-0000-4000-8000-0000000000a1','00000000-0000-4000-8000-00000000000a','dot',true,true,NULL),
 ('00000000-0000-4000-8000-0000000000b1','00000000-0000-4000-8000-00000000000b','chatgpt',true,true,NULL);
INSERT INTO ai_assistant_isolation_probe_20261213.blocks VALUES
 ('a1','00000000-0000-4000-8000-00000000000a',0,480),
 ('a2','00000000-0000-4000-8000-00000000000a',0,510),
 ('b1','00000000-0000-4000-8000-00000000000b',0,480);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-00000000000a","client_id":"dot","assistant_grant_id":"00000000-0000-4000-8000-0000000000a1"}',true);
DO $$
DECLARE n int;
BEGIN
  IF (SELECT count(*) FROM ai_assistant_isolation_probe_20261213.blocks) <> 2 THEN RAISE EXCEPTION 'A read leaked'; END IF;
  UPDATE ai_assistant_isolation_probe_20261213.blocks SET start_minute=start_minute+30,version=version+1 WHERE id IN ('a1','a2') AND version=0;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n <> 2 THEN RAISE EXCEPTION 'A group move failed'; END IF;
  UPDATE ai_assistant_isolation_probe_20261213.blocks SET start_minute=start_minute-30,version=version+1 WHERE id IN ('a1','a2') AND version=1;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n <> 2 THEN RAISE EXCEPTION 'A group undo failed'; END IF;
  UPDATE ai_assistant_isolation_probe_20261213.blocks SET version=version+1 WHERE id='b1';
  IF FOUND THEN RAISE EXCEPTION 'A cross-user write leaked'; END IF;
END $$;
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-00000000000b","client_id":"chatgpt","assistant_grant_id":"00000000-0000-4000-8000-0000000000b1"}',true);
DO $$
BEGIN
 IF (SELECT count(*) FROM ai_assistant_isolation_probe_20261213.blocks) <> 1 THEN RAISE EXCEPTION 'B read leaked'; END IF;
 UPDATE ai_assistant_isolation_probe_20261213.blocks SET version=version+1 WHERE id='a1';
 IF FOUND THEN RAISE EXCEPTION 'B cross-user write leaked'; END IF;
END $$;
RESET ROLE;
UPDATE ai_assistant_isolation_probe_20261213.grants SET revoked_at=now() WHERE client_id='chatgpt';
SET LOCAL ROLE authenticated;
DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM ai_assistant_isolation_probe_20261213.blocks) THEN RAISE EXCEPTION 'Revoked grant allowed read'; END IF;
 UPDATE ai_assistant_isolation_probe_20261213.blocks SET version=version+1 WHERE id='b1';
 IF FOUND THEN RAISE EXCEPTION 'Revoked grant allowed write'; END IF;
END $$;
ROLLBACK;
SELECT to_regnamespace('ai_assistant_isolation_probe_20261213') IS NULL AS test_objects_rolled_back;
