// Layer 2 of Lucid's model access: a publisher-funded proxy, for judging only.
//
// Lucid's normal design is bring your own key (layer 1). This Cloudflare Worker exists so a
// judge can try the sites without a key. It is OFF by default: both manifests set
// llm_router.publisher_funded to false. See proxy/README.md before turning it on.
//
// What it does:
//   * Takes POST requests on exactly two paths, one for each network, and nothing else.
//   * Forwards only the model alibaba/qwen3.8-flash, and fixes max_tokens.
//   * Adds the site's key from the PROVIDER_KEY secret. It never takes a key from a visitor:
//     a request that carries an Authorization header is refused, not forwarded.
//   * Limits each IP address (RATE_LIMIT calls per RATE_WINDOW_SECONDS) and the whole site
//     (DAILY_CALL_CAP calls and DAILY_TOKEN_CAP estimated tokens per UTC day).
//   * Logs nothing. This file has no console calls and stores no request or reply body.
//     Counters are kept under a hash of the IP address, never the address itself.
//
// Deploy with wrangler. Set the PROVIDER_KEY secret with `wrangler secret put PROVIDER_KEY`.

export const MODEL = "alibaba/qwen3.8-flash";
export const PATHS = ["/lucid_agreement_review/v1/chat/completions", "/brightloan_assistant/v1/chat/completions"];
export const USED_UP = "Today's free allowance on this site is used up. To keep going, add your own key in AI model settings.";

const DEFAULTS = {
  UPSTREAM_URL: "https://api.otari.ai/api/v1/chat/completions",
  MAX_TOKENS: 2000,
  MAX_BODY_BYTES: 400000,
  RATE_LIMIT: 20,
  RATE_WINDOW_SECONDS: 3600,
  DAILY_CALL_CAP: 300,
  DAILY_TOKEN_CAP: 1500000,
};

/**
 * A counter store in memory. A Worker isolate may restart, so this is the fallback when no KV
 * namespace is bound. Bind a KV namespace as LIMITS for counters that last.
 */
export class MemoryStore {
  /**
   * Create an empty store.
   */
  constructor() {
    this.values = new Map();
  }

  /**
   * Read a value.
   *
   * :param key: The key.
   * :return: The string or null.
   */
  async get(key) {
    const item = this.values.get(key);
    if (!item || item.expires <= Date.now()) {
      this.values.delete(key);
      return null;
    }
    return item.value;
  }

  /**
   * Write a value.
   *
   * :param key: The key.
   * :param value: The string.
   * :param options: {expirationTtl} in seconds.
   */
  async put(key, value, options = {}) {
    this.values.set(key, { value, expires: Date.now() + (options.expirationTtl || 86400) * 1000 });
  }
}

const fallbackStore = new MemoryStore();

/**
 * The Worker's settings: defaults, overridden by variables from the environment.
 *
 * :param env: The Worker environment.
 * :return: The settings.
 */
function settings(env) {
  const number = (name) => {
    const value = Number(env[name]);
    return Number.isFinite(value) && value > 0 ? value : DEFAULTS[name];
  };
  return {
    upstream: env.UPSTREAM_URL || DEFAULTS.UPSTREAM_URL,
    maxTokens: number("MAX_TOKENS"),
    maxBody: number("MAX_BODY_BYTES"),
    rateLimit: number("RATE_LIMIT"),
    rateWindow: number("RATE_WINDOW_SECONDS"),
    dailyCalls: number("DAILY_CALL_CAP"),
    dailyTokens: number("DAILY_TOKEN_CAP"),
    origins: String(env.ALLOWED_ORIGINS || "").split(",").map((o) => o.trim()).filter(Boolean),
  };
}

/**
 * A plain-text reply, with the CORS header when the caller's origin is allowed, so the page
 * can show the message as written.
 *
 * :param status: The HTTP status.
 * :param message: The text.
 * :param cors: The CORS headers.
 * :return: The response.
 */
function text(status, message, cors) {
  return new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", ...cors } });
}

/**
 * Hash a value, so a counter never holds an IP address.
 *
 * :param value: The text.
 * :return: A hex digest.
 */
