/** Provider-neutral application policy. The production repository must enforce the same checks in SQL. */
export const scopes = Object.freeze(['tasks:read','tasks:write','tasks:delete','reports:export']);
export class PolicyError extends Error {
  constructor(code) { super(code); this.code = code; }
}
const deny = () => { throw new PolicyError('not_authorized'); };
const invalid = () => { throw new PolicyError('invalid_request'); };
const invalidates = (condition) => { if (condition) invalid(); };
const validTime = (value) => typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const key = (v) => typeof v === 'string' && /^[a-zA-Z0-9._:-]{1,128}$/.test(v);

export function authorize(principal, grant, scope, now = Date.now()) {
  // Principal is constructed from a verified token, never supplied by a tool call.
  if (!principal || ![principal.userId,principal.clientId,principal.grantId].every(key) ||
      !grant || !key(grant.workspaceId) || !scopes.includes(scope) ||
      grant.userId !== principal.userId || grant.clientId !== principal.clientId ||
      grant.id !== principal.grantId || grant.revokedAt != null ||
      !Number.isFinite(grant.expiresAt) || grant.expiresAt <= now ||
      !Array.isArray(grant.scopes) || !grant.scopes.includes(scope)) deny();
  return Object.freeze({userId:grant.userId,clientId:grant.clientId,workspaceId:grant.workspaceId});
}

function normalizeMoves(moves) {
  invalidates(!Array.isArray(moves) || !moves.length || moves.length > 100);
  const sparseFree = Array.from(moves);
  const normalized = sparseFree.map(m => {
    invalidates(!m || !key(m.blockId) || !Number.isSafeInteger(m.version) ||
      m.version < 0 || !validTime(m.startAt));
    return {blockId:m.blockId, version:m.version, startAt:m.startAt};
  }).sort((a,b) => a.blockId < b.blockId ? -1 : a.blockId > b.blockId ? 1 : 0);
  invalidates(new Set(normalized.map(m => m.blockId)).size !== normalized.length);
  return normalized;
}

async function applyBatch(repo, principal, idempotencyKey, operation, input, now) {
  invalidates(!key(idempotencyKey));
  if (!principal || ![principal.userId,principal.clientId,principal.grantId].every(key)) deny();
  const body = JSON.stringify([operation,input]);
  return repo.transaction(async tx => {
    // All reads/writes below are in one transaction. Lock the grant against concurrent revoke
    // and reserve the operation key uniquely within this grant before touching blocks.
    const actor = authorize(principal, await tx.lockGrant(principal.grantId), 'tasks:write', now());
    const claimed = await tx.claimOperation(principal.grantId,idempotencyKey,body);
    if (claimed.body !== body) throw new PolicyError('idempotency_conflict');
    if (claimed.result) return claimed.result;

    let moves = input;
    if (operation === 'undo') {
      const previous = await tx.getOperation(principal.grantId,input);
      if (!previous?.result || previous.result.operation !== 'move') deny();
      moves = previous.result.events.map(e => ({blockId:e.blockId,version:e.after.version,startAt:e.before.startAt}));
    }
    const events = [];
    for (const move of moves) {
      // Adapter must enforce owned tasks in SQL too; workspace membership alone does not grant access.
      const current = await tx.lockOwnedBlock(actor,move.blockId);
      if (!current || current.ownerId !== actor.userId || current.workspaceId !== actor.workspaceId) deny();
      if (current.fixed || current.archived) throw new PolicyError('locked_block');
      if (current.version !== move.version) throw new PolicyError('version_conflict');
      if (current.startAt === move.startAt) continue;
      const before = {startAt:current.startAt,version:current.version};
      const after = {startAt:move.startAt,version:current.version+1};
      await tx.setStart(actor,move.blockId,before.version,after);
      const event = {blockId:move.blockId,actor,operation, before,after};
      await tx.appendEvent(event);
      events.push(event);
    }
    const result = {operation,events};
    await tx.completeOperation(principal.grantId,idempotencyKey,result);
    return result;
  });
}

export function moveBlocks(repo, principal, request, now = Date.now) {
  if (!request) invalid();
  return applyBatch(repo,principal,request.idempotencyKey,'move',normalizeMoves(request.moves),now);
}

export function undoMove(repo,principal,request,now = Date.now) {
  if (!request || !key(request.originalKey)) invalid();
  return applyBatch(repo,principal,request.idempotencyKey,'undo',request.originalKey,now);
}
