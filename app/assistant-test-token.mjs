import {createHash,randomBytes} from 'node:crypto';

const prefix='plnr_test_';
const ttl=300_000;
const id=v=>typeof v==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(v);
const validToken=v=>typeof v==='string'&&/^plnr_test_[A-Za-z0-9_-]{43}$/.test(v);
const digest=v=>createHash('sha256').update(v,'utf8').digest('hex');

/** Test issuer primitive only. Call after a separately verified consent flow. */
export function prepareTestPlannerCredential({userId,clientId,grantId,audience,expiresAt},now=Date.now()) {
  if(![userId,clientId,grantId].every(id)||typeof audience!=='string'||!audience||
      !Number.isSafeInteger(now)||!Number.isSafeInteger(expiresAt)||expiresAt<=now||expiresAt>now+ttl)
    throw new TypeError('Invalid test credential parameters');
  const accessToken=prefix+randomBytes(32).toString('base64url');
  return {accessToken,row:{digest:digest(accessToken),userId,clientId,grantId,
    audience,issuedAt:now,expiresAt,revokedAt:null}};
}

/** Planner-scoped opaque credential; never accepts a Supabase JWT or forwards a token to the DB. */
export function createTestPlannerTokenVerifier({audience,clients,lookupDigest,clock=Date.now}) {
  if(typeof audience!=='string'||!audience||!Array.isArray(clients)||!clients.length||
     !clients.every(id)||typeof lookupDigest!=='function'||typeof clock!=='function') throw new TypeError('Explicit verifier configuration required');
  const allowedClients=new Set(clients);
  return async accessToken=>{
    if(!validToken(accessToken)) return null;
    const hash=digest(accessToken);
    const row=await lookupDigest(hash);
    const now=clock();
    if(!Number.isSafeInteger(now)||!row||row.digest!==hash||row.revokedAt!=null||row.audience!==audience||
      ![row.userId,row.clientId,row.grantId].every(id)||!allowedClients.has(row.clientId)||
      !Number.isSafeInteger(row.issuedAt)||!Number.isSafeInteger(row.expiresAt)||
      row.issuedAt>now||row.expiresAt<=now||row.expiresAt>row.issuedAt+ttl) return null;
    return Object.freeze({userId:row.userId,clientId:row.clientId,grantId:row.grantId});
  };
}
