// The Lucid page: loads an agreement into memory, runs the review through the runtime's
// network, and shows verified findings next to the agreement. The text is held only by
// agreement-store.js. This file never writes it to storage, the address or any log.
import { AgreementStore } from "./agreement-store.js";
import { Findings } from "./findings.js";
import { SAMPLE_LABEL, SAMPLE_TEXT } from "./sample-agreement.js";
import { RECORDED_AGREEMENT, RECORDED_ANSWER, RECORDED_LABEL, RECORDED_NOTICE } from "./recorded-sample.js";
import { AssistantMount } from "./site.js";
import { OtariConnect } from "./runtime/otari-connect.js";
import { OpenRouterConnect } from "./runtime/openrouter-connect.js";

/**
 * Controls the home and review views of index.html.
 */
class LucidPage {
  /**
   * The largest file the page reads, in bytes. The assistant reviews at most 60,000
   * characters; this only keeps the browser from reading a huge file.
   */
  static MAX_FILE_BYTES = 5 * 1024 * 1024;

  /**
   * The prompt that starts a review. The agreement itself is read by the agents through
   * the page's actions, so it is not in the prompt.
   */
  static REVIEW_REQUEST = "Review the agreement I loaded. Find the clauses that could cost me money or rights, explain each in plain words, check every quote, and finish with the JSON block.";

  /**
   * The last result shown, so "Show in agreement" can find a finding's range.
   */
  static shown = { findings: [] };

  /**
   * True while a review runs.
   */
  static busy = false;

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
   * Wire the page's controls and show the right view.
   */
  static init() {
    LucidPage.el("sample-btn").addEventListener("click", LucidPage.loadSample);
    LucidPage.el("recorded-btn").addEventListener("click", LucidPage.playRecorded);
    LucidPage.el("paste-btn").addEventListener("click", LucidPage.loadPasted);
    LucidPage.el("paste-clear-btn").addEventListener("click", LucidPage.clearPaste);
    LucidPage.el("file-input").addEventListener("change", LucidPage.onFileChosen);
    LucidPage.el("review-btn").addEventListener("click", LucidPage.runReview);
    LucidPage.el("clear-btn").addEventListener("click", LucidPage.clearAll);
    LucidPage.el("connect-otari").addEventListener("click", LucidPage.connectOtari);
    LucidPage.el("connect-openrouter").addEventListener("click", LucidPage.connectOpenRouter);
    const zone = LucidPage.el("drop-zone");
    zone.addEventListener("dragover", LucidPage.onDragOver);
    zone.addEventListener("dragleave", LucidPage.onDragLeave);
    zone.addEventListener("drop", LucidPage.onDrop);
    window.addEventListener("online", LucidPage.updateOnline);
    window.addEventListener("offline", LucidPage.updateOnline);
    window.addEventListener("hashchange", LucidPage.syncView);
    LucidPage.updateOnline();
    LucidPage.syncView();
    LucidPage.registerWorker();
  }

