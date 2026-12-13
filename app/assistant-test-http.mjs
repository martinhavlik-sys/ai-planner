import {moveBlocks,undoMove,PolicyError} from './assistant-policy.mjs';

/** Test dispatcher only, not wired to the public frontend or an OAuth provider. */
export function createAssistantTestHandler({verifyAccessToken,repositoryForPrincipal}) {
  if(typeof verifyAccessToken!=='function'||typeof repositoryForPrincipal!=='function') {
    throw new TypeError('An explicit token verifier and repository factory are required');
  }
  const response=(status,body)=>new Response(JSON.stringify(body),{
    status,headers:{'content-type':'application/json','cache-control':'no-store'}
  });
  const errors={invalid_request:400,not_authorized:403,idempotency_conflict:409,
    operation_conflict:409,version_conflict:409,locked_block:409};
  return async request=>{
    const route=new URL(request.url).pathname;
    const run=route==='/api/v1/test/assistants/blocks/move'?moveBlocks:
      route==='/api/v1/test/assistants/blocks/undo'?undoMove:null;
    if(!run) return response(404,{error:'not_found'});
    if(request.method!=='POST') return response(405,{error:'method_not_allowed'});
    const bearer=/^Bearer ([A-Za-z0-9._~+\/-]{1,8192}={0,2})$/i.exec(request.headers.get('authorization')??'');
    if(!bearer) return response(401,{error:'unauthenticated'});
    let principal;
    try { principal=await verifyAccessToken(bearer[1]); }
    catch { return response(401,{error:'unauthenticated'}); }
    if(!principal) return response(401,{error:'unauthenticated'});
    if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')??'')) {
      return response(415,{error:'unsupported_media_type'});
    }
    const reader=request.body?.getReader();
    const decoder=new TextDecoder('utf-8',{fatal:true});
    let body='', bytes=0;
    try {
      if(!reader) return response(400,{error:'invalid_request'});
      for(;;) {
        const {value,done}=await reader.read();
        if(done) break;
        bytes+=value.byteLength;
        if(bytes>32_768) { await reader.cancel().catch(()=>{}); return response(413,{error:'request_too_large'}); }
        body+=decoder.decode(value,{stream:true});
      }
      body=JSON.parse(body+decoder.decode());
    } catch { return response(400,{error:'invalid_request'}); }
    // Never use principal/workspace/client from tool-supplied JSON.
    const key=request.headers.get('Idempotency-Key');
    const input=run===moveBlocks?{idempotencyKey:key,moves:body?.moves}:
       {idempotencyKey:key,originalKey:body?.originalKey};
    try {
      const result=await run(repositoryForPrincipal(principal),principal,input);
      return response(200,{operation:result.operation,changed:result.events.length,
        blocks:result.events.map(e=>({id:e.blockId,startAt:e.after.startAt,version:e.after.version}))});
    } catch (e) {
      if (e instanceof PolicyError) return response(errors[e.code]??400,{error:e.code});
      return response(500,{error:'operation_failed'});
    }
  };
}
