// Lucid's answer is checked here, against the terms Brightloan holds. A finding is shown as
// verified only when this site's own check found its quote.
import assert from "node:assert/strict";
import test from "node:test";
import { Review } from "../review.js";
import { TERMS_TEXT } from "../terms.js";

const RENEW = "This agreement renews automatically for another twelve months unless you cancel in writing at least 60 days before the renewal date.";
const SHARE = "We may share your personal and financial information with our marketing partners and other third parties.";
const INVENTED = "We may keep your house if you pay one day late, and nobody will tell you.";

/**
 * Build a finding as Lucid would return it.
 *
 * :param id: The finding id.
 * :param quote: The quote.
 * :param extra: Fields to override.
 * :return: The finding.
 */
function finding(id, quote, extra = {}) {
  return { id, category: "fees", severity: "high", title: `Title ${id}`, plain: "Plain.", quote, section: "", verified: true, ...extra };
}

/**
 * Wrap findings in a Lucid style answer.
 *
 * :param findings: The findings.
 * :return: The answer text.
 */
function answer(findings) {
  return `Lucid found some clauses.\n\`\`\`json\n${JSON.stringify({ findings, not_found: ["ip_license", "fees"], disclaimer: "x" })}\n\`\`\``;
}

/**
 * Checks of Review.
 */
class ReviewTest {
  /**
   * A real quote is kept with its section and range; the quote's range is the quote.
   */
  static testRealQuoteIsVerifiedLocally() {
    const out = Review.interpret(answer([finding("f1", RENEW, { category: "auto_renewal" })]), false, TERMS_TEXT);
    assert.equal(out.status, "reviewed");
    assert.equal(out.findings.length, 1);
    const [f] = out.findings;
    assert.equal(f.verified, true);
    assert.equal(f.section, "5.2");
    assert.equal(TERMS_TEXT.slice(f.start, f.end), RENEW);
    assert.equal(out.removed, 0);
  }

  /**
   * Lucid's own verified:true does not save an invented quote, and verified:false does not
   * remove a quote that is really in the terms.
   */
  static testLucidFlagIsIgnored() {
    const out = Review.interpret(answer([
      finding("f1", INVENTED, { verified: true }),
      finding("f2", SHARE, { verified: false, category: "data_sharing" }),
    ]), false, TERMS_TEXT);
    assert.deepEqual(out.findings.map((f) => f.id), ["f2"]);
    assert.equal(out.findings[0].verified, true);
    assert.equal(out.removed, 1);
    assert.equal(Review.removedMessage(out.removed), "1 finding removed because its quote could not be matched");
    assert.equal(Review.removedMessage(2), "2 findings removed because their quotes could not be matched");
    assert.equal(Review.removedMessage(0), "");
  }

  /**
   * A quote that is too short, stitched from two places or a changed word is dropped.
   */
  static testNearMissesAreDropped() {
    const out = Review.prepare({ findings: [
      finding("a", "renews automatically"),
      finding("b", `${RENEW.slice(0, 40)} ... ${SHARE.slice(10, 60)}`),
      finding("c", RENEW.replace("twelve", "twenty")),
      finding("d", RENEW.toUpperCase().replace(/ /g, "  ")),
      { id: "e" },
    ] }, TERMS_TEXT);
    assert.deepEqual(out.findings.map((f) => f.id), ["d"], "case and spacing are ignored, the rest are dropped");
    assert.equal(out.removed, 4);
  }

  /**
   * Findings are ordered by severity, unknown categories and severities are made safe, and not_found
   * leaves out a category that has a finding.
   */
  static testOrderAndCleaning() {
    const out = Review.prepare({
      findings: [
        finding("a", SHARE, { severity: "low", category: "data_sharing" }),
        finding("b", RENEW, { severity: "high", category: "made_up" }),
        finding("c", SHARE.replace("We may share", "We may share"), { severity: "weird" }),
      ],
      not_found: ["ip_license", "data_sharing", "nope"],
    }, TERMS_TEXT);
    assert.deepEqual(out.findings.map((f) => f.severity), ["high", "medium", "low"]);
    assert.equal(out.findings[0].category, "fees");
    assert.deepEqual(out.notFound, ["ip_license"]);
  }

  /**
   * The terms are cut into pieces that join back to the full text, with one marked piece per
   * verified finding and no overlap.
   */
  static testSegments() {
    const out = Review.prepare({ findings: [finding("f1", RENEW), finding("f2", SHARE), finding("f3", RENEW.slice(0, 60))] }, TERMS_TEXT);
    const pieces = Review.segments(TERMS_TEXT, out.findings);
    assert.equal(pieces.map((p) => p.text).join(""), TERMS_TEXT);
    const marked = pieces.filter((p) => p.findingId);
    assert.deepEqual(marked.map((p) => p.findingId).sort(), ["f1", "f2"], "the overlapped quote adds no second mark");
    assert.equal(marked.find((p) => p.findingId === "f1").text, RENEW);
    assert.deepEqual(Review.segments("abc", []), [{ text: "abc", findingId: null }]);
  }

  /**
   * A declined card, an unreachable Lucid and an answer with no findings block each say the
   * review was not run, and report no finding.
   */
  static testNotRunPaths() {
    const declined = Review.interpret("The user declined to contact 127.0.0.1:8080.", false, TERMS_TEXT);
    assert.equal(declined.status, "declined");
    assert.match(declined.message, /nothing was sent to Lucid/);
    assert.equal(Review.interpret("Anything", true, TERMS_TEXT).status, "declined");
    for (const text of ["", "Error from tool 'lucid_agreement_review': Failed to fetch", "Lucid is not available.", undefined]) {
      const out = Review.interpret(text, false, TERMS_TEXT);
      assert.equal(out.status, "unavailable", String(text));
      assert.equal(out.findings, undefined);
      assert.match(out.message, /review is unavailable/);
      assert.match(out.message, /not run/);
    }
    assert.equal(Review.explainError(new Error("Failed to fetch")).status, "unavailable");
    assert.equal(Review.explainError(new Error("HTTP 401 unauthorized")).status, "error");
  }

  /**
   * Findings without a code fence are still read, and bad JSON is not.
   */
  static testExtract() {
    const raw = `Done. ${JSON.stringify({ findings: [finding("f1", RENEW)] })}`;
    assert.equal(Review.extract(raw).data.findings.length, 1);
    assert.equal(Review.extract("```json\n{not json}\n```").data, null);
    assert.equal(Review.extract(null).plain, "");
  }

  /**
   * The request the button sends names no visitor detail.
   */
  static testRequestHasNoVisitorDetail() {
    assert.doesNotMatch(Review.REQUEST, /@|name is|my name|email address is/i);
    assert.match(Review.REQUEST, /website_get_terms_text/);
  }
}

test("a real quote is verified here, with its section and range", ReviewTest.testRealQuoteIsVerifiedLocally);
test("Lucid's verified flag is ignored in both directions", ReviewTest.testLucidFlagIsIgnored);
test("short, stitched and changed quotes are dropped", ReviewTest.testNearMissesAreDropped);
test("findings are ordered and cleaned", ReviewTest.testOrderAndCleaning);
test("segments rebuild the terms with one mark per finding", ReviewTest.testSegments);
test("declined, unreachable and empty answers say the review was not run", ReviewTest.testNotRunPaths);
test("extract reads fenced and bare JSON", ReviewTest.testExtract);
test("the review request holds no visitor detail", ReviewTest.testRequestHasNoVisitorDetail);
