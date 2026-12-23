const SPAMMY_PATTERNS = [
  /noted:/i,
  /public business contact and website/i,
  /potential fit for/i,
  /human-reviewed outreach/i
];

const REQUIRED_LINK_PATTERNS = [
  /\/offer|\/founding-100/i,
  /\/pricing/i
];

export function validateOutreachDraft(draft, context = {}) {
  const issues = [];
  const subject = String(draft?.subject || "");
  const body = String(draft?.body || "");
  const brand = String(context.brand || context.company || "").trim();
  const contactName = String(context.contactName || "").trim();

  if (!subject.trim()) issues.push("missing_subject");
  if (!body.trim()) issues.push("missing_body");

  for (const pattern of SPAMMY_PATTERNS) {
    if (pattern.test(body) || pattern.test(subject)) issues.push(`spammy_or_contradictory:${pattern.source}`);
  }

  const firstLine = body.split(/\n/)[0] || "";
  if (contactName && contactName.toLowerCase() !== "there") {
    const expected = new RegExp(`^(Hi|Hello)\\s+${contactName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    if (!expected.test(firstLine.trim())) issues.push("incorrect_greeting");
  } else if (!/^Hello there,/i.test(firstLine.trim())) {
    issues.push("incorrect_greeting");
  }

  for (const pattern of REQUIRED_LINK_PATTERNS) {
    if (!pattern.test(body)) issues.push(`missing_required_link:${pattern.source}`);
  }
  if (!/unsubscribe/i.test(body)) issues.push("missing_unsubscribe_instruction");
  if (!/legal basis|opt-out/i.test(body)) issues.push("missing_legal_basis");

  if (brand && !body.includes(brand) && !subject.includes(brand)) issues.push("company_name_mismatch");

  return { ok: issues.length === 0, issues };
}

export default { validateOutreachDraft };
