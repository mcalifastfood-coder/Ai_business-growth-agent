/**
 * Server-only, atomic, one-use provider approval loader.
 * Approval material is read from D1 and consumed before a provider request.
 * Never call this with data supplied by a tenant or public HTTP request.
 */
const consumedApprovals = new WeakSet();

export class ProviderApprovalLedgerError extends Error {
  constructor(code) {
    super("A valid, unused owner approval is required for this provider operation.");
    this.name = "ProviderApprovalLedgerError";
    this.code = code;
  }
}

/**
 * Atomically consumes a matching, unexpired D1 approval.
 * The returned object is process-local and is accepted by provider adapters
 * only in the same Worker isolate; plain JSON/caller-supplied objects fail.
 */
export async function consumeProviderApproval({ db, approvalId, provider, scope = "company_research", now = new Date() } = {}) {
  if (!db || typeof db.prepare !== "function") throw new ProviderApprovalLedgerError("approval_ledger_unavailable");
  if (typeof approvalId !== "string" || approvalId.trim().length < 8 ||
      !["google_places", "serper", "quickenrich", "apify"].includes(provider) ||
      scope !== "company_research") {
    throw new ProviderApprovalLedgerError("approval_not_found");
  }
  const consumedAt = now instanceof Date ? now.toISOString() : new Date(now).toISOString();
  const row = await db.prepare(
    "UPDATE provider_approval_ledger SET consumed_at = ? WHERE approval_id = ? AND provider = ? AND scope = ? AND owner_approved = 1 AND saas_rights_confirmed = 1 AND max_requests = 1 AND consumed_at IS NULL AND expires_at > ? RETURNING approval_id, provider, scope, expires_at, max_requests, saas_rights_confirmed"
  ).bind(consumedAt, approvalId, provider, scope, consumedAt).first();
  if (!row) throw new ProviderApprovalLedgerError("approval_missing_expired_or_already_used");
  const approval = Object.freeze({
    approvalId: row.approval_id,
    ownerApproved: true,
    verifiedByServer: true,
    source: "d1_owner_approval_ledger",
    provider: row.provider,
    scope: row.scope,
    expiresAt: row.expires_at,
    maxRequests: row.max_requests,
    saasRightsConfirmed: row.saas_rights_confirmed === 1
  });
  consumedApprovals.add(approval);
  return approval;
}

export function isConsumedServerApproval(approval) {
  return Boolean(approval && typeof approval === "object" && consumedApprovals.has(approval));
}
