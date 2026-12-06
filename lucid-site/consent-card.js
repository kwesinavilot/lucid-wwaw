// Lucid's own wording for the card that asks the visitor before another site's agent
// reads an agreement. The runtime's consent mechanism (engine.onConsent) calls it.
// The card is built with DOM methods and textContent only, never HTML strings.

/**
 * The consent card: who asks, what is sent, what is not sent, where it runs.
 */
export class ConsentCard {
  /**
   * The words on the card. Changing them changes what the visitor is told, so the
   * tests pin them.
   */
  static COPY = {
    title: "Allow this site to ask Lucid to review an agreement?",
    sent: "What is sent: the request text, including the agreement.",
    notSent: "What is not sent: your model key, your chat history or any private context.",
    where: "Where it runs: in this browser, on your model. Lucid's servers never see the text.",
    allowOnce: "Allow once",
    allowSite: "Allow for this site",
    decline: "Decline",
  };

  /**
   * Build the card's lines from what the runtime knows about the call.
   *
   * :param info: {peerLabel, peerOrigin, requestText} from the runtime.
   * :return: {title, asks, lines, request, buttons}, plain data.
   */
  static content(info) {
    const origin = String(info?.peerOrigin || info?.origin || "an unknown site");
    const request = String(info?.requestText || "").slice(0, 140);
    return {
      title: ConsentCard.COPY.title,
      asks: `Asked by: ${origin}`,
      lines: [ConsentCard.COPY.sent, ConsentCard.COPY.notSent, ConsentCard.COPY.where],
      request,
      buttons: [
        { label: ConsentCard.COPY.allowOnce, answer: "allow" },
        { label: ConsentCard.COPY.allowSite, answer: "always" },
        { label: ConsentCard.COPY.decline, answer: "decline" },
      ],
    };
  }

  /**
   * Show the card as a modal dialog and wait for the visitor's answer.
   *
   * :param info: What the runtime passes to onConsent.
   * :return: A promise of "allow", "always" or "decline". Escape declines.
   */
  static ask(info) {
    const content = ConsentCard.content(info);
    return new Promise((resolve) => {
      const dialog = document.createElement("dialog");
      dialog.className = "consent-card";
      dialog.setAttribute("aria-labelledby", "consent-title");
      const heading = document.createElement("h2");
      heading.id = "consent-title";
      heading.textContent = content.title;
      // Focus the heading, which Enter cannot activate, so a stray Enter answers nothing.
      heading.tabIndex = -1;
      heading.autofocus = true;
      dialog.append(heading);
      const asks = document.createElement("p");
      asks.className = "consent-origin";
      asks.textContent = content.asks;
      dialog.append(asks);
      for (const line of content.lines) {
        const p = document.createElement("p");
        p.textContent = line;
        dialog.append(p);
      }
      if (content.request) {
        const quote = document.createElement("blockquote");
        quote.textContent = content.request;
        dialog.append(quote);
      }
      const row = document.createElement("div");
      row.className = "consent-actions";
      for (const button of content.buttons) {
        const el = document.createElement("button");
        el.type = "button";
        el.textContent = button.label;
        if (button.answer === "decline") {
          el.className = "secondary";
        }
        el.addEventListener("click", dialog.close.bind(dialog, button.answer));
        row.append(el);
      }
      dialog.append(row);
      dialog.addEventListener("close", () => {
        dialog.remove();
        const answer = dialog.returnValue;
        resolve(answer === "allow" || answer === "always" ? answer : "decline");
      });
      document.body.append(dialog);
      dialog.showModal();
    });
  }
}
