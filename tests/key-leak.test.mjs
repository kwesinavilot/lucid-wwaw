// Key leak test. Both sites run a whole review with a marker key against a local fake
// OpenAI-compatible provider. Every outgoing fetch, the trace, the prompts and the console are
// recorded. The marker may appear in the Authorization header of requests to the provider and
// nowhere else: not in any URL, not in a request to the other site's origin, not in a trace
// event, not in a prompt and not in console output.
//
// This runs on the real runtime code (LlmClient, runAgent, the actions) in Node with a request
// recorder around fetch, not in a browser. No headless browser could be installed in the build
// sandbox (see docs/deployment.md for the manual browser check).
import assert from "node:assert/strict";
import test from "node:test";
import { LlmClient as LucidLlm } from "../lucid-site/runtime/llm.js";
import { LlmClient as BrightloanLlm } from "../brightloan-site/runtime/llm.js";
import { runAgent as runBrightloanAgent } from "../brightloan-site/runtime/runner.js";
import { TraceBus } from "../brightloan-site/runtime/trace.js";
import { Helpers as BrightloanHelpers } from "../brightloan-site/tests/helpers.mjs";
import { LUCID_ORIGIN } from "../brightloan-site/partner.js";
import { TraceBus as LucidTrace } from "../lucid-site/runtime/trace.js";
import { FakeProvider } from "./support/fake-provider.mjs";
import { FixtureRunner } from "./support/fixture-runner.mjs";

export const MARKER = "sk-LEAKTEST-0000";
const BRIGHTLOAN_ORIGIN = "http://localhost:8081";

/**
 * Record every fetch, console line and trace event while a function runs.
 *
 * :param work: An async function.
 * :return: {fetches, consoleLines}.
 */
async function record(work) {
  const fetches = [];
  const consoleLines = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input?.url || input);
    fetches.push({ url, headers: JSON.stringify(init.headers || {}), authorization: (init.headers || {}).Authorization || "", body: String(init.body || "") });
    return realFetch(input, init);
  };
  const methods = ["log", "info", "warn", "error", "debug"];
  const saved = methods.map((m) => console[m]);
  methods.forEach((m) => {
    console[m] = (...args) => consoleLines.push(args.map(String).join(" "));
  });
  try {
    await work();
  } finally {
    globalThis.fetch = realFetch;
    methods.forEach((m, i) => {
      console[m] = saved[i];
    });
  }
  return { fetches, consoleLines };
}

/**
 * Assert the marker stayed where it may be.
 *
 * :param label: A name for messages.
 * :param seen: {fetches, consoleLines, trace, providerOrigin, otherOrigins}.
 */
function assertMarkerContained(label, seen) {
  assert.ok(seen.fetches.length > 0, `${label}: nothing was fetched`);
  for (const fetched of seen.fetches) {
    assert.ok(!fetched.url.includes(MARKER), `${label}: the marker is in a URL: ${fetched.url}`);
    assert.ok(!fetched.body.includes(MARKER), `${label}: the marker is in a request body (a prompt) sent to ${fetched.url}`);
    const origin = new URL(fetched.url).origin;
    if (origin !== seen.providerOrigin) {
      assert.ok(!fetched.headers.includes(MARKER), `${label}: the marker went to ${origin}`);
    }
    for (const other of seen.otherOrigins) {
      assert.notEqual(origin, other, `${label}: a request went to ${other}`);
    }
  }
  const withKey = seen.fetches.filter((f) => f.authorization === `Bearer ${MARKER}`);
  assert.ok(withKey.length > 0, `${label}: positive control failed, the provider never got the key`);
  assert.equal(withKey.length, seen.fetches.length, `${label}: every fetch should have been to the provider`);
  assert.ok(!JSON.stringify(seen.trace.events).includes(MARKER), `${label}: the marker is in the trace`);
  assert.ok(!seen.consoleLines.join("\n").includes(MARKER), `${label}: the marker is in console output`);
}

/**
 * Key leak runs.
 */
