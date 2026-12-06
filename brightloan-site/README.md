# Brightloan demo site

Brightloan is an invented company. It is a demo site, not a real lender, and nothing typed into it is sent anywhere. It exists to show an agentic website that calls a partner, Lucid, with the visitor's consent.

## What it does

- Shows a sign-up form (name, email, loan amount) and terms of service of about 2,500 words (`terms.js`). The terms plant five risky clauses (auto-renewing fee, data sharing with marketing partners, arbitration and a class-action waiver, changes without notice, a cancellation fee) and two harmless look-alikes. `fixtures/brightloan-terms.expected.json` lists them, and `tests/terms.test.mjs` checks that each is in the text word for word.
- Has an assistant, network `brightloan_assistant`, with one agent, `brightloan_front`. Its tools are the action `website_get_terms_text` (a read) and Lucid's network URL.
- Has a **Review these terms** button. It starts a turn that reads the terms, asks Lucid after the visitor agrees on a consent card, and shows Lucid's findings in Brightloan's own panel.

## Rules the code keeps

| Rule | Where |
| --- | --- |
| The assistant cannot tick the terms box or submit. The form is not an action. | `site-actions.js` has one read. `tests/page.test.mjs` checks nothing clicks or submits. |
| Submitting cannot be undone, so it asks the visitor first and sends nothing otherwise. | `signup.js` `Signup.submit`, dialog in `app.js` `confirmDialog` |
| A send with no answer in 10 seconds reports an unknown outcome, never success. | `signup.js` `Signup.TIMEOUT_MS` |
| The request to Lucid holds the terms and no form field. Name, email and amount are never sent. | `brightloan_assistant.hocon` (`lucid_rules`), `tests/network.test.mjs`, `tests/page.test.mjs` |
| Each finding is checked here against the terms before it is shown as "Verified" or highlighted. Lucid's own flag is ignored. A finding that fails is dropped with "1 finding removed because its quote could not be matched". | `review.js`, `verify-quotes.js` |
| If the visitor declines, or Lucid is down, the page says the review was not run. The form still works. | `review.js` `interpret`, `tests/review.test.mjs`, `tests/page.test.mjs` |
| The model key goes to the visitor's own provider only, never to Lucid or Brightloan. `sly_data` is not shared. | Runtime behaviour, checked in `tests/network.test.mjs` |

`verify-quotes.js` is a copy of `shared/verify-quotes/index.mjs`, because a static host cannot import outside the site root. `tests/drift.test.mjs` fails when they differ.

## Linked site: Lucid

- Partner network URL: `http://127.0.0.1:8080/lucid_agreement_review` (see `partner.js`).
- Serve the two sites on different host names, so the runtime's key cookie of one does not reach the other:

  ```shell
  node .vendor/aw/skills/agentify-website/scripts/serve_site.mjs lucid-site --port 8080 --open-as 127.0.0.1
  node .vendor/aw/skills/agentify-website/scripts/serve_site.mjs brightloan-site --port 8081 --open-as localhost
  ```

- The consent card names Lucid and shows the first 140 characters of the request, which is a short sentence. Allowing it once covers one call. **Always allow** skips the card for every partner on that host until the page is reloaded.
- A request holds one sentence and the terms text. The assistant is told never to add names, emails, phone numbers or amounts, but the runtime does not filter the request, so the visitor can check the card.
- Lucid's network runs in this browser, on the visitor's model key, with only the actions Lucid's bridge shares with this site (`verify_quotes` and `search_text`). A call costs more than the card's token estimate.
- Brightloan's bridge shares no actions.

### Changing the Lucid address

The address is `LUCID_ORIGIN` in `partner.js`. When Lucid is hosted, set it to Lucid's https origin and change the same origin in the places that cannot import it, then rebuild and run the tests, which fail if any place disagrees:

1. `brightloan_assistant.hocon`: the front agent's `tools` and `link_labels` (two places, the full network URL). If the path changes, change the "How to work" line that names `lucid_agreement_review`.
2. `agent-manifest.json`: `allowed_peers`.
3. `index.html` and `_headers`: `connect-src` and `frame-src` in the Content-Security-Policy.

```shell
node .vendor/aw/skills/agentify-website/scripts/build_network.mjs brightloan-site/brightloan_assistant.hocon --manifest brightloan-site/agent-manifest.json
```

## Test

```shell
node .vendor/aw/skills/agentify-website/scripts/build_network.mjs brightloan-site/brightloan_assistant.hocon --manifest brightloan-site/agent-manifest.json --check
node --test "brightloan-site/tests/*.test.mjs"
```

The build prints one warning on purpose: there is no `cruse` block, because the page draws its own result cards.

Generated files (`brightloan_assistant.network.json`, `agent-mcp.json`, `.well-known/`, `bridge/`) come from the build. `runtime/` is an unchanged copy of the skill's runtime. Do not edit them by hand.
