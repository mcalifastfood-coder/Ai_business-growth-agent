const MAX_CAMPAIGNS = 1000;

function count(value, field) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(field + " must be a non-negative integer");
  }
  return value;
}

/**
 * Compare campaign funnel snapshots supplied by the caller.
 * Counts are descriptive only; this module does not infer attribution or revenue.
 */
export function buildCampaignPerformance(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("input must be an object");
  }
  if (!Array.isArray(input.campaigns) || input.campaigns.length > MAX_CAMPAIGNS) {
    throw new TypeError("campaigns must be an array with at most " + MAX_CAMPAIGNS + " entries");
  }

  const ids = new Set();
  const campaigns = input.campaigns.map((campaign) => {
    if (!campaign || typeof campaign !== "object" ||
        typeof campaign.campaignId !== "string" || !campaign.campaignId.trim() ||
        typeof campaign.name !== "string" || !campaign.name.trim()) {
      throw new TypeError("each campaign requires campaignId and name");
    }
    if (ids.has(campaign.campaignId)) throw new TypeError("campaignId values must be unique");
    ids.add(campaign.campaignId);

    const sent = count(campaign.sent, "sent");
    const replies = count(campaign.replies, "replies");
    const qualifiedLeads = count(campaign.qualifiedLeads, "qualifiedLeads");
    const customers = count(campaign.customers, "customers");
    if (replies > sent || qualifiedLeads > replies || customers > qualifiedLeads) {
      throw new RangeError("campaign funnel must satisfy sent >= replies >= qualifiedLeads >= customers");
    }
    return Object.freeze({
      campaignId: campaign.campaignId,
      name: campaign.name.trim(),
      sent,
      replies,
      qualifiedLeads,
      customers,
      replyRate: sent ? Number((replies / sent).toFixed(4)) : 0,
      qualificationRateFromReplies: replies ? Number((qualifiedLeads / replies).toFixed(4)) : 0,
      customerRateFromQualified: qualifiedLeads ? Number((customers / qualifiedLeads).toFixed(4)) : 0,
      customerRateFromSent: sent ? Number((customers / sent).toFixed(4)) : 0
    });
  });

  const totals = campaigns.reduce((sum, item) => ({
    sent: sum.sent + item.sent,
    replies: sum.replies + item.replies,
    qualifiedLeads: sum.qualifiedLeads + item.qualifiedLeads,
    customers: sum.customers + item.customers
  }), { sent: 0, replies: 0, qualifiedLeads: 0, customers: 0 });

  return Object.freeze({
    campaigns: Object.freeze(campaigns),
    totals: Object.freeze({
      ...totals,
      replyRate: totals.sent ? Number((totals.replies / totals.sent).toFixed(4)) : 0,
      customerRateFromSent: totals.sent ? Number((totals.customers / totals.sent).toFixed(4)) : 0
    }),
    comparisonBasis: "Caller-supplied funnel counts; campaign attribution and revenue are not independently verified.",
    humanReviewRequired: true,
    sendAuthorized: false
  });
}
