const VALID_STATUSES = new Set(["open", "in_progress", "completed", "cancelled"]);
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

/**
 * Sort follow-up tasks into a deterministic work queue.
 * Suppressed contacts are excluded. This planner never sends messages.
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
    const isSuppressed = email !== null && suppressed.has(email);
    const actionable = task.status !== "completed" && task.status !== "cancelled" && !isSuppressed;
    const overdue = actionable && dueAt < nowMs;
    return {
      id: task.id,
      status: task.status,
      priority: task.priority,
      dueAt: new Date(dueAt).toISOString(),
      contactEmail: email,
      suppressed: isSuppressed,
      overdue,
      actionable,
      nextAction: isSuppressed
        ? "Do not contact: suppressed"
        : task.status === "completed" || task.status === "cancelled"
          ? "No action required"
          : overdue
            ? "Review overdue follow-up"
            : "Review scheduled follow-up",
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
  return Object.freeze(planned.map((task) => Object.freeze(task)));
}
