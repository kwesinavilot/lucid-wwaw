// The Brightloan page: shows the terms, runs the sign-up form and the "Review these terms"
// button, and shows Lucid's findings in Brightloan's own panel.
//
// Rules this file keeps:
// - The form is submitted only by the visitor, after a confirmation dialog (signup.js). No
//   code here, and no assistant action, ticks the terms box or submits.
// - The review request holds the terms and no form field. The page never reads the form
//   when it starts a review.
// - A finding is shown as "Verified" and highlighted only after review.js checked its quote
//   against the terms held here, whatever Lucid said.
import { TERMS_TEXT } from "./terms.js";
import { Review } from "./review.js";
import { RECORDED_ANSWER, RECORDED_NOTICE } from "./recorded-sample.js";
import { Signup } from "./signup.js";
import { LUCID_ORIGIN } from "./partner.js";
import { AssistantMount } from "./site.js";

/**
 * Controls index.html.
 */
export class BrightloanPage {
  /**
   * True while a review runs.
   */
  static busy = false;

  /**
   * The last review shown, so "Show in the terms" can find a finding's range.
   */
  static shown = { findings: [] };

  /**
   * Look up an element by id.
   *
   * :param id: The element id.
   * :return: The element.
   */
  static el(id) {
    return document.getElementById(id);
  }

  /**
   * Set the page up: the terms, the form, the review button and the link to Lucid.
   */
  static init() {
    BrightloanPage.renderTerms([]);
    BrightloanPage.el("lucid-link").href = `${LUCID_ORIGIN}/`;
    BrightloanPage.el("signup-form").addEventListener("submit", BrightloanPage.onSubmit);
    BrightloanPage.el("review-btn").addEventListener("click", BrightloanPage.runReview);
    BrightloanPage.el("recorded-btn").addEventListener("click", BrightloanPage.playRecorded);
  }

  /**
   * Show the terms, with a <mark> around each verified quote. Built with DOM methods and
   * textContent only.
   *
   * :param findings: Verified findings, each with id, start and end.
   */
  static renderTerms(findings) {
    const box = BrightloanPage.el("terms-text");
    const nodes = Review.segments(TERMS_TEXT, findings).map((segment) => {
      if (!segment.findingId) {
        return document.createTextNode(segment.text);
      }
      const mark = document.createElement("mark");
      mark.id = `quote-${segment.findingId}`;
      mark.textContent = segment.text;
      return mark;
    });
    box.replaceChildren(...nodes);
  }

  /**
   * Handle the form's submit event. This runs only when the visitor presses the submit
   * button or Enter in the form.
   *
   * :param event: The submit event.
   */
  static async onSubmit(event) {
    event.preventDefault();
    const values = BrightloanPage.readForm();
    BrightloanPage.clearErrors();
    const outcome = await Signup.submit(values, { confirm: BrightloanPage.confirmDialog });
    BrightloanPage.showSignup(outcome);
  }

  /**
   * Read the form fields. Only the visitor's own submit calls this.
   *
   * :return: {name, email, amount, accepted}.
   */
  static readForm() {
    return {
      name: BrightloanPage.el("name").value,
      email: BrightloanPage.el("email").value,
      amount: BrightloanPage.el("amount").value,
      accepted: BrightloanPage.el("accepted").checked === true,
    };
  }

  /**
   * Remove the last field errors and the last result.
   */
  static clearErrors() {
    for (const field of ["name", "email", "amount", "accepted"]) {
      BrightloanPage.el(`${field}-error`).textContent = "";
      BrightloanPage.el(field).removeAttribute("aria-invalid");
    }
  }

  /**
   * Show what happened to a submit.
   *
   * :param outcome: The result of Signup.submit().
   */
  static showSignup(outcome) {
    const box = BrightloanPage.el("signup-result");
    if (outcome.status === "invalid") {
      let first = null;
      for (const [field, message] of Object.entries(outcome.errors)) {
        BrightloanPage.el(`${field}-error`).textContent = message;
        BrightloanPage.el(field).setAttribute("aria-invalid", "true");
        first = first || field;
      }
      box.hidden = true;
      BrightloanPage.el(first).focus();
      return;
    }
    box.hidden = false;
    box.textContent = outcome.message;
    box.className = outcome.status === "submitted" ? "state ok" : "state";
  }

