// Offline, CORS, fail-closed and decline tests, on the real runtime. The Engine's resolveRemote
// (the code that fetches and runs the partner network) runs against a fake web that serves the
// sites' real files, so a broken manifest or a blocked origin behaves as in a browser. The page
// logic around it (sample, sign-up form) is the real page code.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Engine } from "../brightloan-site/runtime/engine.js";
import { LlmClient } from "../lucid-site/runtime/llm.js";
import { runAgent as runBrightloanAgent } from "../brightloan-site/runtime/runner.js";
import { Helpers as BrightloanHelpers } from "../brightloan-site/tests/helpers.mjs";
import { Review } from "../brightloan-site/review.js";
import { Signup } from "../brightloan-site/signup.js";
import { LUCID_NETWORK_URL } from "../brightloan-site/partner.js";
import { TERMS_TEXT } from "../brightloan-site/terms.js";
import { AgreementStore } from "../lucid-site/agreement-store.js";
import { Findings } from "../lucid-site/findings.js";
import { SAMPLE_TEXT } from "../lucid-site/sample-agreement.js";
import { FakeProvider } from "./support/fake-provider.mjs";
import { FakeWeb, BRIGHTLOAN, LUCID } from "./support/fake-web.mjs";
import { FixtureRunner } from "./support/fixture-runner.mjs";

const FORM = { name: "Ada Quillfeather", email: "ada.quillfeather@example.test", amount: "7345", accepted: true };

/**
 * Build a Brightloan engine that has its own site loaded, without a browser.
 *
 * :param manifestPatch: Changes to the manifest, for the allowed_peers test.
 * :return: The engine.
 */
async function brightloanEngine(manifestPatch = {}) {
  const manifest = { ...JSON.parse(await readFile(new URL("../brightloan-site/agent-manifest.json", import.meta.url), "utf8")), ...manifestPatch };
  const engine = new Engine({ originUrl: BRIGHTLOAN, byokKey: "sk-test" });
  engine.top = { manifest, base: BRIGHTLOAN };
  engine.userRouter = { baseUrl: "http://127.0.0.1:1", mock: false, publisherFunded: false };
  return engine;
}

/**
 * Run a function with a fake web installed, and restore fetch afterwards.
 *
 * :param web: The FakeWeb.
 * :param work: An async function.
 */
async function withWeb(web, work) {
  web.install();
  try {
    await work();
  } finally {
    web.uninstall();
  }
}

/**
 * Make the action bridge unable to open, as a site that forbids framing does: the page has a
 * window and a document, but creating the frame or the popup prompt fails.
 *
 * :return: A function that removes the stand-ins.
 */
function blockFraming() {
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  globalThis.document = { createElement() { throw new Error("Action bridge unavailable. Framing is blocked."); }, body: { append() {} } };
  return () => {
    delete globalThis.window;
    delete globalThis.document;
  };
}

/**
 * Failure mode checks.
 */
class FailureTest {
  /**
   * With the model provider unreachable, Lucid says so in plain words, and the sample and the
   * loaded agreement are still there to use.
   */
  static async testLucidOfflineKeepsPageWorking() {
    const provider = new FakeProvider([]);
    await provider.start();
    const url = provider.baseUrl;
    await provider.stop();
    const fixture = await FixtureRunner.load("clean-short");
    let error = null;
    try {
      await FixtureRunner.run(fixture, new LlmClient({ baseUrl: url, apiKey: "sk-test", mock: false }));
    } catch (caught) {
      error = caught;
    }
    assert.ok(error, "the run should fail with no provider");
    const shown = Findings.explainError(error);
    assert.equal(shown.kind, "offline", shown.title);
    assert.match(shown.title, /Could not reach the model provider/);
    assert.match(shown.detail, /nothing was kept elsewhere/);
    assert.equal(AgreementStore.has(), true, "the loaded agreement is still there");
    const summary = AgreementStore.set(SAMPLE_TEXT, "Sample");
    assert.equal(summary.loaded, true, "the sample still loads");
  }

