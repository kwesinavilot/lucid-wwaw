// The page script under a DOM stand-in: ids exist, the form works with no assistant, a
// declined or failed review leaves the form working, a review never reads the form, and
// only the visitor's own submit can send.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { StubDocument } from "./stub_document.mjs";
import { StubElement } from "./stub_element.mjs";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const document = StubDocument.fromHtml(html, "http://localhost:8081/");
document.createTextNode = (text) => ({ nodeText: text });
globalThis.document = document;
const { BrightloanPage } = await import("../app.js");
const { AssistantMount } = await import("../site.js");
const { Review } = await import("../review.js");
const { TERMS_TEXT } = await import("../terms.js");

const el = (id) => document.getElementById(id);
const MARKER = { name: "Marker Tern", email: "marker.tern@example.test", amount: "6123" };
const RENEW = "This agreement renews automatically for another twelve months unless you cancel in writing at least 60 days before the renewal date.";

/**
 * Fill the form the way a visitor would, and tick the box.
 *
 * :param accepted: Whether the visitor ticks the terms box.
 */
function fill(accepted) {
  el("name").value = MARKER.name;
  el("email").value = MARKER.email;
  el("amount").value = MARKER.amount;
  el("accepted").checked = accepted;
}

/**
 * Make an engine whose turn returns the given text, and records the prompt.
 *
 * :param text: The final answer.
 * :return: The engine.
 */
function engine(text) {
  return {
    mockLLM: false,
    byokKey: "k-test",
    prompts: [],
    async *streamTurn(prompt) {
      this.prompts.push(prompt);
      yield { type: "agent.output.delta" };
      yield { type: "turn.completed", result: { text } };
    },
  };
}

/**
 * Checks of the page.
 */
