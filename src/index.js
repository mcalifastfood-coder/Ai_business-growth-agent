import { routeAgentRequest } from "agents";
import { GrowthOpsAgent } from "./growth-ops-agent.js";
import { handleApi } from "./api.js";
import { handlePage } from "./ui/pages.js";
import { SITE_CSS } from "./ui/styles.js";
import { APP_JS } from "./ui/app-client.js";
import { ADMIN_JS } from "./ui/admin-client.js";
import { CHAT_JS } from "./ui/chat-client.js";
import { LOGO_SVG } from "./ui/logo.js";
import { ApiError, SECURITY_HEADERS, errorJson, htmlResponse } from "./http.js";
import { emailDeliveryStatus } from "./email-provider.js";
import { aiStatus } from "./ai-client.js";
import { readPlatformFlags } from "./store.js";
import { outreachSendingStatus } from "./sending-engine.js";
import { runScheduledCycle } from "./automation.js";
import { billingStatus } from "./plan-catalog.js";
import { logEvent, newRequestId } from "./logging.js";

export { GrowthOpsAgent };

const ASSETS = Object.freeze({
  "/assets/site.css": { body: SITE_CSS, type: "text/css; charset=utf-8" },
  "/assets/app.js": { body: APP_JS, type: "text/javascript; charset=utf-8" },
  "/assets/admin.js": { body: ADMIN_JS, type: "text/javascript; charset=utf-8" },
  "/assets/chat.js": { body: CHAT_JS, type: "text/javascript; charset=utf-8" },
  "/favicon.svg": { body: LOGO_SVG, type: "image/svg+xml" }
});

const NOT_FOUND_HTML = `<!doctype html><html lang="en"><head><script async src="https://www.googletagmanager.com/gtm.js?id=GTM-TTPCX5QL"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}</script><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Page not found — AI Business Growth Agent</title><link rel="stylesheet" href="/assets/site.css"></head><body><noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-TTPCX5QL" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript><main class="auth-wrap"><div class="card auth-card"><h1 style="font-size:26px">Page not found</h1><p class="muted">The page you requested does not exist.</p><a class="btn" href="/">Back to home</a></div></main></body></html>`;

function assetResponse(request, asset) {
  return new Response(request.method === "HEAD" ? null : asset.body, {
    status: 200,
    headers: {
      "content-type": asset.type,
      "cache-control": "public, max-age=300",
      ...SECURITY_HEADERS
    }
  });
}

