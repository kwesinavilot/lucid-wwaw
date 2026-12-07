// The model settings styles use the theme variables and meet 4.5:1 contrast in light and dark.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

/**
 * Relative luminance of a #rrggbb colour.
 *
 * :param hex: The colour.
 * :return: The luminance from 0 to 1.
 */
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * WCAG contrast ratio of two colours.
 *
 * :param a: First colour.
 * :param b: Second colour.
 * :return: The ratio.
 */
function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Read the --name: #hex pairs in a text.
 *
 * :param text: CSS text.
 * :return: A map of variable names to colours.
 */
function vars(text) {
  const out = {};
  for (const m of text.matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{6})\b/g)) {
    out[m[1]] = m[2];
  }
  return out;
}

const PAIRS = [
  ["--fg", "--panel"], ["--fg", "--bg"], ["--muted", "--panel"], ["--muted", "--bg"],
  ["--link", "--panel"], ["--link", "--bg"], ["--warn", "--panel"],
  ["--high-fg", "--high-bg"], ["--ok-fg", "--panel"], ["--primary-fg", "--primary"], ["--focus", "--panel"],
];

for (const site of ["lucid-site", "brightloan-site"]) {
  test(`${site}: settings colours have 4.5:1 contrast in light and dark`, async () => {
    const css = await readFile(new URL(`../${site}/styles.css`, import.meta.url), "utf8");
    const darkStart = css.indexOf("@media (prefers-color-scheme: dark) {\n  :root {");
    const darkEnd = css.indexOf("\n}\n", darkStart);
    const lightText = css.slice(0, darkStart) + css.slice(darkEnd).replace(/@media \(prefers-color-scheme: dark\)[^\n]*/g, "");
    const light = vars(css.slice(0, darkStart));
    Object.assign(light, vars(css.slice(css.indexOf("/* Model settings and the connect flow")).replace(/@media \(prefers-color-scheme: dark\)[^\n]*/, "")));
    const dark = { ...light, ...vars(css.slice(darkStart, darkEnd)) };
    // The settings block sets --link and --warn for dark inside a media query on one line.
    const darkExtra = css.match(/prefers-color-scheme: dark\) \{ :root \{ --link: (#[0-9a-f]{6}); --warn: (#[0-9a-f]{6});/i);
    assert.ok(darkExtra, "dark --link and --warn are set");
    dark["--link"] = darkExtra[1];
    dark["--warn"] = darkExtra[2];
    light["--link"] = light["--primary"];
    assert.ok(lightText.length > 0);
    for (const [mode, palette] of [["light", light], ["dark", dark]]) {
      for (const [fg, bg] of PAIRS) {
        assert.ok(palette[fg] && palette[bg], `${mode}: ${fg} or ${bg} missing`);
        const r = ratio(palette[fg], palette[bg]);
        assert.ok(r >= 4.5, `${site} ${mode}: ${fg} on ${bg} is ${r.toFixed(2)}`);
      }
    }
    // The runtime's buttons keep a white label on --ns-primary in both modes.
    const nsPrimary = css.match(/--ns-primary:\s*(#[0-9a-f]{6})/i)[1];
    assert.ok(ratio("#ffffff", nsPrimary) >= 4.5, `white on ${nsPrimary}`);
  });

  test(`${site}: the settings block has no grey literals or small text`, async () => {
    const css = await readFile(new URL(`../${site}/styles.css`, import.meta.url), "utf8");
    const block = css.slice(css.indexOf("/* Model settings and the connect flow"));
    assert.ok(block.length > 500);
    assert.ok(!/#(777|666|888|999|aaa)\b/i.test(block), "a low-contrast grey");
    assert.ok(!/font-size:\s*(?:1[0-5]|[0-9])px/.test(block), "text under 16px, or a hint under 14px");
    assert.match(block, /\.ns-hint[^{]*\{[^}]*font-size: \.875rem/);
    assert.match(block, /min-height: 2\.75rem/);
    assert.match(block, /focus-visible/);
    assert.match(block, /max-width: 480px/);
    assert.match(block, /summary::after/);
    assert.match(css, /prefers-reduced-motion: reduce/);
  });
}
