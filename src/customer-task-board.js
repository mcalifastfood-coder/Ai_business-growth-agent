const TASK_STATUSES = new Set(["open", "in_progress", "completed", "cancelled"]);
const TASK_PRIORITIES = new Set(["low", "normal", "high", "urgent"]);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function id(value, field) {
  if (typeof value !== "string" || !ID_PATTERN.test(value)) {
    throw new TypeError(field + " must be a valid identifier");
  }
  return value;
}

function date(value, field) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) {
    throw new TypeError(field + " must be a valid date-time string");
  }
  return Date.parse(value);
}

/**
 * Produce a deterministic, read-only task board for one customer.
 * No persistence, scheduling, network calls, or outreach are performed.
 */
export function buildCustomerTaskBoard(customerId, tasks, options = {}) {
  const safeCustomerId = id(customerId, "customerId");
  if (!Array.isArray(tasks) || tasks.length > 1000) {
    throw new TypeError("tasks must be an array with at most 1000 entries");
  }
  const now = options.now ?? new Date().toISOString();
  const nowMs = date(now, "now");
  const seen = new Set();

  const normalized = tasks.map((task) => {
    if (!task || typeof task !== "object" || Array.isArray(task)) {
      throw new TypeError("each task must be an object");
    }
    const taskId = id(task.taskId, "taskId");
    if (seen.has(taskId)) throw new TypeError("taskId values must be unique");
    seen.add(taskId);

    if (id(task.customerId, "task.customerId") !== safeCustomerId) {
      throw new TypeError("all tasks must belong to the requested customer");
    }
    if (typeof task.title !== "string" || !task.title.trim() || task.title.trim().length > 200) {
      throw new TypeError("title must be non-empty and at most 200 characters");
    }
    const status = task.status ?? "open";
    const priority = task.priority ?? "normal";
    if (!TASK_STATUSES.has(status)) throw new TypeError("unsupported task status");
    if (!TASK_PRIORITIES.has(priority)) throw new TypeError("unsupported task priority");
    const dueAtMs = date(task.dueAt, "dueAt");

    if (typeof task.contactPermitted !== "boolean") {
      throw new TypeError("contactPermitted must be an explicit boolean");
    }
    const suppressed = task.suppressed === true;
    const outreachTask = task.outreachTask === true;
    const blocked = suppressed || (outreachTask && !task.contactPermitted);

    return Object.freeze({
      taskId,
      customerId: safeCustomerId,
      title: task.title.trim(),
      status,
      priority,
      dueAt: new Date(dueAtMs).toISOString(),
      overdue: status !== "completed" && status !== "cancelled" && dueAtMs < nowMs,
      blocked,
      nextStep: blocked
        ? "Blocked: verify permission or suppression before any contact"
        : status === "completed" || status === "cancelled"
          ? "No action required"
          : "Human review required",
      sendAuthorized: false
    });
  });

  const priorityRank = { urgent: 0, high: 1, normal: 2, low: 3 };
  normalized.sort((a, b) =>
    Number(b.overdue) - Number(a.overdue) ||
    priorityRank[a.priority] - priorityRank[b.priority] ||
    Date.parse(a.dueAt) - Date.parse(b.dueAt) ||
    a.taskId.localeCompare(b.taskId)
  );

  return Object.freeze({
    customerId: safeCustomerId,
    tasks: Object.freeze(normalized),
    total: normalized.length,
    open: normalized.filter((task) => task.status === "open" || task.status === "in_progress").length,
    overdue: normalized.filter((task) => task.overdue).length,
    blocked: normalized.filter((task) => task.blocked).length,
    humanReviewRequired: true,
    sendAuthorized: false
  });
}
