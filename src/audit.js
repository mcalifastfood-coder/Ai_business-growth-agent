import { newId } from "./http.js";

/**
 * Append an audit record for authentication, membership, invitation, billing,
 * export, outreach and administration actions. Never pass secrets, passwords,
 * session tokens or full message bodies in metadata.
 */
export async function recordAudit(db, {
  organizationId = null,
  actorType = "user",
  actorUserId = null,
  action,
  resourceType = null,
  resourceId = null,
  metadata = null,
  now = new Date().toISOString()
}) {
  if (!db || typeof db.prepare !== "function") return;
  const id = newId("aud");
  const metadataJson = metadata === null ? null : JSON.stringify(metadata);
  await db.prepare(
    "INSERT INTO audit_logs (id, organization_id, actor_type, actor_user_id, action, resource_type, resource_id, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(id, organizationId, actorType, actorUserId, action, resourceType, resourceId, metadataJson, now).run();
}
