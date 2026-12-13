import {PolicyError} from './assistant-policy.mjs';

/**
 * TEST adapter for a trusted server, never a browser. Use a dedicated test-only
 * connection with membership in planner_ai_test_worker, not a service-role key.
 * principal must be produced by the server's verified OAuth mapping, NOT request JSON.
 */
export function assistantPostgresTestRepository(pool,principal) {
  const identity=Object.freeze({
    userId:principal?.userId,clientId:principal?.clientId,grantId:principal?.grantId
  });
  const denied=()=>{throw new PolicyError('not_authorized');};
  const textId = (v) => typeof v === 'string' && /^[a-zA-Z0-9._:-]{1,128}$/.test(v);
  if (!Object.values(identity).every(textId)) denied();
  return Object.freeze({async transaction(work) {
    const client=await pool.connect();
    let discard;
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE planner_ai_test_worker');
      await client.query("SET LOCAL statement_timeout = '8s'");
      await client.query("SET LOCAL lock_timeout = '4s'");
      await client.query("SELECT set_config('planner_ai.user',$1,true),set_config('planner_ai.client',$2,true),set_config('planner_ai.grant',$3,true)",[identity.userId,identity.clientId,identity.grantId]);
      const first=async (sql,params)=>(await client.query(sql,params)).rows[0];
      let opKey=null;
      const matching=(actor)=> actor.userId===identity.userId && actor.clientId===identity.clientId;
      const tx={
        async lockGrant(id) {
          if(id!==identity.grantId) denied();
          await first("SELECT pg_advisory_xact_lock(hashtextextended('planner-ai-grant:'||$1::text,0))",[id]);
          const g=await first('SELECT id,user_id,client_id,workspace_id,scopes,expires_at,revoked_at FROM planner_ai_tx_test.grants WHERE id=$1',[id]);
          return g&&{id:g.id,userId:g.user_id,clientId:g.client_id,workspaceId:g.workspace_id,scopes:g.scopes,expiresAt:+new Date(g.expires_at),revokedAt:g.revoked_at};
        },
        async claimOperation(id,key,body) {
          if(id!==identity.grantId || opKey!==null) denied();
          opKey=key;
          await client.query('INSERT INTO planner_ai_tx_test.operations(grant_id,key,body) VALUES($1,$2,$3) ON CONFLICT(grant_id,key) DO NOTHING',[id,key,body]);
          const op=await first('SELECT body,result FROM planner_ai_tx_test.operations WHERE grant_id=$1 AND key=$2',[id,key]);
          if(!op) denied();
          return op;
        },
        async getOperation(id,key) {
          if(id!==identity.grantId) denied();
          return first('SELECT result FROM planner_ai_tx_test.operations WHERE grant_id=$1 AND key=$2',[id,key]);
        },
        async lockOwnedBlock(actor,id) {
          if(!matching(actor)) denied();
          const b=await first('SELECT id,workspace_id,owner_id,start_at,row_version,fixed,archived FROM planner_ai_tx_test.blocks WHERE workspace_id=$1 AND id=$2 AND owner_id=$3 FOR UPDATE',[actor.workspaceId,id,actor.userId]);
          return b&&{ownerId:b.owner_id,workspaceId:b.workspace_id,startAt:new Date(b.start_at).toISOString(),version:b.row_version,fixed:b.fixed,archived:b.archived};
        },
        async setStart(actor,id,version,after) {
          if(!matching(actor)) denied();
          const updated=await first('UPDATE planner_ai_tx_test.blocks SET start_at=$1,row_version=$2 WHERE workspace_id=$3 AND id=$4 AND owner_id=$5 AND row_version=$6 RETURNING id',[after.startAt,after.version,actor.workspaceId,id,actor.userId,version]);
          if(!updated) throw new PolicyError('version_conflict');
        },
        async appendEvent(event) {
          if(opKey===null || !matching(event.actor)) denied();
          await client.query('INSERT INTO planner_ai_tx_test.events(grant_id,operation_key,record) VALUES ($1,$2,$3::jsonb)',[identity.grantId,opKey,JSON.stringify(event)]);
        },
        async completeOperation(id,key,result) {
          if(id!==identity.grantId || key!==opKey) denied();
          const updated=await first('UPDATE planner_ai_tx_test.operations SET result=$1::jsonb WHERE grant_id=$2 AND key=$3 AND result IS NULL RETURNING key',[JSON.stringify(result),id,key]);
          if(!updated) throw new PolicyError('operation_conflict');
        }
      };
      const result=await work(tx);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) { discard=rollbackError; }
      throw error;
    } finally { client.release(discard); }
  }});
}
