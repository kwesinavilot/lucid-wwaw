// Static checks: CSP, no inline scripts, no third-party assets, no storage of the agreement,
// no old product name, and CORS only on public agent files.
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

const ROOT = new URL("../", import.meta.url);
const PAGES = ["index.html", "settings.html", "site-owners.html", "about.html"];
const OWN_JS = ["app.js", "settings.js", "owners.js", "site.js", "site-actions.js", "agreement-store.js", "agreement-reads.js", "findings.js", "consent-card.js", "model-test.js", "sample-agreement.js", "sw.js", "bridge/bridge-actions.js"];

/**
 * Reads a file from the site root.
 *
 * :param name: The relative path.
 * :return: The text.
 */
const read = (name) => readFile(new URL(name, ROOT), "utf8");

test("every page has the strict CSP, equal to the one in _headers, and no inline script", async () => {
  const headers = await read("_headers");
  for (const page of PAGES) {
    const html = await read(page);
    const csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1];
    assert.ok(csp, `${page} has no CSP`);
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /script-src 'self'(;|$)/);
    assert.ok(!/unsafe-eval|script-src[^;]*unsafe-inline/.test(csp));
    assert.match(csp, /require-trusted-types-for 'script'; trusted-types agentify-website/);
    assert.ok(headers.includes(`Content-Security-Policy: ${csp}; frame-ancestors 'none'`), `_headers differs from ${page}`);
    for (const m of html.matchAll(/<script\b([^>]*)>/g)) {
      assert.match(m[1], /src="[^"]+"/, `${page} has an inline script`);
    }
    assert.ok(!/\son[a-z]+="/.test(html), `${page} has an inline event handler`);
    assert.ok(!/<(link|script|img)[^>]+(?:src|href)="https?:/.test(html), `${page} loads a remote asset`);
  }
});

test("connect-src names only the LLM providers the runtime offers", async () => {
  const csp = /Content-Security-Policy" content="([^"]+)"/.exec(await read("index.html"))[1];
  const connect = /connect-src ([^;]+)/.exec(csp)[1].split(" ");
  assert.deepEqual(connect, ["'self'", "https://api.otari.ai", "https://eu.api.otari.ai", "https://otari.ai", "https://openrouter.ai", "https://generativelanguage.googleapis.com", "https://api.groq.com", "https://api.openai.com", "https://api.anthropic.com"]);
});

test("_headers gives CORS * only to public agent files and the sandbox worker its own CSP", async () => {
  const blocks = (await read("_headers")).split(/\n(?=\/)/).map((b) => b.split("\n").filter((l) => !l.startsWith("#")));
  const cors = blocks.filter((b) => b.join("\n").includes("Access-Control-Allow-Origin: *")).map((b) => b[0].trim()).sort();
  assert.deepEqual(cors, ["/.well-known/nsdeploy-agent.json", "/.well-known/nsdeploy.json", "/agent-manifest.json", "/agent-mcp.json", "/links.json", "/lucid_agreement_review.network.json"]);
  assert.match(await read("_headers"), /\/runtime\/sandbox-worker\.js\n  Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'/);
  assert.ok(!/frame-ancestors|X-Frame-Options/.test((await read("_headers")).split("/bridge/*")[1] || ""), "the bridge must stay frameable");
});

test("no analytics, no third-party script or font, no storage or logging of the agreement", async () => {
  for (const file of OWN_JS) {
    const src = await read(file);
    assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie|console\.|navigator\.sendBeacon|XMLHttpRequest/.test(src), `${file} stores, logs or beacons`);
    assert.ok(!/google-analytics|gtag|plausible|segment\.com|fonts\.googleapis|fonts\.gstatic/.test(src), file);
    assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML|document\.write|eval\(|new Function/.test(src), `${file} writes HTML or evaluates code`);
  }
  assert.ok(!/@import|url\(https?:/.test(await read("styles.css")));
  const app = await read("app.js");
  assert.ok(!/location\.(search|hash)\s*=[^=]*(text|Agreement)/.test(app), "the agreement must never go in the address");
  assert.ok(!/history\.(push|replace)State\([^)]*(text|Agreement)/.test(app));
});

test("the service worker caches no agent traffic and no authorised request", async () => {
  const sw = await read("sw.js");
  assert.match(sw, /request\.method !== "GET"/);
  assert.match(sw, /Authorization/);
});

test("no file in the site uses the old product name", async () => {
  const stack = [ROOT];
  while (stack.length) {
    const dir = stack.pop();
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.name === "runtime" || entry.name === "tests" || entry.name === "LICENSE-agentic-web") {
        continue;
      }
      const url = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
      if (entry.isDirectory()) {
        stack.push(url);
      } else if (!/\.(svg|woff2|png)$/.test(entry.name) && !/security\.test\.mjs$/.test(entry.name)) {
        assert.ok(!/spec[t]er|spec[t]re/i.test(await readFile(url, "utf8")), `${entry.name} uses the old name`);
      }
    }
  }
});

test("settings are saved by the runtime only; Lucid's own code writes nothing to storage", async () => {
  // The runtime's byok.js keeps settings inside try/catch; Lucid adds no storage of its own.
  const byok = await readFile(new URL("../runtime/byok.js", import.meta.url), "utf8");
  assert.match(byok, /try\s*{[^}]*localStorage/s);
});
