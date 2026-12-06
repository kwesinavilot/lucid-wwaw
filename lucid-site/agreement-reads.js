// Pure reads over agreement text, shared by the page's actions (site-actions.js, text from
// memory) and the bridge's actions (bridge/bridge-actions.js, text passed per call).
// Nothing here keeps, stores or logs the text it is given.
import { normalize, splitSections, verifyQuotes } from "./verify-quotes.js";

/**
 * Search and verify functions that take the text as an argument.
 */
export class AgreementReads {
  /**
   * The most matches one search returns.
   */
  static MAX_MATCHES = 5;

  /**
   * Find where a phrase appears, ignoring case, spacing and curly quotes.
   *
   * :param text: The agreement text.
   * :param query: The phrase.
   * :param max: The most matches to return, at most MAX_MATCHES.
   * :return: {ok, matches: [{section, start, end, snippet}]}, or {ok: false, reason}.
   */
  static search(text, query, max) {
    const needle = normalize(query).text;
    if (needle.length < 2) {
      return { ok: false, reason: "The query is empty.", field: "query" };
    }
    const limit = Math.min(max || AgreementReads.MAX_MATCHES, AgreementReads.MAX_MATCHES);
    const haystack = normalize(text);
    const sections = splitSections(text);
    const matches = [];
    let from = 0;
    while (matches.length < limit) {
      const at = haystack.text.indexOf(needle, from);
      if (at < 0) {
        break;
      }
      const start = haystack.starts[at];
      const end = haystack.ends[at + needle.length - 1];
      const section = sections.find((s) => s.start <= start && start < s.end);
      matches.push({
        section: section ? section.id : null,
        start,
        end,
        snippet: text.slice(Math.max(0, start - 120), Math.min(text.length, end + 120)),
      });
      from = at + needle.length;
    }
    return { ok: true, matches };
  }

  /**
   * Check quotes against the text.
   *
   * :param text: The agreement text.
   * :param quotes: [{id, text}].
   * :return: {ok, results: [{id, found, reason?, section?}], foundCount}.
   */
  static verify(text, quotes) {
    const results = verifyQuotes(text, quotes).map((r) => {
      const out = { id: r.id, found: r.found };
      if (r.reason) {
        out.reason = r.reason;
      }
      if (r.section) {
        out.section = r.section;
      }
      return out;
    });
    return { ok: true, results, foundCount: results.filter((r) => r.found).length };
  }
}
