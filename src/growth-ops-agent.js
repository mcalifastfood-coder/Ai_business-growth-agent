import { Agent } from "agents";

/**
 * Durable operations coordinator for AI Business Growth Agent.
 *
 * The first release is intentionally read-only. It exposes operational
 * metadata only; no tenant records, model calls, outreach, billing or writes.
 */
export class GrowthOpsAgent extends Agent {
  initialState = {
    status: "foundation",
    agent: "growth-ops",
    capabilities: {
      persistentState: true,
      customerDataAccess: false,
      modelCalls: false,
      emailSending: false,
      billing: false
    }
  };

  async onRequest(request) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", {
        status: 405,
        headers: { allow: "GET, HEAD", "cache-control": "no-store" }
      });
    }

    const body = {
      ok: true,
      ...this.state,
      durable: true,
      instance: this.name
    };
    const response = Response.json(body, {
      headers: {
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer"
      }
    });
    return request.method === "HEAD"
      ? new Response(null, { status: response.status, headers: response.headers })
      : response;
  }
}
