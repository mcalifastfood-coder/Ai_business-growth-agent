/**
 * Deterministic fake Workers AI binding for tests. It mimics env.AI.run()
 * and returns per-agent JSON responses keyed by the AGENT KEY line in the
 * agent system prompt. No network access is performed.
 */
export const DEFAULT_AGENT_OUTPUTS = {
  general_manager: {
    command_summary: "Plan a focused growth push with the six specialist agents.",
    priority: "normal",
    assignments: [
      { agent_key: "market_analyst", instruction: "Summarize the market and risks." },
      { agent_key: "prospect_discovery", instruction: "Define the ideal customer profile and lawful queries." },
      { agent_key: "data_extraction", instruction: "Extract and validate supplied records." },
      { agent_key: "growth_strategy", instruction: "Propose positioning and weekly plan." },
      { agent_key: "campaign_copywriter", instruction: "Draft one review-only campaign template." },
      { agent_key: "followup_analyst", instruction: "Recommend follow-up priorities." }
    ],
    success_metrics: ["Qualified review-ready prospects"],
    risks: ["No outreach until human approval"],
    next_review: "After the six agents finish"
  },
  market_analyst: {
    summary: "B2B service firms in the supplied market need clearer outreach evidence.",
    market_trends: ["Buyers expect shorter, specific messages"],
    competitor_signals: [],
    opportunities: ["Focus on one industry with observed needs"],
    risks: ["Small pipeline in the workspace so far"],
    recommended_focus: "Target permitted prospects with a clear observed need"
  },
  prospect_discovery: {
    ideal_customer_profile: {
      industries: ["Dental clinics"],
      company_sizes: ["5-50 employees"],
      countries: ["Australia"],
      buying_signals: ["Published need for patient booking help"]
    },
    search_queries: ["dental clinics Australia patient booking"],
    qualification_criteria: ["Has a lawful public business contact"],
    exclusions: ["Suppressed contacts"],
    next_actions: ["Add permitted prospects manually with provenance"]
  },
  data_extraction: {
    records: [
      {
        company: "Harbour Dental",
        contact_name: "Alex Reed",
        email: "hello@harbourdental.example",
        website: "https://harbourdental.example",
        industry: "Dental clinic",
        country: "Australia",
        need_summary: "Looking for a patient booking solution",
        source: "Public business directory",
        source_url: "https://directory.example/harbour-dental"
      },
      {
        company: "Broken Email Co",
        contact_name: "Sam",
        email: "not-an-email",
        website: "",
        industry: "",
        country: "",
        need_summary: "No valid email",
        source: "Public business directory",
        source_url: "https://directory.example/broken"
      }
    ],
    rejected: [{ company: "Incomplete Ltd", reason: "no email or source in text" }]
  },
  growth_strategy: {
    positioning: "Practical patient booking help for dental clinics.",
    channels: [{ name: "Email outreach draft", why: "Direct B2B", first_step: "Review draft copy" }],
    content_pillars: ["Booking reminders"],
    weekly_plan: [{ week: "Week 1", focus: "Validate copy", actions: ["Review and approve drafts"] }],
    kpis: ["Qualified prospects"],
    risks: ["No sending until human approval"]
  },
  campaign_copywriter: {
    campaign_name: "Patient booking help",
    subject: "A quick idea for {{company}}",
    body_template: "Hi {{contact_name}}, you noted {{observed_need}}. We help clinics with patient booking. Would a short call help?",
    call_to_action: "Reply to arrange a short call",
    personalization_notes: ["Use only the observed need summary"],
    compliance_notes: ["Draft only; a human must approve", "Include an opt-out instruction in any future sending path"]
  },
  followup_analyst: {
    summary: "Pipeline is early; prioritize permitted prospects with observed needs.",
    priorities: [{ action: "Review new prospects", reason: "They have not been qualified yet", priority: "high" }],
    follow_up_messages: [{ segment: "Qualified prospects", subject: "Following up", body: "Hi {{contact_name}}, following up on our note about {{observed_need}}." }],
    next_review: "In 7 days"
  }
};

export function createFakeAi({ overrides = {}, failAgents = [] } = {}) {
  const calls = [];
  const failures = new Set(failAgents);
  const ai = {
    calls,
    failAgents: failures,
    async run(model, options = {}) {
      const messages = Array.isArray(options.messages) ? options.messages : [];
      const system = (messages.find((m) => m.role === "system") || {}).content || "";
      const user = (messages.find((m) => m.role === "user") || {}).content || "";
      const match = /AGENT KEY: ([a-z_]+)/.exec(system);
      const agentKey = match ? match[1] : "unknown";
      calls.push({ model, agentKey, system, user, options });
      if (failures.has(agentKey)) throw new Error("simulated_workers_ai_failure");
      let output = overrides[agentKey] ?? DEFAULT_AGENT_OUTPUTS[agentKey];
      if (typeof output === "function") output = output({ system, user, options });
      if (output && output.__raw !== undefined) return { response: output.__raw };
      if (typeof output === "string") return { response: output };
      return { response: JSON.stringify(output) };
    }
  };
  return ai;
}
