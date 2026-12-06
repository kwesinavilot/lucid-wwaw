# Bridge limits

Lucid shares two reads with the Brightloan demo through `lucid-site/bridge/bridge-actions.js`: `verify_quotes` and `search_text`. Both take the agreement text in a `text` argument, use it for that one call and keep nothing. They are shared only with the exact origin in `BridgeActions.CALLERS` (`http://localhost:8081` locally, never `"*"`). `get_agreement` and `list_sections` are not shared, because the bridge frame has no page and no agreement.

## Can the bridge carry 60,000 characters?

Partly. The runtime refuses any action request or result over 64 KB of JSON (`runtime/actions.js`, `cloneData`: 65,536 characters).

| Payload | JSON size | Result |
| --- | --- | --- |
| 60,000 characters of plain prose (first 60,000 of `fixtures/very-long.txt`) with one quote | 60,922 | Carried |
| The same text with every space replaced by a double quote | 70,270 | Refused: "Action data exceeds 64 KB." |

So an agreement near the cap passes only when few characters need escaping in JSON (quotes, backslashes, line breaks). `tests/bridge.test.mjs` pins both rows.

A second limit is practical. The calling site's model has to write the text into the tool call, which costs output tokens and invites copying mistakes. The Brightloan terms (about 2,500 words, about 16,000 characters) are well inside both limits.

## Fallback: verification inside the caller's runtime

When `website_verify_quotes` is refused or errors, the front agent keeps its findings, sets `verified` to `false` and says the quotes were not checked there (see the instructions in `lucid_agreement_review.hocon`). The calling site then checks each quote itself against the text it holds, with the same module: `shared/verify-quotes/index.mjs`. Brightloan (FEAT-004) does this before it marks a finding as verified. Lucid's own page always re-checks every quote locally and removes any it cannot match, whatever the model said.
