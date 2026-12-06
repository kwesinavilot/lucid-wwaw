// Reads Lucid's answer and prepares it for Brightloan's own panel. Pure functions: no DOM,
// no storage, no logging.
//
// Brightloan never trusts Lucid's "verified" flag. The bridge between the sites cannot
// always carry the whole text (docs/bridge-limits.md), and any reply is only text. So this
// file checks each quote against the terms Brightloan itself holds, with the shared
// verify-quotes module. A finding is shown as "Verified" and highlighted only when that
// local check found its quote. Every other finding is dropped and counted.
import { verifyQuotes } from "./verify-quotes.js";

/**
 * Turns Lucid's final answer into cards and highlight ranges, and a failure into words.
 */
export class Review {
  /**
   * The start of the request the Review button sends. It names no visitor detail.
   */
  static REQUEST = "Ask Lucid to review the Brightloan terms of service. Read the terms with website_get_terms_text and send them to Lucid with your request. Then give me the findings, highest severity first, and finish with Lucid's JSON block.";

  /**
   * The risk categories Lucid reports, with the label the page shows.
   */
  static CATEGORIES = {
    auto_renewal: "Automatic renewal",
    fees: "Fees and penalties",
    data_sharing: "Data sharing",
    cancellation: "Cancellation",
    liability: "Liability",
    disputes: "Disputes and arbitration",
    unilateral_changes: "Changes by the company",
    ip_license: "Rights to your content",
  };

  /**
   * Severity words, highest first. The page shows the word, not only a colour.
   */
  static SEVERITIES = ["high", "medium", "low"];

  /**
   * Split an answer into the text for the visitor and the findings JSON.
   *
   * :param answer: The agent's final text.
   * :return: {plain, data}, with data null when no usable JSON block is found.
   */
  static extract(answer) {
    const text = typeof answer === "string" ? answer : "";
    const fences = [...text.matchAll(/```(?:json)?\s*\n?([\s\S]*?)```/gi)];
    for (let i = fences.length - 1; i >= 0; i--) {
      const data = Review.parseJson(fences[i][1]);
      if (data) {
        return { plain: (text.slice(0, fences[i].index) + text.slice(fences[i].index + fences[i][0].length)).trim(), data };
      }
    }
    const start = text.lastIndexOf('{"findings"');
    if (start >= 0) {
      const data = Review.parseJson(text.slice(start));
      if (data) {
        return { plain: text.slice(0, start).trim(), data };
      }
    }
    return { plain: text.trim(), data: null };
  }

  /**
   * Parse a JSON object that has a findings list, ignoring text after it.
   *
   * :param source: The candidate text.
   * :return: The object, or null.
   */
  static parseJson(source) {
    const trimmed = source.trim();
    for (let end = trimmed.length; end > 1; end = trimmed.lastIndexOf("}", end - 2) + 1) {
      if (end <= 0) {
        break;
      }
      try {
        const value = JSON.parse(trimmed.slice(0, end));
        return value && typeof value === "object" && Array.isArray(value.findings) ? value : null;
      } catch (error) {
        // Try a shorter prefix, in case text follows the object.
      }
    }
    return null;
  }

  /**
   * Clean the findings, check each quote against the terms here, and sort them.
   *
   * :param data: The parsed JSON from extract().
   * :param termsText: The terms text Brightloan holds.
   * :return: {findings, notFound, removed}. Every kept finding has verified true, set here,
   *   and the quote's start and end in the terms text.
   */
  static prepare(data, termsText) {
    const raw = Array.isArray(data?.findings) ? data.findings : [];
    const cleaned = [];
    raw.forEach((item, index) => {
      if (!item || typeof item !== "object" || typeof item.quote !== "string") {
        return;
      }
      cleaned.push({
        id: String(item.id || `f${index + 1}`).slice(0, 40),
        category: Object.hasOwn(Review.CATEGORIES, item.category) ? item.category : "fees",
        severity: Review.SEVERITIES.includes(item.severity) ? item.severity : "medium",
        title: String(item.title || "Clause to read").slice(0, 120),
        plain: String(item.plain || "").slice(0, 600),
        quote: item.quote,
        section: item.section ? String(item.section).slice(0, 40) : "",
      });
    });
    const checks = verifyQuotes(termsText, cleaned.map((f) => ({ id: f.id, text: f.quote })));
    const findings = [];
    let removed = Math.max(0, raw.length - cleaned.length);
    cleaned.forEach((finding, i) => {
      const check = checks[i];
      if (!check.found) {
        removed += 1;
        return;
      }
      findings.push({ ...finding, verified: true, start: check.start, end: check.end, section: check.section || finding.section });
    });
    findings.sort((a, b) => Review.SEVERITIES.indexOf(a.severity) - Review.SEVERITIES.indexOf(b.severity));
    const found = new Set(findings.map((f) => f.category));
    const notFound = (Array.isArray(data?.not_found) ? data.not_found : [])
      .filter((id) => Object.hasOwn(Review.CATEGORIES, id) && !found.has(id));
    return { findings, notFound: [...new Set(notFound)], removed };
  }