  /**
   * Ask the visitor to confirm the submit, with a modal dialog. Only a click on the confirm
   * button gives true. Escape and the other button give false. Focus starts on the heading,
   * which Enter cannot activate, so a stray Enter confirms nothing.
   *
   * :param details: Details by label, from Signup.details().
   * :return: A promise of true or false.
   */
  static confirmDialog(details) {
    return new Promise((resolve) => {
      const dialog = document.createElement("dialog");
      dialog.className = "assistant-review";
      dialog.setAttribute("aria-labelledby", "confirm-title");
      const heading = document.createElement("h2");
      heading.id = "confirm-title";
      heading.textContent = "Send your application?";
      heading.tabIndex = -1;
      heading.autofocus = true;
      const sentence = document.createElement("p");
      sentence.textContent = "We will send this application now. You cannot take it back.";
      const list = document.createElement("dl");
      for (const [label, value] of Object.entries(details)) {
        const term = document.createElement("dt");
        term.textContent = label;
        const description = document.createElement("dd");
        description.textContent = String(value);
        list.append(term, description);
      }
      const confirm = document.createElement("button");
      confirm.type = "button";
      confirm.className = "primary";
      confirm.textContent = "Send my application";
      confirm.addEventListener("click", dialog.close.bind(dialog, "confirm"));
      const decline = document.createElement("button");
      decline.type = "button";
      decline.className = "secondary assistant-decline";
      decline.textContent = "Don't send";
      decline.addEventListener("click", dialog.close.bind(dialog, "decline"));
      dialog.addEventListener("close", () => {
        dialog.remove();
        resolve(dialog.returnValue === "confirm");
      });
      dialog.append(heading, sentence, list, confirm, decline);
      document.body.append(dialog);
      dialog.showModal();
    });
  }

  /**
   * Run the review through the runtime's network and show the result.
   */
  static async runReview() {
    const engine = AssistantMount.engine;
    if (BrightloanPage.busy) {
      return;
    }
    BrightloanPage.resetReview();
    if (!engine) {
      BrightloanPage.showReviewError({ status: "error", message: "The assistant could not load, so the review was not run. Reload the page to try again. You can still read the terms and sign up." });
      return;
    }
    if (AssistantMount.needsKey(engine)) {
      BrightloanPage.showReviewError({ status: "error", message: "Add your AI model key in the settings below to run a review. The sign-up form works without it." });
      return;
    }
    BrightloanPage.busy = true;
    BrightloanPage.el("review-btn").disabled = true;
    BrightloanPage.setState("Starting the review...");
    AssistantMount.lastConsent = null;
    try {
      let result = null;
      for await (const event of engine.streamTurn(Review.REQUEST)) {
        if (event.type === "turn.completed") {
          result = event.result;
          continue;
        }
        BrightloanPage.setState(BrightloanPage.progressText(event));
      }
      if (!result) {
        throw new Error("The review ended without an answer.");
      }
      BrightloanPage.finish(result.text);
    } catch (error) {
      BrightloanPage.showReviewError(Review.explainError(error));
    } finally {
      BrightloanPage.busy = false;
      BrightloanPage.el("review-btn").disabled = false;
    }
  }

  /**
   * Play the saved recording of Lucid's review of these terms. No model runs, no key is needed
   * and nothing is sent to Lucid. Every quote is still checked against the terms on this page.
   */
  static playRecorded() {
    BrightloanPage.resetReview();
    BrightloanPage.showResult(Review.interpret(RECORDED_ANSWER, false, TERMS_TEXT));
    const note = BrightloanPage.el("recorded-note");
    note.textContent = RECORDED_NOTICE;
    note.hidden = false;
  }

  /**
   * A short line for a streaming event, or the last line again for events that say nothing.
   *
   * :param event: A runtime stream event.
   * :return: The line to show.
   */
  static progressText(event) {
    const type = String(event?.type || "");
    if (/consent|peer|remote/i.test(type)) {
      return "Waiting for your answer, or for Lucid...";
    }
    if (type === "agent.output.delta") {
      return "Writing the answer...";
    }
    return BrightloanPage.lastLine || "Working on the review...";
  }

  /**
   * Show a progress line in the status box.
   *
   * :param line: The text.
   */
  static setState(line) {
    BrightloanPage.lastLine = line;
    const box = BrightloanPage.el("review-state");
    box.hidden = false;
    box.textContent = line;
  }

