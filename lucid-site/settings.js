// Model settings page: a status card, Lucid's own connect and test buttons, and the
// runtime's settings panel, kept open so nothing on this page is hidden.
import { AssistantMount } from "./site.js";
import { OtariConnect } from "./runtime/otari-connect.js";
import { OpenRouterConnect } from "./runtime/openrouter-connect.js";
import { ModelTest } from "./model-test.js";

/**
 * Wires the settings page's buttons.
 */
class SettingsPage {
  /**
   * Show a message under the connect buttons.
   *
   * :param text: The message.
   */
  static say(text) {
    document.getElementById("settings-message").textContent = text;
  }

  /**
   * Show the result of the model test, with a state the stylesheet can mark.
   *
   * :param state: "idle", "loading", "ok" or "error".
   * :param text: The message.
   */
  static sayTest(state, text) {
    const result = document.getElementById("settings-test-result");
    result.dataset.state = state;
    result.textContent = text;
  }

  /**
   * Start the Otari sign-in.
   */
  static async otari() {
    await OtariConnect.connect(SettingsPage.say);
  }

  /**
   * Start the OpenRouter sign-in.
   */
  static async openrouter() {
    await OpenRouterConnect.connect(OpenRouterConnect.keyLabel("Lucid"), SettingsPage.say);
  }

  /**
   * Fill the Current setup card from the engine. The key itself is never shown.
   */
  static refresh() {
    const engine = AssistantMount.engine;
    const set = (id, text) => { document.getElementById(id).textContent = text; };
    if (!engine) {
      set("current-provider", "Not loaded");
      set("current-model", "Not loaded");
      set("current-key", "The settings could not load. Reload the page.");
      return;
    }
    let host = "Not set";
    try {
      host = new URL(engine.top.llm.baseUrl).host || host;
    } catch (error) {
      host = String(engine.top?.llm?.baseUrl || host);
    }
    set("current-provider", host);
    let model = "Not set";
    try {
      model = engine.modelOverride || engine.callerModel() || model;
    } catch (error) {
      model = engine.modelOverride || model;
    }
    set("current-model", model);
    set("current-key", AssistantMount.needsKey(engine) ? "No key yet" : "Key saved in this browser");
  }

  /**
   * Refresh the card shortly after a click in the runtime's panel, which may have saved a key.
   */
  static refreshSoon() {
    setTimeout(SettingsPage.refresh, 600);
    setTimeout(SettingsPage.refresh, 2500);
  }

  /**
   * Keep the runtime's settings panel and its Advanced section open, hide its summary,
   * and put the test area beside its buttons.
   */
  static openPanel() {
    const details = document.querySelector("#agent-app .ns-settings");
    if (details) {
      details.open = true;
    }
    const advanced = document.querySelector("#agent-app .ns-settings-advanced");
    if (advanced) {
      advanced.open = true;
    }
    const anchor = document.querySelector("#agent-app .ns-start-actions");
    const area = document.getElementById("settings-test-area");
    if (anchor && typeof anchor.after === "function") {
      anchor.after(area);
    }
  }

  /**
   * Test the saved model and key with a one-line prompt that has no agreement text.
   */
  static async test() {
    const engine = AssistantMount.engine;
    if (!engine || AssistantMount.needsKey(engine)) {
      SettingsPage.sayTest("error", "Add a key first, then test it.");
      return;
    }
    const button = document.getElementById("settings-test");
    button.disabled = true;
    SettingsPage.sayTest("loading", "Testing the model...");
    try {
      const model = engine.modelOverride || engine.callerModel();
      const outcome = await ModelTest.run(engine.top.llm, model);
      SettingsPage.sayTest(outcome.ok ? "ok" : "error", `${outcome.title}. ${outcome.detail}`);
    } finally {
      button.disabled = false;
    }
  }

  /**
   * Wire the page. site.js has already booted the runtime when this runs.
   */
  static init() {
    document.getElementById("settings-otari").addEventListener("click", SettingsPage.otari);
    document.getElementById("settings-openrouter").addEventListener("click", SettingsPage.openrouter);
    document.getElementById("settings-test").addEventListener("click", SettingsPage.test);
    SettingsPage.openPanel();
    SettingsPage.refresh();
    const app = document.getElementById("agent-app");
    app.addEventListener("click", SettingsPage.refreshSoon);
  }
}

SettingsPage.init();