  /**
   * Say how many findings were dropped, in the words the spec fixes.
   *
   * :param removed: The count.
   * :return: The sentence, or an empty string for none.
   */
  static removedMessage(removed) {
    if (!removed) {
      return "";
    }
    return removed === 1
      ? "1 finding removed because its quote could not be matched"
      : `${removed} findings removed because their quotes could not be matched`;
  }

  /**
   * Cut the terms into pieces so the page can mark each verified quote. Where two quotes
   * overlap, the earlier one keeps the overlap and the later one is marked from where the
   * earlier ends.
   *
   * :param text: The terms text.
   * :param findings: Findings from prepare(), with start and end.
   * :return: A list of {text, findingId}, where findingId is null for plain text.
   */
  static segments(text, findings) {
    const ranges = findings
      .filter((f) => Number.isInteger(f.start) && Number.isInteger(f.end) && f.end > f.start)
      .map((f) => ({ id: f.id, start: f.start, end: f.end }))
      .sort((a, b) => a.start - b.start);
    const out = [];
    let at = 0;
    for (const range of ranges) {
      const start = Math.max(range.start, at);
      if (range.end <= start) {
        continue;
      }
      if (start > at) {
        out.push({ text: text.slice(at, start), findingId: null });
      }
      out.push({ text: text.slice(start, range.end), findingId: range.id });
      at = range.end;
    }
    if (at < text.length) {
      out.push({ text: text.slice(at), findingId: null });
    }
    return out;
  }

  /**
   * Work out what a finished review turn means for the page.
   *
   * :param text: The agent's final text.
   * :param declined: True when the visitor declined the consent card during the turn.
   * :param termsText: The terms text Brightloan holds.
   * :return: {status, ...}. "declined" and "unavailable" carry a message and no findings.
   *   "reviewed" carries plain, findings, notFound and removed.
   */
  static interpret(text, declined, termsText) {
    const answer = String(text ?? "").trim();
    if (declined || /^The user declined/i.test(answer)) {
      return { status: "declined", message: "You declined, so the review was not run and nothing was sent to Lucid. The sign-up form works as before." };
    }
    const { plain, data } = Review.extract(answer);
    if (!data) {
      return { status: "unavailable", message: Review.UNAVAILABLE };
    }
    const prepared = Review.prepare(data, termsText);
    return { status: "reviewed", plain, ...prepared };
  }

  /**
   * What the page says when Lucid gave no usable review.
   */
  static UNAVAILABLE = "The Lucid review is unavailable right now, so it was not run. You can still read the terms and use the sign-up form.";

  /**
   * Turn a failed turn into a message for the visitor.
   *
   * :param error: The error from the runtime.
   * :return: {status: "error" or "unavailable", message}.
   */
  static explainError(error) {
    const message = String(error?.message || error || "");
    if (/failed to fetch|couldn.t connect|network|offline|cors|Error from/i.test(message)) {
      return { status: "unavailable", message: Review.UNAVAILABLE };
    }
    if (/401|403|unauthori[sz]ed|api key|provider key/i.test(message)) {
      return { status: "error", message: "The model provider did not accept your key. Check it in AI model settings." };
    }
    return { status: "error", message: `The review did not finish. ${message.slice(0, 200)}`.trim() };
  }
}
