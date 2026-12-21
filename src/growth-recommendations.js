const PRIORITY = Object.freeze({ high: 3, medium: 2, low: 1 });

function nonNegativeInteger(value, field) {
  if (!Number.isSafeInteger(value) || value < 0) throw new TypeError(field + " must be a non-negative integer");
  return value;
}

function ratio(numerator, denominator) {
  return denominator ? numerator / denominator : 0;
}

/**
 * Generate explainable next-step suggestions from supplied snapshots.
 * Suggestions are advisory only: no contact, writes, or external calls occur.
 */
export function buildGrowthRecommendations(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("input must be an object");
  }
  const campaigns = input.campaigns ?? [];
  const leads = input.leads ?? [];
  const tasks = input.tasks ?? [];
  if (!Array.isArray(campaigns) || campaigns.length > 1000) throw new TypeError("campaigns must be an array of at most 1000");
  if (!Array.isArray(leads) || leads.length > 10000) throw new TypeError("leads must be an array of at most 10000");
  if (!Array.isArray(tasks) || tasks.length > 10000) throw new TypeError("tasks must be an array of at most 10000");

  const recommendations = [];
  const campaignIds = new Set();
  for (const campaign of campaigns) {
    if (!campaign || typeof campaign !== "object" ||
        typeof campaign.campaignId !== "string" || !campaign.campaignId.trim() ||
        typeof campaign.name !== "string" || !campaign.name.trim()) {
      throw new TypeError("each campaign requires campaignId and name");
    }
    if (campaignIds.has(campaign.campaignId)) throw new TypeError("campaignId values must be unique");
    campaignIds.add(campaign.campaignId);
    const sent = nonNegativeInteger(campaign.sent, "campaign.sent");
    const replies = nonNegativeInteger(campaign.replies, "campaign.replies");
    const qualified = nonNegativeInteger(campaign.qualifiedLeads, "campaign.qualifiedLeads");
    const customers = nonNegativeInteger(campaign.customers, "campaign.customers");
    if (replies > sent || qualified > replies || customers > qualified) {
      throw new RangeError("campaign funnel counts are inconsistent");
    }
    if (sent >= 20 && ratio(replies, sent) < 0.05) {
      recommendations.push({
        id: "campaign-reply-" + campaign.campaignId,
        priority: "high",
        category: "campaign",
        subject: campaign.name.trim(),
        reason: "Observed reply rate is below 5% across at least 20 supplied sends.",
        suggestedAction: "Review audience fit, message relevance, deliverability and consent evidence before any new campaign."
      });
    } else if (replies >= 5 && ratio(qualified, replies) < 0.2) {
      recommendations.push({
        id: "campaign-qualification-" + campaign.campaignId,
        priority: "medium",
        category: "campaign",
        subject: campaign.name.trim(),
        reason: "Fewer than 20% of supplied replies are marked qualified.",
        suggestedAction: "Review qualification criteria and the needs captured from replies."
      });
    } else if (qualified >= 5 && customers === 0) {
      recommendations.push({
        id: "campaign-conversion-" + campaign.campaignId,
        priority: "medium",
        category: "campaign",
        subject: campaign.name.trim(),
        reason: "Qualified leads are present but no customers are recorded in this snapshot.",
        suggestedAction: "Review open objections, offer fit and the documented sales process."
      });
    }
  }

  const leadIds = new Set();
  for (const lead of leads) {
    if (!lead || typeof lead !== "object" || typeof lead.leadId !== "string" || !lead.leadId.trim()) {
      throw new TypeError("each lead requires leadId");
    }
    if (leadIds.has(lead.leadId)) throw new TypeError("leadId values must be unique");
    leadIds.add(lead.leadId);
    if (typeof lead.suppressed !== "boolean" || typeof lead.contactPermitted !== "boolean") {
      throw new TypeError("lead suppression and contact permission must be explicit booleans");
    }
    if (lead.suppressed || !lead.contactPermitted) continue;
    if (lead.status === "interested" || lead.status === "in_conversation") {
      recommendations.push({
        id: "lead-review-" + lead.leadId,
        priority: "high",
        category: "lead",
        subject: lead.company || lead.leadId,
        reason: "Lead is marked interested or in conversation and is not suppressed.",
        suggestedAction: "Review the conversation and decide the next human-approved step."
      });
    }
  }

  const taskIds = new Set();
  for (const task of tasks) {
    if (!task || typeof task !== "object" || typeof task.taskId !== "string" || !task.taskId.trim()) {
      throw new TypeError("each task requires taskId");
    }
    if (taskIds.has(task.taskId)) throw new TypeError("taskId values must be unique");
    taskIds.add(task.taskId);
    if (!["open", "in_progress", "completed", "cancelled"].includes(task.status)) {
      throw new TypeError("unsupported task status");
    }
    if (typeof task.overdue !== "boolean") throw new TypeError("task overdue must be an explicit boolean");
    if (task.overdue && (task.status === "open" || task.status === "in_progress")) {
      recommendations.push({
        id: "task-overdue-" + task.taskId,
        priority: "high",
        category: "task",
        subject: task.title || task.taskId,
        reason: "Task is explicitly marked overdue and remains active.",
        suggestedAction: "Review ownership and due date, then update the task status."
      });
    }
  }

  recommendations.sort((a, b) =>
    PRIORITY[b.priority] - PRIORITY[a.priority] ||
    a.category.localeCompare(b.category) ||
    a.id.localeCompare(b.id)
  );

  return Object.freeze({
    recommendations: Object.freeze(recommendations.map((item) => Object.freeze(item))),
    count: recommendations.length,
    basis: "Recommendations use only explicit caller-supplied snapshots and rules; no prediction or external verification.",
    humanReviewRequired: true,
    sendAuthorized: false
  });
}
