import test from 'node:test';
import assert from 'node:assert/strict';
import {authorize,moveBlocks,undoMove} from '../app/assistant-policy.mjs';

const A={userId:'A',clientId:'dot',grantId:'g-a'};
const B={userId:'B',clientId:'chatgpt',grantId:'g-b'};
const original='2026-12-14T08:00:00.000Z', target='2026-12-15T08:00:00.000Z';
const third='2026-12-16T08:00:00.000Z';
const move=(blockId,version=0,startAt=target)=>({blockId,version,startAt});
const batch=(idempotencyKey,...moves)=>({idempotencyKey,moves});
function fixture() {
  let state={
    grants:new Map([A,B].map(p=>[p.grantId,{id:p.grantId,userId:p.userId,clientId:p.clientId,
      workspaceId:'shared-test',expiresAt:Date.now()+60_000,revokedAt:null,scopes:['tasks:read','tasks:write']}])),
    blocks:new Map([['a1','A'],['a2','A'],['b1','B']].map(([id,ownerId])=>[
      id,{ownerId,workspaceId:'shared-test',version:0,startAt:original,minutes:30}])),
    ops:new Map(),events:[]
  };
  let tail=Promise.resolve();
  const repo={transaction(fn){
    const p=tail.then(async()=>{
      const s=structuredClone(state);
      const tx={
        lockGrant:async id=>s.grants.get(id),
        claimOperation:async (id,k,body)=>{
          const key=id+':'+k;
          if (!s.ops.has(key)) s.ops.set(key,{body});
          return s.ops.get(key);
        },
        getOperation:async (id,k)=>s.ops.get(id+':'+k),
        // Intentionally overshares to verify the service's extra owner check.
        lockOwnedBlock:async (_,id)=>s.blocks.get(id),
        setStart:async (_,id,v,after)=>{
          assert.equal(s.blocks.get(id).version,v);
          Object.assign(s.blocks.get(id),after);
        },
        appendEvent:async event=>s.events.push(event),
        completeOperation:async (id,k,result)=>{s.ops.get(id+':'+k).result=result;}
      };
      const result=await fn(tx);
      state=s;return structuredClone(result);
    });
    tail=p.catch(()=>{});
    return p;
  }};
  return {repo,get state(){return state;}};
}

test('permission scopes separate read, write, export and deletion; strict client binding',()=>{
  const f=fixture(),g=f.state.grants.get(A.grantId);
  assert.equal(authorize(A,g,'tasks:read').userId,'A');
  assert.equal(authorize(A,g,'tasks:write').clientId,'dot');
  for(const scope of ['tasks:delete','reports:export','tasks:*','undefined'])
    assert.throws(()=>authorize(A,g,scope),{code:'not_authorized'});
  assert.throws(()=>authorize({...A,clientId:'chatgpt'},g,'tasks:write'),{code:'not_authorized'});
});
test('two users in same workspace cannot move each other’s blocks; whole batch rolls back',async()=>{
  const f=fixture();
  await assert.rejects(moveBlocks(f.repo,A,batch('a',move('a1'),move('b1'))),{code:'not_authorized'});
  await assert.rejects(moveBlocks(f.repo,B,batch('b',move('a1'))),{code:'not_authorized'});
  assert.equal(f.state.blocks.get('a1').startAt,original);
  assert.equal(f.state.events.length,0);
  assert.equal(f.state.ops.size,0);
  await moveBlocks(f.repo,B,batch('b',move('b1')));
  assert.equal(f.state.blocks.get('b1').startAt,target);
});
test('same idempotency key and same normalized intent replay, even concurrently',async()=>{
  const f=fixture();
  const [a,b]=await Promise.all([
    moveBlocks(f.repo,A,batch('once',move('a1'),move('a2'))),
    moveBlocks(f.repo,A,batch('once',move('a2'),move('a1')))
  ]);
  assert.deepEqual(a,b);assert.equal(f.state.events.length,2);
  assert.equal(f.state.blocks.get('a2').minutes,30);
  await assert.rejects(moveBlocks(f.repo,A,batch('once',move('a2',1,third))),{code:'idempotency_conflict'});
});
test('revocation blocks retry of completed action and new commands',async()=>{
  const f=fixture(),req=batch('once',move('a1'));
  await moveBlocks(f.repo,A,req);
  f.state.grants.get(A.grantId).revokedAt=Date.now();
  await assert.rejects(moveBlocks(f.repo,A,req),{code:'not_authorized'});
  await assert.rejects(moveBlocks(f.repo,A,batch('new',move('a2'))),{code:'not_authorized'});
  assert.equal(f.state.events.length,1);
});
test('expired grant or missing grant identifier cannot act',async()=>{
  const f=fixture();
  f.state.grants.get(A.grantId).expiresAt=100;
  await assert.rejects(moveBlocks(f.repo,A,batch('exp',move('a1')),()=>100),{code:'not_authorized'});
  await assert.rejects(moveBlocks(f.repo,{...A,grantId:undefined},batch('who',move('a1'))),{code:'not_authorized'});
});
test('undo adds audit history, restores group and only replays once',async()=>{
  const f=fixture();
  await moveBlocks(f.repo,A,batch('original',move('a1'),move('a2')));
  const undo={originalKey:'original',idempotencyKey:'undo'};
  const a=await undoMove(f.repo,A,undo);
  assert.deepEqual(a,await undoMove(f.repo,A,undo));
  assert.equal(f.state.blocks.get('a1').startAt,original);
  assert.equal(f.state.blocks.get('a2').version,2);
  assert.deepEqual(f.state.events.map(e=>[e.actor.userId,e.actor.clientId,e.operation]),[
    ['A','dot','move'],['A','dot','move'],['A','dot','undo'],['A','dot','undo']
  ]);
  await assert.rejects(undoMove(f.repo,A,{...undo,idempotencyKey:'second'}),{code:'version_conflict'});
  await assert.rejects(undoMove(f.repo,B,undo),{code:'not_authorized'});
});
test('newer change and fixed block prevent partial changes',async()=>{
  const f=fixture();
  await moveBlocks(f.repo,A,batch('first',move('a1'),move('a2')));
  await moveBlocks(f.repo,A,batch('newer',move('a2',1,third)));
  await assert.rejects(undoMove(f.repo,A,{originalKey:'first',idempotencyKey:'undo'}),{code:'version_conflict'});
  assert.equal(f.state.blocks.get('a1').startAt,target);
  f.state.blocks.get('a2').fixed=true;
  await assert.rejects(moveBlocks(f.repo,A,batch('fixed',move('a1',1,third),move('a2',2,target))),{code:'locked_block'});
  assert.equal(f.state.blocks.get('a1').startAt,target);
});
test('invalid UTC value, duplicate block, and batches over limit rejected',()=>{
  const f=fixture();
  for(const req of [batch('a',move('a',0,'2026-02-31T08:00:00.000Z')),
    batch('b',move('a'),move('a')),batch('c',...Array.from({length:101},(_,i)=>move('n'+i)))])
    assert.throws(()=>moveBlocks(f.repo,A,req),{code:'invalid_request'});
});