  /**
   * Hide the last review's result, error and progress, and take its marks off the terms.
   */
  static resetReview() {
    BrightloanPage.shown = { findings: [] };
    BrightloanPage.lastLine = "";
    for (const id of ["review-state", "review-error", "review-result", "removed-note", "no-findings", "recorded-note"]) {
      BrightloanPage.el(id).hidden = true;
    }
    BrightloanPage.el("findings-list").replaceChildren();
    BrightloanPage.el("not-found-list").replaceChildren();
    BrightloanPage.renderTerms([]);
  }

  /**
   * Turn the agent's final text into what the page shows.
   *
   * :param text: The agent's answer.
   */
  static finish(text) {
    const outcome = Review.interpret(text, AssistantMount.lastConsent === "decline", TERMS_TEXT);
    BrightloanPage.el("review-state").hidden = true;
    if (outcome.status !== "reviewed") {
      BrightloanPage.showReviewError(outcome);
      return;
    }
    BrightloanPage.showResult(outcome);
  }

  /**
   * Say the review was not run, or failed, and nothing else changes.
   *
   * :param outcome: {status, message}.
   */
  static showReviewError(outcome) {
    BrightloanPage.el("review-state").hidden = true;
    const box = BrightloanPage.el("review-error");
    box.hidden = false;
    box.textContent = outcome.message;
    box.dataset.status = outcome.status;
  }

  /**
   * Show verified findings in the panel and mark their quotes in the terms.
   *
   * :param outcome: {plain, findings, notFound, removed} from Review.interpret().
   */
  static showResult(outcome) {
    BrightloanPage.shown = outcome;
    BrightloanPage.el("review-result").hidden = false;
    const removed = Review.removedMessage(outcome.removed);
    BrightloanPage.el("removed-note").hidden = !removed;
    BrightloanPage.el("removed-note").textContent = removed;
    BrightloanPage.el("summary-text").textContent = outcome.plain;
    BrightloanPage.el("no-findings").hidden = outcome.findings.length > 0;
    BrightloanPage.el("findings-list").replaceChildren(...outcome.findings.map(BrightloanPage.card));
    BrightloanPage.el("not-found-list").replaceChildren(...outcome.notFound.map((id) => {
      const item = document.createElement("li");
      item.textContent = Review.CATEGORIES[id];
      return item;
    }));
    BrightloanPage.renderTerms(outcome.findings);
  }

  /**
   * Build one finding card with DOM methods and textContent only.
   *
   * :param finding: A verified finding.
   * :return: The list item.
   */
  static card(finding) {
    const item = document.createElement("li");
    item.className = "card";
    const head = document.createElement("div");
    head.className = "card-head";
    const severity = document.createElement("span");
    severity.className = `sev sev-${finding.severity}`;
    severity.textContent = finding.severity;
    const category = document.createElement("span");
    category.className = "cat";
    category.textContent = Review.CATEGORIES[finding.category];
    const section = document.createElement("span");
    section.className = "sec";
    section.textContent = finding.section ? `Section ${finding.section}` : "";
    const verified = document.createElement("span");
    verified.className = "verified";
    verified.textContent = "Verified in these terms";
    head.append(severity, category, section, verified);
    const title = document.createElement("h3");
    title.textContent = finding.title;
    const plain = document.createElement("p");
    plain.textContent = finding.plain;
    const quote = document.createElement("blockquote");
    quote.textContent = finding.quote;
    const show = document.createElement("button");
    show.type = "button";
    show.className = "secondary show-btn";
    show.textContent = "Show in the terms";
    show.addEventListener("click", BrightloanPage.showInTerms.bind(null, finding.id));
    item.append(head, title, plain, quote, show);
    return item;
  }

  /**
   * Scroll to a finding's quote in the terms and mark it active.
   *
   * :param id: The finding id.
   */
  static showInTerms(id) {
    for (const finding of BrightloanPage.shown.findings) {
      const mark = document.getElementById(`quote-${finding.id}`);
      if (mark) {
        mark.classList.toggle("active", finding.id === id);
        if (finding.id === id) {
          mark.scrollIntoView({ block: "center" });
        }
      }
    }
  }
}

// Start only in a browser. Node tests import this file to reach the class.
if (typeof window !== "undefined" && document.querySelector("#agent-app")) {
  BrightloanPage.init();
  await AssistantMount.start();
}
