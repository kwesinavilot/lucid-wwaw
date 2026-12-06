// The recorded sample (layer 3): a saved playback of Lucid reviewing the Brightloan terms.
// It needs no model and no key. These tests check it is clearly labelled, matches the
// fixtures, still passes through each site's own quote check, and that the play code touches
// no engine, model or network.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { promisify } from "node:util";
import { Findings } from "../lucid-site/findings.js";
import { RECORDED_AGREEMENT, RECORDED_ANSWER as LUCID_ANSWER, RECORDED_LABEL, RECORDED_NOTICE } from "../lucid-site/recorded-sample.js";
import { RECORDED_ANSWER as BRIGHTLOAN_ANSWER, RECORDED_NOTICE as BRIGHTLOAN_NOTICE } from "../brightloan-site/recorded-sample.js";
import { Review } from "../brightloan-site/review.js";
import { TERMS_TEXT } from "../brightloan-site/terms.js";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

/**
 * Recorded sample checks.
 */
class RecordedTest {
  /**
   * The generated files match the fixtures.
   */
  static async testGeneratedFilesAreCurrent() {
    const run = promisify(execFile);
    const { stdout } = await run(process.execPath, ["scripts/build-recorded-sample.mjs", "--check"], { cwd: new URL("../", import.meta.url) });
    assert.match(stdout, /OK/);
  }

  /**
   * The recording is labelled as a recording that used no model, in both sites.
   */
  static testLabelledAsRecording() {
    assert.match(RECORDED_LABEL, /^Recorded sample/);
    for (const notice of [RECORDED_NOTICE, BRIGHTLOAN_NOTICE]) {
      assert.match(notice, /saved recording, not a live review/);
      assert.match(notice, /No model ran/);
      assert.match(notice, /nothing was sent anywhere/);
    }
  }

  /**
   * Lucid's playback verifies every saved quote against the agreement it shows.
   */
  static testLucidPlaybackVerifies() {
    assert.equal(RECORDED_AGREEMENT, TERMS_TEXT, "the recorded agreement is the Brightloan terms");
    const { plain, data } = Findings.extract(LUCID_ANSWER);
    const result = Findings.prepare(data, RECORDED_AGREEMENT);
    assert.equal(result.findings.length, 6);
    assert.equal(result.removed, 0);
    assert.ok(result.findings.every((f) => f.verified && RECORDED_AGREEMENT.slice(f.start, f.end).length > 25));
    assert.match(plain, /Lucid found 6 clauses/);
    assert.deepEqual(result.notFound, ["ip_license"]);
  }

  /**
   * Brightloan's playback goes through its own check against its own terms.
   */
  static testBrightloanPlaybackVerifies() {
    assert.equal(BRIGHTLOAN_ANSWER, LUCID_ANSWER);
    const outcome = Review.interpret(BRIGHTLOAN_ANSWER, false, TERMS_TEXT);
    assert.equal(outcome.status, "reviewed");
    assert.equal(outcome.findings.length, 6);
    assert.equal(outcome.removed, 0);
    assert.ok(outcome.findings.every((f) => f.verified));
  }

  /**
   * A recorded quote that is changed is dropped, so the playback is not trusted blindly.
   */
  static testTamperedRecordingIsDropped() {
    const tampered = LUCID_ANSWER.replace("renews automatically for another twelve months", "renews automatically for another twenty months");
    const outcome = Review.interpret(tampered, false, TERMS_TEXT);
    assert.equal(outcome.findings.length, 5);
    assert.equal(outcome.removed, 1);
  }

  /**
   * The play code calls no engine, model, key or network, and the pages have the elements it uses.
   */
  static async testPlayCodeUsesNoModel() {
    for (const [file, name, ids] of [["lucid-site/app.js", "playRecorded", ["recorded-btn", "recorded-note"]], ["brightloan-site/app.js", "playRecorded", ["recorded-btn", "recorded-note"]]]) {
      const source = await read(file);
      const start = source.indexOf(`static ${name}()`);
      assert.ok(start > 0, `${file} has no ${name}`);
      const body = source.slice(start, source.indexOf("\n  }\n", start));
      assert.ok(!/engine|streamTurn|fetch|AssistantMount|apiKey|localStorage/i.test(body), `${file} ${name} touches the model path`);
      const page = await read(file.replace("app.js", "index.html"));
      for (const id of ids) {
        assert.ok(page.includes(`id="${id}"`), `${file}: #${id} missing from the page`);
      }
    }
  }
}

test("the recorded sample files are current", RecordedTest.testGeneratedFilesAreCurrent);
test("the recording is labelled as a recording with no model", RecordedTest.testLabelledAsRecording);
test("Lucid's playback verifies every quote", RecordedTest.testLucidPlaybackVerifies);
test("Brightloan's playback goes through its own check", RecordedTest.testBrightloanPlaybackVerifies);
test("a changed quote in the recording is dropped", RecordedTest.testTamperedRecordingIsDropped);
test("the play code uses no model and the pages have its elements", RecordedTest.testPlayCodeUsesNoModel);
