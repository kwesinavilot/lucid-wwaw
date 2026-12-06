// Tests of the layer 2 proxy: its limits, its refusals, that it never takes or logs a
// visitor's key or request, and that the runtime treats it as publisher funded only when the
// off-by-default flag is turned on.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { handle, MemoryStore, MODEL, PATHS, USED_UP } from "../worker.js";
import { LlmClient } from "../../lucid-site/runtime/llm.js";
import { selectTopRouter } from "../../lucid-site/runtime/engine.js";

const SITE = "https://lucid.example";
const PATH = PATHS[0];
const SITE_KEY = "sk-SITEKEY-1111";
const VISITOR_KEY = "sk-VISITOR-2222";

/**
 * Build a request to the proxy.
 *
 * :param options: {path, method, origin, headers, body}.
 * :return: The Request.
 */
function request(options = {}) {
  const headers = { "Content-Type": "application/json", Origin: options.origin ?? SITE, "CF-Connecting-IP": options.ip || "203.0.113.5", ...(options.headers || {}) };
  if (options.origin === null) {
    delete headers.Origin;
  }
  return new Request(`https://proxy.example${options.path || PATH}`, {
    method: options.method || "POST",
    headers,
    body: options.method === "OPTIONS" || options.method === "GET" ? undefined : (options.body ?? JSON.stringify({ model: MODEL, messages: [{ role: "user", content: "hi" }], stream: true })),
  });
}

/**
 * A fake upstream provider that records what it receives.
 *
 * :return: {fetch, calls}.
 */
function upstream() {
  const calls = [];
  return {
    calls,
    fetch: async (url, init) => {
      calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
      return new Response("data: {\"choices\":[{\"delta\":{\"content\":\"ok\"}}]}\n\ndata: [DONE]\n\n", { status: 200, headers: { "Content-Type": "text/event-stream" } });
    },
  };
}

/**
 * A fresh environment for each test.
 *
 * :param extra: Settings to add.
 * :return: The environment.
 */
function environment(extra = {}) {
  return { PROVIDER_KEY: SITE_KEY, ALLOWED_ORIGINS: `${SITE},https://brightloan.example`, LIMITS: new MemoryStore(), ...extra };
}

/**
 * Proxy checks.
 */
