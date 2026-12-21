const VALID_STATUSES = new Set(["open", "in_progress", "paused", "completed", "cancelled"]);
const VALID_PRIORITIES = new Set(["low", "normal", "high"]);

function parseTimestamp(value, field) {
  if (typeof value !== "string" || !value.trim()) {
    throw new TypeError(`${field} must be an ISO timestamp`);
  }
  const time = Date.parse(value);
  if (!Number.isFinite(time) || !/^\d{4}-\d{2}-\d{2}T/.test(value)) {
    throw new TypeError(`${field} must be a valid ISO timestamp`);
  }
  return time;
}

function hasValidProvenance(task) {
  if (typeof task.source !== "string" || !task.source.trim()) return false;
  if (typeof task.sourceUrl !== "string" || !task.sourceUrl.trim()) return false;
  try {
    const url = new URL(task.sourceUrl);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Build a deterministic review queue. This function never schedules a send
 * or authorizes outreach; consent, opt-out and source evidence are hard gates.
 */
export function planFollowUps(tasks, { now, suppressedEmails = [] } = {}) {
  if (!Array.isArray(tasks)) throw new TypeError("tasks must be an array");
  const nowMs = parseTimestamp(now, "now");
  if (!Array.isArray(suppressedEmails) || suppressedEmails.some((email) => typeof email !== "string")) {
    throw new TypeError("suppressedEmails must be an array of email strings");
  }
  const suppressed = new Set(suppressedEmails.map((email) => email.trim().toLowerCase()));
  const seen = new Set();

  const planned = tasks.map((task, index) => {
    if (!task || typeof task !== "object" || Array.isArray(task)) {
      throw new TypeError(`Task ${index} must be an object`);
    }
    if (typeof task.id !== "string" || !task.id.trim()) {
      throw new TypeError(`Task ${index} must have an id`);
    }
    if (seen.has(task.id)) throw new TypeError(`Duplicate task id: ${task.id}`);
    seen.add(task.id);
    if (!VALID_STATUSES.has(task.status)) throw new TypeError(`Task ${task.id} has invalid status`);
    if (!VALID_PRIORITIES.has(task.priority)) throw new TypeError(`Task ${task.id} has invalid priority`);

    const dueAt = parseTimestamp(task.dueAt, `Task ${task.id} dueAt`);
    const email = typeof task.contactEmail === "string" ? task.contactEmail.trim().toLowerCase() : null;
    const isSuppressed = task.optOut === true || task.suppressed === true ||
      (email !== null && suppressed.has(email));
    const permissionMissing = task.contactPermitted !== true;
    const provenanceMissing = !hasValidProvenance(task);
    const inactive = task.status === "completed" || task.status === "cancelled" || task.status === "paused";
    const blockReasons = [];
    if (isSuppressed) blockReasons.push("contact opted out or is suppressed");
    if (permissionMissing) blockReasons.push("explicit contact permission is missing");
    if (provenanceMissing) blockReasons.push("source provenance is missing or invalid");

    const actionable = !inactive && blockReasons.length === 0;
    const overdue = actionable && dueAt < nowMs;
    const nextAction = task.status === "paused"
      ? "Paused — resume to continue"
      : inactive
      ? "No action required"
      : blockReasons.length
        ? `Blocked: ${blockReasons.join("; ")}`
        : overdue
          ? "Review overdue follow-up"
          : "Review scheduled follow-up";

    return {
      id: task.id,
      status: task.status,
      priority: task.priority,
      dueAt: new Date(dueAt).toISOString(),
      contactEmail: email,
      suppressed: isSuppressed,
      contactPermitted: task.contactPermitted === true,
      provenanceValid: !provenanceMissing,
      blockReasons,
      overdue,
      actionable,
      nextAction,
      outreachAuthorized: false
    };
  });

  const priorityRank = { high: 0, normal: 1, low: 2 };
  planned.sort((a, b) =>
    Number(b.overdue) - Number(a.overdue) ||
    priorityRank[a.priority] - priorityRank[b.priority] ||
    Date.parse(a.dueAt) - Date.parse(b.dueAt) ||
    a.id.localeCompare(b.id)
  );
  return Object.freeze(planned.map((task) => Object.freeze({
    ...task,
    blockReasons: Object.freeze([...task.blockReasons])
  })));
}
