// Builds (or with --check, verifies) both sites' generated files with the agentify-website
// skill's build_network.mjs, and the recorded sample files. The skill is vendored under
// .vendor/aw (see docs/deployment.md). Never edit the generated files by hand.
import { spawnSync } from "node:child_process";

const root = new URL("../", import.meta.url).pathname;
const skill = `${root}.vendor/aw/skills/agentify-website/scripts/build_network.mjs`;
const check = process.argv.includes("--check");
const sites = [
  ["lucid-site/lucid_agreement_review.hocon", "lucid-site/agent-manifest.json"],
  ["brightloan-site/brightloan_assistant.hocon", "brightloan-site/agent-manifest.json"],
];
const steps = [
  ...sites.map(([hocon, manifest]) => [skill, hocon, "--manifest", manifest, ...(check ? ["--check"] : [])]),
  [`${root}scripts/build-recorded-sample.mjs`, ...(check ? ["--check"] : [])],
];
let failed = false;
for (const args of steps) {
  const result = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8" });
  const lines = `${result.stdout}${result.stderr}`.split("\n").filter((l) => /^(OK|ERROR|WARNING|wrote|Out of date)/.test(l));
  console.log(`${result.status === 0 ? "ok" : "FAILED"}: ${args.slice(0, 2).map((a) => a.replace(root, "")).join(" ")}`);
  lines.forEach((l) => console.log(`  ${l}`));
  failed ||= result.status !== 0;
}
process.exit(failed ? 1 : 0);
