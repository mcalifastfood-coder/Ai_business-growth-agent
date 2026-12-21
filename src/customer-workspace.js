import { buildCustomerProfile } from "./customer-profile.js";

/**
 * Compose a customer profile with already-validated conversation and task
 * summaries. This is an in-memory view model only; it never writes or sends.
 */
export function buildCustomerWorkspace(customer, conversation, taskBoard) {
  if (!customer || typeof customer !== "object" || Array.isArray(customer)) {
    throw new TypeError("customer must be an object");
  }
  const customerId = customer.customerId;
  if (conversation !== null && conversation !== undefined &&
      conversation.leadId !== customerId) {
    throw new TypeError("conversation belongs to a different customer");
  }
  if (taskBoard !== null && taskBoard !== undefined &&
      taskBoard.customerId !== customerId) {
    throw new TypeError("task board belongs to a different customer");
  }

  const profile = buildCustomerProfile(customer, conversation ?? null);
  const tasks = taskBoard ?? {
    total: 0,
    open: 0,
    overdue: 0,
    blocked: 0,
    tasks: [],
    sendAuthorized: false
  };
  if (!Array.isArray(tasks.tasks) ||
      !["total", "open", "overdue", "blocked"].every((key) =>
        Number.isInteger(tasks[key]) && tasks[key] >= 0)) {
    throw new TypeError("taskBoard must be a valid task summary");
  }

  const suppressed = profile.suppressed;
  return Object.freeze({
    customer: profile,
    conversation: Object.freeze({
      eventCount: conversation?.events.length ?? 0,
      suppressed: conversation?.suppressed === true
    }),
    tasks: Object.freeze({
      total: tasks.total,
      open: tasks.open,
      overdue: tasks.overdue,
      blocked: tasks.blocked
    }),
    attentionRequired: suppressed || tasks.overdue > 0 || tasks.blocked > 0,
    humanReviewRequired: true,
    sendAuthorized: false
  });
}