class ProxyTest {
  /**
   * A good request is forwarded with the site's key and a fixed max_tokens, and streamed back.
   */
  static async testForwardsWithSiteKey() {
    const up = upstream();
    const response = await handle(request(), environment(), { fetch: up.fetch });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), SITE);
    assert.match(await response.text(), /\[DONE\]/);
    assert.equal(up.calls.length, 1);
    assert.equal(up.calls[0].headers.Authorization, `Bearer ${SITE_KEY}`);
    assert.equal(up.calls[0].body.model, MODEL);
    assert.equal(up.calls[0].body.max_tokens, 2000);
  }

  /**
   * A bigger max_tokens from the page is cut down, and fields the proxy does not know are dropped.
   */
  static async testMaxTokensAndFieldsAreFixed() {
    const up = upstream();
    const body = JSON.stringify({ model: MODEL, messages: [{ role: "user", content: "hi" }], max_tokens: 99999, temperature: 2, user: "someone", tools: [{ type: "function", function: { name: "t" } }] });
    await handle(request({ body }), environment(), { fetch: up.fetch });
    assert.equal(up.calls[0].body.max_tokens, 2000);
    assert.deepEqual(Object.keys(up.calls[0].body).sort(), ["max_tokens", "messages", "model", "stream", "tool_choice", "tools"]);
  }

  /**
   * Only alibaba/qwen3.8-flash is accepted.
   */
  static async testOnlyOneModel() {
    const up = upstream();
    for (const model of ["gpt-4o", "alibaba/qwen3.8-flash-big", "", undefined]) {
      const response = await handle(request({ body: JSON.stringify({ model, messages: [] }) }), environment(), { fetch: up.fetch });
      assert.equal(response.status, 400, String(model));
    }
    assert.equal(up.calls.length, 0);
  }

  /**
   * Only the two network paths exist, and only POST works on them.
   */
  static async testOnlyTwoPaths() {
    const up = upstream();
    assert.equal(PATHS.length, 2);
    for (const path of ["/v1/chat/completions", "/lucid_agreement_review/v1/models", "/", "/lucid_agreement_review/v1/chat/completions/extra"]) {
      assert.equal((await handle(request({ path }), environment(), { fetch: up.fetch })).status, 404, path);
    }
    assert.equal((await handle(request({ path: PATHS[1] }), environment(), { fetch: up.fetch })).status, 200);
    assert.equal((await handle(request({ method: "GET" }), environment(), { fetch: up.fetch })).status, 405);
    assert.equal(up.calls.length, 1);
  }

  /**
   * A visitor's key is never taken: a request with an Authorization header is refused whole.
   */
  static async testNeverReceivesVisitorKeys() {
    const up = upstream();
    for (const headers of [{ Authorization: `Bearer ${VISITOR_KEY}` }, { "x-api-key": VISITOR_KEY }]) {
      const response = await handle(request({ headers }), environment(), { fetch: up.fetch });
      assert.equal(response.status, 400);
      assert.ok(!(await response.text()).includes(VISITOR_KEY), "the reply does not echo the key");
    }
    assert.equal(up.calls.length, 0, "nothing was forwarded");
  }

  /**
   * Origins that are not listed get no CORS header and no service. The preflight answers for listed ones.
   */
  static async testOrigins() {
    const up = upstream();
    const refused = await handle(request({ origin: "https://evil.example" }), environment(), { fetch: up.fetch });
    assert.equal(refused.status, 403);
    assert.equal(refused.headers.get("Access-Control-Allow-Origin"), null);
    assert.equal((await handle(request({ origin: null }), environment(), { fetch: up.fetch })).status, 403);
    const preflight = await handle(request({ method: "OPTIONS" }), environment(), { fetch: up.fetch });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), SITE);
    assert.match(preflight.headers.get("Access-Control-Allow-Headers"), /Content-Type/);
    assert.equal((await handle(request({ method: "OPTIONS", origin: "https://evil.example" }), environment(), { fetch: up.fetch })).status, 403);
    assert.equal(up.calls.length, 0);
  }

  /**
   * One IP address is limited, another is not, and the reply is plain text the page shows as written.
   */
  static async testPerIpRateLimit() {
    const up = upstream();
    const env = environment({ RATE_LIMIT: "3" });
    for (let i = 0; i < 3; i += 1) {
      assert.equal((await handle(request(), env, { fetch: up.fetch })).status, 200);
    }
    const limited = await handle(request(), env, { fetch: up.fetch });
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get("Content-Type"), "text/plain; charset=utf-8");
    assert.equal(limited.headers.get("Access-Control-Allow-Origin"), SITE);
    assert.equal(await limited.text(), USED_UP);
    assert.equal((await handle(request({ ip: "198.51.100.9" }), env, { fetch: up.fetch })).status, 200, "another visitor is not limited");
  }

  /**
   * The whole site stops at the daily caps, whoever asks, and the next day starts again.
   */
  static async testHardSpendCap() {
    const up = upstream();
    const env = environment({ DAILY_CALL_CAP: "2", RATE_LIMIT: "100" });
    const day = new Date("2030-01-01T10:00:00Z");
    assert.equal((await handle(request({ ip: "1.1.1.1" }), env, { fetch: up.fetch, now: () => day })).status, 200);
    assert.equal((await handle(request({ ip: "2.2.2.2" }), env, { fetch: up.fetch, now: () => day })).status, 200);
    const stopped = await handle(request({ ip: "3.3.3.3" }), env, { fetch: up.fetch, now: () => day });
    assert.equal(stopped.status, 429);
    assert.equal(up.calls.length, 2, "the third call never reached the provider");
    assert.equal((await handle(request({ ip: "3.3.3.3" }), env, { fetch: up.fetch, now: () => new Date("2030-01-02T00:00:01Z") })).status, 200);
    const tokens = environment({ DAILY_TOKEN_CAP: "2500" });
    assert.equal((await handle(request(), tokens, { fetch: up.fetch })).status, 200);
    assert.equal((await handle(request(), tokens, { fetch: up.fetch })).status, 429, "the token estimate counts toward the cap");
  }

  /**
   * Oversized requests, bad JSON and a missing secret are refused before anything is forwarded.
   */
  static async testRefusals() {
    const up = upstream();
    assert.equal((await handle(request({ body: "x".repeat(500) }), environment({ MAX_BODY_BYTES: "100" }), { fetch: up.fetch })).status, 413);
    assert.equal((await handle(request({ body: "{nope" }), environment(), { fetch: up.fetch })).status, 400);
    assert.equal((await handle(request(), environment({ PROVIDER_KEY: "" }), { fetch: up.fetch })).status, 503);
    assert.equal(up.calls.length, 0);
  }

  /**
   * Provider failures give a short plain message that holds nothing from the provider.
   */
  static async testProviderErrorsAreGeneric() {
    const failing = async () => new Response(`secret detail ${SITE_KEY}`, { status: 500 });
    const response = await handle(request(), environment(), { fetch: failing });
    assert.equal(response.status, 502);
    const body = await response.text();
    assert.ok(!body.includes(SITE_KEY) && !body.includes("secret detail"));
    const down = await handle(request(), environment(), { fetch: async () => { throw new Error("down"); } });
    assert.equal(down.status, 502);
  }

  /**
   * The source has no logging, and a request run through it writes nothing to the console or
   * into the counters except hashed keys and numbers.
   */
  static async testLogsNothing() {
    const source = await readFile(new URL("../worker.js", import.meta.url), "utf8");
    assert.ok(!/\bconsole\s*\./.test(source), "worker.js calls console");
    assert.ok(!/waitUntil|analytics|writeDataPoint|\.log\(/.test(source));
    const lines = [];
    const saved = console.log;
    const savedError = console.error;
    console.log = (...args) => lines.push(args.join(" "));
    console.error = console.log;
    const env = environment();
    const up = upstream();
    try {
      await handle(request({ body: JSON.stringify({ model: MODEL, messages: [{ role: "user", content: "SECRET PROMPT TEXT" }] }), ip: "203.0.113.77" }), env, { fetch: up.fetch });
    } finally {
      console.log = saved;
      console.error = savedError;
    }
    assert.deepEqual(lines, []);
    const stored = JSON.stringify([...env.LIMITS.values.entries()]);
    assert.ok(!stored.includes("SECRET PROMPT TEXT"));
    assert.ok(!stored.includes("203.0.113.77"), "the counters hold a hash, not the address");
  }

  /**
   * Layer 2 is off in both manifests, and while it is off the proxy is not their router.
   */
  static async testFlagIsOffByDefault() {
    for (const site of ["lucid-site", "brightloan-site"]) {
      const manifest = JSON.parse(await readFile(new URL(`../../${site}/agent-manifest.json`, import.meta.url), "utf8"));
      assert.equal(manifest.llm_router.publisher_funded, false, `${site} must ship with layer 2 off`);
      assert.notEqual(manifest.llm_router.base_url, "", site);
      assert.ok(!/proxy|workers\.dev/.test(manifest.llm_router.base_url), `${site} points at a proxy`);
      const top = selectTopRouter(manifest, "", "", "");
      assert.equal(top.publisherFunded, false);
    }
  }

  /**
   * With the flag on, the runtime calls the proxy with no key and no Authorization header. A
   * visitor with their own key is sent to the byok router and the proxy never sees the key.
   */
  static async testRuntimeWiring() {
    const manifest = { llm_router: { base_url: "https://proxy.example/lucid_agreement_review/v1", byok_router: "https://api.otari.ai/api/v1", publisher_funded: true, mock: false } };
    const keyless = selectTopRouter(manifest, "", "", "");
    assert.equal(keyless.publisherFunded, true);
    assert.equal(keyless.baseUrl, manifest.llm_router.base_url);
    const withKey = selectTopRouter(manifest, "", VISITOR_KEY, "");
    assert.equal(withKey.publisherFunded, false);
    assert.equal(withKey.baseUrl, manifest.llm_router.byok_router);
    const up = upstream();
    const env = environment();
    const realFetch = globalThis.fetch;
    const seen = [];
    globalThis.fetch = async (url, init) => {
      seen.push({ url: String(url), headers: init.headers });
      const proxied = new Request(String(url), { method: init.method, headers: { ...init.headers, Origin: SITE, "CF-Connecting-IP": "203.0.113.5" }, body: init.body });
      return handle(proxied, env, { fetch: up.fetch });
    };
    try {
      const client = new LlmClient({ baseUrl: keyless.baseUrl, apiKey: VISITOR_KEY, mock: false, publisherFunded: true });
      await client.chat({ model: MODEL, messages: [{ role: "user", content: "hi" }], tools: [] });
    } finally {
      globalThis.fetch = realFetch;
    }
    assert.equal(seen.length, 1);
    assert.equal(seen[0].headers.Authorization, undefined, "the runtime sent no Authorization header to the proxy");
    assert.ok(!JSON.stringify(seen).includes(VISITOR_KEY));
    assert.equal(up.calls[0].headers.Authorization, `Bearer ${SITE_KEY}`);
  }
}

test("a good request is forwarded with the site's key", ProxyTest.testForwardsWithSiteKey);
test("max_tokens is capped and unknown fields are dropped", ProxyTest.testMaxTokensAndFieldsAreFixed);
test("only alibaba/qwen3.8-flash is accepted", ProxyTest.testOnlyOneModel);
test("only the two network paths exist", ProxyTest.testOnlyTwoPaths);
test("a request carrying a visitor key is refused", ProxyTest.testNeverReceivesVisitorKeys);
test("origins are checked and the preflight answers", ProxyTest.testOrigins);
test("each IP address is rate limited", ProxyTest.testPerIpRateLimit);
test("the daily call and token caps stop the whole site", ProxyTest.testHardSpendCap);
test("oversized, malformed and unconfigured requests are refused", ProxyTest.testRefusals);
test("provider errors are generic", ProxyTest.testProviderErrorsAreGeneric);
test("the proxy logs and stores nothing from bodies", ProxyTest.testLogsNothing);
test("layer 2 ships off in both manifests", ProxyTest.testFlagIsOffByDefault);
test("with the flag on the runtime sends no key to the proxy", ProxyTest.testRuntimeWiring);
