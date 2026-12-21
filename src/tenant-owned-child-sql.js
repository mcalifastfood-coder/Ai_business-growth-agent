const IDENTIFIER_RE = /^[A-Za-z][A-Za-z0-9_]{0,30}$/;

export function buildTenantOwnedChildPredicate({ userId, childAlias, parentTable, parentAlias, childParentIdColumn, parentIdColumn = "id", parentId, childRecordId = null } = {}) {
  if (typeof userId !== "string" || !userId.trim() || userId.length > 128) throw new TypeError("userId must be a non-empty trusted identifier");
  if (typeof parentId !== "string" || !parentId.trim() || parentId.length > 128) throw new TypeError("parentId must be a non-empty identifier");
  for (const [name, value] of Object.entries({ childAlias, parentTable, parentAlias, childParentIdColumn, parentIdColumn })) {
    if (typeof value !== "string" || !IDENTIFIER_RE.test(value)) throw new TypeError(name + " must be a safe SQL identifier");
  }
  if (childRecordId !== null && (typeof childRecordId !== "string" || !childRecordId.trim() || childRecordId.length > 128)) throw new TypeError("childRecordId must be a non-empty identifier");
  const clauses = [childAlias + ".user_id = ?", "EXISTS (SELECT 1 FROM " + parentTable + " " + parentAlias + " WHERE " + parentAlias + "." + parentIdColumn + " = " + childAlias + "." + childParentIdColumn + " AND " + parentAlias + ".user_id = ? AND " + parentAlias + "." + parentIdColumn + " = ?)"];
  const params = [userId, userId, parentId];
  if (childRecordId !== null) { clauses.push(childAlias + ".id = ?"); params.push(childRecordId); }
  return Object.freeze({ sql: clauses.join(" AND "), params: Object.freeze(params), tenantAndParentScopeRequired: true });
}
