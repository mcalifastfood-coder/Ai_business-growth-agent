import { callWorkersAi, estimateTokens } from "./ai-client.js";
import { isHttpUrl, newId, normalizeEmail } from "./http.js";

export class AiAgentError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "AiAgentError";
    this.code = code;
  }
}

const EMAIL_IN_TEXT = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

/** Extract the first valid JSON object/array from model text (tolerates code fences and prose). */
export function parseJsonOutput(text) {
  if (typeof text !== "string" || !text.trim()) throw new AiAgentError("ai_invalid_output", "The AI response was empty.");
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    // Fall through to balanced-bracket extraction.
  }
  const startMatch = /[\{\[]/.exec(cleaned);
  if (!startMatch) throw new AiAgentError("ai_invalid_output", "The AI response did not contain JSON.");
  const start = startMatch.index;
  const stack = [];
  let inString = false;
  let escaped = false;
  for (let i = start; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; continue; }
    if (ch === "{" || ch === "[") { stack.push(ch === "{" ? "}" : "]"); continue; }
    if (ch === "}" || ch === "]") {
      if (stack.pop() !== ch) break;
      if (stack.length === 0) {
        try {
          return JSON.parse(cleaned.slice(start, i + 1));
        } catch {
          break;
        }
      }
    }
  }
  throw new AiAgentError("ai_invalid_output", "The AI response was not valid JSON.");
}

function text(value, max = 600) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function requiredText(object, key, max = 600) {
  const value = text(object?.[key], max);
  if (!value) throw new AiAgentError("ai_invalid_output", `The AI response is missing "${key}".`);
  return value;
}

function stringArray(value, maxItems = 8, maxLen = 300) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => typeof item === "string" && item.trim())
    .slice(0, maxItems)
    .map((item) => item.trim().slice(0, maxLen));
}

function objectArray(value, maxItems, mapper) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value.slice(0, maxItems)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const mapped = mapper(item);
    if (mapped) out.push(mapped);
  }
  return out;
}

function normalizeHttpUrl(value) {
  if (!isHttpUrl(value)) return null;
  try {
    const parsed = new URL(value.trim());
    return parsed.toString().slice(0, 2048);
  } catch {
    return null;
  }
}

/** Accept a bare domain from a model (for example a domain without a scheme) by trying https. */
function normalizeLooseUrl(value) {
  const direct = normalizeHttpUrl(value);
  if (direct) return direct;
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (/^[A-Za-z0-9.-]+\.[A-Za-z]{2,}(?:\/.*)?$/.test(trimmed)) return normalizeHttpUrl("https://" + trimmed);
  return null;
}

/**
 * Server-side validation of AI-extracted prospect records. The model output is
 * never trusted: every field is trimmed, bounded, and validated again here.
 * Records become importable only when company, email, source and source URL
 * pass validation. Provenance and permission are still required by /api/leads/import.
 */
export function validateExtractedRecords(rawRecords) {
  const valid = [];
  const invalid = [];
  const list = Array.isArray(rawRecords) ? rawRecords.slice(0, 50) : [];
  const seenEmails = new Set();
  for (const raw of list) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      invalid.push({ company: "", reason: "record is not an object" });
      continue;
    }
    const company = text(raw.company, 200);
    const rawEmail = text(raw.email, 254);
    const email = rawEmail ? normalizeEmail(rawEmail) : null;
    const websiteRaw = text(raw.website, 2048);
    // Website is optional for Leads import: normalize a bare domain, otherwise drop it.
    const website = normalizeLooseUrl(websiteRaw);
    const sourceUrlRaw = text(raw.source_url ?? raw.sourceUrl, 2048);
    const sourceUrl = normalizeLooseUrl(sourceUrlRaw);
    const source = text(raw.source, 200);
    const contactName = text(raw.contact_name ?? raw.contactName, 120);
    const industry = text(raw.industry, 120);
    const country = text(raw.country, 120);
    const needSummary = text(raw.need_summary ?? raw.needSummary, 1000);
    const issues = [];
    if (!company) issues.push("missing company");
    if (rawEmail && !email) issues.push("invalid email address");
    if (!email) issues.push("missing email address (required for Leads)");
    if (websiteRaw && !website) issues.push("invalid or unsupported website URL");
    if (sourceUrlRaw && !sourceUrl) issues.push("invalid source URL");
    if (!source) issues.push("missing source");
    if (!sourceUrl) issues.push("missing source URL");
    if (email && seenEmails.has(email)) issues.push("duplicate email address");
    if (email) seenEmails.add(email);
    const normalized = { company, contactName, email, website, industry, country, needSummary, source, sourceUrl };
    if (issues.length > 0) invalid.push({ ...normalized, reason: issues.join("; ") });
    else valid.push(normalized);
  }
  return { valid, invalid };
}

