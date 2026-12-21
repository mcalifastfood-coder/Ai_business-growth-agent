const STATUSES = new Set(["new", "qualified", "in_conversation", "customer", "closed", "suppressed"]);
const EVENT_TYPES = new Set(["incoming_reply", "outgoing_draft", "note", "status_change", "follow_up_task"]);
const PRIORITIES = new Set(["urgent", "high", "normal", "low"]);

function timestamp(value, field) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) {
    throw new TypeError(field + " must be a valid date-time");
  }
  return Date.parse(value);
}

function records(value, field, max = 10000) {
  if (!Array.isArray(value) || value.length > max) {
    throw new TypeError(field + " must be an array with at most " + max + " records");
  }
  return value;
}

/**
 * Build transparent, deterministic reporting from supplied records only.
 * No external analytics, database access, attribution inference, or writes.
 */
export function buildGrowthReport(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("input must be an object");
  }
  const start = timestamp(input.periodStart, "periodStart");
  const end = timestamp(input.periodEnd, "periodEnd");
  if (start >= end) throw new TypeError("periodStart must be earlier than periodEnd");

  const leads = records(input.leads, "leads").map((lead) => {
    if (!lead || typeof lead !== "object" || typeof lead.leadId !== "string" || !lead.leadId.trim()) {
      throw new TypeError("each lead requires a leadId");
    }
    if (!STATUSES.has(lead.status)) throw new TypeError("unsupported lead status");
    const createdAt = timestamp(lead.createdAt, "lead.createdAt");
    return { leadId: lead.leadId, status: lead.status, createdAt };
  });
  if (new Set(leads.map((lead) => lead.leadId)).size !== leads.length) {
    throw new TypeError("leadId values must be unique");
  }

  const activities = records(input.activities, "activities").map((event) => {
    if (!event || typeof event !== "object" || typeof event.eventId !== "string" ||
        typeof event.leadId !== "string" || !event.leadId.trim()) {
      throw new TypeError("each activity requires eventId and leadId");
    }
    if (!EVENT_TYPES.has(event.type)) throw new TypeError("unsupported activity type");
    return { eventId: event.eventId, leadId: event.leadId, type: event.type,
      occurredAt: timestamp(event.occurredAt, "activity.occurredAt") };
  });
  if (new Set(activities.map((event) => event.eventId)).size !== activities.length) {
    throw new TypeError("eventId values must be unique");
  }
  const leadIds = new Set(leads.map((lead) => lead.leadId));
  if (activities.some((event) => !leadIds.has(event.leadId))) {
    throw new TypeError("every activity must reference a supplied lead");
  }

  const tasks = records(input.tasks ?? [], "tasks").map((task) => {
    if (!task || typeof task !== "object" || typeof task.taskId !== "string" ||
        typeof task.leadId !== "string" || !leadIds.has(task.leadId)) {
      throw new TypeError("each task must reference a supplied lead");
    }
    if (!PRIORITIES.has(task.priority)) throw new TypeError("unsupported task priority");
    const dueAt = timestamp(task.dueAt, "task.dueAt");
    const status = task.status ?? "open";
    if (!["open", "in_progress", "completed", "cancelled"].includes(status)) {
      throw new TypeError("unsupported task status");
    }
    return { taskId: task.taskId, status, dueAt };
  });
  if (new Set(tasks.map((task) => task.taskId)).size !== tasks.length) {
    throw new TypeError("taskId values must be unique");
  }

  const inPeriod = (value) => value >= start && value < end;
  const periodLeads = leads.filter((lead) => inPeriod(lead.createdAt));
  const periodEvents = activities.filter((event) => inPeriod(event.occurredAt));
  const countStatus = (status) => leads.filter((lead) => lead.status === status).length;
  const replies = periodEvents.filter((event) => event.type === "incoming_reply").length;
  const drafts = periodEvents.filter((event) => event.type === "outgoing_draft").length;
  const openTasks = tasks.filter((task) => task.status === "open" || task.status === "in_progress");
  const overdueTasks = openTasks.filter((task) => task.dueAt < end).length;
  const qualified = countStatus("qualified") + countStatus("in_conversation") + countStatus("customer");

  return Object.freeze({
    period: Object.freeze({ start: new Date(start).toISOString(), end: new Date(end).toISOString() }),
    leads: Object.freeze({
      created: periodLeads.length,
      total: leads.length,
      qualifiedOrBeyond: qualified,
      customers: countStatus("customer"),
      suppressed: countStatus("suppressed"),
      qualificationRate: leads.length ? Number((qualified / leads.length).toFixed(4)) : 0
    }),
    engagement: Object.freeze({
      replies,
      outgoingDrafts: drafts,
      activities: periodEvents.length
    }),
    tasks: Object.freeze({
      total: tasks.length,
      open: openTasks.length,
      overdueAtPeriodEnd: overdueTasks
    }),
    dataScope: "Calculated only from records supplied to this function; not live analytics or attributed revenue.",
    humanReviewRequired: true,
    sendAuthorized: false
  });
}
