// The static host cannot import outside the site root, so brightloan-site/verify-quotes.js is
// a copy of shared/verify-quotes/index.mjs. This test fails when the copies differ.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import * as copy from "../verify-quotes.js";
import * as shared from "../../shared/verify-quotes/index.mjs";

test("brightloan-site/verify-quotes.js is byte-identical to shared/verify-quotes/index.mjs", async () => {
  const a = await readFile(new URL("../verify-quotes.js", import.meta.url), "utf8");
  const b = await readFile(new URL("../../shared/verify-quotes/index.mjs", import.meta.url), "utf8");
  assert.equal(a, b, "Copy shared/verify-quotes/index.mjs to brightloan-site/verify-quotes.js again.");
});

test("the copy exports the same names and behaves the same", () => {
  assert.deepEqual(Object.keys(copy).sort(), Object.keys(shared).sort());
  const text = "1. Fees\nWe will charge a fee of $5 each month, without reminders.";
  const quotes = [{ id: "a", text: "We will charge a fee of $5 each month" }];
  assert.deepEqual(copy.verifyQuotes(text, quotes), shared.verifyQuotes(text, quotes));
});