const COMMON_RULES = (key) => [
  "You are an AI agent inside AI Business Growth Agent, a B2B SaaS workspace for permission-aware prospecting and human-approved outreach.",
  "AGENT KEY: " + key,
  "Rules:",
  "- Use only the workspace facts and user-supplied text in this message. Never invent contact details, emails, phone numbers, revenue, or performance numbers.",
  "- Never promise or guarantee leads, sales, or revenue.",
  "- This product is draft-only and human-approved: never claim that any message was sent.",
  "- Reply with exactly one valid JSON object. No markdown, no code fences, no extra text."
].join("\n");

function factsBlock(input) {
  const plan = input?.managerPlan
    ? "\n\nGeneral Manager plan (JSON):\n" + JSON.stringify(input.managerPlan).slice(0, 4000)
    : "";
  return "Business goal:\n" + text(input?.goal, 1000) + "\n\nWorkspace facts (JSON, real tenant data only):\n" + JSON.stringify(input?.snapshot ?? {}) + plan;
}

function priorBlock(input, keys) {
  const prior = input?.prior ?? {};
  const subset = {};
  for (const key of keys) if (prior[key]) subset[key] = prior[key];
  return Object.keys(subset).length ? "\n\nEarlier agent results (JSON):\n" + JSON.stringify(subset) : "";
}

const WORKFLOW_AGENT_KEYS_FOR_MANAGER = Object.freeze([
  "market_analyst", "prospect_discovery", "data_extraction",
  "growth_strategy", "campaign_copywriter", "followup_analyst"
]);

