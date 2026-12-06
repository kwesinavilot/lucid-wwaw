// Every action: valid input, invalid input, truncation, and no agreement loaded.
import assert from "node:assert/strict";
import test from "node:test";
import { AgreementStore } from "../agreement-store.js";
import { SiteActions } from "../site-actions.js";
import { Helpers } from "./helpers.mjs";

const AGREEMENT = `Terms of Service

1. Fees
We will charge a monthly fee of $9 to your card on the first day of each month.

2. Renewal
The subscription renews automatically every year unless you cancel thirty days before renewal.

3. Data
We may share your name and email with our marketing partners for their own offers.
`;

/**
 * Checks of the four read actions.
 */
class ActionsTest {
  /**
   * Load the sample agreement before each test that needs one.
   */
  static load() {
    AgreementStore.set(AGREEMENT, "test");
  }

  /**
   * Every manifest tool is a registered, local-only read, and none still says TODO.
   */
  static async testManifestMatchesActions() {
    const loaded = await Helpers.load();
    const registry = await Helpers.registry();
    const catalog = registry.catalog(Helpers.scope());
    const byName = new Map(catalog.map((e) => [e.name, e]));
    assert.deepEqual([...byName.keys()].sort(), [...loaded.manifest.actions.agentTools].sort());
    for (const entry of catalog) {
      assert.equal(entry.effect, "read", `${entry.name} must be a read.`);
      assert.equal(entry.availability, "local-only");
      assert.ok(!JSON.stringify([entry.description, entry.inputSchema]).includes("TODO"));
    }
  }

  /**
   * get_agreement gives length, sections and truncated, and no text.
   */
  static async testGetAgreement() {
    ActionsTest.load();
    const registry = await Helpers.registry();
    const receipt = await Helpers.run(registry, "get_agreement", {});
    assert.equal(receipt.status, "succeeded");
    const result = receipt.result;
    assert.equal(result.ok, true);
    assert.equal(result.length, AGREEMENT.length);
    assert.equal(result.truncated, false);
    assert.deepEqual(result.sections.map((s) => s.id), ["1", "2", "3"]);
    assert.ok(!JSON.stringify(result).includes("monthly fee"), "get_agreement must not return the text.");
    await assert.rejects(Helpers.run(registry, "get_agreement", { extra: 1 }), /arguments/);
  }

  /**
   * list_sections returns text for given ids, all sections by default, and refuses unknown ids.
   */
  static async testListSections() {
    ActionsTest.load();
    const registry = await Helpers.registry();
    const one = (await Helpers.run(registry, "list_sections", { ids: ["2"] })).result;
    assert.equal(one.ok, true);
    assert.equal(one.sections.length, 1);
    assert.match(one.sections[0].text, /renews automatically/);
    const all = (await Helpers.run(registry, "list_sections", {})).result;
    assert.deepEqual(all.sections.map((s) => s.id), ["1", "2", "3"]);
    assert.deepEqual(all.omitted, []);
    const bad = (await Helpers.run(registry, "list_sections", { ids: ["99"] })).result;
    assert.equal(bad.ok, false);
    assert.match(bad.reason, /Unknown section ids: 99/);
    await assert.rejects(Helpers.run(registry, "list_sections", { ids: "1" }), /arguments/);
  }

  /**
   * search_text finds a phrase ignoring case and curly quotes, honours max, and refuses bad input.
   */
  static async testSearchText() {
    ActionsTest.load();
    const registry = await Helpers.registry();
    const hit = (await Helpers.run(registry, "search_text", { query: "MARKETING PARTNERS" })).result;
    assert.equal(hit.ok, true);
    assert.equal(hit.matches.length, 1);
    assert.equal(hit.matches[0].section, "3");
    assert.match(hit.matches[0].snippet, /marketing partners/);
    assert.equal(AGREEMENT.slice(hit.matches[0].start, hit.matches[0].end).toLowerCase(), "marketing partners");
    const none = (await Helpers.run(registry, "search_text", { query: "arbitration" })).result;
    assert.deepEqual(none.matches, []);
    AgreementStore.set("Section 1\n" + "the fee applies. ".repeat(20), "many");
    const capped = (await Helpers.run(registry, "search_text", { query: "the fee", max: 2 })).result;
    assert.equal(capped.matches.length, 2);
    await assert.rejects(Helpers.run(registry, "search_text", { query: "x" }), /arguments/);
    await assert.rejects(Helpers.run(registry, "search_text", { query: "fee", max: 6 }), /arguments/);
  }