  /**
   * A slow network still gives an answer. A call cut off partway gives a clear error and leaves the agreement alone.
   */
  static async testThrottledNetwork() {
    const fixture = await FixtureRunner.load("clean-short");
    const slow = new FakeProvider(FixtureRunner.script(fixture), { delayMs: 40 });
    await slow.start();
    try {
      const outcome = await FixtureRunner.run(fixture, new LlmClient({ baseUrl: slow.baseUrl, apiKey: "sk-test", mock: false }));
      assert.deepEqual(FixtureRunner.check(fixture, outcome), []);
    } finally {
      await slow.stop();
    }
    const stalled = new FakeProvider(FixtureRunner.script(fixture), { delayMs: 2000 });
    await stalled.start();
    try {
      const llm = new LlmClient({ baseUrl: stalled.baseUrl, apiKey: "sk-test", mock: false });
      const controller = new AbortController();
      setTimeout(() => controller.abort(new Error("Network timed out")), 60);
      await assert.rejects(llm.chat({ model: "alibaba/qwen3.8-flash", messages: [{ role: "user", content: "hi" }], tools: [], signal: controller.signal }), (error) => {
        assert.ok(Findings.explainError(error).title.length > 0);
        return true;
      });
      assert.equal(AgreementStore.has(), true);
    } finally {
      await stalled.stop();
    }
  }

  /**
   * Lucid's origin blocks the call (no CORS headers, or offline): Brightloan says the review was
   * not run, contacts nothing else, and the sign-up form still works.
   */
  static async testCorsBlockedPartner() {
    const web = new FakeWeb({ blocked: [LUCID] });
    await withWeb(web, async () => {
      const engine = await brightloanEngine();
      let error = null;
      try {
        await engine.resolveRemote(LUCID_NETWORK_URL, [], null);
      } catch (caught) {
        error = caught;
      }
      assert.match(String(error?.message), /Failed to fetch/);
      const shown = Review.explainError(error);
      assert.equal(shown.status, "unavailable");
      assert.match(shown.message, /was not run/);
      assert.match(shown.message, /sign-up form/);
      assert.deepEqual([...web.origins()], [LUCID], "only the blocked origin was tried");
    });
    const sent = [];
    const outcome = await Signup.submit(FORM, { confirm: async () => true, send: async (values) => { sent.push(values); return { reference: "BL-1" }; } });
    assert.equal(outcome.status, "submitted", "the sign-up form still works");
    assert.equal(sent.length, 1);
    assert.ok(TERMS_TEXT.length > 1000, "the terms are still readable");
  }

  /**
   * Every way the partner can be broken stops the call with an error. The only origin ever
   * contacted is the one asked for, and nothing else runs in its place.
   */
  static async testFailClosed() {
    const cases = [
      { name: "manifest is not JSON", broken: { [`${LUCID}/agent-manifest.json`]: "<html>oops" }, error: /JSON|Unexpected|token/i },
      { name: "manifest is missing", broken: { [`${LUCID}/agent-manifest.json`]: 404 }, error: /manifest fetch 404/ },
      { name: "network file is missing", broken: { [`${LUCID}/./lucid_agreement_review.network.json`]: 404 }, error: /fetch 404/ },
      { name: "network file is broken", broken: { [`${LUCID}/./lucid_agreement_review.network.json`]: "{ not a network" }, error: /./ },
      { name: "manifest lists another network", broken: { [`${LUCID}/agent-manifest.json`]: JSON.stringify({ networks: [{ name: "something_else", hocon: "./x.json" }] }) }, error: /refusing to run a different network/ },
      { name: "the action bridge cannot connect", broken: {}, bridge: true, error: /Action bridge unavailable/ },
    ];
    for (const item of cases) {
      const web = new FakeWeb({ broken: item.broken });
      const restore = item.bridge ? blockFraming() : () => {};
      try {
        await withWeb(web, async () => {
        const engine = await brightloanEngine();
        await assert.rejects(engine.resolveRemote(LUCID_NETWORK_URL, [], null), item.error, item.name);
        assert.ok([...web.origins()].every((origin) => origin === LUCID), `${item.name}: contacted ${[...web.origins()].join(", ")}`);
        assert.equal(engine.registry.get(LUCID, "lucid_agreement_review"), undefined, `${item.name}: a session was cached`);
        });
      } finally {
        restore();
      }
    }
  }

  /**
   * An origin that is not in allowed_peers is refused before any request goes out.
   */
  static async testPolicyRefusesUnlistedPeer() {
    const web = new FakeWeb();
    await withWeb(web, async () => {
      const engine = await brightloanEngine({ allowed_peers: ["https://other.example"] });
      await assert.rejects(engine.resolveRemote(LUCID_NETWORK_URL, [], null), /not in .*allowed_peers; refusing to contact it/);
      assert.equal(web.requests.length, 0, "nothing was fetched");
    });
  }