export const AGENT_DEFINITIONS = Object.freeze({
  general_manager: {
    key: "general_manager",
    title: "General Manager command planning and result review",
    system: COMMON_RULES("general_manager") + "\nYou are the General Manager who leads six specialist agents: market_analyst, prospect_discovery, data_extraction, growth_strategy, campaign_copywriter, followup_analyst. Turn the user command into a clear plan and assign one concrete objective to every one of the six agents. Return JSON keys: command_summary (string), priority (one of high, normal, low), assignments (array of exactly six objects {agent_key, instruction}), success_metrics (array of strings), risks (array of strings), next_review (string). Never claim any email was sent or any charge was made.",
    userPrompt(input) { return factsBlock(input); },
    validate(raw) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new AiAgentError("ai_invalid_output", "The AI response must be a JSON object.");
      const commandSummary = requiredText(raw, "command_summary", 1200);
      const supplied = new Map();
      for (const item of Array.isArray(raw.assignments) ? raw.assignments.slice(0, 20) : []) {
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        const key = text(item.agent_key ?? item.agentKey, 60);
        const instruction = text(item.instruction, 600);
        if (WORKFLOW_AGENT_KEYS_FOR_MANAGER.includes(key) && instruction && !supplied.has(key)) supplied.set(key, instruction);
      }
      const assignments = WORKFLOW_AGENT_KEYS_FOR_MANAGER.map((agentKey) => ({
        agent_key: agentKey,
        instruction: supplied.get(agentKey) || ("Apply the " + agentKey + " specialty to the user command: " + commandSummary).slice(0, 600)
      }));
      return {
        command_summary: commandSummary,
        priority: ["high", "normal", "low"].includes(raw.priority) ? raw.priority : "normal",
        assignments,
        success_metrics: stringArray(raw.success_metrics, 8, 240),
        risks: stringArray(raw.risks, 8, 240),
        next_review: requiredText(raw, "next_review", 200)
      };
    }
  },

  market_analyst: {
    key: "market_analyst",
    title: "Market and competitor analysis",
    system: COMMON_RULES("market_analyst") + "\nReturn JSON keys: summary (string), market_trends (array of strings), competitor_signals (array of objects {name, signal, basis} where basis is \"workspace_data\" or \"general_knowledge\"), opportunities (array of strings), risks (array of strings), recommended_focus (string). If no competitor facts are supplied, say competitor data was not supplied instead of inventing competitor names.",
    userPrompt(input) { return factsBlock(input); },
    validate(raw) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new AiAgentError("ai_invalid_output", "The AI response must be a JSON object.");
      return {
        summary: requiredText(raw, "summary", 1500),
        market_trends: stringArray(raw.market_trends, 8, 300),
        competitor_signals: objectArray(raw.competitor_signals, 8, (item) => {
          const name = text(item.name, 160);
          if (!name) return null;
          return {
            name,
            signal: text(item.signal, 400),
            basis: item.basis === "workspace_data" ? "workspace_data" : "general_knowledge"
          };
        }),
        opportunities: stringArray(raw.opportunities, 8, 300),
        risks: stringArray(raw.risks, 8, 300),
        recommended_focus: requiredText(raw, "recommended_focus", 800)
      };
    }
  },

  prospect_discovery: {
    key: "prospect_discovery",
    title: "Ideal customer and prospect discovery",
    system: COMMON_RULES("prospect_discovery") + "\nReturn JSON keys: ideal_customer_profile {industries (array of strings), company_sizes (array of strings), countries (array of strings), buying_signals (array of strings)}, search_queries (array of strings for lawful manual research), qualification_criteria (array of strings), exclusions (array of strings), next_actions (array of strings). Do not output any personal email address, phone number, or private contact detail.",
    userPrompt(input) { return factsBlock(input) + priorBlock(input, ["market_analyst"]); },
    validate(raw) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new AiAgentError("ai_invalid_output", "The AI response must be a JSON object.");
      const profile = raw.ideal_customer_profile && typeof raw.ideal_customer_profile === "object" ? raw.ideal_customer_profile : {};
      const output = {
        ideal_customer_profile: {
          industries: stringArray(profile.industries, 10, 120),
          company_sizes: stringArray(profile.company_sizes, 8, 120),
          countries: stringArray(profile.countries, 10, 120),
          buying_signals: stringArray(profile.buying_signals, 10, 240)
        },
        search_queries: stringArray(raw.search_queries, 10, 240),
        qualification_criteria: stringArray(raw.qualification_criteria, 10, 240),
        exclusions: stringArray(raw.exclusions, 10, 240),
        next_actions: stringArray(raw.next_actions, 10, 240)
      };
      if (output.search_queries.length === 0) throw new AiAgentError("ai_invalid_output", "The AI response is missing search queries.");
      const serialized = JSON.stringify(output);
      if (EMAIL_IN_TEXT.test(serialized)) throw new AiAgentError("ai_invalid_output", "The discovery response included an email address, which is not allowed.");
      return output;
    }
  },

  data_extraction: {
    key: "data_extraction",
    title: "Data extraction and validation",
    system: COMMON_RULES("data_extraction") + "\nExtract prospect records only from the user-supplied text. Do not invent or complete missing fields. Return JSON keys: records (array of objects {company, contact_name, email, website, industry, country, need_summary, source, source_url}) and rejected (array of objects {company, reason}). Use the supplied default source and source URL when provided. Leave a field as an empty string when it is not present in the text. Include the original web page or document URL in source_url only when it appears in the input. need_summary must be one concise factual signal from the source text (for example a service, product, hiring signal, or market focus). Never use generic phrases such as 'Public business contact and website' or 'potential fit for ScaleFlow'.",
    userPrompt(input) {
      const raw = input?.rawText ?? input?.snapshot?.rawText ?? "";
      return "Business goal:\n" + text(input?.goal, 400) + "\n\nUser-supplied text to extract from:\n<<<\n" + text(raw, 8000) + "\n>>>\n\nDefault source: " + text(input?.source, 200) + "\nDefault source URL: " + text(input?.sourceUrl, 2048);
    },
    validate(raw, currentInput) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new AiAgentError("ai_invalid_output", "The AI response must be a JSON object.");
      if (!Array.isArray(raw.records)) throw new AiAgentError("ai_invalid_output", "The AI response is missing extracted records.");
      const defaultSource = text(currentInput?.source, 200);
      const defaultSourceUrl = text(currentInput?.sourceUrl, 2048);
      const normalized = raw.records.slice(0, 50).map((record) => {
        const item = record && typeof record === "object" && !Array.isArray(record) ? record : {};
        return {
          company: text(item.company, 200),
          contact_name: text(item.contact_name ?? item.contactName, 120),
          email: text(item.email, 254),
          website: text(item.website, 2048),
          industry: text(item.industry, 120),
          country: text(item.country, 120),
          need_summary: text(item.need_summary ?? item.needSummary, 1000),
          source: text(item.source, 200) || defaultSource,
          source_url: text(item.source_url ?? item.sourceUrl, 2048) || defaultSourceUrl
        };
      });
      const checked = validateExtractedRecords(normalized);
      return {
        records: checked.valid.map((record) => ({ ...record, usable: true, reason: null })),
        invalid: checked.invalid,
        rejected: objectArray(raw.rejected, 20, (item) => ({
          company: text(item.company, 200),
          reason: text(item.reason, 300) || "not usable"
        }))
      };
    }
  },

  growth_strategy: {
    key: "growth_strategy",
    title: "Marketing and growth strategy",
    system: COMMON_RULES("growth_strategy") + "\nReturn JSON keys: positioning (string), channels (array of objects {name, why, first_step}), content_pillars (array of strings), weekly_plan (array of objects {week, focus, actions} where actions is an array of strings), kpis (array of strings), risks (array of strings). Base the plan only on supplied facts.",
    userPrompt(input) { return factsBlock(input) + priorBlock(input, ["market_analyst", "prospect_discovery"]); },
    validate(raw) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new AiAgentError("ai_invalid_output", "The AI response must be a JSON object.");
      return {
        positioning: requiredText(raw, "positioning", 1200),
        channels: objectArray(raw.channels, 6, (item) => {
          const name = text(item.name, 120);
          if (!name) return null;
          return { name, why: text(item.why, 400), first_step: text(item.first_step ?? item.firstStep, 400) };
        }),
        content_pillars: stringArray(raw.content_pillars, 8, 240),
        weekly_plan: objectArray(raw.weekly_plan ?? raw.weeklyPlan, 6, (item) => ({
          week: text(item.week, 80),
          focus: text(item.focus, 300),
          actions: stringArray(item.actions, 6, 240)
        })),
        kpis: stringArray(raw.kpis, 8, 240),
        risks: stringArray(raw.risks, 8, 240)
      };
    }
  },

  campaign_copywriter: {
    key: "campaign_copywriter",
    title: "Campaign and message drafting",
    system: COMMON_RULES("campaign_copywriter") + "\nDraft one outreach message template. Return JSON keys: campaign_name (string), subject (string), body_template (string, may use the placeholders {company}, {contact_name}, {observed_need}), call_to_action (string), personalization_notes (array of strings), compliance_notes (array of strings). Style rules: use Hi {first name} when a name is known and Hello there only when no name is known; never use 'noted:' or database-like phrasing; mention one or two real services from the recipient website; use the exact company brand name; include offer page, pricing page, Founding 100 terms ($149 one-time / 365 days / first 100 companies / no auto-renew vs $999/month), and a legal basis line; never say human-reviewed outreach for automated sends; say 'automates prospect discovery and personalized outreach with built-in compliance controls'. Example good subject: 'A possible way to support PAST, INC.' Example good opening: 'Hi John,\n\nI reviewed PAST, INC.'s public website and noticed content creation, photography, and website development.' Do not invent facts. Never promise results. Include opt-out instruction in compliance_notes.",
    userPrompt(input) { return factsBlock(input) + priorBlock(input, ["growth_strategy"]); },
    validate(raw) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new AiAgentError("ai_invalid_output", "The AI response must be a JSON object.");
      return {
        campaign_name: requiredText(raw, "campaign_name", 160),
        subject: requiredText(raw, "subject", 200),
        body_template: requiredText(raw, "body_template", 4000),
        call_to_action: requiredText(raw, "call_to_action", 300),
        personalization_notes: stringArray(raw.personalization_notes, 8, 300),
        compliance_notes: stringArray(raw.compliance_notes, 8, 300)
      };
    }
  },

  followup_analyst: {
    key: "followup_analyst",
    title: "Follow-up planning and result analysis",
    system: COMMON_RULES("followup_analyst") + "\nAnalyze the workspace pipeline snapshot and recommend follow-ups. Return JSON keys: summary (string), priorities (array of objects {action, reason, priority} where priority is high, normal, or low), follow_up_messages (array of objects {segment, subject, body}), next_review (string). Use only the supplied counts and facts. Do not address suppressed contacts.",
    userPrompt(input) { return factsBlock(input) + priorBlock(input, ["growth_strategy", "campaign_copywriter"]); },
    validate(raw) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new AiAgentError("ai_invalid_output", "The AI response must be a JSON object.");
      return {
        summary: requiredText(raw, "summary", 1500),
        priorities: objectArray(raw.priorities, 8, (item) => ({
          action: text(item.action, 300),
          reason: text(item.reason, 400),
          priority: ["high", "normal", "low"].includes(item.priority) ? item.priority : "normal"
        })),
        follow_up_messages: objectArray(raw.follow_up_messages ?? raw.followUpMessages, 5, (item) => ({
          segment: text(item.segment, 120),
          subject: text(item.subject, 200),
          body: text(item.body, 1500)
        })),
        next_review: requiredText(raw, "next_review", 200)
      };
    }
  }
});

