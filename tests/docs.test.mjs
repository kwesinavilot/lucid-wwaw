// The submission documents exist, say what the rules require, and follow the writing rules.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { promisify } from "node:util";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

/**
 * Document checks.
 */
class DocsTest {
  /**
   * The repository has no em dash and no old product name outside the vendored files.
   */
  static async testWritingRules() {
    const run = promisify(execFile);
    const { stdout } = await run(process.execPath, ["scripts/check-text.mjs"], { cwd: new URL("../", import.meta.url) });
    assert.match(stdout, /^OK/);
  }

  /**
   * The submission text says what the rules ask for.
   */
  static async testSubmissionStatements() {
    const text = await read("docs/submission.md");
    assert.match(text, /existed before this challenge as a Kiroween browser extension/);
    assert.match(text, /agent network, the manifest, the Brightloan site and the cross-site flow described here were built during the submission period/);
    for (const shared of ["verify-quotes", "fixtures", "Brightloan example"]) {
      assert.ok(text.includes(shared), shared);
    }
    assert.match(text, /Potential impact/i);
    assert.match(text, /exists for judging only/);
    assert.match(text, /The design is bring your own key/);
  }

  /**
   * The README tells a judge what it is, the privacy table, how to run and its limits.
   */
  static async testReadme() {
    const text = await read("README.md");
    for (const heading of ["## Privacy", "## Run it locally", "## Run the checks", "## Deploy", "## Licences", "## Honest limits"]) {
      assert.ok(text.includes(heading), heading);
    }
    assert.match(text, /Kiroween browser extension/);
    assert.match(text, /test:key-leak/);
    assert.match(text, /--open-as 127\.0\.0\.1/);
    assert.match(text, /--open-as localhost/);
  }

  /**
   * The video script is short enough for two minutes, and lists five scenarios.
   */
  static async testVideoScript() {
    const text = await read("docs/video-script.md");
    const spoken = [...text.matchAll(/"([^"\n]{30,})"/g)].map((m) => m[1]).join(" ");
    const words = spoken.split(/\s+/).filter(Boolean).length;
    assert.ok(words > 100 && words <= 260, `${words} spoken words`);
    assert.equal([...text.matchAll(/\*\*Scenario \d/g)].length, 5, "five scenarios are labelled in bold");
    for (const n of [1, 2, 3, 4, 5]) {
      assert.match(text, new RegExp(`Scenario ${n}`));
    }
    for (const phrase of ["Allow once", "Decline", "can they raise the price?", "no key set", "invented quote"]) {
      assert.ok(text.toLowerCase().includes(phrase.toLowerCase()), phrase);
    }
  }

  /**
   * Deployment notes carry the Stage 1 checklist with the human-only items pending.
   */
  static async testDeployment() {
    const text = await read("docs/deployment.md");
    assert.match(text, /Stage 1 checklist/);
    for (const pending of ["Public HTTPS URLs", "repository validation script", "Record the video", "screenshots", "Chrome, Firefox and on a phone", "Otari credits"]) {
      assert.match(text, new RegExp(`- \\[ \\] .*${pending}`), pending);
    }
    assert.match(text, /_headers/);
  }

  /**
   * The root package.json has the three scripts.
   */
  static async testPackageScripts() {
    const pkg = JSON.parse(await read("package.json"));
    for (const name of ["build", "check", "test"]) {
      assert.ok(pkg.scripts[name], name);
    }
    assert.equal(pkg.version, (await read("VERSION")).trim());
  }
}

test("no em dashes and no old product name", DocsTest.testWritingRules);
test("the submission text makes the required statements", DocsTest.testSubmissionStatements);
test("the README covers what a judge needs", DocsTest.testReadme);
test("the video script fits two minutes and has five scenarios", DocsTest.testVideoScript);
test("the deployment notes list the pending human steps", DocsTest.testDeployment);
test("package.json has build, check and test", DocsTest.testPackageScripts);