  /**
   * A failed partner during a scripted run is reported to the model as an error. Nothing else
   * is fetched in its place and the page treats the answer as a review that was not run.
   */
  static async testRunStopsWhenPartnerFails() {
    const web = new FakeWeb({ blocked: [LUCID] });
    const provider = new FakeProvider([
      { tool: "website_get_terms_text", arguments: {} },
      { tool: "lucid_agreement_review", arguments: { request: "Review these Brightloan terms.\n\nAGREEMENT TEXT:\nx" } },
      { text: "The Lucid review could not be reached, so it was not run." },
    ]);
    await provider.start();
    const providerOrigin = new URL(provider.baseUrl).origin;
    web.passthrough.add(providerOrigin);
    try {
      await withWeb(web, async () => {
        const engine = await brightloanEngine();
        const loaded = await BrightloanHelpers.load();
        const ctx = BrightloanHelpers.context(loaded, await BrightloanHelpers.registry(), new LlmClient({ baseUrl: provider.baseUrl, apiKey: "sk-test", trace: engine.trace, mock: false }));
        ctx.requestConsent = async () => "allow";
        ctx.resolveRemote = engine.resolveRemote.bind(engine);
        let result = null;
        let error = null;
        try {
          result = await runBrightloanAgent(ctx, ctx.frontMan, "Review these terms.", null, []);
        } catch (caught) {
          error = caught;
        }
        const peers = [...new Set(web.requests.map((r) => r.origin).filter((o) => o !== providerOrigin))];
        assert.deepEqual(peers, [LUCID], "only Lucid was tried");
        if (error) {
          assert.equal(Review.explainError(error).status, "unavailable");
        } else {
          assert.match(provider.requests[2].body, /Failed to fetch/, "the model was told the call failed");
          assert.notEqual(Review.interpret(result.text, false, TERMS_TEXT).status, "reviewed");
        }
      });
    } finally {
      await provider.stop();
    }
  }

  /**
   * When the visitor declines Lucid's consent card, nothing at all goes to Lucid's origin.
   */
  static async testDeclineSendsNothing() {
    const web = new FakeWeb();
    const provider = new FakeProvider([
      { tool: "website_get_terms_text", arguments: {} },
      { tool: "lucid_agreement_review", arguments: { request: `Review these Brightloan terms.\n\nAGREEMENT TEXT:\n${TERMS_TEXT}` } },
      { text: "The review was not run and nothing was sent. You can still sign up." },
    ]);
    await provider.start();
    web.passthrough.add(new URL(provider.baseUrl).origin);
    try {
      await withWeb(web, async () => {
        const engine = await brightloanEngine();
        const loaded = await BrightloanHelpers.load();
        const ctx = BrightloanHelpers.context(loaded, await BrightloanHelpers.registry(), new LlmClient({ baseUrl: provider.baseUrl, apiKey: "sk-test", trace: engine.trace, mock: false }));
        ctx.requestConsent = async () => "decline";
        ctx.resolveRemote = engine.resolveRemote.bind(engine);
        const result = await runBrightloanAgent(ctx, ctx.frontMan, "Review these terms.", null, []);
        assert.match(String(result.text), /nothing was sent/);
        assert.ok(!web.origins().has(LUCID), "Lucid's origin was contacted");
        const providerOrigin = new URL(provider.baseUrl).origin;
        assert.ok(!web.requests.some((r) => r.origin !== providerOrigin && r.body.length > 0), "something with a body went to another origin");
        const toolMessage = provider.requests[2].body;
        assert.match(toolMessage, /The user declined to contact 127\.0\.0\.1:8080/);
        assert.equal(Review.interpret(result.text, true, TERMS_TEXT).status, "declined");
      });
    } finally {
      await provider.stop();
    }
    const outcome = await Signup.submit(FORM, { confirm: async () => true, send: async () => ({ reference: "BL-2" }) });
    assert.equal(outcome.status, "submitted", "the sign-up form works after a decline");
  }
}

test("Lucid offline: clear error, sample and agreement still work", FailureTest.testLucidOfflineKeepsPageWorking);
test("throttled network: slow answers work, a cut-off call errors clearly", FailureTest.testThrottledNetwork);
test("CORS blocked partner: review not run, nothing else contacted, form works", FailureTest.testCorsBlockedPartner);
test("fail closed: broken manifest, network, wrong network or bridge stops the call", FailureTest.testFailClosed);
test("fail closed: an unlisted peer is refused before any request", FailureTest.testPolicyRefusesUnlistedPeer);
test("fail closed: a run stops when the partner fails", FailureTest.testRunStopsWhenPartnerFails);
test("decline: nothing is sent to Lucid", FailureTest.testDeclineSendsNothing);
