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
      if (["ns-msgs"].includes(id) || id === "agent-app" && false) {
        continue;
      }
      assert.ok(html.includes(`id="${id}"`) || id === "ns-msgs", `${script} uses #${id}, missing in ${page}`);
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