async function routeRequest(request, env, url, method) {
  // Static assets (strict CSP pages load only same-origin scripts and styles).
  if (Object.hasOwn(ASSETS, url.pathname)) {
    if (method !== "GET" && method !== "HEAD") {
      return new Response(null, { status: 405, headers: { allow: "GET, HEAD", "cache-control": "no-store" } });
    }
    return assetResponse(request, ASSETS[url.pathname]);
  }

  // Durable operations agent: metadata and AI workflow tasks, disabled for WebSocket and pausable platform-wide.
  if (url.pathname.startsWith("/agents/")) {
    const flags = await readPlatformFlags(env);
    if (!flags.available || flags.jobsPaused) {
      const response = errorJson(503, "jobs_paused", "Background jobs are paused by the platform administrator.");
      return method === "HEAD" ? new Response(null, { status: response.status, headers: response.headers }) : response;
    }
    return routeAgentRequest(request, env, {
      onBeforeConnect: async () => new Response("WebSocket connections are not enabled yet", {
        status: 403,
        headers: { "cache-control": "no-store", ...SECURITY_HEADERS }
      })
    }) ?? errorJson(404, "not_found", "Not found");
  }

  // Health endpoint: minimal, no customer data, no secret values, no storage reads.
  if (url.pathname === "/api/health") {
    if (method !== "GET" && method !== "HEAD") {
      return errorJson(405, "method_not_allowed", "Method not allowed", { allow: "GET, HEAD" });
    }
    const ai = aiStatus(env);
    const billing = billingStatus(env);
    const outreach = outreachSendingStatus(env);
    const response = Response.json({
      ok: true,
      service: "AI Business Growth Agent",
      version: "0.4.0",
      database: env.DB ? "configured" : "not_configured",
      kv: env.KV ? "configured" : "not_configured",
      durableAgent: env.GROWTH_AGENT ? "configured" : "not_configured",
      auth: typeof env.SESSION_SIGNING_KEY === "string" && env.SESSION_SIGNING_KEY.length >= 32 ? "configured" : "not_configured",
      integrations: {
        ai: ai.configured ? "configured" : "not_configured",
        aiProvider: ai.provider,
        aiModel: ai.model,
        email: emailDeliveryStatus(env).configured ? "configured" : "not_configured",
        payments: billing.status,
        polarMode: billing.polar.mode,
        liveChargesEnabled: billing.liveChargesEnabled
      },
      features: {
        accounts: "available",
        workspaces: "available",
        outreachSending: outreach.enabled ? "enabled" : "disabled",
        outreachMode: outreach.mode,
        inboundEmail: (env.INBOUND_WEBHOOK_SECRET || env.RESEND_WEBHOOK_SECRET) ? "configured" : "not_configured",
        prospectDiscovery: "autonomous_daily",
        followUpSequences: outreach.enabled ? "autonomous" : "disabled",
        billing: billing.status,
        aiMode: ai.configured ? "cloudflare_workers_ai" : "rules_only_until_ai_binding_deployed",
        aiWorkflows: env.GROWTH_AGENT ? "durable_agent_queue" : "inline_without_durable_binding",
        observability: "structured_logs"
      }
    }, { headers: { "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" } });
    return method === "HEAD" ? new Response(null, { status: response.status, headers: response.headers }) : response;
  }

  // Authenticated JSON API.
  if (url.pathname === "/unsubscribe") {
    return await handleApi(request, env, url);
  }
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    return await handleApi(request, env, url);
  }

  // Public pages, auth pages, app shell, admin panel.
  const page = handlePage(request, env, url);
  if (page) return page;

  if (method !== "GET" && method !== "HEAD") {
    return errorJson(404, "not_found", "Not found");
  }
  return htmlResponse(request, NOT_FOUND_HTML, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    const requestId = newRequestId();
    const startedAt = Date.now();
    let status = 500;
    let outcome = "error";

    try {
      const response = await routeRequest(request, env, url, method);
      status = response.status;
      outcome = status >= 500 ? "server_error" : status >= 400 ? "client_error" : "ok";
      try {
        response.headers.set("x-request-id", requestId);
      } catch {
        // Some synthetic responses have immutable headers; logging still carries the request id.
      }
      return response;
    } catch (error) {
      if (error instanceof ApiError) {
        status = error.status;
        outcome = status >= 500 ? "server_error" : "client_error";
        const response = errorJson(error.status, error.code, error.message);
        try { response.headers.set("x-request-id", requestId); } catch { /* immutable headers */ }
        return response;
      }
      console.error("worker_error", error?.name ?? "Error");
      logEvent("error", "worker_exception", { requestId, errorName: error?.name ?? "Error" });
      const response = errorJson(500, "internal_error", "Something went wrong. Try again.");
      try { response.headers.set("x-request-id", requestId); } catch { /* immutable headers */ }
      return response;
    } finally {
      logEvent(status >= 500 ? "error" : "info", "request", {
        requestId,
        method,
        path: url.pathname,
        status,
        durationMs: Date.now() - startedAt,
        outcome
      });
    }
  },
  async scheduled(event, env, ctx) {
    const flags = await readPlatformFlags(env);
    if (!flags.available || flags.jobsPaused) return;
    if (!env?.DB) return;
    ctx.waitUntil(runScheduledCycle(env, { now: new Date() }).catch(() => {}));
  }
};
