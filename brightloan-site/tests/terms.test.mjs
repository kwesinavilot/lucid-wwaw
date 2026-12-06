// The terms: length, planted clauses, section headings, and the fixture copy.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { TERMS_TEXT } from "../terms.js";
import { splitSections, verifyQuotes } from "../verify-quotes.js";
import { SiteActions } from "../site-actions.js";
import { Helpers } from "./helpers.mjs";

const FIXTURES = new URL("../../fixtures/", import.meta.url);

/**
 * Checks of the terms text and of get_terms_text.
 */
class TermsTest {
  /**
   * The terms have between 2,300 and 2,700 words.
   */
  static testWordCount() {
    const words = TERMS_TEXT.split(/\s+/).filter(Boolean).length;
    assert.ok(words >= 2300 && words <= 2700, `${words} words`);
  }

  /**
   * fixtures/brightloan-terms.txt is exactly the page's text.
   */
  static async testFixtureMatches() {
    const fixture = await readFile(new URL("brightloan-terms.txt", FIXTURES), "utf8");
    assert.equal(fixture, TERMS_TEXT, "Copy the text of terms.js to fixtures/brightloan-terms.txt again.");
  }

  /**
   * Every planted clause and look-alike in the expected JSON is in the terms, word for word,
   * and the five risky categories from the spec are all present.
   */
  static async testPlantedClauses() {
    const expected = JSON.parse(await readFile(new URL("brightloan-terms.expected.json", FIXTURES), "utf8"));
    const all = [...expected.findings, ...expected.lookalikes];
    const checks = verifyQuotes(TERMS_TEXT, all.map((q) => ({ id: q.id, text: q.quote })));
    for (const check of checks) {
      assert.equal(check.found, true, `${check.id} is not in the terms`);
    }
    assert.equal(expected.findings.length, 6);
    assert.equal(expected.lookalikes.length, 2);
    for (const pattern of [
      /renews automatically for another twelve months/,
      /marketing partners and other third parties/,
      /binding individual arbitration/,
      /class action/,
      /change these terms at any time without notice/,
      /you must pay a cancellation fee/,
    ]) {
      assert.match(TERMS_TEXT, pattern);
    }
  }

  /**
   * Sections have numbered headings such as 4.2, and the text names itself a demo.
   */
  static testSections() {
    const ids = splitSections(TERMS_TEXT).map((s) => s.id);
    for (const id of ["1", "4", "4.2", "5.2", "6.3", "7.3", "8.2", "9.1"]) {
      assert.ok(ids.includes(id), `no section ${id}`);
    }
    assert.match(TERMS_TEXT, /invented company/);
    assert.match(TERMS_TEXT, /not a real lender/);
  }

  /**
   * get_terms_text is a read, takes no arguments and returns the terms with no visitor details.
   */
  static async testGetTermsText() {
    const registry = await Helpers.registry();
    const entry = registry.catalog(Helpers.scope()).find((e) => e.name === "get_terms_text");
    assert.equal(entry.effect, "read");
    assert.deepEqual(entry.inputSchema.properties, {});
    assert.equal(registry.catalog(Helpers.scope()).length, 1, "Brightloan has exactly one action");
    const receipt = await Helpers.run(registry, "get_terms_text", {});
    assert.equal(receipt.status, "succeeded");
    assert.equal(receipt.result.text, TERMS_TEXT);
    assert.equal(receipt.result.ok, true);
    assert.deepEqual(Object.keys(receipt.result).sort(), ["length", "ok", "sectionIds", "text"]);
    assert.ok(JSON.stringify(receipt.result).length < 60000, "fits the runtime's 64 KB result limit");
    assert.deepEqual(SiteActions.getTermsText().sectionIds, receipt.result.sectionIds);
  }
}

test("terms have about 2,500 words", TermsTest.testWordCount);
test("fixtures/brightloan-terms.txt equals the page's terms", TermsTest.testFixtureMatches);
test("every planted clause and look-alike is in the terms", TermsTest.testPlantedClauses);
test("terms have numbered section headings and say they are a demo", TermsTest.testSections);
test("get_terms_text reads the terms and nothing else", TermsTest.testGetTermsText);
