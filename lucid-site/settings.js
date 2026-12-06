// Model settings page: the runtime's settings panel plus Lucid's own connect and test buttons.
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
   * Test the saved model and key with a one-line prompt that has no agreement text.
   */
  static async test() {
    const engine = AssistantMount.engine;
    if (!engine || AssistantMount.needsKey(engine)) {
      SettingsPage.say("Add a key first, then test it.");
      return;
    }
    SettingsPage.say("Testing the model...");
    const model = engine.modelOverride || engine.callerModel();
    const outcome = await ModelTest.run(engine.top.llm, model);
    SettingsPage.say(`${outcome.title}. ${outcome.detail}`);
  }

  /**
   * Add the test button and wire the page.
   */
  static init() {
    document.getElementById("settings-otari").addEventListener("click", SettingsPage.otari);
    document.getElementById("settings-openrouter").addEventListener("click", SettingsPage.openrouter);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "secondary";
    button.id = "settings-test";
    button.textContent = "Test my model";
    button.addEventListener("click", SettingsPage.test);
    document.getElementById("settings-openrouter").after(button);
  }
}

SettingsPage.init();
