// The built network, the manifest and the partner link, and a scripted run (no live model)
// that captures what Brightloan sends to Lucid.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { validateNetwork } from "../runtime/kernel.js";
import { runAgent } from "../runtime/runner.js";
import { LUCID_NETWORK_URL, LUCID_ORIGIN } from "../partner.js";
import { TERMS_TEXT } from "../terms.js";
import { ScriptedModel } from "./scripted_model.mjs";
import { Helpers } from "./helpers.mjs";

const read = (name) => readFile(new URL(`../${name}`, import.meta.url), "utf8");
const FORM = { name: "Ada Quillfeather", email: "ada.quillfeather@example.test", amount: "7345" };
const LUCID_JSON = JSON.stringify({
  findings: [{ id: "f1", category: "auto_renewal", severity: "high", title: "It renews", plain: "It renews each year.", quote: "This agreement renews automatically for another twelve months unless you cancel in writing at least 60 days before the renewal date.", section: "5.2", verified: true }],
  not_found: ["ip_license"],
  disclaimer: "Plain-language summary, not legal advice.",
});

/**
 * Network, manifest and partner checks.
 */
class NetworkTest {
  /**
   * One agent, valid, whose tools are exactly Lucid's network URL.
   */
  static async testOneAgentWithLucidTool() {
    const loaded = await Helpers.load();
    assert.deepEqual(validateNetwork(loaded.network).errors, []);
    assert.equal(loaded.network.findFrontMan(), "brightloan_front");
    assert.deepEqual(loaded.config.tools.map((t) => t.name), ["brightloan_front"]);
    assert.deepEqual(loaded.network.getAgentSpec("brightloan_front").tools, [LUCID_NETWORK_URL]);
    assert.equal(loaded.manifest.networks[0].name, "brightloan_assistant");
    assert.equal(loaded.config.llm_config.model_name, "alibaba/qwen3.8-flash");
    assert.equal(loaded.config.link_labels[LUCID_NETWORK_URL], "Lucid");
    assert.deepEqual(loaded.manifest.actions.agentTools, ["get_terms_text"]);
  }

  /**
   * allowed_peers is the Lucid origin only, and the peer policy restricts to that list.
   */
  static async testManifestPeers() {
    const { manifest } = await Helpers.load();
    assert.deepEqual(manifest.allowed_peers, [LUCID_ORIGIN]);
    assert.equal(manifest.peer_policy.mode, "closed");
    assert.deepEqual(manifest.peer_policy.deny_origins, []);
    assert.match(manifest.peer_policy.note, /only Lucid/);
    assert.ok(!manifest.allowed_peers.includes("*"));
  }

  /**
   * The Lucid address is the same in the constant, the network, the manifest, the CSP in the
   * page and the one in _headers.
   */
  static async testPartnerAddressAgrees() {
    const hocon = await read("brightloan_assistant.hocon");
    assert.equal(hocon.split(LUCID_NETWORK_URL).length - 1, 2, "tools and link_labels hold the address");
    const html = await read("index.html");
    const csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
    assert.ok(/connect-src [^;]*/.exec(csp)[0].split(" ").includes(LUCID_ORIGIN));
    assert.equal(/frame-src ([^;]+)/.exec(csp)[1], LUCID_ORIGIN);
    assert.ok((await read("_headers")).includes(`Content-Security-Policy: ${csp}; frame-ancestors 'none'`));
  }

