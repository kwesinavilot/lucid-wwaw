// The settings page script under a DOM stand-in: the status card, the forced-open panel
// and the test button's loading, success and error states.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { StubDocument } from "./stub_document.mjs";
import { StubElement } from "./stub_element.mjs";

const html = await readFile(new URL("../settings.html", import.meta.url), "utf8");
const document = StubDocument.fromHtml(html);
const details = new StubElement("details");
details.open = false;
const advanced = new StubElement("details");
advanced.open = false;
const anchor = new StubElement("div");
anchor.after = (node) => { anchor.placed = node; };
document.provide("#agent-app .ns-settings", [details]);
document.provide("#agent-app .ns-settings-advanced", [advanced]);
document.provide("#agent-app .ns-start-actions", [anchor]);
globalThis.document = document;
const { AssistantMount } = await import("../site.js");
const SECRET = "sk-secret-value-123";
AssistantMount.engine = {
  byokKey: SECRET,
  modelOverride: "",
  callerModel: () => "alibaba/qwen3.8-flash",
  top: { llm: { baseUrl: "https://api.otari.ai/v1", async chat() { return { toolCalls: [{ name: "lucid_ping" }] }; } } },
};
await import("../settings.js");
const el = (id) => document.getElementById(id);
const run = () => el("settings-test").handlers.click[0]();

test("the panel and its Advanced section are forced open and the test area sits beside the key buttons", () => {
  assert.equal(details.open, true);
  assert.equal(advanced.open, true);
  assert.equal(anchor.placed, el("settings-test-area"));
});

test("the Current setup card shows host, model and key state, never the key", () => {
  assert.equal(el("current-provider").textContent, "api.otari.ai");
  assert.equal(el("current-model").textContent, "alibaba/qwen3.8-flash");
  assert.equal(el("current-key").textContent, "Key saved in this browser");
  for (const id of ["current-provider", "current-model", "current-key"]) {
    assert.ok(!el(id).textContent.includes(SECRET));
  }
});

test("the test button shows loading, then success", async () => {
  const pending = run();
  assert.equal(el("settings-test-result").dataset.state, "loading");
  assert.equal(el("settings-test").disabled, true);
  await pending;
  assert.equal(el("settings-test-result").dataset.state, "ok");
  assert.equal(el("settings-test").disabled, false);
});

test("the test button shows an error state with no key, and for a failing model", async () => {
  const engine = AssistantMount.engine;
  engine.byokKey = "";
  await run();
  assert.equal(el("settings-test-result").dataset.state, "error");
  assert.match(el("settings-test-result").textContent, /Add a key first/);
  engine.byokKey = SECRET;
  engine.top.llm.chat = async () => { throw new Error("401 unauthorized"); };
  await run();
  assert.equal(el("settings-test-result").dataset.state, "error");
  assert.equal(el("settings-test").disabled, false);
  assert.equal(el("current-key").textContent, "Key saved in this browser");
});