  /**
   * verify_quotes finds real quotes with their section, rejects invented and short ones.
   */
  static async testVerifyQuotes() {
    ActionsTest.load();
    const registry = await Helpers.registry();
    const receipt = await Helpers.run(registry, "verify_quotes", {
      quotes: [
        { id: "a", text: "The subscription renews automatically every year unless you cancel" },
        { id: "b", text: "We may sell your photos to any buyer at any time without notice" },
        { id: "c", text: "short" },
      ],
    });
    const { results, foundCount } = receipt.result;
    assert.equal(foundCount, 1);
    assert.deepEqual(results[0], { id: "a", found: true, section: "2" });
    assert.equal(results[1].found, false);
    assert.equal(results[2].reason, "too_short");
    await assert.rejects(Helpers.run(registry, "verify_quotes", { quotes: [] }), /arguments/);
    await assert.rejects(Helpers.run(registry, "verify_quotes", { quotes: [{ id: "a" }] }), /arguments/);
  }

  /**
   * Every action refuses, without throwing, when no agreement is loaded.
   */
  static async testNoAgreementIsARefusal() {
    AgreementStore.clear();
    const registry = await Helpers.registry();
    const inputs = { get_agreement: {}, list_sections: {}, search_text: { query: "fee" }, verify_quotes: { quotes: [{ id: "a", text: "x".repeat(30) }] } };
    for (const [name, args] of Object.entries(inputs)) {
      const receipt = await Helpers.run(registry, name, args);
      assert.equal(receipt.status, "succeeded", name);
      assert.equal(receipt.result.ok, false, name);
      assert.match(receipt.result.reason, /No agreement is loaded/);
    }
  }

  /**
   * A text over 60,000 characters is cut at a section boundary, reported as truncated,
   * and quotes from the cut-off part do not verify.
   */
  static async testTruncation() {
    let text = "";
    for (let i = 1; text.length < 70000; i++) {
      text += `${i}. Section ${i}\nThis is the body of section ${i}, and it says something unique number ${i} for the reader.\n`.repeat(1).padEnd(900, " filler words fill the line.") + "\n";
    }
    const summary = AgreementStore.set(text, "long");
    assert.equal(summary.truncated, true);
    assert.ok(summary.reviewedChars <= 60000);
    assert.ok(summary.length > 60000);
    const registry = await Helpers.registry();
    const overview = (await Helpers.run(registry, "get_agreement", {})).result;
    assert.equal(overview.truncated, true);
    assert.equal(overview.reviewedChars, summary.reviewedChars);
    assert.ok(overview.lastSectionId);
    // The cut keeps whole sections: the last reviewed section ends the reviewed text.
    assert.ok(AgreementStore.text().length <= 60000);
    const lastBody = `This is the body of section ${Number(overview.lastSectionId)}, and it says something unique number ${Number(overview.lastSectionId)} for the reader.`;
    const tail = text.split("\n").filter((l) => l.startsWith("This is the body of section")).at(-1);
    const verdict = (await Helpers.run(registry, "verify_quotes", { quotes: [{ id: "in", text: lastBody }, { id: "out", text: tail }] })).result.results;
    assert.equal(verdict[0].found, true);
    assert.equal(verdict[1].found, false, "A quote from the part past the cap must not verify.");
    assert.equal(AgreementStore.fullText().length, text.length);
  }

  /**
   * list_sections never returns a result larger than the runtime accepts (64 KB of JSON),
   * and offers the rest through omitted ids.
   */
  static async testListSectionsStaysUnderTheResultLimit() {
    let text = "";
    for (let i = 1; i <= 50; i++) {
      text += `${i}. Part ${i}\n${"Line with \"quotes\" and words. ".repeat(40)}\n`;
    }
    AgreementStore.set(text, "big");
    const registry = await Helpers.registry();
    const first = await Helpers.run(registry, "list_sections", {});
    assert.equal(first.status, "succeeded");
    assert.ok(JSON.stringify(first.result).length < 65536);
    assert.ok(first.result.omitted.length > 0);
    const rest = await Helpers.run(registry, "list_sections", { ids: first.result.omitted });
    assert.equal(rest.status, "succeeded");
    assert.ok(rest.result.sections.length > 0);
    assert.equal(SiteActions.RESPONSE_BUDGET < 65536, true);
  }
}

for (const name of Object.getOwnPropertyNames(ActionsTest).filter((n) => n.startsWith("test"))) {
  test(name, ActionsTest[name]);
}
