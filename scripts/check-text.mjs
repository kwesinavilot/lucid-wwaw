// Checks the written content of the repository: no em dashes, and no old product name outside
// the vendored skill, its verbatim runtime copies and the task notes. Run by `npm run check` and tests/docs.test.mjs.
import { readdir, readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const SKIP = new Set(["runtime", ".vendor", ".git", "node_modules", ".agents", ".kiro"]);
const TEXT = /\.(md|txt|html|css|js|mjs|json|hocon|toml|svg|sh)$|^(LICENSE|NOTICE|VERSION|_headers|\.gitignore)$|LICENSE/;
const FORBIDDEN = [
  { name: "em dash", pattern: /\u2014/ },
  { name: "old product name", pattern: new RegExp(`spec${"te"}r|spec${"tr"}e`, "i") },
];

/**
 * Walk a directory and collect problems.
 *
 * :param dir: The directory URL.
 * :param problems: The list to add to.
 */
async function walk(dir, problems) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name) || (entry.name.startsWith(".") && entry.name !== ".well-known" && entry.name !== ".gitignore")) {
      continue;
    }
    const url = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
    if (entry.isDirectory()) {
      await walk(url, problems);
    } else if (TEXT.test(entry.name) && !/LICENSE-|^LICENSE(\.txt)?$/.test(entry.name)) {
      const text = await readFile(url, "utf8");
      for (const rule of FORBIDDEN) {
        if (rule.pattern.test(text)) {
          problems.push(`${url.pathname.replace(root.pathname, "")}: ${rule.name}`);
        }
      }
    }
  }
}

const problems = [];
await walk(root, problems);
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log("OK: no em dashes and no old product name");
