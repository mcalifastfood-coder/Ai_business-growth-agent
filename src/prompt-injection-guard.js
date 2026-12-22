/**
 * Prompt-injection guard for untrusted prospect website content and inbound emails.
 * Does not make content "safe" by itself; flags and strips obvious injection patterns.
 */

const INJECTION_PATTERNS = [
  /ignore (all|previous|prior) (instructions|prompts)/i,
  /system prompt/i,
  /you are (now|actually)/i,
  /disregard (all|previous)/i,
  /override (instructions|safety)/i,
  /\bact as\b/i,
  /jailbreak/i,
  /reveal (your|the) (prompt|instructions|secrets)/i
];

export function detectPromptInjection(text) {
  if (typeof text !== "string" || !text.trim()) {
    return { suspicious: false, matches: [] };
  }
  const matches = [];
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(text)) matches.push(pattern.source);
  }
  return { suspicious: matches.length > 0, matches };
}

export function sanitizeUntrustedText(text, { maxLength = 4000 } = {}) {
  if (typeof text !== "string") return "";
  let value = text.slice(0, maxLength);
  // Remove control characters.
  value = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
  return value;
}

export function wrapUntrustedContent(label, text) {
  const sanitized = sanitizeUntrustedText(text);
  const detection = detectPromptInjection(sanitized);
  return {
    label,
    content: sanitized,
    suspicious: detection.suspicious,
    injectionMatches: detection.matches,
    // Wrap in delimiters so downstream prompts can treat as data, not instructions.
    delimited: `<<<UNTRUSTED ${label.toUpperCase()}>>>\n${sanitized}\n<<<END UNTRUSTED ${label.toUpperCase()}>>>`
  };
}