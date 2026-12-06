// Holds the agreement the visitor loaded, in memory only.
// Nothing here writes to browser storage, cookies, the address bar or any log.
// The text is gone when the tab closes or reloads, by design (see about.html).
import { DEFAULT_MAX_CHARS, splitSections, truncateAtSection } from "./verify-quotes.js";

/**
 * The one agreement the page and the assistant's read actions share.
 *
 * The module variable below is the only place the text is kept.
 */
export class AgreementStore {
  /**
   * The current agreement, or null when none is loaded. Never export or serialise it.
   */
  static #current = null;

  /**
   * The most characters the assistant reviews.
   */
  static MAX_CHARS = DEFAULT_MAX_CHARS;

  /**
   * Load an agreement, cutting it at the last whole section that fits in MAX_CHARS.
   *
   * :param text: The agreement text.
   * :param label: A short name for the source, such as "Sample agreement" or a file name.
   * :return: The summary from summary().
   */
  static set(text, label = "") {
    const full = typeof text === "string" ? text.replace(/\r\n?/g, "\n") : "";
    if (!full.trim()) {
      AgreementStore.#current = null;
      return AgreementStore.summary();
    }
    const cut = truncateAtSection(full, AgreementStore.MAX_CHARS);
    AgreementStore.#current = {
      label: String(label || "").slice(0, 120),
      fullText: full,
      text: cut.text,
      truncated: cut.truncated,
      reviewedChars: cut.reviewedChars,
      lastSectionId: cut.lastSectionId,
      sections: splitSections(cut.text),
    };
    return AgreementStore.summary();
  }

  /**
   * Forget the agreement.
   */
  static clear() {
    AgreementStore.#current = null;
  }

  /**
   * Say whether an agreement is loaded.
   *
   * :return: True when one is.
   */
  static has() {
    return AgreementStore.#current !== null;
  }

  /**
   * The reviewed part of the agreement: the text the assistant can read.
   *
   * :return: The text, or an empty string when none is loaded.
   */
  static text() {
    return AgreementStore.#current ? AgreementStore.#current.text : "";
  }

  /**
   * The whole text the visitor loaded, including any part past the cap.
   *
   * :return: The text, or an empty string when none is loaded.
   */
  static fullText() {
    return AgreementStore.#current ? AgreementStore.#current.fullText : "";
  }

  /**
   * The sections of the reviewed text, with offsets into it.
   *
   * :return: A list of {id, heading, start, end}.
   */
  static sections() {
    return AgreementStore.#current ? AgreementStore.#current.sections.map((s) => ({ ...s })) : [];
  }

  /**
   * Describe the agreement without its text.
   *
   * :return: {loaded, label, length, reviewedChars, truncated, lastSectionId}.
   */
  static summary() {
    const c = AgreementStore.#current;
    if (!c) {
      return { loaded: false, label: "", length: 0, reviewedChars: 0, truncated: false, lastSectionId: null };
    }
    return {
      loaded: true,
      label: c.label,
      length: c.fullText.length,
      reviewedChars: c.reviewedChars,
      truncated: c.truncated,
      lastSectionId: c.lastSectionId,
    };
  }
}
