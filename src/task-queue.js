const STATUSES = new Set(["queued", "running", "completed", "failed", "cancelled"]);
const PRIORITIES = new Set(["low", "normal", "high", "urgent"]);
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function validDate(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function validateTask(task) {
  if (!task || typeof task !== "object" || Array.isArray(task)) return "invalid_task";
  if (typeof task.id !== "string" || !ID.test(task.id)) return "invalid_id";
  if (typeof task.tenantId !== "string" || !ID.test(task.tenantId)) return "invalid_tenant";
  if (typeof task.type !== "string" || !/^[a-z][a-z0-9_.-]{1,63}$/.test(task.type)) return "invalid_type";
  if (!STATUSES.has(task.status)) return "invalid_status";
  if (!PRIORITIES.has(task.priority)) return "invalid_priority";
  if (!validDate(task.createdAt) || !validDate(task.runAt)) return "invalid_schedule";
  if (task.status === "running" && (!validDate(task.leaseUntil) || typeof task.leaseToken !== "string" || task.leaseToken.length < 16)) return "invalid_lease";
  if (task.attempts !== undefined && (!Number.isSafeInteger(task.attempts) || task.attempts < 0)) return "invalid_attempts";
  return null;
}

const PRIORITY_ORDER = { urgent: 0, high: 1, normal: 2, low: 3 };

/**
 * Selects due, queued tasks without mutating the input.
 * Persistence, tenant authorization and atomic leasing belong to the caller.
 */
export function selectDueTasks(tasks, { now, tenantId, limit = 20 } = {}) {
  if (!Array.isArray(tasks) || tasks.length > 10000) return { ok: false, error: "invalid_tasks" };
  if (!validDate(now) || typeof tenantId !== "string" || !ID.test(tenantId)) return { ok: false, error: "invalid_context" };
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) return { ok: false, error: "invalid_limit" };

  const ids = new Set();
  for (const task of tasks) {
    const error = validateTask(task);
    if (error) return { ok: false, error, taskId: task?.id ?? null };
    if (ids.has(task.id)) return { ok: false, error: "duplicate_task_id", taskId: task.id };
    ids.add(task.id);
  }

  const cutoff = Date.parse(now);
  const selected = tasks
    .filter(task => task.tenantId === tenantId && task.status === "queued" && Date.parse(task.runAt) <= cutoff)
    .sort((a, b) =>
      PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] ||
      Date.parse(a.runAt) - Date.parse(b.runAt) ||
      a.id.localeCompare(b.id)
    )
    .slice(0, limit)
    .map(task => ({ id: task.id, tenantId: task.tenantId, type: task.type, priority: task.priority, runAt: task.runAt }));

  return {
    ok: true,
    tasks: selected,
    count: selected.length,
    leaseRequired: true,
    atomicClaimRequired: true,
    persistencePerformed: false,
    executionPerformed: false
  };
}

/**
 * Evaluates a state transition; callers must persist it atomically.
 */
export function evaluateTaskTransition(task, { to, now, leaseToken, leaseUntil, retryAt } = {}) {
  const error = validateTask(task);
  if (error) return { ok: false, error };
  if (!validDate(now) || !STATUSES.has(to)) return { ok: false, error: "invalid_transition_input" };

  const allowed = {
    queued: new Set(["running", "cancelled"]),
    running: new Set(["completed", "failed", "queued", "cancelled"]),
    failed: new Set(["queued", "cancelled"]),
    completed: new Set(),
    cancelled: new Set()
  };
  if (!allowed[task.status].has(to)) return { ok: false, error: "transition_not_allowed" };

  if (task.status === "running" && (typeof leaseToken !== "string" || leaseToken !== task.leaseToken)) {
    return { ok: false, error: "lease_mismatch" };
  }
  if (to === "running" && (typeof leaseToken !== "string" || leaseToken.length < 16 || !validDate(leaseUntil) || Date.parse(leaseUntil) <= Date.parse(now))) {
    return { ok: false, error: "valid_lease_required" };
  }
  if (to === "queued" && task.status === "running" && !validDate(retryAt)) {
    return { ok: false, error: "retry_schedule_required" };
  }

  const next = { ...task, status: to, updatedAt: now };
  if (to === "running") {
    next.leaseToken = leaseToken;
    next.leaseUntil = leaseUntil;
  }
  if (task.status === "running") {
    delete next.leaseToken;
    delete next.leaseUntil;
  }
  if (to === "queued" && retryAt) next.runAt = retryAt;
  if (to === "failed") next.attempts = (task.attempts ?? 0) + 1;

  return {
    ok: true,
    task: next,
    atomicPersistenceRequired: true,
    persistencePerformed: false,
    sideEffectsPerformed: false
  };
}
