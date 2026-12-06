# verify-quotes

Checks that quotes returned by a language model really appear in an agreement. Lucid shows a finding only when its quote passes this check, so a made-up quote cannot reach the user. Pure ES module, no dependencies, works in Node 22 and in browsers.

## Usage

```js
import { verifyQuotes, splitSections, truncateAtSection, normalize } from "./index.mjs";

const results = verifyQuotes(agreementText, [
  { id: "f1", text: "This agreement renews automatically for another twelve months" },
]);
// [{ id: "f1", found: true, section: "4.2", start: 1203, end: 1264 }]
// Not found: { id: "f1", found: false, reason: "not_found" | "too_short" | "empty" }
```

- `verifyQuotes(agreementText, quotes)`: returns one result per quote. `start` and `end` are character offsets in the original text (`end` exclusive), so `agreementText.slice(start, end)` is the matched passage.
- `normalize(text)`: returns `{ text, starts, ends }`, the normalised string and, for each character, the original span it came from.
- `splitSections(text)`: returns `[{ id, heading, start, end }]` from headings such as `4.2 Fees`, `Section 4: Fees`, `3. Term` or an ALL-CAPS line.
- `truncateAtSection(text, 60000)`: returns `{ text, truncated, reviewedChars, lastSectionId }`, cutting at the last section boundary that fits.

## Rules

1. Both texts are normalised with Unicode NFKC, curly quotes and dashes are straightened, whitespace runs collapse to one space, and text is lowercased. Lowercasing is for matching only.
2. A quote is found only if its normalised form is a contiguous substring of the normalised agreement. Two sentences stitched together do not match.
3. Quotes under 25 normalised characters are rejected with `too_short`.
4. An empty agreement or an empty quote returns `found: false` without throwing.
5. The agreement is normalised once and each quote uses `indexOf`, so 60,000 characters with many quotes finishes well under 200 ms.

## Tests

```
node --test "shared/verify-quotes/tests/*.test.mjs"
```

The tests also check that every quote in `fixtures/*.expected.json` is found in its agreement.

## Licence

Apache-2.0, see the repository `LICENSE`.
