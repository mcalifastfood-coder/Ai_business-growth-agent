import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { handleApi } from "../../src/api.js";
import { handlePage } from "../../src/ui/pages.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");

function normalizeParam(value) {
  if (value === undefined) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  return value;
}

class PreparedStatement {
  constructor(db, sql, params = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }
  bind(...params) {
    return new PreparedStatement(this.db, this.sql, params.map(normalizeParam));
  }
  runSync() {
    const statement = this.db.prepare(this.sql);
    const info = statement.run(...this.params);
    return { success: true, meta: { changes: Number(info.changes ?? 0), last_row_id: Number(info.lastInsertRowid ?? 0) } };
  }
  async run() { return this.runSync(); }
  allSync() {
    const statement = this.db.prepare(this.sql);
    const rows = statement.all(...this.params).map((row) => ({ ...row }));
    return { success: true, results: rows, meta: { changes: 0 } };
  }
  async all() { return this.allSync(); }
  async first() {
    const statement = this.db.prepare(this.sql);
    const row = statement.get(...this.params);
    return row ? { ...row } : null;
  }
}

/** Minimal D1-compatible adapter over node:sqlite for integration tests. */
export class SqliteD1 {
  constructor() {
    this.raw = new DatabaseSync(":memory:");
    this.raw.exec("PRAGMA foreign_keys = ON");
  }
  prepare(sql) { return new PreparedStatement(this.raw, sql); }
  async batch(statements) {
    this.raw.exec("BEGIN");
    try {
      const results = statements.map((statement) => statement.runSync());
      this.raw.exec("COMMIT");
      return results;
    } catch (error) {
      try { this.raw.exec("ROLLBACK"); } catch { /* ignore */ }
      throw error;
    }
  }
  async exec(sql) { this.raw.exec(sql); return { count: 1 }; }
  close() { this.raw.close(); }
}

export class MemoryKV {
  constructor() { this.store = new Map(); }
  async get(key) {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt && Date.now() > entry.expiresAt) { this.store.delete(key); return null; }
    return entry.value;
  }
  async put(key, value, options = {}) {
    this.store.set(key, {
      value: String(value),
      expiresAt: options.expirationTtl ? Date.now() + options.expirationTtl * 1000 : null
    });
  }
  async delete(key) { this.store.delete(key); }
}

export function migrationFiles() {
  return readdirSync(join(root, "migrations")).filter((name) => name.endsWith(".sql")).sort();
}

export function createDatabase({ migrations = migrationFiles() } = {}) {
  const db = new SqliteD1();
  for (const file of migrations) {
    const sql = readFileSync(join(root, "migrations", file), "utf8");
    db.raw.exec(sql);
  }
  return db;
}

if (!globalThis.__testFetchMocked) {
  globalThis.fetch = async () => new Response("{}", { status: 200 });
  globalThis.__testFetchMocked = true;
}

export function createTestEnv(overrides = {}) {
  const db = createDatabase();
  const kv = new MemoryKV();
  const env = {
    DB: db,
    KV: kv,
    SESSION_SIGNING_KEY: "test-only-session-signing-key-0123456789abcdef",
    ADMIN_API_KEY: "test-only-admin-api-key-0123456789",
    EMAIL_PROVIDER: "capture",
    EMAIL_CAPTURE: [],
    ...overrides
  };
  return env;
}

export class TestClient {
  constructor(env, { origin = "https://app.test", ip = "203.0.113.10" } = {}) {
    this.env = env;
    this.origin = origin;
    this.ip = ip;
    this.cookies = new Map();
    this.lastSetCookies = [];
  }

  cookieHeader() {
    return [...this.cookies.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
  }

  storeCookies(response) {
    const list = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
    this.lastSetCookies = list;
    for (const cookie of list) {
      const [pair] = cookie.split(";");
      const separator = pair.indexOf("=");
      if (separator < 1) continue;
      const name = pair.slice(0, separator).trim();
      const value = pair.slice(separator + 1).trim();
      if (!value || /Max-Age=0/i.test(cookie)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  async request(method, path, { body, headers = {}, csrf = true, origin } = {}) {
    const url = new URL(path, this.origin);
    const requestHeaders = { "cf-connecting-ip": this.ip, ...headers };
    const cookieHeader = this.cookieHeader();
    if (cookieHeader && !("cookie" in requestHeaders)) requestHeaders.cookie = cookieHeader;
    const upper = method.toUpperCase();
    let payload;
    if (body !== undefined) {
      requestHeaders["content-type"] = requestHeaders["content-type"] ?? "application/json";
      payload = typeof body === "string" ? body : JSON.stringify(body);
    }
    if (!["GET", "HEAD"].includes(upper)) {
      requestHeaders.origin = origin ?? this.origin;
      if (csrf && !("x-csrf-token" in requestHeaders) && this.cookies.has("__Host-csrf")) requestHeaders["x-csrf-token"] = this.cookies.get("__Host-csrf");
    }
    const request = new Request(url.toString(), { method: upper, headers: requestHeaders, body: payload });
    const response = await handleApi(request, this.env, url);
    this.storeCookies(response);
    return response;
  }

  async api(method, path, options) {
    const response = await this.request(method, path, options);
    let data = null;
    try { data = await response.json(); } catch { data = null; }
    return { status: response.status, data, response };
  }

  async page(path) {
    const url = new URL(path, this.origin);
    const request = new Request(url.toString(), { method: "GET", headers: { cookie: this.cookieHeader() } });
    const response = handlePage(request, this.env, url);
    if (response) this.storeCookies(response);
    return response;
  }

  async signup(email, password = "correct-horse-battery-staple", organizationName = "Test Workspace") {
    const response = await this.request("POST", "/api/auth/signup", { body: { email, password, organizationName } });
    const data = await response.json();
    return { status: response.status, data };
  }

  async login(email, password = "correct-horse-battery-staple") {
    const response = await this.request("POST", "/api/auth/login", { body: { email, password } });
    const data = await response.json();
    return { status: response.status, data };
  }

  async primeCsrf() {
    // Any page that sets a CSRF cookie; login page is public.
    const response = await this.page("/login");
    if (!response) throw new Error("login page missing");
  }
}

export function uniqueEmail(prefix = "user") {
  return `${prefix}-${crypto.randomUUID()}@test-mail.invalid`;
}

export const PASSWORD = "correct-horse-battery-staple";
