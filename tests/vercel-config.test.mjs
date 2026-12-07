import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function parseHeaders(text) {
  const rules = [];
  let cur = null;
  for (const line of text.split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    if (!line.startsWith(" ")) {
      cur = { source: line.trim() === "/bridge/*" ? "/bridge/(.*)" : line.trim(), headers: [] };
      rules.push(cur);
    } else {
      const t = line.trim();
      const i = t.indexOf(": ");
      cur.headers.push({ key: t.slice(0, i), value: t.slice(i + 2) });
    }
  }
  return rules;
}

for (const site of ["lucid-site", "brightloan-site"]) {
  test(`${site}/vercel.json carries the same headers as _headers`, () => {
    const config = JSON.parse(readFileSync(`${site}/vercel.json`, "utf8"));
    const expected = parseHeaders(readFileSync(`${site}/_headers`, "utf8"));
    assert.deepEqual(config.headers, expected);
    assert.equal(config.buildCommand, undefined);
  });
}
