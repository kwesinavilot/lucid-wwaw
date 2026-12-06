// What Lucid's bridge shares: only two reads, only with the exact Brightloan origin, text
// passed per call, and how much text the runtime's transport can carry.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { cloneData, validateData } from "../runtime/actions.js";
import { BridgeActions } from "../bridge/bridge-actions.js";

const BRIGHTLOAN_ORIGIN = "http://localhost:8081";

/**
 * Collect the bridge's definitions.
 *
 * :return: A map of name to definition.
 */
async function shared() {
  const list = [];
  const loaded = await import("../bridge/bridge-actions.js");
  await loaded.registerActions({ register: list.push.bind(list) });
  return new Map(list.map((d) => [d.name, d]));
}

/**
 * Bridge checks.
 */
class BridgeTest {
  /**
   * Only verify_quotes and search_text are shared, both reads, both for Brightloan only.
   */
  static async testSharesOnlyTwoReadsWithBrightloan() {
    const defs = await shared();
    assert.deepEqual([...defs.keys()].sort(), ["search_text", "verify_quotes"]);
    for (const [name, def] of defs) {
      assert.equal(def.effect, "read", name);
      assert.equal(def.availability, "bridge", name);
      assert.deepEqual(def.callerOrigins, [BRIGHTLOAN_ORIGIN], name);
      assert.ok(!def.callerOrigins.includes("*"), `${name} must never be shared with every site`);
    }
    assert.deepEqual(BridgeActions.CALLERS, [BRIGHTLOAN_ORIGIN]);
  }

  /**
   * Names the bridge shares are in the manifest's agentTools, and get_agreement and
   * list_sections are not shared.
   */
  static async testSharedNamesAreInTheManifest() {
    const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
    const defs = await shared();
    for (const name of defs.keys()) {
      assert.ok(manifest.actions.agentTools.includes(name));
    }
    assert.ok(!defs.has("get_agreement"));
    assert.ok(!defs.has("list_sections"));
    const builtBridge = JSON.parse(await readFile(new URL("../bridge/agent-manifest.json", import.meta.url), "utf8"));
    assert.equal(builtBridge.actions.module, "./bridge-actions.js");
  }

  /**
   * The text comes with each call and is not kept: two calls with different text never mix.
   */
  static async testTextIsPerCall() {
    const defs = await shared();
    const verify = defs.get("verify_quotes");
    const quote = "We may change these terms at any time without telling you.";
    const first = await verify.execute({ text: `1. Changes\n${quote}`, quotes: [{ id: "a", text: quote }] });
    const second = await verify.execute({ text: "1. Other\nNothing relevant is written in this text at all.", quotes: [{ id: "a", text: quote }] });
    assert.equal(first.results[0].found, true);
    assert.equal(second.results[0].found, false);
    const search = await defs.get("search_text").execute({ text: "1. A\nThe fee is due monthly.", query: "FEE" });
    assert.equal(search.matches.length, 1);
    const source = await readFile(new URL("../bridge/bridge-actions.js", import.meta.url), "utf8");
    assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie|console\./.test(source));
  }

  /**
   * A 60,000-character agreement of plain prose passes the transport limit, which is 64 KB
   * of JSON. Text full of quotes or line breaks grows when written as JSON and may not.
   * This pins the measured limit that docs/bridge-limits.md reports.
   */
  static async testTransportCarriesSixtyThousandCharacters() {
    const defs = await shared();
    const verify = defs.get("verify_quotes");
    const prose = (await readFile(new URL("../../fixtures/very-long.txt", import.meta.url), "utf8")).slice(0, 60000);
    assert.equal(prose.length, 60000);
    const request = { type: "execute", name: "verify_quotes", requestId: "r1", args: { text: prose, quotes: [{ id: "f1", text: "We may change these terms at any time" }] } };
    assert.ok(JSON.stringify(request).length < 65536, "plain prose should fit");
    assert.doesNotThrow(() => cloneData(request));
    assert.doesNotThrow(() => validateData(verify.inputSchema, request.args));
    // The result is small too.
    assert.doesNotThrow(() => cloneData({ ok: true, value: verify.execute(request.args) }));
    // Text that escapes heavily does not fit: the caller's request is refused by the runtime.
    const heavy = { ...request, args: { ...request.args, text: prose.replace(/ /g, '"') } };
    assert.ok(JSON.stringify(heavy).length > 65536);
    assert.throws(() => cloneData(heavy), /exceeds 64 KB/);
    // The schema itself refuses more than 60,000 characters.
    assert.throws(() => validateData(verify.inputSchema, { ...request.args, text: prose + "x" }));
  }
}

for (const name of Object.getOwnPropertyNames(BridgeTest).filter((n) => n.startsWith("test"))) {
  test(name, BridgeTest[name]);
}
