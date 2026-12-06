// Reads the review agent's answer and prepares it for the page. Pure functions: no DOM,
// no storage, no logging. The page shows a finding as "Verified" only when this module
// found its quote in the agreement text itself, whatever the model said.
import { verifyQuotes } from "./verify-quotes.js";

/**
 * Turns the agent's final answer into cards, and a failure into a message for the visitor.
 */
export class Findings {
  /**
   * The risk categories, with the plain label the page shows.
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
   * The disclaimer the page always shows.
   */
  static DISCLAIMER = "Plain-language summary, not legal advice";

  /**
   * The model suggested when a model fails to make tool calls or errors out.
   */
  static SUGGESTED_MODEL = "alibaba/qwen3.8-flash";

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
      const data = Findings.parseJson(fences[i][1]);
      if (data) {
        return { plain: (text.slice(0, fences[i].index) + text.slice(fences[i].index + fences[i][0].length)).trim(), data };
      }
    }
    // A model may skip the fence: take the last object that has a findings list.
    const start = text.lastIndexOf('{"findings"');
    if (start >= 0) {
      const data = Findings.parseJson(text.slice(start));
      if (data) {
        return { plain: text.slice(0, start).trim(), data };
      }
    }
    return { plain: text.trim(), data: null };
  }

  /**
   * Parse a JSON object, or an object followed by other text.
   *
   * :param source: The candidate text.
   * :return: The object when it has a findings array, otherwise null.
   */
  static parseJson(source) {
    const trimmed = source.trim();
    for (let end = trimmed.length; end > 1; end = trimmed.lastIndexOf("}", end - 2) + 1) {
      if (end <= 0) {
        break;
      }
      try {
        const value = JSON.parse(trimmed.slice(0, end));
        if (value && typeof value === "object" && Array.isArray(value.findings)) {
          return value;
        }
        return null;
      } catch (error) {
        // Try a shorter prefix, in case text follows the object.
      }
    }
    return null;
  }

  /**
   * Clean the findings, check each quote against the agreement here, and sort.
   *
   * A finding whose quote is not in the agreement is removed and counted. A kept finding
   * gets verified true and the quote's range in the agreement text.
   *
   * :param data: The parsed JSON from extract().
   * :param agreementText: The reviewed agreement text.
   * :return: {findings, notFound, disclaimer, removed}.
   */
  static prepare(data, agreementText) {
    const raw = Array.isArray(data?.findings) ? data.findings : [];
    const cleaned = [];
    raw.forEach((item, index) => {
      if (!item || typeof item !== "object" || typeof item.quote !== "string") {
        return;
      }
      cleaned.push({
        id: String(item.id || `f${index + 1}`).slice(0, 40),
        category: Object.hasOwn(Findings.CATEGORIES, item.category) ? item.category : "fees",
        severity: Findings.SEVERITIES.includes(item.severity) ? item.severity : "medium",
        title: String(item.title || "Clause to read").slice(0, 120),
        plain: String(item.plain || "").slice(0, 600),
        quote: item.quote,
        section: item.section ? String(item.section).slice(0, 40) : "",
      });
    });
    const checks = verifyQuotes(agreementText, cleaned.map((f) => ({ id: f.id, text: f.quote })));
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
    findings.sort((a, b) => Findings.SEVERITIES.indexOf(a.severity) - Findings.SEVERITIES.indexOf(b.severity));
    const found = new Set(findings.map((f) => f.category));
    const notFound = (Array.isArray(data?.not_found) ? data.not_found : [])
      .filter((id) => Object.hasOwn(Findings.CATEGORIES, id) && !found.has(id));
    return { findings, notFound: [...new Set(notFound)], disclaimer: Findings.DISCLAIMER, removed };
  }

  /**
   * Describe how many findings were removed, in the words the spec fixes.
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
   * Turn a failed turn into a reason and a next step for the visitor.
   *
   * :param error: The error or message from the runtime.
   * :return: {kind, title, detail}, where kind is one of key, rate_limit, offline, no_tools, model.
   */
  static explainError(error) {
    const message = String(error?.message || error || "");
    const suggest = `Try the default model, ${Findings.SUGGESTED_MODEL}, in model settings.`;
    if (/401|403|unauthori[sz]ed|invalid api key|incorrect api key|api key|key is required|provider key/i.test(message)) {
      return { kind: "key", title: "The model provider did not accept the key", detail: `Check the key in model settings. ${suggest}` };
    }
    if (/429|rate.?limit|quota|too many requests/i.test(message)) {
      return { kind: "rate_limit", title: "The model provider is limiting requests", detail: `Wait a minute and try again, or pick another model. ${suggest}` };
    }
    if (/failed to fetch|couldn.t connect|network|offline|cors/i.test(message)) {
      return { kind: "offline", title: "Could not reach the model provider", detail: "Check your connection. The agreement is still here and nothing was kept elsewhere." };
    }
    if (/tool/i.test(message)) {
      return { kind: "no_tools", title: "This model did not use the reading tools", detail: `Lucid needs a model that can call tools. ${suggest}` };
    }
    return { kind: "model", title: "The review did not finish", detail: `${message.slice(0, 200)} ${suggest}`.trim() };
  }
}
