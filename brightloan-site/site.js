// Mounts the assistant in the page. app.js loads this module.
// Brightloan has no action the assistant can use to change anything: get_terms_text only
// reads. Submitting the sign-up form is done by the visitor on the page and has its own
// confirmation dialog (app.js, signup.js), so the runtime's irreversible-action dialog is
// not used. The runtime's own consent card asks before Lucid is contacted.

/**
 * Boots the browser runtime in the page's assistant section.
 */
export class AssistantMount {
  /**
   * The first chat message once the visitor has a key.
   */
  static GREETING = "I can answer questions about the Brightloan terms, quoting them, and ask Lucid to review them for risky clauses if you agree. I cannot sign you up or accept the terms: only you can, on the page.";

  /**
   * The status line when no key is saved: what to do and where. The form works without it.
   */
  static NO_KEY_TEXT = "The assistant needs your own AI model key. Select Open model settings, then connect Otari or OpenRouter, or paste a key. The sign-up form works without it.";

  /**
   * The last consent answer for the Lucid card, so the page can say a review was declined.
   */
  static lastConsent = null;

  /**
   * Boot the runtime and report the result in the status line.
   *
   * :return: The runtime engine, or null when boot failed.
   */
  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      const needsKey = AssistantMount.needsKey(booted.engine);
      AssistantMount.showKeyState(status, needsKey, AssistantMount.NO_KEY_TEXT);
      if (!needsKey) {
        AssistantMount.greet();
      }
      return booted.engine;
    } catch (error) {
      // The page must keep working without the assistant.
      status.textContent = "The assistant could not load. You can still read the terms and sign up.";
      AssistantMount.bootError = error;
      return null;
    }
  }

  /**
   * Open the runtime's model settings, scroll them into view and focus the key field, so
   * the settings are never hidden behind a collapsed panel.
   */
  static openSettings() {
    const details = document.querySelector("#agent-app .ns-settings");
    if (details) {
      details.open = true;
      if (typeof details.scrollIntoView === "function") {
        details.scrollIntoView({ block: "start" });
      }
    }
    const key = document.querySelector("#ns-key");
    if (key) {
      key.focus();
    }
  }

  /**
   * Set the status line and the settings button for the visitor's key state.
   *
   * :param status: The status line element.
   * :param needsKey: True when no key is saved.
   * :param noKeyText: The call to action shown when no key is saved.
   */
  static showKeyState(status, needsKey, noKeyText) {
    status.textContent = needsKey ? noKeyText : "Assistant connected to this page.";
    const button = document.querySelector("#open-settings");
    if (button) {
      button.textContent = needsKey ? "Open model settings" : "Model settings";
      button.className = needsKey ? "primary" : "secondary";
    }
  }

  /**
   * Wire the "Open model settings" button. Runs before the runtime boots, so the button
   * works as soon as the page loads, and does nothing harmful if boot failed.
   */
  static wireSettingsButton() {
    const button = document.querySelector("#open-settings");
    if (button) {
      button.addEventListener("click", AssistantMount.openSettings);
    }
  }

  /**
   * Say whether the chat has no key yet. The same test as the runtime's "API key
   * required" badge in runtime/ui.js.
   *
   * :param engine: The runtime engine.
   * :return: True when a key is needed and missing.
   */
  static needsKey(engine) {
    if (!engine) {
      return true;
    }
    return !engine.mockLLM && !engine.publisherFundedLLM && (!engine.byokKey || engine.byokKey === "demo");
  }

  /**
   * Replace the runtime's general first chat message with GREETING.
   */
  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = AssistantMount.GREETING;
    }
  }

  /**
   * Ask the visitor, with the runtime's consent card, whether to contact Lucid. Focus the
   * card while it waits, then put focus back in the chat. The answer is kept in
   * lastConsent.
   *
   * :param info: What the card shows: the partner's label and host and the request.
   * :return: "allow", "always" or "decline".
   */
  static async consent(info) {
    // defaultConsent() adds the card at once. The card has no role, and the stylesheet
    // hides the status line while it waits, so name the card and focus its title.
    const answer = AssistantMount.defaultConsent(info);
    AssistantMount.focusConsentCard();
    const decision = await answer;
    AssistantMount.lastConsent = decision;
    AssistantMount.keepFocusInChat();
    return decision;
  }

  /**
   * Name the newest consent card after its title, for screen readers. Move focus to that
   * title when focus is in the chat or on the page body, not from the page's own form.
   */
  static focusConsentCard() {
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    const title = card ? card.querySelector(".ns-consent-title") : null;
    if (!title) {
      return;
    }
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    // A visitor typing in the page's own form keeps focus, and their keystrokes.
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("#agent-app")) {
      return;
    }
    // Enter cannot activate a title, so a stray Enter answers nothing.
    title.tabIndex = -1;
    title.focus();
  }

  /**
   * Put focus back in the chat input when the consent card left it on the page body.
   */
  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

if (typeof window !== "undefined") {
  AssistantMount.wireSettingsButton();
}
