/**
 * Cloudflare Workers AI client. The only AI provider used by the product is
 * the Workers AI binding (`env.AI`), so no OpenAI/Gemini keys are needed.
 * Model id can be changed with the AI_MODEL variable without code changes.
 */
export const DEFAULT_AI_MODEL = "@cf/meta/llama-3.1-8b-instruct-fast";

export function aiStatus(env) {
  const configured = Boolean(env?.AI && typeof env.AI.run === "function");
  const model = typeof env?.AI_MODEL === "string" && env.AI_MODEL.trim() ? env.AI_MODEL.trim() : DEFAULT_AI_MODEL;
  return Object.freeze({
    configured,
    provider: "cloudflare_workers_ai",
    model,
    billing: "Cloudflare account Workers AI usage (10,000 Neurons/day free; $0.011 per 1,000 Neurons after that on Workers Paid)."
  });
}

/** Accept both the Workers AI `{ response }` shape and the OpenAI-compatible `choices` shape. */
export function extractAiResponseText(result) {
  if (typeof result === "string") return result;
  if (result && typeof result.response === "string") return result.response;
  const content = result?.choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  return "";
}

/**
 * Run one chat completion through Workers AI. Never throws; returns a typed
 * error code so callers can persist a failed agent run honestly.
 */
export async function callWorkersAi(env, { system, user, maxTokens = 1200 } = {}) {
  const status = aiStatus(env);
  const started = Date.now();
  if (!status.configured) {
    return { ok: false, errorCode: "ai_not_configured", model: status.model, text: "", latencyMs: 0 };
  }
  if (typeof system !== "string" || typeof user !== "string" || !user.trim()) {
    return { ok: false, errorCode: "ai_invalid_request", model: status.model, text: "", latencyMs: 0 };
  }
  try {
    const result = await env.AI.run(status.model, {
      messages: [
        { role: "system", content: system },
        { role: "user", content: user }
      ],
      max_tokens: maxTokens,
      temperature: 0.2
    });
    const text = extractAiResponseText(result).trim();
    const latencyMs = Date.now() - started;
    if (!text) {
      return { ok: false, errorCode: "ai_empty_response", model: status.model, text: "", latencyMs };
    }
    return { ok: true, text, model: status.model, latencyMs };
  } catch {
    // Do not leak provider exception details (which can contain account ids) to callers or logs.
    return { ok: false, errorCode: "ai_provider_error", model: status.model, text: "", latencyMs: Date.now() - started };
  }
}

/** Rough token estimate from character counts; clearly labelled as estimated. */
export function estimateTokens(inputChars, outputChars) {
  return Math.max(0, Math.ceil((Number(inputChars || 0) + Number(outputChars || 0)) / 4));
}
