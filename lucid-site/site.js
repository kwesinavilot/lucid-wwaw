// Mounts the assistant in the page and wires Lucid's consent card. Load with:
//   <script type="module" src="site.js"></script>   (index.html and settings.html load it
// through app.js and settings.js.)
// Lucid has no irreversible action, so the runtime's own confirmation dialog stays. The
// runtime asks consent only before another site's network is contacted; Lucid's own
// wording for that card is in consent-card.js.
import { ConsentCard } from "./consent-card.js";

/**
 * Boots the browser runtime in the page's assistant section.
 */
export class AssistantMount {
  /**
   * The first chat message once the visitor has a key.
   */
  static GREETING = "I read the agreement you loaded and can answer questions about it, quoting its words. I cannot say whether you should sign it.";

  /**
   * The last consent decision, for the page to explain a declined review.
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
      booted.engine.onConsent = AssistantMount.consent;
      const needsKey = AssistantMount.needsKey(booted.engine);
      status.textContent = needsKey
        ? "Assistant needs your AI provider key. Add it in AI model settings below."
        : "Assistant connected to this page.";
      if (!needsKey) {
        AssistantMount.greet();
      }
      return booted.engine;
    } catch (error) {
      // The page must keep working without the assistant: the sample and the agreement still show.
      status.textContent = "The assistant could not load. You can still read the agreement.";
      AssistantMount.bootError = error;
      return null;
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
   * Ask the visitor, with Lucid's consent card, whether another site's request may run.
   * The runtime allows the call when this returns nothing, so it always answers.
   *
   * :param info: What the runtime knows: the peer's label and origin, and the request.
   * :return: "allow", "always" or "decline".
   */
  static async consent(info) {
    const answer = await ConsentCard.ask(info);
    AssistantMount.lastConsent = answer;
    return answer;
  }
}

// Boot only in a browser. Node tests import this file to check the wording.
if (typeof window !== "undefined" && document.querySelector("#agent-app")) {
  await AssistantMount.start();
}
