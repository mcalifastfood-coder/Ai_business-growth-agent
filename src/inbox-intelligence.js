/**
 * Inbox Intelligence helpers.
 *
 * Distinguishes delivery lifecycle stages so "Delivered" is never shown as
 * "Inbox". All DNS checks run via Cloudflare DNS-over-HTTPS (no TCP/SMTP).
 */

export const DELIVERY_STATUS = {
  SUBMITTED: "submitted",
  ACCEPTED: "accepted",
  DELIVERED: "delivered",
  INBOX: "inbox",
  SPAM: "spam",
  PROMOTIONS: "promotions",
  OPENED: "opened",
  CLICKED: "clicked",
  BOUNCED: "bounced",
  COMPLAINED: "complained"
};

export const DELIVERY_STATUS_LABELS = {
  submitted: "Submitted: the system sent the request",
  accepted: "Accepted: the provider accepted the message",
  delivered: "Delivered: the recipient server accepted the message",
  inbox: "Inbox placement: verified in a seed inbox",
  spam: "Spam placement: verified in a seed spam folder",
  promotions: "Promotions placement: verified in a seed promotions tab",
  opened: "Opened: engagement signal, not proof of human reading",
  clicked: "Clicked: engagement signal, not proof of human reading",
  bounced: "Bounced: recipient server rejected the message",
  complained: "Complained: recipient marked as spam"
};

export function normalizeDeliveryStatus(value) {
  const v = String(value || "").toLowerCase();
  return Object.values(DELIVERY_STATUS).includes(v) ? v : DELIVERY_STATUS.SUBMITTED;
}

const DOH = "https://cloudflare-dns.com/dns-query";

async function dohQuery(name, type) {
  try {
    const url = `${DOH}?name=${encodeURIComponent(name)}&type=${encodeURIComponent(type)}`;
    const res = await fetch(url, { headers: { accept: "application/dns-json" } });
    if (!res.ok) return [];
    const json = await res.json();
    return Array.isArray(json?.Answer) ? json.Answer : [];
  } catch {
    return [];
  }
}

export async function lookupTxt(domain) {
  const answers = await dohQuery(domain, "TXT");
  return answers.map((a) => String(a.data || "").replace(/^"|"$/g, "")).filter(Boolean);
}

export async function checkSpf(domain) {
  const txts = await lookupTxt(domain);
  const spf = txts.find((t) => /^v=spf1\b/i.test(t)) || null;
  return { present: Boolean(spf), record: spf, valid: Boolean(spf && /(?:^|\s)(?:-all|~all|\?all|\+all)(?:\s|$)/i.test(spf)) };
}

export async function checkDmarc(domain) {
  const txts = await lookupTxt(`_dmarc.${domain}`);
  const rec = txts.find((t) => /^v=DMARC1\b/i.test(t)) || null;
  return { present: Boolean(rec), record: rec, policy: rec ? (/(?:^|;)\s*p\s*=\s*(none|quarantine|reject)/i.exec(rec)?.[1]?.toLowerCase() || null) : null };
}

export async function checkDkim(domain, selector = "default") {
  const txts = await lookupTxt(`${selector}._domainkey.${domain}`);
  const rec = txts.find((t) => /v=DKIM1/i.test(t) || /k=rsa/i.test(t) || /p=/i.test(t)) || null;
  return { selector, present: Boolean(rec), record: rec };
}

export async function checkMx(domain) {
  const answers = await dohQuery(domain, "MX");
  return answers.map((a) => String(a.data || "")).filter(Boolean);
}

export async function checkReturnPath(domain) {
  // Return-Path is typically a subdomain (mail./bounces./rp.) with MX or CNAME.
  const candidates = [`mail.${domain}`, `bounces.${domain}`, `rp.${domain}`];
  for (const host of candidates) {
    const mx = await dohQuery(host, "MX");
    if (mx.length > 0) return { host, present: true, records: mx.map((a) => String(a.data || "")) };
    const cname = await dohQuery(host, "CNAME");
    if (cname.length > 0) return { host, present: true, records: cname.map((a) => String(a.data || "")) };
  }
  return { host: null, present: false, records: [] };
}

export async function checkDnsAuth(domain, { dkimSelector } = {}) {
  const [spf, dmarc, dkim, mx, returnPath] = await Promise.all([
    checkSpf(domain),
    checkDmarc(domain),
    checkDkim(domain, dkimSelector || "default"),
    checkMx(domain),
    checkReturnPath(domain)
  ]);
  return { domain, spf, dmarc, dkim, mx, returnPath, checkedAt: new Date().toISOString() };
}

/**
 * Client for a self-hosted happyDeliver instance (optional).
 * Returns null when not configured.
 */
export function happyDeliverClient(env) {
  const baseUrl = env?.HAPPYDELIVER_URL || env?.HAPPY_DELIVER_URL;
  if (!baseUrl) return null;
  const token = env?.HAPPYDELIVER_TOKEN || env?.HAPPY_DELIVER_TOKEN;
  return {
    baseUrl,
    async createTest() {
      const res = await fetch(`${baseUrl.replace(/\/$/, "")}/api/test`, { method: "POST", headers: token ? { authorization: `Bearer ${token}` } : {} });
      if (!res.ok) throw new Error(`happydeliver_create_failed_${res.status}`);
      return res.json();
    },
    async getReport(testId) {
      const res = await fetch(`${baseUrl.replace(/\/$/, "")}/api/report/${encodeURIComponent(testId)}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
      if (!res.ok) throw new Error(`happydeliver_report_failed_${res.status}`);
      return res.json();
    }
  };
}

export default {
  DELIVERY_STATUS,
  DELIVERY_STATUS_LABELS,
  normalizeDeliveryStatus,
  checkDnsAuth,
  checkSpf,
  checkDkim,
  checkDmarc,
  checkMx,
  checkReturnPath,
  happyDeliverClient
};