async function digest(value) {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

/**
 * Add to a counter and say whether it stays within a limit.
 *
 * :param store: The store.
 * :param key: The counter key.
 * :param amount: How much to add.
 * :param limit: The limit.
 * :param ttl: Seconds the counter lives.
 * :return: True when the new total is within the limit. The counter is not raised otherwise.
 */
async function within(store, key, amount, limit, ttl) {
  const current = Number(await store.get(key)) || 0;
  if (current + amount > limit) {
    return false;
  }
  await store.put(key, String(current + amount), { expirationTtl: ttl });
  return true;
}

/**
 * Handle one request.
 *
 * :param request: The incoming Request.
 * :param env: The Worker environment (PROVIDER_KEY secret, optional variables, optional LIMITS KV).
 * :param deps: {fetch, now} for tests.
 * :return: The Response.
 */
export async function handle(request, env, deps = {}) {
  const config = settings(env);
  const send = deps.fetch || fetch;
  const now = deps.now ? deps.now() : new Date();
  const origin = request.headers.get("Origin") || "";
  const allowed = config.origins.includes(origin);
  const cors = allowed ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {};
  const url = new URL(request.url);

  if (request.method === "OPTIONS") {
    if (!allowed) {
      return text(403, "This origin is not allowed.", {});
    }
    return new Response(null, { status: 204, headers: { ...cors, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "600" } });
  }
  if (!PATHS.includes(url.pathname)) {
    return text(404, "Not found.", cors);
  }
  if (request.method !== "POST") {
    return text(405, "Use POST.", cors);
  }
  if (!allowed) {
    return text(403, "This origin is not allowed.", {});
  }
  if (request.headers.has("Authorization") || request.headers.has("x-api-key")) {
    return text(400, "This router takes no key and was sent one. Nothing was forwarded. Remove the key from the request.", cors);
  }
  if (!env.PROVIDER_KEY) {
    return text(503, "This router is not set up.", cors);
  }
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > config.maxBody) {
    return text(413, "The request is too large.", cors);
  }
  const raw = await request.text();
  if (raw.length > config.maxBody) {
    return text(413, "The request is too large.", cors);
  }
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return text(400, "The request is not valid JSON.", cors);
  }
  if (!body || typeof body !== "object" || String(body.model || "").trim() !== MODEL || !Array.isArray(body.messages)) {
    return text(400, `Only the model ${MODEL} is available here.`, cors);
  }

  const store = env.LIMITS || fallbackStore;
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const day = now.toISOString().slice(0, 10);
  const window = Math.floor(now.getTime() / 1000 / config.rateWindow);
  const maxTokens = Math.min(Number(body.max_tokens) > 0 ? Number(body.max_tokens) : config.maxTokens, config.maxTokens);
  const estimate = Math.ceil(raw.length / 4) + maxTokens;
  if (!(await within(store, `ip:${await digest(ip)}:${window}`, 1, config.rateLimit, config.rateWindow * 2))) {
    return text(429, USED_UP, cors);
  }
  if (!(await within(store, `calls:${day}`, 1, config.dailyCalls, 172800)) || !(await within(store, `tokens:${day}`, estimate, config.dailyTokens, 172800))) {
    return text(429, USED_UP, cors);
  }

  const outgoing = { model: MODEL, messages: body.messages, stream: true, max_tokens: maxTokens };
  if (Array.isArray(body.tools) && body.tools.length) {
    outgoing.tools = body.tools;
    outgoing.tool_choice = "auto";
  }
  let upstream;
  try {
    upstream = await send(config.upstream, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.PROVIDER_KEY}` },
      body: JSON.stringify(outgoing),
    });
  } catch {
    return text(502, "The model service could not be reached. Try again in a moment.", cors);
  }
  if (!upstream.ok) {
    return text(upstream.status === 429 ? 429 : 502, upstream.status === 429 ? USED_UP : "The model service is not available right now.", cors);
  }
  return new Response(upstream.body, { status: 200, headers: { "Content-Type": upstream.headers.get("Content-Type") || "text/event-stream", "Cache-Control": "no-store", ...cors } });
}

export default {
  fetch(request, env) {
    return handle(request, env);
  },
};
