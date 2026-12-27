import { ApiError, errorJson, json } from "./http.js";
import { validateCsrfRequest } from "./csrf-protection.js";
import * as authHandlers from "./handlers/auth.js";
import * as workspaceHandlers from "./handlers/workspace.js";
import * as prospectHandlers from "./handlers/prospects.js";
import * as campaignHandlers from "./handlers/campaigns.js";
import * as adminHandlers from "./handlers/admin.js";
import * as aiHandlers from "./handlers/ai.js";
import * as paymentHandlers from "./handlers/payments.js";
import * as polarCheckoutHandlers from "./handlers/polar-checkout.js";
import * as polarWebhookHandlers from "./handlers/polar-webhook.js";
import * as inboundHandlers from "./handlers/inbound.js";
import * as unsubscribeHandlers from "./handlers/unsubscribe.js";
import * as sendingHandlers from "./handlers/sending.js";
import * as prospectDiscoveryHandlers from "./handlers/prospect-discovery.js";
import { runProspectDiscovery } from "./prospect-discovery.js";
import * as trainingHandlers from "./handlers/training.js";
import * as emailIntelligenceHandlers from "./handlers/email-intelligence.js";
import * as adminDashboardHandlers from "./handlers/admin-dashboard.js";
import * as dataProviderHandlers from "./handlers/data-providers.js";
import * as visitorChatHandlers from "./handlers/visitor-chat.js";
import { runScheduledCycle } from "./automation.js";

function decodeSegment(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new ApiError(400, "invalid_path", "Invalid request path.");
  }
}

function matchId(path, pattern) {
  const match = path.match(pattern);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    throw new ApiError(400, "invalid_path", "Invalid request path.");
  }
}

/**
 * JSON API router. Every customer route resolves identity from the verified
 * session cookie and scopes SQL by the active organization membership.
 * Unsafe cookie-authenticated requests require Origin + double-submit CSRF.
 */
export async function handleApi(request, env, url) {
  const method = request.method.toUpperCase();
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
  const effective = method === "HEAD" ? "GET" : method;
  try {
    if (method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { allow: "GET, HEAD, POST, PATCH, DELETE, OPTIONS", "cache-control": "no-store" } });
    }
    const isAdminPath = path === "/api/admin" || path.startsWith("/api/admin/");
    const isWebhookPath = path === "/api/webhooks/polar" || path.startsWith("/api/webhooks/");
    const isUnsubscribePath = path === "/unsubscribe" || path === "/api/unsubscribe";
    const isChatPath = path === "/api/chat";
    const isAdminActionPath = path === "/api/sending/process" || path === "/api/sending/review-held" || path === "/api/sending/promote" || path === "/api/sending/promote-to-queue" || path === "/api/prospects/promote" || path === "/api/prospects/promote-to-queue";
    if (!isAdminPath && !isWebhookPath && !isUnsubscribePath && !isAdminActionPath && !isChatPath && !["GET", "HEAD"].includes(method)) {
      const csrf = validateCsrfRequest({
        method,
        origin: request.headers.get("origin"),
        expectedOrigin: url.origin,
        cookieHeader: request.headers.get("cookie"),
        csrfHeader: request.headers.get("x-csrf-token")
      });
      if (!csrf.allowed) {
        throw new ApiError(403, "csrf_failed", "Request origin or security token check failed. Reload the page and try again.");
      }
    }

    const response = await route(request, env, url, effective, path);
    return method === "HEAD" ? new Response(null, { status: response.status, headers: response.headers }) : response;
  } catch (error) {
    let response;
    if (error instanceof ApiError) {
      response = errorJson(error.status, error.code, error.message);
    } else {
      console.error("api_error", error?.name ?? "Error", String(error?.message ?? "").slice(0, 200));
      response = errorJson(500, "internal_error", "Something went wrong. Try again.");
    }
    return method === "HEAD" ? new Response(null, { status: response.status, headers: response.headers }) : response;
  }
}