class KeyLeakTest {
  /**
   * Lucid reviews Brightloan's terms with the marker key. The provider sees the key only as a
   * header, and the Brightloan origin is never contacted.
   */
  static async testLucidReview() {
    const fixture = await FixtureRunner.load("brightloan-terms");
    const provider = new FakeProvider(FixtureRunner.script(fixture));
    await provider.start();
    const trace = new LucidTrace();
    try {
      let outcome = null;
      const seen = await record(async () => {
        const llm = new LucidLlm({ baseUrl: provider.baseUrl, apiKey: MARKER, trace, mock: false });
        outcome = await FixtureRunner.run(fixture, llm, { contextPatch: { trace, apiKey: MARKER } });
      });
      assert.deepEqual(FixtureRunner.check(fixture, outcome), [], "the review itself should work");
      assert.ok(!outcome.answer.includes(MARKER));
      for (const request of provider.requests) {
        assert.equal(request.headers.authorization, `Bearer ${MARKER}`);
        assert.ok(!request.url.includes(MARKER));
        assert.ok(!request.body.includes(MARKER), "the marker is in a prompt");
      }
      assertMarkerContained("lucid", { ...seen, trace, providerOrigin: provider.baseUrl, otherOrigins: [BRIGHTLOAN_ORIGIN] });
    } finally {
      await provider.stop();
    }
  }

  /**
   * Brightloan asks Lucid to review its terms, with the marker key. The request that goes to
   * Lucid holds no key, the provider holds it as a header only, and nothing else is fetched.
   */
  static async testBrightloanCallsLucid() {
    const first = "Review these Brightloan terms for risky clauses.";
    const { TERMS_TEXT } = await import("../brightloan-site/terms.js");
    const request = `${first}\n\nAGREEMENT TEXT:\n${TERMS_TEXT}`;
    const provider = new FakeProvider([
      { tool: "website_get_terms_text", arguments: {} },
      { tool: "lucid_agreement_review", arguments: { request } },
      { text: "Lucid found clauses.\n```json\n{\"findings\":[],\"not_found\":[],\"disclaimer\":\"x\"}\n```" },
    ]);
    await provider.start();
    const trace = new TraceBus();
    const toLucid = [];
    try {
      const seen = await record(async () => {
        const loaded = await BrightloanHelpers.load();
        const registry = await BrightloanHelpers.registry();
        const llm = new BrightloanLlm({ baseUrl: provider.baseUrl, apiKey: MARKER, trace, mock: false });
        const ctx = { ...BrightloanHelpers.context(loaded, registry, llm), trace, apiKey: MARKER };
        ctx.requestConsent = async () => "allow";
        ctx.resolveRemote = async (url) => ({ invoke: async (body) => { toLucid.push({ url, body: JSON.stringify(body) }); return { cruse: 1, text: "Reply" }; } });
        await runBrightloanAgent(ctx, ctx.frontMan, "Review these terms.", null, []);
      });
      assert.equal(toLucid.length, 1, "Lucid should be called once");
      assert.ok(toLucid[0].url.startsWith(LUCID_ORIGIN), "the call goes to the Lucid origin");
      assert.ok(!toLucid[0].body.includes(MARKER), "the marker is in the request to Lucid");
      assert.ok(!toLucid[0].url.includes(MARKER));
      assertMarkerContained("brightloan", { ...seen, trace, providerOrigin: provider.baseUrl, otherOrigins: [LUCID_ORIGIN] });
    } finally {
      await provider.stop();
    }
  }

  /**
   * The check has teeth: a recorder run in which a request puts the marker in a URL or in
   * another origin's header fails the assertion.
   */
  static testAssertionCatchesALeak() {
    const base = { consoleLines: [], trace: { events: [] }, providerOrigin: "http://127.0.0.1:1", otherOrigins: [] };
    const good = { url: "http://127.0.0.1:1/chat/completions", headers: "{}", authorization: `Bearer ${MARKER}`, body: "{}" };
    assert.doesNotThrow(() => assertMarkerContained("ok", { ...base, fetches: [good] }));
    assert.throws(() => assertMarkerContained("url", { ...base, fetches: [{ ...good, url: `${good.url}?k=${MARKER}` }] }), /in a URL/);
    assert.throws(() => assertMarkerContained("body", { ...base, fetches: [{ ...good, body: MARKER }] }), /request body/);
    assert.throws(() => assertMarkerContained("other", { ...base, fetches: [good, { ...good, url: "http://localhost:8081/x", headers: MARKER, authorization: "" }] }), /marker went to/);
    assert.throws(() => assertMarkerContained("trace", { ...base, fetches: [good], trace: { events: [{ k: MARKER }] } }), /in the trace/);
    assert.throws(() => assertMarkerContained("console", { ...base, fetches: [good], consoleLines: [MARKER] }), /console/);
  }
}

test("Lucid: the marker key reaches only the provider", KeyLeakTest.testLucidReview);
test("Brightloan: the marker key does not go to Lucid or any URL", KeyLeakTest.testBrightloanCallsLucid);
test("the leak assertion fails when a key leaks", KeyLeakTest.testAssertionCatchesALeak);
