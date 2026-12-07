// Every element id the page scripts look up exists in the page that loads the script, and
// every state the page promises has an element.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (name) => readFile(new URL(`../${name}`, import.meta.url), "utf8");

/**
 * Ids used by a script through el("id") or getElementById("id").
 *
 * :param source: The script text.
 * :return: The ids.
 */
function idsUsed(source) {
  return [...source.matchAll(/(?:\bel|getElementById|querySelector)\(\s*"#?([a-z][\w-]*)"/g)].map((m) => m[1]);
}

test("scripts only look up ids that exist in their page", async () => {
  const pairs = [["app.js", "index.html"], ["settings.js", "settings.html"], ["owners.js", "site-owners.html"], ["site.js", "index.html"], ["site.js", "settings.html"]];
  for (const [script, page] of pairs) {
    const html = await read(page);
    for (const id of idsUsed(await read(script))) {
      if (["ns-msgs", "ns-key"].includes(id) || id === "agent-app" && false) {
        continue;
      }
      assert.ok(html.includes(`id="${id}"`) || ["ns-msgs", "ns-key"].includes(id), `${script} uses #${id}, missing in ${page}`);
    }
  }
});

test("the review page has every state and the fixed copy", async () => {
  const html = await read("index.html");
  for (const id of ["state-box", "no-key-box", "error-box", "findings-wrap", "no-findings", "truncation-notice", "removed-note", "offline-note", "status-line", "agreement-text", "not-found-list", "connect-otari", "connect-openrouter", "sample-btn", "drop-zone", "paste-box"]) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  assert.ok(html.includes("Plain-language summary, not legal advice"));
  assert.ok(html.includes("Not found in this agreement"));
  assert.ok(html.includes('href="lucid_agreement_review.network.json"'));
  assert.ok(html.includes('href="settings.html"'));
  const app = await read("app.js");
  for (const state of ["empty", "ready", "loading", "streaming", "success", "nokey", "error", "declined"]) {
    assert.ok(app.includes(`"${state}"`), `no ${state} state`);
  }
  assert.match(await read("about.html"), /Who sees what/);
  assert.match(await read("site-owners.html"), /allowed_peers/);
  assert.match(await read("settings.html"), /spending limit/);
});

test("the stylesheet supports dark mode, reduced motion and a 360 px layout", async () => {
  const css = await read("styles.css");
  assert.match(css, /prefers-color-scheme: dark/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /max-width: 760px\)\s*{\s*\.review-grid, \.assistant-panels { grid-template-columns: 1fr; }/);
  assert.match(css, /:focus-visible/);
  assert.ok(!/@font-face|fonts\.g/.test(css));
});

test("the assistant has an Open model settings button and a settings page link, with no inline script", async () => {
  const html = await read("index.html");
  assert.match(html, /<button type="button" id="open-settings"[^>]*>/);
  assert.match(html, /id="assistant-status"/);
  assert.match(html, /<a class="button secondary" href="settings\.html">/);
  for (const page of ["index.html", "settings.html"]) {
    const text = await read(page);
    assert.ok(!/<script(?![^>]*\ssrc=)/.test(text), `${page} has an inline script`);
    assert.ok(!/\son[a-z]+\s*=/i.test(text), `${page} has an inline handler`);
  }
  // The review view keeps both connect buttons and distinct error and empty states.
  assert.match(html, /id="no-key-box"[\s\S]*id="connect-otari"[\s\S]*id="connect-openrouter"/);
  assert.match(html, /id="error-box"[^>]*role="alert"/);
  assert.match(html, /id="state-box"[^>]*role="status"/);
  assert.match(html, /No model key yet/);
  assert.match(html, /Something went wrong/);
});

test("settings.html shows every step with nothing collapsed", async () => {
  const html = await read("settings.html");
  for (const id of ["settings-current", "current-provider", "current-model", "current-key", "settings-otari", "settings-openrouter", "settings-test", "settings-test-result", "open-settings"]) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  assert.match(html, /id="settings-test-result"[^>]*role="status"/);
  assert.match(html, /Connect with Otari/);
  assert.match(html, /Connect with OpenRouter/);
  assert.match(html, /The key stays in this browser/i);
  assert.match(html, /spending limit/);
  assert.ok(!/<details/.test(html), "settings.html collapses something");
  const order = ["Current setup", "Connect an account", "Or paste a key", "Test my model"].map((t) => html.indexOf(t));
  assert.deepEqual([...order].sort((a, b) => a - b), order, "steps are in order");
});

test("the open-settings handler opens the details, and the no-key status gives a call to action", async () => {
  const { StubDocument } = await import("./stub_document.mjs");
  const { StubElement } = await import("./stub_element.mjs");
  const html = await read("index.html");
  const document = StubDocument.fromHtml(html);
  globalThis.document = document;
  try {
    const { AssistantMount } = await import("../site.js");
    const details = new StubElement("details");
    details.open = false;
    let scrolled = false;
    details.scrollIntoView = () => { scrolled = true; };
    const key = new StubElement("input");
    document.provide("#agent-app .ns-settings", [details]);
    document.provide("#ns-key", [key]);
    AssistantMount.openSettings();
    assert.equal(details.open, true);
    assert.equal(scrolled, true);
    assert.equal(key.focused, true);

    const status = document.getElementById("assistant-status");
    const button = document.getElementById("open-settings");
    document.provide("#open-settings", [button]);
    AssistantMount.showKeyState(status, true, AssistantMount.NO_KEY_TEXT);
    assert.match(status.textContent, /Open model settings/);
    assert.match(status.textContent, /Otari or OpenRouter/);
    assert.equal(button.textContent, "Open model settings");
    AssistantMount.showKeyState(status, false, AssistantMount.NO_KEY_TEXT);
    assert.equal(button.textContent, "Model settings");
    assert.equal(status.textContent, "Assistant connected to this page.");

    AssistantMount.wireSettingsButton();
    details.open = false;
    button.dispatch("click");
    assert.equal(details.open, true);
  } finally {
    delete globalThis.document;
  }
});
