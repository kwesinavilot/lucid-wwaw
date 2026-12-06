// The page's reading of the agent's answer, and the visitor-facing failure messages.
import assert from "node:assert/strict";
import test from "node:test";
import { Findings } from "../findings.js";
import { ModelTest } from "../model-test.js";
import { ConsentCard } from "../consent-card.js";
import { SAMPLE_TEXT } from "../sample-agreement.js";
import { AgreementStore } from "../agreement-store.js";

const TEXT = "1. Fees\nWe will charge a fee of $5 each month without a reminder.\n2. Data\nWe may share your email with our marketing partners for their own offers.\n";

/**
 * Findings, error and consent wording checks.
 */
class FindingsTest {
  /**
   * The JSON block is found with or without a fence, and the plain text is kept.
   */
  static testExtract() {
    const json = '{"findings":[],"not_found":["fees"],"disclaimer":"x"}';
    assert.deepEqual(Findings.extract(`Hello.\n\`\`\`json\n${json}\n\`\`\``).data.not_found, ["fees"]);
    assert.equal(Findings.extract(`Hello.\n\`\`\`json\n${json}\n\`\`\``).plain, "Hello.");
    assert.deepEqual(Findings.extract(`Hello. ${json}`).data.not_found, ["fees"]);
    assert.equal(Findings.extract("No block here.").data, null);
    assert.equal(Findings.extract(undefined).plain, "");
  }

  /**
   * Findings are sorted high to low, categories and severities are validated, and an
   * unmatched quote is removed and counted.
   */
  static testPrepare() {
    const data = {
      findings: [
        { id: "a", category: "data_sharing", severity: "low", title: "t", plain: "p", quote: "We may share your email with our marketing partners", section: "2" },
        { id: "b", category: "fees", severity: "high", title: "t", plain: "p", quote: "We will charge a fee of $5 each month", section: "1" },
        { id: "c", category: "fees", severity: "high", title: "t", plain: "p", quote: "We will charge a fee of $50 each month", section: "1" },
        { id: "d", category: "nonsense", severity: "extreme", title: "t", plain: "p", quote: "without a reminder.", section: "1" },
        "junk",
      ],
      not_found: ["liability", "fees", "made_up"],
    };
    const out = Findings.prepare(data, TEXT);
    assert.deepEqual(out.findings.map((f) => f.id), ["b", "a"]);
    assert.equal(out.findings[0].severity, "high");
    assert.ok(out.findings.every((f) => f.verified === true));
    assert.equal(out.removed, 3, "the unmatched quote, the short quote and the junk item");
    assert.deepEqual(out.notFound, ["liability"], "a category with a finding is not 'not found', and unknown ids are dropped");
    assert.equal(Findings.removedMessage(1), "1 finding removed because its quote could not be matched");
    assert.equal(Findings.removedMessage(2), "2 findings removed because their quotes could not be matched");
    assert.equal(Findings.removedMessage(0), "");
    assert.equal(out.disclaimer, "Plain-language summary, not legal advice");
    for (const f of out.findings) {
      assert.ok(TEXT.slice(f.start, f.end).toLowerCase().includes(f.quote.slice(0, 20).toLowerCase()));
    }
  }

  /**
   * Each failure kind gets a reason, and each suggests the default model.
   */
  static testExplainError() {
    const cases = [
      ["LLM HTTP 401: Unauthorized", "key"],
      ["LLM HTTP 429: rate limit exceeded", "rate_limit"],
      ["Couldn’t connect to the AI router at api.otari.ai.", "offline"],
      ["The model made no tool calls", "no_tools"],
      ["Something odd", "model"],
    ];
    for (const [message, kind] of cases) {
      const why = Findings.explainError(new Error(message));
      assert.equal(why.kind, kind, message);
      assert.ok(why.title.length > 0);
      if (kind !== "offline") {
        assert.ok(why.detail.includes("alibaba/qwen3.8-flash"), `${kind} should suggest the default model`);
      }
    }
  }

  /**
   * ModelTest reports a model that makes no tool call, and one that works.
   */
  static async testModelTest() {
    const works = { chat: async () => ({ content: "", toolCalls: [{ id: "1", type: "function", function: { name: "lucid_ping", arguments: "{}" } }] }) };
    const silent = { chat: async () => ({ content: "hello", toolCalls: [] }) };
    const broken = { chat: async () => { throw new Error("LLM HTTP 429: slow down"); } };
    assert.equal((await ModelTest.run(works, "m")).ok, true);
    const none = await ModelTest.run(silent, "m");
    assert.equal(none.ok, false);
    assert.match(none.detail, /alibaba\/qwen3\.8-flash/);
    assert.match((await ModelTest.run(broken, "m")).title, /limiting/);
  }

  /**
   * The consent card says who asks, what is sent and not sent, where it runs, and has the three buttons.
   */
  static testConsentCardWords() {
    const card = ConsentCard.content({ peerLabel: "Brightloan", peerOrigin: "localhost:8081", requestText: "x".repeat(300) });
    assert.equal(card.asks, "Asked by: localhost:8081");
    assert.deepEqual(card.lines, [
      "What is sent: the request text, including the agreement.",
      "What is not sent: your model key, your chat history or any private context.",
      "Where it runs: in this browser, on your model. Lucid's servers never see the text.",
    ]);
    assert.equal(card.request.length, 140);
    assert.deepEqual(card.buttons.map((b) => [b.label, b.answer]), [["Allow once", "allow"], ["Allow for this site", "always"], ["Decline", "decline"]]);
  }

  /**
   * The sample loads, has sections, and every planted clause is a verifiable quote.
   */
  static testSampleAgreement() {
    const summary = AgreementStore.set(SAMPLE_TEXT, "sample");
    assert.equal(summary.truncated, false);
    assert.ok(AgreementStore.sections().length >= 8);
    const out = Findings.prepare({ findings: [
      { id: "1", category: "auto_renewal", severity: "high", title: "t", plain: "p", quote: "The membership renews automatically every year for the same term" },
      { id: "2", category: "ip_license", severity: "medium", title: "t", plain: "p", quote: "worldwide, perpetual, royalty-free licence to use, copy and show any photo you upload" },
    ] }, AgreementStore.text());
    assert.equal(out.findings.length, 2);
  }

  /**
   * AgreementStore keeps the text only in memory: it returns copies and clears.
   */
  static testStoreClears() {
    AgreementStore.set(TEXT, "x");
    assert.equal(AgreementStore.has(), true);
    const sections = AgreementStore.sections();
    sections[0].id = "changed";
    assert.notEqual(AgreementStore.sections()[0].id, "changed");
    AgreementStore.clear();
    assert.equal(AgreementStore.has(), false);
    assert.equal(AgreementStore.text(), "");
    assert.equal(AgreementStore.set("   ", "blank").loaded, false);
  }
}

for (const name of Object.getOwnPropertyNames(FindingsTest).filter((n) => n.startsWith("test"))) {
  test(name, FindingsTest[name]);
}

test("extract returns null data, and does not hang, for malformed JSON that ends in a brace", () => {
  assert.equal(Findings.extract("```json\n{\"findings\": [oops]}\n```").data, null);
  assert.equal(Findings.extract("{\"findings\": [oops]}").data, null);
});