class PageTest {
  /**
   * Every id the page script and site.js look up is in index.html.
   */
  static async testIdsExist() {
    for (const file of ["app.js", "site.js"]) {
      const source = await readFile(new URL(`../${file}`, import.meta.url), "utf8");
      const ids = [...source.matchAll(/(?:\bel|getElementById|querySelector)\(\s*"#?([a-z][\w-]*)"/g)].map((m) => m[1]);
      for (const id of ids) {
        if (id === "ns-msgs" || id === "ns-input" || id === "ns-key") {
          continue;
        }
        assert.ok(html.includes(`id="${id}"`), `${file} uses #${id}, missing in index.html`);
      }
    }
    for (const text of ["demo site, not a real lender", "Review these terms", "Plain-language summary, not legal advice"]) {
      assert.ok(html.toLowerCase().includes(text.toLowerCase()), text);
    }
    assert.ok(!/<form[^>]*\saction="https?:/.test(html));
    assert.ok(!/<script(?![^>]*\ssrc=)/.test(html), "an inline script");
  }

  /**
   * The terms render with no marks first, and with one mark per verified finding after a review.
   */
  static testTermsRender() {
    BrightloanPage.init();
    const first = el("terms-text").children;
    assert.equal(first.map((n) => n.nodeText).join(""), TERMS_TEXT);
    assert.equal(first.filter((n) => n.tag === "mark").length, 0);
    assert.match(el("lucid-link").href, /^http:\/\/127\.0\.0\.1:8080\//);
  }

  /**
   * Pressing submit without a confirmation sends nothing, and the form keeps its values. The
   * visitor can then submit again.
   */
  static async testSubmitNeedsConfirmation() {
    fill(true);
    const original = BrightloanPage.confirmDialog;
    let asked = 0;
    let answer = false;
    BrightloanPage.confirmDialog = async () => { asked += 1; return answer; };
    try {
      await BrightloanPage.onSubmit({ preventDefault() {} });
      assert.equal(asked, 1);
      assert.match(el("signup-result").textContent, /Nothing was sent/);
      assert.equal(el("name").value, MARKER.name, "the form keeps what the visitor typed");
      answer = true;
      await BrightloanPage.onSubmit({ preventDefault() {} });
      assert.equal(asked, 2);
      assert.match(el("signup-result").textContent, /Application sent/);
      assert.equal(el("signup-result").className, "state ok");
    } finally {
      BrightloanPage.confirmDialog = original;
    }
  }

  /**
   * An unticked box stops the submit before any dialog, with a message on the field.
   */
  static async testUntickedBoxAsksNothing() {
    fill(false);
    const original = BrightloanPage.confirmDialog;
    let asked = 0;
    BrightloanPage.confirmDialog = async () => { asked += 1; return true; };
    try {
      await BrightloanPage.onSubmit({ preventDefault() {} });
      assert.equal(asked, 0);
      assert.match(el("accepted-error").textContent, /Only you can do this/);
      assert.equal(el("accepted").attributes["aria-invalid"], "true");
    } finally {
      BrightloanPage.confirmDialog = original;
    }
  }

  /**
   * Starting a review never reads the form, and Lucid's real quote is shown as verified and
   * marked in the terms; an invented one is dropped with the fixed sentence.
   */
  static async testReviewShowsVerifiedFindingsAndNeverReadsTheForm() {
    fill(true);
    const invented = "We may keep your house if you pay one day late, and nobody will tell you.";
    const findings = [
      { id: "f1", category: "auto_renewal", severity: "high", title: "It renews", plain: "It renews each year.", quote: RENEW, section: "5.2", verified: false },
      { id: "f2", category: "fees", severity: "high", title: "House", plain: "Made up.", quote: invented, section: "4", verified: true },
    ];
    const fake = engine(`Lucid found clauses.\n\`\`\`json\n${JSON.stringify({ findings, not_found: ["ip_license"] })}\n\`\`\``);
    AssistantMount.engine = fake;
    const originalRead = BrightloanPage.readForm;
    BrightloanPage.readForm = () => assert.fail("a review must not read the form");
    try {
      await BrightloanPage.runReview();
    } finally {
      BrightloanPage.readForm = originalRead;
    }
    assert.deepEqual(fake.prompts, [Review.REQUEST]);
    for (const value of Object.values(MARKER)) {
      assert.ok(!fake.prompts[0].includes(value));
    }
    assert.equal(el("review-result").hidden, false);
    assert.equal(el("findings-list").children.length, 1);
    assert.equal(el("removed-note").textContent, "1 finding removed because its quote could not be matched");
    const marks = el("terms-text").children.filter((n) => n.tag === "mark");
    assert.equal(marks.length, 1);
    assert.equal(marks[0].textContent, RENEW);
    assert.equal(el("review-btn").disabled, false);
    // The card says Verified because this page checked it, though Lucid said verified:false.
    const card = el("findings-list").children[0];
    assert.match(JSON.stringify(card.children[0].children.map((c) => c.textContent)), /Verified in these terms/);
  }

  /**
   * A declined card, or Lucid down, says the review was not run, shows no finding and
   * leaves the form working.
   */
  static async testDeclinedAndUnavailableLeaveTheFormWorking() {
    for (const [text, consent, pattern] of [
      ["The user declined to contact 127.0.0.1:8080. Proceeding without it.", "decline", /nothing was sent to Lucid/],
      ["Error from tool 'lucid_agreement_review': Failed to fetch", null, /review is unavailable/],
    ]) {
      AssistantMount.engine = engine(text);
      AssistantMount.lastConsent = null;
      const turn = AssistantMount.engine.streamTurn.bind(AssistantMount.engine);
      AssistantMount.engine.streamTurn = (prompt) => {
        AssistantMount.lastConsent = consent;
        return turn(prompt);
      };
      await BrightloanPage.runReview();
      assert.equal(el("review-error").hidden, false);
      assert.match(el("review-error").textContent, pattern);
      assert.equal(el("review-result").hidden, true);
      assert.equal(el("findings-list").children.length, 0);
      // The form still submits, with the visitor's confirmation.
      fill(true);
      const original = BrightloanPage.confirmDialog;
      BrightloanPage.confirmDialog = async () => true;
      try {
        await BrightloanPage.onSubmit({ preventDefault() {} });
      } finally {
        BrightloanPage.confirmDialog = original;
      }
      assert.match(el("signup-result").textContent, /Application sent/);
    }
  }

  /**
   * With no engine or no key, the button says so and nothing runs.
   */
  static async testNoEngineAndNoKey() {
    AssistantMount.engine = null;
    await BrightloanPage.runReview();
    assert.match(el("review-error").textContent, /could not load/);
    AssistantMount.engine = { mockLLM: false, byokKey: "", async *streamTurn() { assert.fail("no key, no turn"); } };
    await BrightloanPage.runReview();
    assert.match(el("review-error").textContent, /Add your AI model key/);
  }

  /**
   * The assistant has no way to submit: the only action reads, the submit handler is bound to
   * the form's submit event only, and no code clicks or submits the form.
   */
  static async testNothingAutoSubmits() {
    const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
    const site = await readFile(new URL("../site.js", import.meta.url), "utf8");
    const actions = await readFile(new URL("../site-actions.js", import.meta.url), "utf8");
    for (const [name, source] of [["app.js", app], ["site.js", site], ["site-actions.js", actions]]) {
      const code = source.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
      assert.ok(!/\.requestSubmit\(|\.submit\(\)|\.click\(\)/.test(code), `${name} submits or clicks`);
      assert.ok(!/\.checked\s*=[^=]/.test(source), `${name} ticks a box`);
    }
    assert.equal((app.match(/BrightloanPage\.readForm\(/g) || []).length, 1, "readForm is called only by onSubmit");
    assert.ok(!/signup|Signup|submit/i.test(actions.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "")), "the actions module has no sign-up action");
    const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
    assert.deepEqual(manifest.actions.agentTools, ["get_terms_text"]);
  }
}

test("every id the scripts use is in the page, with the fixed copy", PageTest.testIdsExist);
test("the terms render whole, with no marks before a review", PageTest.testTermsRender);
test("submit sends nothing until the visitor confirms", PageTest.testSubmitNeedsConfirmation);
test("an unticked terms box stops the submit before any dialog", PageTest.testUntickedBoxAsksNothing);
test("a review shows only locally verified findings and never reads the form", PageTest.testReviewShowsVerifiedFindingsAndNeverReadsTheForm);
test("declined and unavailable reviews leave the sign-up form working", PageTest.testDeclinedAndUnavailableLeaveTheFormWorking);
test("a missing engine or key stops the review with a message", PageTest.testNoEngineAndNoKey);
test("no code or action submits the form or ticks the box", PageTest.testNothingAutoSubmits);

/**
 * Checks of the model settings button.
 */
class SettingsButtonTest {
  /**
   * The page explains the key before the assistant, and has the settings button, with the
   * demo banner and footer kept and no inline script or handler.
   */
  static testMarkup() {
    assert.match(html, /Before you start:<\/strong> the assistant needs your own AI model key/);
    assert.match(html, /<button type="button" id="open-settings"[^>]*>/);
    assert.ok(html.indexOf("Before you start") < html.indexOf('id="assistant-status"'));
    assert.match(html, /Use a key with a spending limit/);
    assert.match(html, /stays in this browser/);
    assert.match(html, /class="demo-banner"/);
    assert.match(html, /Brightloan is a demo site, not a real lender/);
    assert.ok(!/<script(?![^>]*\ssrc=)/.test(html), "an inline script");
    assert.ok(!/\son[a-z]+\s*=/i.test(html), "an inline handler");
  }

  /**
   * The handler opens the details and focuses the key field; the status gives a call to action.
   */
  static testOpenSettingsAndStatus() {
    const details = new StubElement("details");
    details.open = false;
    let scrolled = false;
    details.scrollIntoView = () => { scrolled = true; };
    const key = new StubElement("input");
    const button = el("open-settings");
    document.provide("#agent-app .ns-settings", [details]);
    document.provide("#ns-key", [key]);
    document.provide("#open-settings", [button]);
    AssistantMount.openSettings();
    assert.equal(details.open, true);
    assert.equal(scrolled, true);
    assert.equal(key.focused, true);
    const status = el("assistant-status");
    AssistantMount.showKeyState(status, true, AssistantMount.NO_KEY_TEXT);
    assert.match(status.textContent, /Open model settings/);
    assert.match(status.textContent, /sign-up form works without it/);
    assert.equal(button.textContent, "Open model settings");
    AssistantMount.showKeyState(status, false, AssistantMount.NO_KEY_TEXT);
    assert.equal(button.textContent, "Model settings");
    details.open = false;
    AssistantMount.wireSettingsButton();
    button.dispatch("click");
    assert.equal(details.open, true);
  }
}

test("the assistant section explains the key and has a settings button", SettingsButtonTest.testMarkup);
test("the settings button opens the panel and the no-key status says what to do", SettingsButtonTest.testOpenSettingsAndStatus);