export const WORKFLOW_AGENT_KEYS = WORKFLOW_AGENT_KEYS_FOR_MANAGER;

export const SIX_AGENT_KEYS = WORKFLOW_AGENT_KEYS_FOR_MANAGER;

/**
 * Execute one specialized agent through Workers AI, validate its JSON output,
 * persist an ai_agent_runs usage row, and return the normalized result.
 * Throws AiAgentError with a safe error code on failure.
 */
export async function runAgent(env, { organizationId, userId = null, workflowId = null, agentKey, input = {}, now = new Date() } = {}) {
  const definition = AGENT_DEFINITIONS[agentKey];
  if (!definition) throw new AiAgentError("unsupported_agent", "Unknown agent.");
  if (typeof organizationId !== "string" || !organizationId) throw new AiAgentError("invalid_tenant", "Organization is required.");

  const userPrompt = definition.userPrompt(input);
  const inputChars = definition.system.length + userPrompt.length;
  const runId = newId("air");
  const createdAt = now.toISOString();

  async function logRun({ model, status, latencyMs, outputChars, tokens, errorCode }) {
    try {
      await env.DB.prepare(
        "INSERT INTO ai_agent_runs (id, organization_id, user_id, workflow_id, agent_key, model, status, latency_ms, input_chars, output_chars, estimated_tokens, error_code, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(runId, organizationId, userId, workflowId, agentKey, model || "unknown", status, latencyMs, inputChars, outputChars, tokens, errorCode, createdAt).run();
    } catch {
      // Usage logging must not mask the agent result or error.
    }
  }

  let call = await callWorkersAi(env, { system: definition.system, user: userPrompt });
  let totalLatency = call.latencyMs;
  let outputChars = call.text.length;
  let parseError = null;

  async function tryParse(result) {
    if (!result.ok) return null;
    try {
      return definition.validate(parseJsonOutput(result.text), input);
    } catch (error) {
      parseError = error;
      return null;
    }
  }

  let output = await tryParse(call);

  // One repair attempt when the model returned text that was not valid JSON for this schema.
  if (!output && call.ok) {
    const repair = await callWorkersAi(env, {
      system: definition.system,
      user: userPrompt + "\n\nYour previous reply could not be used: " + (parseError?.message || "invalid JSON") + ". Reply again with only one valid JSON object that has exactly the requested keys."
    });
    totalLatency += repair.latencyMs;
    if (repair.ok) {
      outputChars += repair.text.length;
      call = repair;
      parseError = null;
      output = await tryParse(repair);
    } else {
      call = repair;
    }
  }

  if (!output) {
    const errorCode = !call.ok ? call.errorCode : "ai_invalid_output";
    await logRun({
      model: call.model,
      status: "failed",
      latencyMs: totalLatency,
      outputChars,
      tokens: estimateTokens(inputChars, outputChars),
      errorCode
    });
    const messages = {
      ai_not_configured: "Workers AI is not configured on this deployment yet.",
      ai_provider_error: "Workers AI could not be reached. Try again shortly.",
      ai_empty_response: "Workers AI returned an empty response. Try again.",
      ai_invalid_output: "The AI response could not be validated. Try again."
    };
    throw new AiAgentError(errorCode, messages[errorCode] || "The AI agent could not complete the task.");
  }

  await logRun({
    model: call.model,
    status: "completed",
    latencyMs: totalLatency,
    outputChars,
    tokens: estimateTokens(inputChars, outputChars),
    errorCode: null
  });

  return {
    runId,
    agentKey,
    title: definition.title,
    output,
    usage: {
      provider: "cloudflare_workers_ai",
      model: call.model,
      latencyMs: totalLatency,
      inputChars,
      outputChars,
      estimatedTokens: estimateTokens(inputChars, outputChars),
      tokenCount: "estimated"
    }
  };
}
