/**
 * Amazon SES email provider adapter.
 * Sends via the SES v2 HTTP API using AWS Signature Version 4.
 * Inbound events arrive as SNS notifications; verification fetches the
 * signing certificate and validates the RSA-SHA256/SHA1 signature.
 */
function region(env) { return env?.AWS_REGION || env?.SES_REGION || "us-east-1"; }

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmacSha256Raw(key, data) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(data)));
}

function toHex(bytes) { return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join(""); }

async function signAwsV4({ method, url, headers, body, accessKeyId, secretAccessKey, region, service, now }) {
  const u = new URL(url);
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "").slice(0, 15) + "Z";
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = await sha256Hex(body || "");
  const canonicalHeaders = Object.keys(headers).map((k) => k.toLowerCase()).sort()
    .map((k) => `${k}:${String(headers[k]).trim()}\n`).join("");
  const signedHeaders = Object.keys(headers).map((k) => k.toLowerCase()).sort().join(";");
  const canonicalRequest = [method, u.pathname, u.searchParams.toString(), canonicalHeaders, signedHeaders, payloadHash].join("\n");
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, credentialScope, await sha256Hex(canonicalRequest)].join("\n");
  const kDate = await hmacSha256Raw(new TextEncoder().encode(`AWS4${secretAccessKey}`), dateStamp);
  const kRegion = await hmacSha256Raw(kDate, region);
  const kService = await hmacSha256Raw(kRegion, service);
  const kSigning = await hmacSha256Raw(kService, "aws4_request");
  const signature = toHex(await hmacSha256Raw(kSigning, stringToSign));
  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return { amzDate, authorization, payloadHash };
}

function base64ToBytes(b64) {
  const clean = String(b64 || "").replace(/\s+/g, "");
  let binary;
  try { binary = atob(clean); } catch {
    // Node fallback
    binary = Buffer.from(clean, "base64").toString("binary");
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function pemToDer(pem) {
  const b64 = String(pem || "").replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  return base64ToBytes(b64);
}

function readTlv(buf, offset = 0) {
  if (offset >= buf.length) throw new Error("tlv_overflow");
  const tag = buf[offset];
  let len = buf[offset + 1];
  let pos = offset + 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n === 0 || n > 4) throw new Error("tlv_bad_length");
    len = 0;
    for (let i = 0; i < n; i++) {
      len = (len << 8) | buf[pos++];
    }
  }
  if (pos + len > buf.length) throw new Error("tlv_truncated");
  return { tag, valueStart: pos, valueLen: len, totalLen: pos + len - offset };
}

function extractSpkiFromCert(pem) {
  let der;
  try { der = pemToDer(pem); } catch { return null; }
  if (!der || der.length < 10) return null;
  try {
    const top = readTlv(der, 0);
    if (top.tag !== 0x30) return null;
    const topValue = der.subarray(top.valueStart, top.valueStart + top.valueLen);
    const tbs = readTlv(topValue, 0);
    if (tbs.tag !== 0x30) return null;
    const tbsValue = topValue.subarray(tbs.valueStart, tbs.valueStart + tbs.valueLen);
    // Actually tbs.valueStart is relative to topValue start 0? readTlv returns offset within provided slice? We passed topValue (a subarray) so offsets are within it. valueStart relative to topValue. Good.
    let buf = tbsValue;
    let off = 0;
    // detect optional version [0]
    let t = readTlv(buf, off);
    if (t.tag === 0xa0) {
      off += t.totalLen; // skip version
    }
    // skip serialNumber, signature, issuer, validity, subject (5 elements)
    for (let i = 0; i < 5; i++) {
      t = readTlv(buf, off);
      off += t.totalLen;
    }
    // next is subjectPublicKeyInfo (SEQUENCE)
    t = readTlv(buf, off);
    if (t.tag !== 0x30) return null;
    return buf.subarray(off, off + t.totalLen);
  } catch {
    return null;
  }
}