async function route(request, env, url, method, path) {
  // ---- Public authentication ----
  if (method === "POST" && path === "/api/auth/signup") return authHandlers.handleSignup(request, env, url);
  if (method === "POST" && path === "/api/auth/login") return authHandlers.handleLogin(request, env);
  if (method === "POST" && path === "/api/auth/logout") return authHandlers.handleLogout(request, env);
  if (method === "GET" && path === "/api/auth/session") return authHandlers.handleSession(request, env);
  if (method === "POST" && path === "/api/auth/password/forgot") return authHandlers.handlePasswordForgot(request, env, url);
  if (method === "POST" && path === "/api/auth/password/reset") return authHandlers.handlePasswordReset(request, env);
  if (method === "POST" && path === "/api/auth/email/verify/request") return authHandlers.handleVerifyEmailRequest(request, env, url);
  if (method === "POST" && path === "/api/auth/email/verify/confirm") return authHandlers.handleVerifyEmailConfirm(request, env);

  // ---- Invitations (public preview, authenticated accept) ----
  if (method === "GET" && path === "/api/invitations/preview") return workspaceHandlers.handleInvitationPreview(request, env);
  if (method === "POST" && path === "/api/invitations/accept") return workspaceHandlers.handleInvitationAccept(request, env);

  // ---- Account and workspace ----
  if (method === "GET" && path === "/api/me") return workspaceHandlers.handleMe(request, env);
  if (method === "GET" && path === "/api/workspace") return workspaceHandlers.handleWorkspaceGet(request, env);
  if (method === "PATCH" && path === "/api/workspace") return workspaceHandlers.handleWorkspaceUpdate(request, env);
  if (method === "POST" && path === "/api/workspace/switch") return workspaceHandlers.handleWorkspaceSwitch(request, env);
  if (method === "PATCH" && path === "/api/workspace/settings") return workspaceHandlers.handleWorkspaceSettingsUpdate(request, env);
  if (method === "POST" && path === "/api/workspace/automation") return workspaceHandlers.handleWorkspaceAutomation(request, env);
  if (method === "GET" && path === "/api/workspace/members") return workspaceHandlers.handleWorkspaceGet(request, env);
  const memberId = matchId(path, /^\/api\/workspace\/members\/([^/]+)$/);
  if (method === "PATCH" && memberId !== null) return workspaceHandlers.handleMembersUpdate(request, env, memberId);
  if (method === "GET" && path === "/api/workspace/invitations") {
    const workspace = await workspaceHandlers.handleWorkspaceGet(request, env);
    return json({ invitations: (await workspace.json()).invitations });
  }
  if (method === "POST" && path === "/api/workspace/invitations") return workspaceHandlers.handleInvitationsCreate(request, env, url);
  const revokeId = matchId(path, /^\/api\/workspace\/invitations\/([^/]+)\/revoke$/);
  if (method === "POST" && revokeId !== null) return workspaceHandlers.handleInvitationRevoke(request, env, revokeId);
  if (method === "POST" && path === "/api/account/export") return workspaceHandlers.handleAccountExport(request, env);
  if (method === "POST" && path === "/api/account/delete") return workspaceHandlers.handleAccountDelete(request, env);

  // ---- Overview ----
  if (method === "GET" && path === "/api/overview") return prospectHandlers.handleOverview(request, env, url);

  // ---- AI agents and durable workflows (Cloudflare Workers AI + Agents SDK) ----
  if (method === "POST" && path === "/api/ai/workflows") return aiHandlers.handleAiWorkflowCreate(request, env);
  if (method === "GET" && path === "/api/ai/workflows") return aiHandlers.handleAiWorkflowsList(request, env);
  const aiPauseId = matchId(path, /^\/api\/ai\/workflows\/([^/]+)\/pause$/);
  if (method === "POST" && aiPauseId !== null) return aiHandlers.handleAiWorkflowPause(request, env, aiPauseId);
  const aiCancelId = matchId(path, /^\/api\/ai\/workflows\/([^/]+)\/cancel$/);
  if (method === "POST" && aiCancelId !== null) return aiHandlers.handleAiWorkflowCancel(request, env, aiCancelId);
  const aiResumeId = matchId(path, /^\/api\/ai\/workflows\/([^/]+)\/resume$/);
  if (method === "POST" && aiResumeId !== null) return aiHandlers.handleAiWorkflowResume(request, env, aiResumeId);
  const aiWorkflowId = matchId(path, /^\/api\/ai\/workflows\/([^/]+)$/);
  if (method === "GET" && aiWorkflowId !== null) return aiHandlers.handleAiWorkflowDetail(request, env, aiWorkflowId);
  if (method === "POST" && path === "/api/ai/manager/commands") return aiHandlers.handleManagerCommandCreate(request, env);
  if (method === "GET" && path === "/api/ai/manager/commands") return aiHandlers.handleManagerCommandList(request, env);
  const managerPauseId = matchId(path, /^\/api\/ai\/manager\/commands\/([^/]+)\/pause$/);
  if (method === "POST" && managerPauseId !== null) return aiHandlers.handleManagerCommandPause(request, env, managerPauseId);
  const managerResumeId = matchId(path, /^\/api\/ai\/manager\/commands\/([^/]+)\/resume$/);
  if (method === "POST" && managerResumeId !== null) return aiHandlers.handleManagerCommandResume(request, env, managerResumeId);
  const managerCancelId = matchId(path, /^\/api\/ai\/manager\/commands\/([^/]+)\/cancel$/);
  if (method === "POST" && managerCancelId !== null) return aiHandlers.handleManagerCommandCancel(request, env, managerCancelId);
  const managerId = matchId(path, /^\/api\/ai\/manager\/commands\/([^/]+)$/);
  if (method === "GET" && managerId !== null) return aiHandlers.handleManagerCommandDetail(request, env, managerId);
  if (method === "POST" && path === "/api/ai/extract") return aiHandlers.handleAiExtractionPreview(request, env);

  // ---- Billing: Founding 100 offer, payment claims, invoices ----
  if (method === "GET" && path === "/api/billing/offer") return paymentHandlers.handleFoundingOffer(request, env);
  if (method === "GET" && path === "/api/public/stats") return paymentHandlers.handlePublicStats(request, env);
  if (method === "GET" && path === "/api/billing") return paymentHandlers.handleBillingSummary(request, env);
  if (method === "POST" && path === "/api/billing/payments/claim") return paymentHandlers.handlePaymentClaim(request, env);

  // ---- Polar Checkout (server-side create + webhook activation) ----
  if (method === "POST" && (path === "/api/billing/polar/checkout" || path === "/api/billing/polar/orders" || path === "/api/billing/checkout")) return polarCheckoutHandlers.handlePolarCheckoutCreate(request, env);
  if (method === "POST" && (path === "/api/webhooks/polar" || path === "/api/webhook/polar")) return polarWebhookHandlers.handlePolarWebhook(request, env);
  if (method === "POST" && (path === "/api/admin/polar/webhook" || path === "/api/admin/polar/webhooks")) return polarWebhookHandlers.handlePolarWebhookRegister(request, env);
  if (method === "GET" && (path === "/api/admin/polar/status")) return polarWebhookHandlers.handlePolarStatus(request, env);
  if (method === "GET" && (path === "/api/admin/polar/products")) return polarWebhookHandlers.handlePolarProducts(request, env);

  // ---- Inbound email webhooks (replies, bounces, complaints) ----
  if (method === "POST" && path === "/api/webhooks/inbound") return inboundHandlers.handleInboundEmailWebhook(request, env);
  if (method === "POST" && path === "/api/webhooks/email") return inboundHandlers.handleInboundEmailWebhook(request, env);
  // ---- Multi-provider email webhooks ----
  if (method === "POST" && path === "/api/webhooks/ses") return inboundHandlers.handleInboundEmailWebhook(request, env);
  if (method === "POST" && (path === "/api/webhooks/mailgun" || path === "/api/webhooks/mailgun/events")) return inboundHandlers.handleInboundEmailWebhook(request, env);
  if (method === "POST" && path === "/api/webhooks/postmark") return inboundHandlers.handleInboundEmailWebhook(request, env);
  if (method === "POST" && (path === "/api/webhooks/serversmtp" || path === "/api/webhooks/turbosmtp" || path === "/api/webhooks/server-smtp")) return inboundHandlers.handleInboundEmailWebhook(request, env);

  // ---- Unsubscribe (public) ----
  if (method === "GET" && path === "/unsubscribe") return unsubscribeHandlers.handleUnsubscribe(request, env, url);
  if (method === "POST" && path === "/unsubscribe") return unsubscribeHandlers.handleUnsubscribe(request, env, url);
  if (method === "POST" && path === "/api/unsubscribe") return unsubscribeHandlers.handleUnsubscribe(request, env, url);

  // ---- Visitor chatbot (public, rate-limited, AI-backed) ----
  if (method === "POST" && path === "/api/chat") return visitorChatHandlers.handleVisitorChat(request, env);

  // ---- Sending engine and autonomous follow-up sequences ----
  if (method === "POST" && path === "/api/sending/enqueue") return sendingHandlers.handleSendEnqueue(request, env);
  if (method === "POST" && path === "/api/sending/process") return sendingHandlers.handleSendProcess(request, env);
  if (method === "POST" && path === "/api/sending/review-held") return sendingHandlers.handleReviewHeld(request, env);
  if (method === "POST" && path === "/api/sending/promote") return sendingHandlers.handlePromoteToQueue(request, env);
  if (method === "POST" && path === "/api/sending/promote-to-queue") return sendingHandlers.handlePromoteToQueue(request, env);
  if (method === "POST" && path === "/api/prospects/promote") return sendingHandlers.handlePromoteToQueue(request, env);
  if (method === "POST" && path === "/api/prospects/promote-to-queue") return sendingHandlers.handlePromoteToQueue(request, env);
  if (method === "GET" && path === "/api/sending/status") return sendingHandlers.handleSendingStatus(request, env);
  if (method === "GET" && path === "/api/sending/queue") return sendingHandlers.handleSendQueueList(request, env);
  if (method === "GET" && path === "/api/sending/quota") return sendingHandlers.handleSendingQuota(request, env);
  if (method === "GET" && path === "/api/sequences") return sendingHandlers.handleSequencesList(request, env);
  if (method === "POST" && path === "/api/sequences/process") return sendingHandlers.handleSequencesProcess(request, env);
  const sequenceStopId = matchId(path, /^\/api\/sequences\/([^/]+)\/stop$/);
  if (method === "POST" && sequenceStopId !== null) return sendingHandlers.handleSequenceStop(request, env, sequenceStopId);

  // ---- Email providers and inbox intelligence ----
  if (method === "GET" && path === "/api/data-providers") return dataProviderHandlers.handleDataProvidersStatus(request, env);
  if (method === "GET" && path === "/api/email/providers") return emailIntelligenceHandlers.handleEmailProviders(request, env);
  if (method === "GET" && path === "/api/email/dns-auth") return emailIntelligenceHandlers.handleDnsAuthCheck(request, env);
  if (method === "GET" && path === "/api/email/happydeliver") return emailIntelligenceHandlers.handleHappyDeliverStatus(request, env);
  if (method === "GET" && path === "/api/admin/provider-health") return emailIntelligenceHandlers.handleProviderHealth(request, env);
  if (method === "GET" && path === "/api/admin/provider-check") return emailIntelligenceHandlers.handleProviderCheck(request, env);
  if (method === "POST" && path === "/api/admin/provider-health/reset") return emailIntelligenceHandlers.handleProviderHealthReset(request, env);

  // ---- Prospect Discovery agent (source-backed, public data only) ----
  if (method === "GET" && path === "/api/agents/prospect-discovery") return prospectDiscoveryHandlers.handleProspectDiscoveryStatus(request, env);
  if (method === "POST" && (path === "/api/agents/prospect-discovery" || path === "/api/agents/prospect-discovery/run")) {
    return prospectDiscoveryHandlers.handleProspectDiscoveryRun(request, env);
  }

  // ---- Prospects ----
  if (method === "GET" && path === "/api/leads") return prospectHandlers.handleProspectsList(request, env, url);
  if (method === "POST" && path === "/api/leads") return prospectHandlers.handleProspectCreate(request, env);
  if (method === "POST" && path === "/api/leads/import") return prospectHandlers.handleProspectImport(request, env);
  if (method === "POST" && path === "/api/leads/import-csv") return prospectHandlers.handleProspectImportCsv(request, env);
  if (method === "GET" && path === "/api/leads/export") return prospectHandlers.handleProspectExportCsv(request, env);
  const leadNotesId = matchId(path, /^\/api\/leads\/([^/]+)\/notes$/);
  if (method === "POST" && leadNotesId !== null) return prospectHandlers.handleProspectNoteCreate(request, env, leadNotesId);
  const leadScoreId = matchId(path, /^\/api\/leads\/([^/]+)\/score$/);
  if (method === "POST" && leadScoreId !== null) return prospectHandlers.handleProspectScore(request, env, leadScoreId);
  const leadSuppressId = matchId(path, /^\/api\/leads\/([^/]+)\/suppress$/);
  if (method === "POST" && leadSuppressId !== null) return prospectHandlers.handleProspectSuppress(request, env, leadSuppressId);
  const leadId = matchId(path, /^\/api\/leads\/([^/]+)$/);
  if (leadId !== null) {
    if (method === "GET") return prospectHandlers.handleProspectDetail(request, env, leadId);
    if (method === "PATCH") return prospectHandlers.handleProspectUpdate(request, env, leadId);
    if (method === "DELETE") return prospectHandlers.handleProspectDelete(request, env, leadId);
  }

  // ---- Tasks and follow-ups ----
  if (method === "GET" && path === "/api/tasks") return prospectHandlers.handleTasksList(request, env);
  if (method === "POST" && path === "/api/tasks") return prospectHandlers.handleTaskCreate(request, env);
  const taskId = matchId(path, /^\/api\/tasks\/([^/]+)$/);
  if (method === "PATCH" && taskId !== null) return prospectHandlers.handleTaskUpdate(request, env, taskId);
  if (method === "GET" && path === "/api/follow-ups") return prospectHandlers.handleFollowUps(request, env);

  // ---- Campaigns ----
  if (method === "GET" && path === "/api/campaigns") return campaignHandlers.handleCampaignsList(request, env);
  if (method === "POST" && path === "/api/campaigns") return campaignHandlers.handleCampaignCreate(request, env);
  const campaignSubmitId = matchId(path, /^\/api\/campaigns\/([^/]+)\/submit$/);
  if (method === "POST" && campaignSubmitId !== null) return campaignHandlers.handleCampaignSubmit(request, env, campaignSubmitId);
  const campaignApproveId = matchId(path, /^\/api\/campaigns\/([^/]+)\/approve$/);
  if (method === "POST" && campaignApproveId !== null) return campaignHandlers.handleCampaignApprove(request, env, campaignApproveId);
  const campaignPauseId = matchId(path, /^\/api\/campaigns\/([^/]+)\/pause$/);
  if (method === "POST" && campaignPauseId !== null) return campaignHandlers.handleCampaignPause(request, env, campaignPauseId);
  const campaignResumeId = matchId(path, /^\/api\/campaigns\/([^/]+)\/resume$/);
  if (method === "POST" && campaignResumeId !== null) return campaignHandlers.handleCampaignResume(request, env, campaignResumeId);
  const campaignSendId = matchId(path, /^\/api\/campaigns\/([^/]+)\/send$/);
  if (method === "POST" && campaignSendId !== null) return sendingHandlers.handleCampaignSend(request, env, campaignSendId);
  const campaignId = matchId(path, /^\/api\/campaigns\/([^/]+)$/);
  if (method === "GET" && campaignId !== null) return campaignHandlers.handleCampaignDetail(request, env, campaignId);

  // ---- Training Mode / Outreach Controls ----
  if (method === "POST" && path === "/api/training/run") return trainingHandlers.handleTrainingRun(request, env);
  if (method === "GET" && path === "/api/outreach/controls") return trainingHandlers.handleOutreachControlsGet(request, env);
  if (method === "PATCH" && path === "/api/outreach/controls") return trainingHandlers.handleOutreachControlsUpdate(request, env);
  if (method === "POST" && path === "/api/outreach/approve-auto-send") return trainingHandlers.handleApproveAllAutoSend(request, env);
  if (method === "GET" && path === "/api/outreach/report") return trainingHandlers.handleOutreachReport(request, env);

  // ---- Inbox, reports, usage, integrations ----
  if (method === "GET" && path === "/api/inbox") return campaignHandlers.handleInboxList(request, env);
  if (method === "POST" && path === "/api/inbox/replies") return campaignHandlers.handleReplyCreate(request, env);
  if (method === "GET" && path === "/api/reports") return campaignHandlers.handleReport(request, env);
  if (method === "GET" && path === "/api/usage") return campaignHandlers.handleUsage(request, env);
  if (method === "GET" && path === "/api/integrations") return campaignHandlers.handleIntegrations(request, env);

  // ---- Platform administration (ADMIN_API_KEY only; never customer sessions) ----
  if (method === "GET" && path === "/api/admin/overview") return adminHandlers.handleAdminOverview(request, env);
  if (method === "GET" && path === "/api/admin/dashboard") return adminDashboardHandlers.handleAdminDashboard(request, env);
  if (method === "GET" && path === "/api/admin/dashboard/export") return adminDashboardHandlers.handleAdminDashboardExport(request, env);
  if (method === "POST" && path === "/api/admin/data-providers/diagnostics") return dataProviderHandlers.handleAdminDataProviderDiagnostics(request, env);
  if (method === "POST" && path === "/api/admin/email/test") return adminHandlers.handleAdminEmailTest(request, env);
  if (method === "POST" && path === "/api/admin/owner/evidence") return adminHandlers.handleAdminOwnerEvidence(request, env);
  if (method === "GET" && path === "/api/admin/organizations") return adminHandlers.handleAdminOrganizations(request, env, url);
  if (method === "GET" && path === "/api/admin/users") return adminHandlers.handleAdminUsers(request, env, url);
  if (method === "GET" && path === "/api/admin/audit") return adminHandlers.handleAdminAudit(request, env, url);
  if (method === "GET" && path === "/api/admin/controls") return adminHandlers.handleAdminControlsGet(request, env);
  if (method === "POST" && path === "/api/admin/controls") return adminHandlers.handleAdminControlsUpdate(request, env);
  const adminVerifyId = matchId(path, /^\/api\/admin\/users\/([^/]+)\/verify-email$/);
  if (method === "POST" && adminVerifyId !== null) return adminHandlers.handleAdminVerifyUser(request, env, adminVerifyId);
  if (method === "GET" && path === "/api/admin/payments") return paymentHandlers.handleAdminPaymentsList(request, env, url);
  const adminPaymentVerifyId = matchId(path, /^\/api\/admin\/payments\/([^/]+)\/verify$/);
  if (method === "POST" && adminPaymentVerifyId !== null) return paymentHandlers.handleAdminPaymentVerify(request, env, adminPaymentVerifyId);
  const adminPaymentReleaseId = matchId(path, /^\/api\/admin\/payments\/([^/]+)\/release$/);
  if (method === "POST" && adminPaymentReleaseId !== null) return paymentHandlers.handleAdminPaymentRelease(request, env, adminPaymentReleaseId);
  const adminOrgPlanId = matchId(path, /^\/api\/admin\/organizations\/([^/]+)\/plan$/);
  if (method === "PATCH" && adminOrgPlanId !== null) return paymentHandlers.handleAdminOrganizationPlan(request, env, adminOrgPlanId);
  if (method === "GET" && path === "/api/admin/ai-usage") return paymentHandlers.handleAdminAiUsage(request, env, url);
  if (method === "GET" && path === "/api/admin/discovery-runs") return adminHandlers.handleAdminDiscoveryRuns(request, env, url);
  if (method === "GET" && path === "/api/admin/leads") return adminHandlers.handleAdminLeads(request, env, url);
  if (method === "GET" && path === "/api/admin/campaigns") return adminHandlers.handleAdminCampaigns(request, env, url);
  if (method === "GET" && path === "/api/admin/sending-queue") return adminHandlers.handleAdminSendingQueue(request, env, url);
  if (method === "GET" && path === "/api/admin/inbox") return adminHandlers.handleAdminInbox(request, env, url);
  if (method === "GET" && path === "/api/admin/follow-ups") return adminHandlers.handleAdminFollowUps(request, env, url);
  if (method === "GET" && path === "/api/admin/analytics") return adminHandlers.handleAdminAnalytics(request, env);
  if (method === "GET" && path === "/api/admin/sending") return emailIntelligenceHandlers.handleAdminSendingDashboard(request, env);
  if (method === "GET" && path === "/api/admin/email-senders") return emailIntelligenceHandlers.handleAdminEmailSenders(request, env);
  if (method === "GET" && path === "/api/admin/ai-agents") return adminHandlers.handleAdminAiAgents(request, env);
  if (method === "GET" && path === "/api/admin/integrations") return adminHandlers.handleAdminIntegrations(request, env);
  if (method === "POST" && path === "/api/admin/automation/run") {
    await adminHandlers.requireAdmin(request, env);
    return json({ ok: true, ...(await runScheduledCycle(env, { now: new Date() })) });
  }
  if (method === "POST" && path === "/api/admin/discovery/run") {
    await adminHandlers.requireAdmin(request, env);
    const body = await request.json().catch(() => ({}));
    const targetOrg = typeof body?.organizationId === "string" && body.organizationId.trim()
      ? body.organizationId.trim() : "org_678f07b3797e4a42928cfd3e";
    const targetUser = typeof body?.userId === "string" && body.userId.trim()
      ? body.userId.trim() : "usr_5b05dfc820c4427fa1d63b39";
    const result = await runProspectDiscovery({
      env,
      organizationId: targetOrg,
      userId: targetUser,
      country: typeof body?.country === "string" ? body.country : "United Kingdom",
      industry: typeof body?.industry === "string" ? body.industry : "marketing agency",
      limit: Number.isInteger(body?.limit) ? body.limit : 10,
      triggerSource: "manual"
    });
    return json({ ok: true, ...result }, 201);
  }

  throw new ApiError(404, "not_found", "Not found");
}
