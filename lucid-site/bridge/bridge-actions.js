// The two reads Lucid shares with the Brightloan demo site, through Lucid's action bridge.
// When another site's assistant runs Lucid's network, the bridge loads this file in a
// hidden frame on Lucid's origin. The frame has no page and no agreement: the caller sends
// the text with each call, and it is used for that call only. Nothing here keeps, stores or
// logs it. The page's own get_agreement and list_sections are not shared.
//
// Carrying limit: the runtime refuses an action request or result over 64 KB of JSON
// (runtime/actions.js, cloneData). A 60,000-character agreement carries only when its JSON
// form stays under that, which text with many quotes or line breaks may not. See
// docs/bridge-limits.md for the measured limit and the fallback.
import { AgreementReads } from "../agreement-reads.js";
import { DEFAULT_MAX_CHARS } from "../verify-quotes.js";

/**
 * Shares Lucid's search and quote check with the sites that call its network.
 */
class BridgeActions {
  /**
   * The sites allowed to call these reads, as exact origins with the port.
   * Replace with the hosted Brightloan origin before deploying (docs/deployment.md).
   * Never "*": the text a caller sends is a private agreement.
   */
  static CALLERS = [
    "http://localhost:8081",
  ];

  /**
   * Register the shared reads.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.verifyQuotesAction());
    actions.register(BridgeActions.searchTextAction());
  }

  /**
   * The argument that carries the agreement text for one call.
   *
   * :return: The schema of the text argument.
   */
  static textSchema() {
    return {
      type: "string",
      minLength: 1,
      maxLength: DEFAULT_MAX_CHARS,
      description: "The agreement text, exactly as it was sent to you in the request. Used for this call only.",
    };
  }

  /**
   * Describe the shared quote check.
   *
   * :return: The action definition.
   */
  static verifyQuotesAction() {
    return {
      name: "verify_quotes",
      description: "Check that each quote really appears in the agreement text you pass in text, word for word (case, spacing and curly quotes are ignored; a quote under 25 characters is refused). Returns found true or false for every id, with the section. Call it once with every quote before you report findings, and drop each one that is not found. Changes nothing and keeps nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["text", "quotes"],
        properties: {
          text: BridgeActions.textSchema(),
          quotes: {
            type: "array",
            minItems: 1,
            maxItems: 40,
            description: "The quotes to check, each copied from the agreement.",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["id", "text"],
              properties: {
                id: { type: "string", maxLength: 40, description: "The finding id the quote belongs to." },
                text: { type: "string", maxLength: 2000, description: "The quote, copied exactly." },
              },
            },
          },
        },
      },
      execute: BridgeActions.verify,
    };
  }

  /**
   * Check quotes against the text passed with the call.
   *
   * :param args: {text, quotes}.
   * :return: {ok, results, foundCount}.
   */
  static verify(args) {
    return AgreementReads.verify(args.text, args.quotes);
  }

  /**
   * Describe the shared search.
   *
   * :return: The action definition.
   */
  static searchTextAction() {
    return {
      name: "search_text",
      description: "Find where a word or phrase appears in the agreement text you pass in text, ignoring case, spacing and curly quotes. Returns up to max matches with the section id and a snippet of the exact words around it. Changes nothing and keeps nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["text", "query"],
        properties: {
          text: BridgeActions.textSchema(),
          query: { type: "string", minLength: 2, maxLength: 200, description: "The word or phrase to find." },
          max: { type: "integer", minimum: 1, maximum: AgreementReads.MAX_MATCHES, description: "Most matches to return. Default 5." },
        },
      },
      execute: BridgeActions.search,
    };
  }

  /**
   * Search the text passed with the call.
   *
   * :param args: {text, query, max?}.
   * :return: {ok, matches}.
   */
  static search(args) {
    return AgreementReads.search(args.text, args.query, args.max);
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
export { BridgeActions };
