import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';
import {prepareTestPlannerCredential,createTestPlannerTokenVerifier} from '../app/assistant-test-token.mjs';
import {createAssistantTestHandler} from '../app/assistant-test-http.mjs';
import {assistantPostgresTestRepository} from '../app/assistant-postgres.mjs';
import {moveBlocks,undoMove} from '../app/assistant-policy.mjs';

const require=createRequire(import.meta.url);
let pglite;
try { pglite=process.env.PLANNER_PGLITE_MODULE || require.resolve('@electric-sql/pglite'); } catch {}
const A={userId:'A',clientId:'dot',grantId:'g-a'};
const B={userId:'B',clientId:'chatgpt',grantId:'g-b'};
const original='2026-12-14T08:00:00.000Z', target='2026-12-15T08:00:00.000Z';
const delta=(blockId,version=0,startAt=target)=>({blockId,version,startAt});
const batch=(idempotencyKey,...moves)=>({idempotencyKey,moves});

test('Postgres adapter: isolation, whole-transaction rollback, idempotency, append-only audit and revocation',{skip:!pglite&&'Postgres fixture dependency missing'},async()=>{
  const {PGlite}=await import(pglite);
  const db=new PGlite();
  try {
    await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE planner_ai_test_worker NOLOGIN NOBYPASSRLS;');
    await db.exec(await readFile(new URL('../docs/sql/ai-assistant-tx-test.sql',import.meta.url),'utf8'));
    await db.exec(`
      INSERT INTO planner_ai_tx_test.grants VALUES
      ('g-a','A','dot','shared',ARRAY['tasks:write'],now()+interval '1 hour',null),
      ('g-b','B','chatgpt','shared',ARRAY['tasks:write'],now()+interval '1 hour',null);
      INSERT INTO planner_ai_tx_test.blocks(workspace_id,id,owner_id,start_at,duration_minutes) VALUES
      ('shared','a1','A','2026-12-14 08:00Z',60),
      ('shared','a2','A','2026-12-14 08:00Z',30),
      ('shared','b1','B','2026-12-14 08:00Z',30);
    `);
    const pool={connect:async()=>({query:db.query.bind(db),release:()=>{}})};
    const a=assistantPostgresTestRepository(pool,A);
    const b=assistantPostgresTestRepository(pool,B);
    await assert.rejects(moveBlocks(a,A,batch('bad',delta('a1'),delta('b1'))),{code:'not_authorized'});
    await assert.rejects(moveBlocks(b,B,batch('bad',delta('a2'))),{code:'not_authorized'});
    const request=batch('valid',delta('a1'),delta('a2'));
    const first=await moveBlocks(a,A,request);
    assert.deepEqual(await moveBlocks(a,A,request),first);
    await assert.rejects(moveBlocks(a,A,batch('valid',delta('a1',1,original))),{code:'idempotency_conflict'});
    await assert.rejects(moveBlocks(a,A,batch('stale',delta('a1'))),{code:'version_conflict'});
    const undo=await undoMove(a,A,{originalKey:'valid',idempotencyKey:'undo'});
    assert.equal(undo.events.length,2);
    assert.equal(undo.events[0].after.startAt,original);
    const state=await db.query('SELECT id,row_version,duration_minutes FROM planner_ai_tx_test.blocks ORDER BY id');
    assert.deepEqual(state.rows,[
      {id:'a1',row_version:2,duration_minutes:60},
      {id:'a2',row_version:2,duration_minutes:30},
      {id:'b1',row_version:0,duration_minutes:30}
    ]);
    const audit=await db.query(`SELECT count(*)::int AS n FROM planner_ai_tx_test.events WHERE grant_id='g-a'`);
    assert.equal(audit.rows[0].n,4);
    await db.exec(`SET ROLE planner_ai_test_worker; SELECT set_config('planner_ai.user','A',false),set_config('planner_ai.client','dot',false),set_config('planner_ai.grant','g-a',false);`);
    await assert.rejects(db.exec('DELETE FROM planner_ai_tx_test.events'),/permission denied/);
    const leaked=await db.query(`SELECT count(*)::int AS n FROM planner_ai_tx_test.blocks WHERE owner_id='B'`);
    assert.equal(leaked.rows[0].n,0);
    await db.exec('RESET ROLE; SET ROLE authenticated;');
    await assert.rejects(db.exec('SELECT * FROM planner_ai_tx_test.blocks'),/permission denied/);
    await db.exec("RESET ROLE; SELECT planner_ai_tx_test.revoke_fixture_grant('g-a');");
    await assert.rejects(moveBlocks(a,A,request),{code:'not_authorized'});
    await assert.rejects(moveBlocks(a,A,batch('after-revocation',delta('a1',2))),{code:'not_authorized'});
    const goodB=await moveBlocks(b,B,batch('own-ok',delta('b1')));
    assert.equal(goodB.events[0].actor.userId,'B');
    const audience='https://localhost/api/v1';
    const tokenFixtures=[A,B].map(p=>prepareTestPlannerCredential({...p,audience,expiresAt:Date.now()+60_000}));
    const [credentialA,credentialB]=tokenFixtures.map(x=>x.accessToken);
    const store=new Map(tokenFixtures.map(x=>[x.row.digest,x.row]));
    const handler=createAssistantTestHandler({
      verifyAccessToken:createTestPlannerTokenVerifier({audience,clients:['dot','chatgpt'],lookupDigest:async key=>store.get(key)}),
      repositoryForPrincipal:principal=>assistantPostgresTestRepository(pool,principal)
    });
    const http=(token,key,moves)=>handler(new Request('https://localhost/api/v1/test/assistants/blocks/move',{
      method:'POST',headers:{Authorization:'Bearer '+token,'Idempotency-Key':key,'Content-Type':'application/json'},
      body:JSON.stringify({principal:A,workspaceId:'shared',userId:'A',moves})
    }));
    assert.equal((await http('bad-token','http-bad',[delta('b1',1,original)])).status,401);
    assert.equal((await http(credentialA,'http-revoked',[delta('a1',2)])).status,403);
    assert.equal((await http(credentialB,'http-isolation',[delta('a1',2)])).status,403);
    const ok=await http(credentialB,'http-good',[delta('b1',1,original)]);
    assert.equal(ok.status,200);
    assert.equal(ok.headers.get('cache-control'),'no-store');
    const result=await ok.json();
    assert.deepEqual(result,{operation:'move',changed:1,blocks:[{id:'b1',startAt:original,version:2}]});
    assert.deepEqual(await (await http(credentialB,'http-good',[delta('b1',1,original)])).json(),result);
    assert.equal((await http(credentialB,'http-good',[delta('b1',2)])).status,409);
  } finally { await db.close(); }
});
