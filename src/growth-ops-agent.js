import { DurableObject } from "cloudflare:workers";
import { Lifecycle } from "agents/lifecycle";

/**
 * Durable operations coordinator for AI Business Growth Agent.
 *
 * This first integration deliberately exposes only a non-sensitive status
 * endpoint. Customer data, model calls, outreach, billing and mutations stay
 * disabled until authentication and approval gates are implemented.
 */
export class GrowthOpsAgent extends DurableObject {
  lifecycle = Lifecycle.install(this);

  onRequest(request) {
    const url = new URL(request.url);
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", {
        status: 405,
        headers: { allow: "GET, HEAD", "cache-control": "no-store" }
      });
    }

    const body = {
      ok: true,
      agent: "growth-ops",
      instance: this.ctx.id.name ?? "unnamed",
      runtime: "cloudflare-agents-lifecycle",
      durable: true,
      capabilities: {
        persistentLifecycle: true,
        customerDataAccess: false,
        modelCalls: false,
        emailSending: false,
        billing: false
      },
      status: "foundation"
    };
    return Response.json(body, {
      headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" }
    });
  }
}