export const sesProvider = {
  id: "ses",
  name: "Amazon SES",
  supports: ["transactional", "campaign", "followup"],
  isConfigured(env) {
    return Boolean(env?.AWS_ACCESS_KEY_ID && env?.AWS_SECRET_ACCESS_KEY && (env?.AWS_REGION || env?.SES_REGION));
  },
  async send(env, message) {
    const accessKeyId = env.AWS_ACCESS_KEY_ID;
    const secretAccessKey = env.AWS_SECRET_ACCESS_KEY;
    const r = region(env);
    const from = message.from || env.EMAIL_FROM;
    const to = Array.isArray(message.to) ? message.to : [message.to];
    const url = `https://email.${r}.amazonaws.com/v2/email/outbound-emails`;
    const body = JSON.stringify({
      FromEmailAddress: from,
      Destination: { ToAddresses: to },
      Content: {
        Simple: {
          Subject: { Data: message.subject, Charset: "UTF-8" },
          Body: {
            Text: { Data: message.text || "", Charset: "UTF-8" },
            ...(message.html ? { Html: { Data: message.html, Charset: "UTF-8" } } : {})
          }
        }
      }
    });
    const headers = {
      "content-type": "application/json",
      host: `email.${r}.amazonaws.com`,
      "x-amz-date": ""
    };
    const now = new Date();
    const signed = await signAwsV4({ method: "POST", url, headers: { "content-type": "application/json", host: `email.${r}.amazonaws.com` }, body, accessKeyId, secretAccessKey, region: r, service: "ses", now });
    headers["x-amz-date"] = signed.amzDate;
    headers.authorization = signed.authorization;
    try {
      const res = await fetch(url, { method: "POST", headers, body });
      if (!res.ok) {
        let detail = "";
        try { detail = (await res.text()).slice(0, 200); } catch { /* ignore */ }
        return { delivered: false, messageId: null, reason: `provider_error_${res.status}`, detail };
      }
      let messageId = null;
      try { const j = await res.json(); messageId = j?.MessageId ?? null; } catch { /* ignore */ }
      return { delivered: true, messageId, reason: "sent" };
    } catch (error) {
      return { delivered: false, messageId: null, reason: "provider_unreachable", detail: String(error?.message || "").slice(0, 200) };
    }
  },
  async verifyWebhook(env, request, rawBody) {
    // SNS notifications: full RSA-SHA256/SHA1 signature verification using
    // the signing certificate published at SigningCertURL.
    let payload;
    try { payload = JSON.parse(rawBody); } catch { return { ok: false, scheme: "sns" }; }
    const signature = payload?.Signature;
    const certUrl = payload?.SigningCertURL;
    if (!signature || !certUrl) return { ok: false, scheme: "sns" };
    // Basic allowlist for cert URL host.
    try {
      const cu = new URL(certUrl);
      if (!cu.hostname.endsWith(".amazonaws.com") && !cu.hostname.endsWith(".amazon.com")) {
        return { ok: false, scheme: "sns" };
      }
    } catch { return { ok: false, scheme: "sns" }; }

    // Required fields for the canonical string.
    const type = payload?.Type;
    const messageId = payload?.MessageId;
    const timestamp = payload?.Timestamp;
    const topicArn = payload?.TopicArn;
    const message = payload?.Message;
    if (!type || !messageId || !timestamp || !topicArn || typeof message !== "string") {
      return { ok: false, scheme: "sns" };
    }

    // Build the canonical string to sign (AWS SNS format).
    let stringToSign = "";
    const append = (name, value) => { stringToSign += `${name}\n${value}\n`; };
    if (type === "Notification") {
      append("Message", message);
      append("MessageId", messageId);
      if (payload?.Subject != null) append("Subject", payload.Subject);
      append("Timestamp", timestamp);
      append("TopicArn", topicArn);
      append("Type", type);
    } else if (type === "SubscriptionConfirmation" || type === "UnsubscribeConfirmation") {
      append("Message", message);
      append("MessageId", messageId);
      if (payload?.SubscribeURL != null) append("SubscribeURL", payload.SubscribeURL);
      append("Timestamp", timestamp);
      if (payload?.Token != null) append("Token", payload.Token);
      append("TopicArn", topicArn);
      append("Type", type);
    } else {
      return { ok: false, scheme: "sns" };
    }

    // Hash algorithm from SignatureVersion (1=SHA-1, 2=SHA-256).
    const version = String(payload?.SignatureVersion || "2");
    const hashName = version === "1" ? "SHA-1" : "SHA-256";

    try {
      const certRes = await fetch(certUrl);
      if (!certRes.ok) return { ok: false, scheme: "sns" };
      const certPem = await certRes.text();
      if (!certPem.includes("BEGIN CERTIFICATE")) return { ok: false, scheme: "sns" };

      const spkiDer = extractSpkiFromCert(certPem);
      if (!spkiDer) return { ok: false, scheme: "sns" };

      const key = await crypto.subtle.importKey(
        "spki",
        spkiDer,
        { name: "RSASSA-PKCS1-v1_5", hash: hashName },
        false,
        ["verify"]
      );
      const sigBytes = base64ToBytes(signature);
      const dataBytes = new TextEncoder().encode(stringToSign);
      const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, sigBytes, dataBytes);
      return { ok: Boolean(ok), scheme: "sns" };
    } catch {
      return { ok: false, scheme: "sns" };
    }
  },
  parseWebhookEvent(payload) {
    if (!payload || typeof payload !== "object") return null;
    // SNS wraps the actual message in Message (string)
    let inner = null;
    if (typeof payload.Message === "string") {
      try { inner = JSON.parse(payload.Message); } catch { inner = null; }
    }
    const data = inner || payload;
    const type = String(data?.eventType || data?.notificationType || payload?.Type || "unknown");
    return {
      provider: "ses",
      eventType: type,
      messageId: data?.mail?.messageId || data?.MessageId || null,
      recipient: (Array.isArray(data?.mail?.destination) ? data.mail.destination[0] : data?.mail?.destination) || null,
      from: data?.mail?.source || null,
      subject: data?.mail?.commonHeaders?.subject || null,
      bounce: /bounc/i.test(type),
      complaint: /complain/i.test(type)
    };
  }
};

export default sesProvider;
