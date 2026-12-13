import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareTestPlannerCredential,createTestPlannerTokenVerifier} from '../app/assistant-test-token.mjs';

const audience='https://planner-test.example.test/api/v1';
const settings={userId:'A',clientId:'dot',grantId:'g-a',audience,expiresAt:2000};
test('planner-scoped credential is hashed, expiring, and revocable',async()=>{
  const {accessToken,row}=prepareTestPlannerCredential(settings,1000);
  assert.notEqual(accessToken,prepareTestPlannerCredential(settings,1000).accessToken);
  assert.equal(row.digest.length,64);
  assert.ok(!JSON.stringify(row).includes(accessToken));
  let time=1001;
  let queried;
  const verify=createTestPlannerTokenVerifier({audience,clients:['dot'],clock:()=>time,lookupDigest:async digest=>{
    queried=digest;return digest===row.digest?row:null;
  }});
  assert.deepEqual(await verify(accessToken),{userId:'A',clientId:'dot',grantId:'g-a'});
  assert.equal(queried,row.digest);
  await assert.doesNotReject(async()=>assert.equal(await verify(accessToken+'x'),null));
  time=2000;
  assert.equal(await verify(accessToken),null);
  time=1001;
  row.revokedAt=1001;
  assert.equal(await verify(accessToken),null);
  assert.throws(()=>prepareTestPlannerCredential({...settings,expiresAt:301001},1000));
});
test('wrong client, wrong audience and ordinary Supabase Auth bearer are rejected',async()=>{
  const {accessToken,row}=prepareTestPlannerCredential(settings,1000);
  let queries=0;
  const config={audience,clients:['dot'],clock:()=>1100,lookupDigest:async()=>{queries++;return row;}};
  const verify=createTestPlannerTokenVerifier(config);
  assert.equal(await verify('eyJhbGciOiJFUzI1NiJ9.eyJyb2xlIjoiYXV0aGVudGljYXRlZCJ9.c2ln'),null);
  assert.equal(queries,0);
  assert.equal(await createTestPlannerTokenVerifier({...config,audience:'other'})(accessToken),null);
  assert.equal(await createTestPlannerTokenVerifier({...config,clients:['chatgpt']})(accessToken),null);
  assert.equal(await verify(accessToken.replace(/.$/,accessToken.endsWith('A')?'B':'A')),null);
  assert.throws(()=>createTestPlannerTokenVerifier({...config,clients:[]}));
});