  /**
   * The instructions carry the rules: no form data to Lucid, no accepting or submitting, say
   * the review was not run when Lucid is declined or down.
   */
  static async testInstructions() {
    const loaded = await Helpers.load();
    const text = loaded.network.getAgentSpec("brightloan_front").instructions;
    assert.match(text, /website_get_terms_text/);
    assert.match(text, /Never send the visitor's name, email address, loan amount/);
    assert.match(text, /cannot sign anyone up, tick the terms box, accept the terms, submit the form/);
    assert.match(text, /only they can/);
    assert.match(text, /the review was not run/);
    assert.match(text, /nothing was sent/);
    assert.match(text, /Never send a model key/);
    assert.match(text, /Partner tools ask another site's assistant/);
    assert.match(text, /AGREEMENT TEXT:/);
    assert.doesNotMatch(text, /\{[a-z_]+\}/, "an unexpanded placeholder");
    assert.doesNotMatch(text, /[\u2014]/);
  }

  /**
   * The model is offered the terms action and Lucid, and nothing that reads or submits the form.
   */
  static async testToolsOffered() {
    const loaded = await Helpers.load();
    const ctx = Helpers.context(loaded, await Helpers.registry(), new ScriptedModel([]));
    assert.deepEqual(await Helpers.toolsOf(loaded, ctx, "brightloan_front"), ["lucid_agreement_review", "website_get_terms_text"]);
  }

  /**
   * Run a review with a scripted model. The request Lucid receives holds the terms and none of
   * the form's values, and the card Lucid's consent shows is the short first sentence.
   */
  static async testRequestToLucidHasNoFormFields() {
    const loaded = await Helpers.load();
    const registry = await Helpers.registry();
    const first = "Review these Brightloan terms for risky clauses.";
    const request = `${first}\n\nAGREEMENT TEXT:\n${TERMS_TEXT}`;
    const model = new ScriptedModel([
      { tool: "website_get_terms_text", arguments: {} },
      { tool: "lucid_agreement_review", arguments: { request } },
      { text: `Lucid found one clause.\n\`\`\`json\n${LUCID_JSON}\n\`\`\`` },
    ]);
    const ctx = Helpers.context(loaded, registry, model);
    const consents = [];
    const received = [];
    ctx.requestConsent = async (info) => {
      consents.push(info);
      return "allow";
    };
    ctx.resolveRemote = async () => ({ invoke: async (body) => { received.push(body); return { cruse: 1, text: `Reply\n\`\`\`json\n${LUCID_JSON}\n\`\`\`` }; } });
    const result = await runAgent(ctx, ctx.frontMan, "Review these terms.", null, []);
    assert.equal(received.length, 1, "Lucid is called once");
    assert.equal(consents.length, 1, "the visitor is asked once");
    assert.equal(consents[0].peerLabel, "Lucid");
    assert.equal(consents[0].requestText.slice(0, first.length), first, "the card shows the short sentence first");
    const body = JSON.stringify(received[0]);
    assert.ok(body.includes("renews automatically for another twelve months"), "the terms are sent");
    for (const value of Object.values(FORM)) {
      assert.ok(!body.includes(value), `the request holds a form value: ${value}`);
    }
    assert.deepEqual(Object.keys(received[0].sly_data || {}), [], "no sly_data goes to Lucid");
    assert.ok(!/api[_-]?key|authorization|bearer/i.test(body), "no key goes to Lucid");
    assert.match(String(result.text), /Lucid found one clause/);
    // The scripted model never saw the form: its messages hold no form value.
    for (const call of model.calls) {
      assert.ok(!JSON.stringify(call.messages).includes(FORM.email));
    }
  }

  /**
   * When the visitor declines the card, nothing is fetched and the tool result says so.
   */
  static async testDeclineFetchesNothing() {
    const loaded = await Helpers.load();
    const registry = await Helpers.registry();
    const model = new ScriptedModel([
      { tool: "website_get_terms_text", arguments: {} },
      { tool: "lucid_agreement_review", arguments: { request: "Review these Brightloan terms.\n\nAGREEMENT TEXT:\nx" } },
      { text: "The review was not run and nothing was sent. You can still sign up." },
    ]);
    const ctx = Helpers.context(loaded, registry, model);
    let fetched = 0;
    ctx.requestConsent = async () => "decline";
    ctx.resolveRemote = async () => {
      fetched += 1;
      throw new Error("must not be called");
    };
    await runAgent(ctx, ctx.frontMan, "Review these terms.", null, []);
    assert.equal(fetched, 0);
    const toolMessage = JSON.stringify(model.calls[2].messages);
    assert.match(toolMessage, /The user declined to contact 127\.0\.0\.1:8080/);
  }
}

test("one agent whose tools are Lucid's network URL", NetworkTest.testOneAgentWithLucidTool);
test("allowed_peers is the Lucid origin and the peer policy is closed", NetworkTest.testManifestPeers);
test("the Lucid address agrees in the constant, network, manifest and CSP", NetworkTest.testPartnerAddressAgrees);
test("instructions keep the rules about form data, accepting and an unavailable review", NetworkTest.testInstructions);
test("the model is offered the terms action and Lucid only", NetworkTest.testToolsOffered);
test("the request to Lucid contains the terms and no form field", NetworkTest.testRequestToLucidHasNoFormFields);
test("declining the card fetches nothing from Lucid", NetworkTest.testDeclineFetchesNothing);
