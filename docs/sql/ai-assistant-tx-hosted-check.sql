-- This fixture is concatenated after ai-assistant-tx-test.sql inside BEGIN/ROLLBACK.
INSERT INTO planner_ai_tx_test.grants VALUES
 ('g-a','A','dot','shared',ARRAY['tasks:write'],now()+interval '1 hour',null),
 ('g-b','B','chatgpt','shared',ARRAY['tasks:write'],now()+interval '1 hour',null);
INSERT INTO planner_ai_tx_test.blocks(workspace_id,id,owner_id,start_at,duration_minutes) VALUES
 ('shared','a1','A','2026-12-14 08:00Z',60),
 ('shared','a2','A','2026-12-14 08:00Z',30),
 ('shared','b1','B','2026-12-14 08:00Z',30);
SET LOCAL ROLE planner_ai_test_worker;
SELECT set_config('planner_ai.user','A',true),set_config('planner_ai.client','dot',true),set_config('planner_ai.grant','g-a',true);
DO $$
DECLARE n integer;
BEGIN
 IF (SELECT count(*) FROM planner_ai_tx_test.blocks) <> 2 THEN RAISE EXCEPTION 'isolation failed'; END IF;
 UPDATE planner_ai_tx_test.blocks SET row_version=1 WHERE id='b1';
 IF FOUND THEN RAISE EXCEPTION 'cross-owner write'; END IF;
 BEGIN
   INSERT INTO planner_ai_tx_test.operations(grant_id,key,body) VALUES ('g-a','rolled-back','move');
   UPDATE planner_ai_tx_test.blocks SET row_version=row_version+1, start_at=start_at+interval '1 hour' WHERE id='a1';
   RAISE EXCEPTION 'simulate failed batch' USING ERRCODE='PT006';
 EXCEPTION WHEN SQLSTATE 'PT006' THEN NULL;
 END;
 IF (SELECT row_version FROM planner_ai_tx_test.blocks WHERE id='a1')<>0
 OR EXISTS(SELECT 1 FROM planner_ai_tx_test.operations WHERE key='rolled-back') THEN RAISE EXCEPTION 'not atomic'; END IF;
 INSERT INTO planner_ai_tx_test.operations(grant_id,key,body) VALUES ('g-a','move','first');
 UPDATE planner_ai_tx_test.blocks SET row_version=row_version+1,start_at=start_at+interval '30 min' WHERE id IN ('a1','a2') AND row_version=0;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n <> 2 THEN RAISE EXCEPTION 'group move failed'; END IF;
 INSERT INTO planner_ai_tx_test.events(grant_id,operation_key,record) VALUES ('g-a','move','{"actor":{"userId":"A","clientId":"dot","workspaceId":"shared"},"operation":"move"}');
 UPDATE planner_ai_tx_test.operations SET result='{"done":2}' WHERE key='move';
 UPDATE planner_ai_tx_test.operations SET result='{"done":99}' WHERE key='move';
 IF FOUND THEN RAISE EXCEPTION 'replay result overwrite'; END IF;
 IF has_table_privilege('planner_ai_tx_test.events','DELETE') THEN RAISE EXCEPTION 'audit is not append-only'; END IF;
 UPDATE planner_ai_tx_test.blocks SET row_version=row_version+1,start_at=start_at-interval '30 min' WHERE id IN ('a1','a2') AND row_version=1;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n <> 2 THEN RAISE EXCEPTION 'group undo failed'; END IF;
END $$;
RESET ROLE;
SELECT planner_ai_tx_test.revoke_fixture_grant('g-a');
SET LOCAL ROLE planner_ai_test_worker;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM planner_ai_tx_test.blocks) OR EXISTS (SELECT 1 FROM planner_ai_tx_test.operations) THEN RAISE EXCEPTION 'revocation exposed rows'; END IF;
 UPDATE planner_ai_tx_test.blocks SET row_version=3 WHERE id='a1';
 IF FOUND THEN RAISE EXCEPTION 'revoked mutation'; END IF;
END $$;
SELECT set_config('planner_ai.user','B',true),set_config('planner_ai.client','chatgpt',true),set_config('planner_ai.grant','g-b',true);
DO $$ BEGIN
 IF (SELECT array_agg(id) FROM planner_ai_tx_test.blocks) IS DISTINCT FROM ARRAY['b1'] THEN RAISE EXCEPTION 'B isolation failed'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF has_schema_privilege('planner_ai_tx_test','USAGE') THEN RAISE EXCEPTION 'public client route enabled'; END IF;
END $$;
RESET ROLE;