  /**
   * Register the service worker that keeps the page and the sample working offline.
   * A failure changes nothing: the page works online without it.
   */
  static registerWorker() {
    try {
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("sw.js").catch(() => {});
      }
    } catch (error) {
      // Blocked by the browser: the page works online without it.
    }
  }

  /**
   * Show the offline note when the browser says it has no connection.
   */
  static updateOnline() {
    LucidPage.el("offline-note").hidden = navigator.onLine !== false;
  }

  /**
   * Show the review view when an agreement is loaded and the address says so, otherwise Home.
   */
  static syncView() {
    const wantsReview = location.hash === "#review" && AgreementStore.has();
    LucidPage.el("view-home").hidden = wantsReview;
    LucidPage.el("view-review").hidden = !wantsReview;
    if (!wantsReview && location.hash === "#review") {
      history.replaceState(null, "", location.pathname + location.search);
    }
  }

  /**
   * Set a message under the home controls.
   *
   * :param text: The message.
   */
  static homeMessage(text) {
    LucidPage.el("home-message").textContent = text;
  }

  /**
   * Load the built-in sample and open the review view.
   */
  static loadSample() {
    LucidPage.openAgreement(SAMPLE_TEXT, SAMPLE_LABEL);
  }

  /**
   * Play the saved recording of Lucid reviewing the Brightloan terms. No model runs and no key
   * is needed. The page still checks every quote against the text it shows.
   */
  static playRecorded() {
    LucidPage.openAgreement(RECORDED_AGREEMENT, RECORDED_LABEL);
    const { plain, data } = Findings.extract(RECORDED_ANSWER);
    LucidPage.showResult(Findings.prepare(data, AgreementStore.text()), plain);
    LucidPage.setState("success", "");
    const note = LucidPage.el("recorded-note");
    note.textContent = RECORDED_NOTICE;
    note.hidden = false;
  }

  /**
   * Load the pasted text.
   */
  static loadPasted() {
    const text = LucidPage.el("paste-box").value;
    if (!text.trim()) {
      LucidPage.homeMessage("Paste some text first, or try the sample.");
      return;
    }
    LucidPage.openAgreement(text, "Pasted text");
  }

  /**
   * Empty the paste box.
   */
  static clearPaste() {
    LucidPage.el("paste-box").value = "";
    LucidPage.homeMessage("");
  }

  /**
   * Read a file the visitor chose.
   *
   * :param event: The change event of the file input.
   */
  static async onFileChosen(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = "";
    await LucidPage.readFile(file);
  }

  /**
   * Allow a drop on the drop zone.
   *
   * :param event: The dragover event.
   */
  static onDragOver(event) {
    event.preventDefault();
    LucidPage.el("drop-zone").classList.add("over");
  }

  /**
   * Remove the drop highlight.
   */
  static onDragLeave() {
    LucidPage.el("drop-zone").classList.remove("over");
  }

  /**
   * Read a dropped file.
   *
   * :param event: The drop event.
   */
  static async onDrop(event) {
    event.preventDefault();
    LucidPage.el("drop-zone").classList.remove("over");
    await LucidPage.readFile(event.dataTransfer && event.dataTransfer.files[0]);
  }

  /**
   * Read a .txt file into the agreement. A PDF gets a clear message instead.
   *
   * :param file: The File, or undefined.
   */
  static async readFile(file) {
    if (!file) {
      return;
    }
    const name = String(file.name || "");
    if (/\.pdf$/i.test(name) || file.type === "application/pdf") {
      LucidPage.homeMessage("PDF files are not read yet. Copy the text out of the PDF and paste it above, or save it as a .txt file.");
      return;
    }
    if (!/\.txt$/i.test(name) && file.type !== "text/plain") {
      LucidPage.homeMessage("Lucid reads .txt files. Paste the text instead, or save the file as .txt.");
      return;
    }
    if (file.size > LucidPage.MAX_FILE_BYTES) {
      LucidPage.homeMessage("That file is larger than 5 MB. Paste the part you want reviewed.");
      return;
    }
    try {
      LucidPage.openAgreement(await file.text(), name);
    } catch (error) {
      LucidPage.homeMessage("The file could not be read. Paste its text instead.");
    }
  }

  /**
   * Put the text in memory and show the review view.
   *
   * :param text: The agreement text.
   * :param label: A short name for it.
   */
  static openAgreement(text, label) {
    const summary = AgreementStore.set(text, label);
    if (!summary.loaded) {
      LucidPage.homeMessage("That text is empty.");
      return;
    }
    LucidPage.homeMessage("");
    LucidPage.resetResults();
    LucidPage.renderAgreement([], null);
    LucidPage.showNotice(summary);
    LucidPage.updateStatus(0);
    location.hash = "#review";
    LucidPage.syncView();
    LucidPage.prepareReview();
  }

  /**
   * Decide the first state of the review view: no key, or ready.
   */
  static prepareReview() {
    LucidPage.el("review-btn").disabled = false;
    if (AssistantMount.needsKey(AssistantMount.engine)) {
      LucidPage.setState("nokey");
      return;
    }
    LucidPage.setState("ready", "Ready. Select Review this agreement to start.");
  }

  /**
   * Clear the findings area.
   */
  static resetResults() {
    LucidPage.shown = { findings: [] };
    LucidPage.el("findings-list").replaceChildren();
    LucidPage.el("not-found-list").replaceChildren();
    LucidPage.el("findings-wrap").hidden = true;
    LucidPage.el("removed-note").hidden = true;
    LucidPage.el("no-findings").hidden = true;
    LucidPage.el("summary-text").textContent = "";
    LucidPage.el("recorded-note").hidden = true;
  }

  /**
   * Show which states exist: only one of the state, no-key and error boxes at a time.
   *
   * :param kind: empty, ready, loading, streaming, success, nokey, error, declined.
   * :param text: The message, for the plain state box.
   */
  static setState(kind, text = "") {
    const box = LucidPage.el("state-box");
    box.dataset.state = kind;
    box.textContent = text;
    box.hidden = kind === "nokey" || kind === "error" || (kind === "success" && !text);
    LucidPage.el("no-key-box").hidden = kind !== "nokey";
    LucidPage.el("error-box").hidden = kind !== "error";
    LucidPage.el("review-btn").disabled = LucidPage.busy || !AgreementStore.has();
  }

  /**
   * Show a failure with its reason and next step.
   *
   * :param why: {title, detail} from Findings.explainError.
   * :param kind: The state name, "error" or "declined".
   */
  static showError(why, kind = "error") {
    LucidPage.el("error-title").firstElementChild.textContent = why.title;
    LucidPage.el("error-detail").textContent = why.detail;
    LucidPage.setState("error");
    LucidPage.el("state-box").dataset.state = kind;
  }

  /**
   * Show the model name, the characters reviewed and the verified count.
   *
   * :param verified: The number of verified findings.
   * :param total: The number of findings shown.
   */
  static updateStatus(verified, total = 0) {
    const engine = AssistantMount.engine;
    const model = engine ? engine.modelOverride || engine.callerModel() : "";
    const summary = AgreementStore.summary();
    LucidPage.el("status-line").textContent = `Model: ${model || "not set"}. Characters reviewed: ${summary.reviewedChars.toLocaleString("en-US")} of ${summary.length.toLocaleString("en-US")}. Verified: ${verified} of ${total}.`;
  }

  /**
   * Say when the agreement was cut at the size limit.
   *
   * :param summary: The AgreementStore summary.
   */
  static showNotice(summary) {
    const notice = LucidPage.el("truncation-notice");
    notice.hidden = !summary.truncated;
    if (summary.truncated) {
      const upTo = summary.lastSectionId ? `up to section ${summary.lastSectionId}` : "up to the cut point";
      notice.textContent = `Only part of this agreement was reviewed: the first ${summary.reviewedChars.toLocaleString("en-US")} of ${summary.length.toLocaleString("en-US")} characters, ${upTo}. The rest is shown dimmed and was not read.`;
    }
  }

  /**
   * Draw the agreement with its verified quotes highlighted.
   *
   * :param findings: Prepared findings with start and end.
   * :param activeId: The finding id to emphasise, or null.
   * :return: The active mark element, if any.
   */
  static renderAgreement(findings, activeId) {
    const root = LucidPage.el("agreement-text");
    const reviewed = AgreementStore.text();
    const nodes = [];
    let cursor = 0;
    let active = null;
    const ranges = findings.filter((f) => Number.isInteger(f.start)).sort((a, b) => a.start - b.start);
    for (const finding of ranges) {
      if (finding.start < cursor) {
        continue;
      }
      nodes.push(document.createTextNode(reviewed.slice(cursor, finding.start)));
      const mark = document.createElement("mark");
      mark.id = `mark-${finding.id}`;
      mark.textContent = reviewed.slice(finding.start, finding.end);
      if (finding.id === activeId) {
        mark.className = "active";
        active = mark;
      }
      nodes.push(mark);
      cursor = finding.end;
    }
    nodes.push(document.createTextNode(reviewed.slice(cursor)));
    const rest = AgreementStore.fullText().slice(reviewed.length);
    if (rest) {
      const tail = document.createElement("span");
      tail.className = "unreviewed";
      tail.textContent = rest;
      nodes.push(tail);
    }
    root.replaceChildren(...nodes);
    return active;
  }

  /**
   * Scroll to a finding's quote in the agreement and highlight it.
   *
   * :param id: The finding id.
   */
  static showInAgreement(id) {
    const finding = LucidPage.shown.findings.find((f) => f.id === id);
    if (!finding) {
      return;
    }
    const mark = LucidPage.renderAgreement(LucidPage.shown.findings, id);
    if (mark) {
      const calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      mark.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
      const pane = LucidPage.el("agreement-text");
      pane.focus({ preventScroll: true });
    }
  }

  /**
   * Draw one finding card.
   *
   * :param finding: A prepared finding.
   * :return: The list item.
   */
  static card(finding) {
    const item = document.createElement("li");
    item.className = "card";
    const head = document.createElement("div");
    head.className = "card-head";
    const sev = document.createElement("span");
    sev.className = `sev sev-${finding.severity}`;
    sev.textContent = `${finding.severity} risk`;
    const cat = document.createElement("span");
    cat.className = "cat";
    cat.textContent = Findings.CATEGORIES[finding.category];
    head.append(sev, cat);
    if (finding.section) {
      const sec = document.createElement("span");
      sec.className = "sec";
      sec.textContent = `Section ${finding.section}`;
      head.append(sec);
    }
    const verified = document.createElement("span");
    verified.className = "verified";
    verified.textContent = "Verified: found in the agreement";
    head.append(verified);
    const title = document.createElement("h3");
    title.textContent = finding.title;
    const plain = document.createElement("p");
    plain.textContent = finding.plain;
    const quote = document.createElement("blockquote");
    quote.textContent = finding.quote;
    const show = document.createElement("button");
    show.type = "button";
    show.className = "secondary";
    show.textContent = "Show in agreement";
    show.addEventListener("click", LucidPage.showInAgreement.bind(null, finding.id));
    item.append(head, title, plain, quote, show);
    return item;
  }

  /**
   * Show a prepared result: cards, the not-found list, notes and the status line.
   *
   * :param result: The output of Findings.prepare.
   * :param plain: The agent's plain text answer.
   */
  static showResult(result, plain) {
    LucidPage.shown = { findings: result.findings };
    LucidPage.el("findings-wrap").hidden = false;
    LucidPage.el("summary-text").textContent = plain;
    LucidPage.el("findings-list").replaceChildren(...result.findings.map(LucidPage.card));
    const note = LucidPage.el("removed-note");
    note.hidden = !result.removed;
    note.textContent = Findings.removedMessage(result.removed);
    LucidPage.el("no-findings").hidden = result.findings.length > 0;
    const list = LucidPage.el("not-found-list");
    const items = result.notFound.map((id) => {
      const li = document.createElement("li");
      li.textContent = Findings.CATEGORIES[id];
      return li;
    });
    if (!items.length) {
      const li = document.createElement("li");
      li.textContent = "Every category was found or not checked.";
      items.push(li);
    }
    list.replaceChildren(...items);
    LucidPage.renderAgreement(result.findings, null);
    LucidPage.updateStatus(result.findings.length, result.findings.length);
  }

  /**
   * Describe an event from the runtime's turn stream for the visitor.
   *
   * :param event: A stream event.
   * :return: A short status line, or an empty string.
   */
  static progressText(event) {
    const agent = event.source && event.source.agent;
    if (event.type === "agent.started" && agent === "clause_finder") {
      return "Finding risky clauses...";
    }
    if (event.type === "agent.started" && agent === "plain_explainer") {
      return "Writing plain-language explanations...";
    }
    if (event.type === "tool.started" && event.tool && event.tool.name === "website_verify_quotes") {
      return "Checking every quote against the agreement...";
    }
    if (event.type === "tool.started" && event.tool && event.tool.name === "website_list_sections") {
      return "Reading the agreement...";
    }
    return "";
  }

  /**
   * Run the review through the runtime and show the result.
   */
  static async runReview() {
    const engine = AssistantMount.engine;
    if (LucidPage.busy || !AgreementStore.has()) {
      return;
    }
    if (!engine) {
      LucidPage.showError({ title: "The assistant could not load", detail: "Reload the page. The agreement is only kept until you do, so load it again afterwards. If it keeps failing, check that your browser allows scripts from this site." });
      return;
    }
    if (AssistantMount.needsKey(engine)) {
      LucidPage.setState("nokey");
      return;
    }
    LucidPage.busy = true;
    LucidPage.resetResults();
    LucidPage.renderAgreement([], null);
    LucidPage.setState("loading", "Starting the review...");
    AssistantMount.lastConsent = null;
    try {
      let result = null;
      for await (const event of engine.streamTurn(LucidPage.REVIEW_REQUEST)) {
        const line = LucidPage.progressText(event);
        if (line) {
          LucidPage.setState("streaming", line);
        } else if (event.type === "agent.output.delta" && event.visibility !== "developer") {
          LucidPage.setState("streaming", "Writing the answer...");
        }
        if (event.type === "turn.completed") {
          result = event.result;
        }
      }
      if (!result) {
        throw new Error("The review ended without an answer.");
      }
      LucidPage.finish(result.text);
    } catch (error) {
      LucidPage.fail(error);
    } finally {
      LucidPage.busy = false;
      LucidPage.el("review-btn").disabled = !AgreementStore.has();
    }
  }

  /**
   * Turn the agent's final text into the page's result.
   *
   * :param text: The agent's answer.
   */
  static finish(text) {
    if (AssistantMount.lastConsent === "decline" || /^The user declined/i.test(String(text).trim())) {
      LucidPage.showError({ title: "You declined, so nothing was sent", detail: "The review did not run. Select Review this agreement to try again." }, "declined");
      return;
    }
    const { plain, data } = Findings.extract(text);
    if (!data) {
      LucidPage.showError(Findings.explainError("The model made no tool calls or did not return findings."));
      return;
    }
    const result = Findings.prepare(data, AgreementStore.text());
    LucidPage.showResult(result, plain);
    LucidPage.setState("success", "");
    const summary = AgreementStore.summary();
    if (summary.truncated) {
      LucidPage.showNotice(summary);
    }
  }

  /**
   * Show a failed review.
   *
   * :param error: The error from the runtime.
   */
  static fail(error) {
    LucidPage.showError(Findings.explainError(error));
  }

  /**
   * Forget the agreement and return to Home.
   */
  static clearAll() {
    AgreementStore.clear();
    LucidPage.resetResults();
    LucidPage.el("agreement-text").replaceChildren();
    history.replaceState(null, "", location.pathname + location.search);
    LucidPage.setState("empty", "No agreement is loaded. Go back to Home to load one.");
    LucidPage.syncView();
  }

  /**
   * Set a message in the no-key box.
   *
   * :param text: The message.
   */
  static connectMessage(text) {
    LucidPage.el("connect-message").textContent = text;
  }

  /**
   * Start the Otari sign-in. It leaves this page, so the browser drops the agreement from memory.
   */
  static async connectOtari() {
    await OtariConnect.connect(LucidPage.connectMessage);
  }

  /**
   * Start the OpenRouter sign-in. It leaves this page, so the browser drops the agreement from memory.
   */
  static async connectOpenRouter() {
    await OpenRouterConnect.connect(OpenRouterConnect.keyLabel("Lucid"), LucidPage.connectMessage);
  }
}

LucidPage.init();
export { LucidPage };
