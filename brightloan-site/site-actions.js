// Registers Brightloan's one action with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// get_terms_text is the only action. It reads the terms the page shows. The sign-up form is
// deliberately not an action: the assistant can neither tick the box nor submit the form.
// Only the visitor does that, on the page, after a confirmation dialog (signup.js).
import { TERMS_TEXT } from "./terms.js";
import { splitSections } from "./verify-quotes.js";

/**
 * Describes the action the assistant uses to read the terms.
 */
class SiteActions {
  /**
   * Register every action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.getTermsTextAction());
  }

  /**
   * Describe the read that returns the terms.
   *
   * :return: The action definition.
   */
  static getTermsTextAction() {
    return {
      name: "get_terms_text",
      description: "Read the full text of Brightloan's terms of service, exactly as the sign-up page shows it. It holds no visitor details: it never returns the name, email or amount typed into the form, and whether the terms were accepted. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.getTermsText,
    };
  }

  /**
   * Return the terms text.
   *
   * :return: {ok, text, length, sectionIds}.
   */
  static getTermsText() {
    return {
      ok: true,
      text: TERMS_TEXT,
      length: TERMS_TEXT.length,
      sectionIds: splitSections(TERMS_TEXT).map((s) => s.id),
    };
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
// Tests use the class directly.
export { SiteActions };
