const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

function validId(value) {
  return typeof value === "string" && ID_PATTERN.test(value);
}

/**
 * Resolve an active organization membership from trusted server-side identity.
 * The caller must pass the user ID from a verified session, never request JSON.
 */
export async function resolveActiveOrganizationMembership(db, { userId, organizationId }) {
  if (!db || typeof db.prepare !== "function") {
    return { ok: false, reason: "database_unavailable", membership: null };
  }
  if (!validId(userId) || !validId(organizationId)) {
    return { ok: false, reason: "invalid_identity_or_organization", membership: null };
  }

  try {
    const row = await db.prepare(`
      SELECT
        m.user_id AS userId,
        m.organization_id AS organizationId,
        m.role AS role,
        m.status AS status,
        o.name AS organizationName
      FROM organization_memberships m
      INNER JOIN organizations o ON o.id = m.organization_id
      WHERE m.user_id = ?
        AND m.organization_id = ?
        AND m.status = 'active'
      LIMIT 1
    `).bind(userId, organizationId).first();

    if (!row) return { ok: false, reason: "membership_not_found", membership: null };
    if (row.userId !== userId || row.organizationId !== organizationId ||
        row.status !== "active" ||
        !["owner", "admin", "member", "viewer"].includes(row.role)) {
      return { ok: false, reason: "invalid_membership_record", membership: null };
    }

    return {
      ok: true,
      reason: "active_membership",
      membership: {
        userId: row.userId,
        tenantId: row.organizationId,
        role: row.role,
        status: row.status,
        organizationName: row.organizationName
      }
    };
  } catch {
    return { ok: false, reason: "membership_lookup_failed", membership: null };
  }
}
