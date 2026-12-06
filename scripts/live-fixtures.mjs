// Opt-in live run of the five agreement fixtures on a real model. Manual step: it needs your
// own key and is never part of `npm test`. The key is read from the environment only and is
// never written to a file or printed.
//
//   LUCID_LIVE_KEY=<your Otari key> node scripts/live-fixtures.mjs
//   LUCID_LIVE_KEY=... LUCID_LIVE_BASE=https://api.otari.ai/api/v1 LUCID_LIVE_MODEL=alibaba/qwen3.8-flash node scripts/live-fixtures.mjs brightloan-terms
//
// It runs each fixture through Lucid's real network with the same checks as tests/fixtures.test.mjs.
import { LlmClient } from "../lucid-site/runtime/llm.js";
import { FIXTURE_NAMES, FixtureRunner } from "../tests/support/fixture-runner.mjs";

const key = process.env.LUCID_LIVE_KEY || "";
const base = process.env.LUCID_LIVE_BASE || "https://api.otari.ai/api/v1";
const model = process.env.LUCID_LIVE_MODEL || "alibaba/qwen3.8-flash";

if (!key) {
  console.error("Set LUCID_LIVE_KEY to your own key. This script is opt-in and the key is never stored.");
  process.exit(2);
}

const names = process.argv.length > 2 ? process.argv.slice(2) : FIXTURE_NAMES;
let failed = 0;
for (const name of names) {
  const fixture = await FixtureRunner.load(name);
  const inner = new LlmClient({ baseUrl: base, apiKey: key, mock: false });
  const calls = [];
  const llm = {
    async chat(request) {
      calls.push({ messages: Array.from(request.messages || []) });
      return inner.chat({ ...request, model });
    },
  };
  try {
    const outcome = await FixtureRunner.run(fixture, llm, { contextPatch: { modelOverride: model } });
    const problems = FixtureRunner.check(fixture, outcome, calls);
    if (problems.length) {
      failed += 1;
    }
    console.log(`${problems.length ? "FAIL" : "PASS"} ${name} (${calls.length} model calls)`);
    problems.forEach((p) => console.log(`  - ${p}`));
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${String(error.message || error).replaceAll(key, "[key]")}`);
  }
}
process.exit(failed ? 1 : 0);
