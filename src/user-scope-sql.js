const ALIAS_RE = /^[A-Za-z][A-Za-z0-9_]{0,30}$/;

/**
 * Return a parameterized ownership predicate for tables that have user_id.
 * Callers must bind the returned params with D1 prepare().bind(...).
 * Never interpolate user-controlled identifiers or append untrusted SQL.
 */
export function buildUserScopePredicate({ userId, tableAlias = null, recordId = null } = {}) {
  if (typeof userId !== "string" || !userId.trim() || userId.length > 128) {
    throw new TypeError("userId must be a non-empty trusted identifier");
  }
  if (tableAlias !== null && (typeof tableAlias !== "string" || !ALIAS_RE.test(tableAlias))) {
    throw new TypeError("tableAlias must be a safe SQL alias");
  }
  if (recordId !== null && (typeof recordId !== "string" || !recordId.trim() || recordId.length > 128)) {
    throw new TypeError("recordId must be a non-empty identifier");
  }
  const prefix = tableAlias ? `${tableAlias}.` : "";
  const clauses = [`${prefix}user_id = ?`];
  const params = [userId];
  if (recordId !== null) {
    clauses.push(`${prefix}id = ?`);
    params.push(recordId);
  }
  return Object.freeze({
    sql: clauses.join(" AND "),
    params: Object.freeze(params),
    tenantScopeRequired: true
  });
}
