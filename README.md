# Lucid

Lucid is an open agentic website that reads an agreement in your browser and lists the clauses that could cost you money or rights, in plain words. Every quote it shows is checked against the text, so a made-up quote is thrown away before you see it.

This repository holds two static sites that work together, plus the tools they share:

| Folder | What it is |
| --- | --- |
| `lucid-site/` | Lucid. The agent network `lucid_agreement_review` (agents `lucid_front`, `clause_finder`, `plain_explainer`, `agreement_qa`), four read actions, a bridge, and the pages. |
| `brightloan-site/` | Brightloan, an invented lender with a sign-up form and about 2,500 words of terms. Its assistant calls Lucid to review those terms. It is a demo site, not a real lender. |
| `shared/verify-quotes/` | The quote checker both sites use. Pure ESM, no dependencies. |
| `fixtures/` | Five agreements with the findings each should produce. |
| `proxy/` | Layer 2, a publisher-funded model proxy for judging only. Off by default. |
| `tests/`, `scripts/` | End-to-end tests (key leak, offline, fail closed, decline, fixtures) and build, check and live-run scripts. |
| `docs/` | Submission text, video script, deployment and bridge notes. |

## History and what is new

Lucid existed before this challenge as a Kiroween browser extension. The agent network, the manifest, the Brightloan site and the cross-site flow in this repository were built during the submission period. See [docs/submission.md](docs/submission.md).

## How it works

1. You paste or drop an agreement on Lucid. The text stays in the tab's memory.
2. `lucid_front` asks `clause_finder` for risky clauses across eight categories (auto renewal, fees, data sharing, cancellation, liability, disputes, unilateral changes, content licence), asks `plain_explainer` for reading-level-8 explanations, and calls `website_verify_quotes` for every quote.
3. A finding whose quote is not found in the text is dropped, and the page says "1 finding removed because its quote could not be matched". Categories with nothing found are listed as not found.
4. On Brightloan the assistant sends the terms to Lucid's network after you allow it on a consent card. Lucid's network runs in your browser, on your key. Brightloan checks every quote again on its own side before it shows or highlights anything as verified.

Model access has three layers:

1. **Bring your own key (the design).** You connect Otari or OpenRouter, or paste a key. It stays in your browser and goes only to the provider you chose. The default model is `alibaba/qwen3.8-flash` through `https://api.otari.ai/api/v1`.
2. **Publisher-funded proxy (judging only).** `proxy/` is a small Cloudflare Worker that lets a judge try the sites without a key. It is off by default and is not Lucid's product model. See [proxy/README.md](proxy/README.md).
3. **Recorded sample (no model).** The button "Play recorded sample (no key needed)" on both sites plays back a saved review of the Brightloan terms. It is labelled as a recording and no model runs.

## Privacy

| Data | Where it goes | Kept? |
| --- | --- | --- |
| Agreement text | Your browser's memory, and the model provider you chose (as part of the prompt). On Brightloan it also goes to Lucid's network after you allow it, and that network runs in your browser. | Not saved to storage, not in a URL, not in a log. Gone when you close or reload the tab. |
| Your model key | Your browser's local storage, if you save it. Sent only in the `Authorization` header to your chosen provider. | Until you delete it in model settings. |
| Brightloan form (name, email, loan amount) | Brightloan's demo back end only when you confirm the submit, and it sends nothing real. Never to Lucid, never to the model. | Not kept. |
| Findings | Shown on the page. | Not kept. |
| Trace and console | Show model, host and tool names. Never the key, the agreement text or form values. | Not kept. |
| Layer 2 proxy requests | Only if the site owner turns layer 2 on. The proxy adds its own key, refuses any request that carries a visitor's key, and logs nothing from request bodies. | Counters only, under a hash of the IP address. |

The key is never in a URL, never in a request to the other site's origin, never in a trace, a prompt or the console. `tests/key-leak.test.mjs` checks this with a marker key.

## Run it locally

You need Node 22. The sites are static. To get the build tool and the file server, download the agentic-web skill into `.vendor/aw` once (it is not committed, see [docs/deployment.md](docs/deployment.md)).

Serve the two sites under two different host names so each keeps its own storage:

```sh
node .vendor/aw/skills/agentify-website/scripts/serve_site.mjs lucid-site --port 8080 --open-as 127.0.0.1
node .vendor/aw/skills/agentify-website/scripts/serve_site.mjs brightloan-site --port 8081 --open-as localhost
```

Open `http://127.0.0.1:8080/` for Lucid and `http://localhost:8081/` for Brightloan. If those ports are busy, pick others and change the partner address as described in `brightloan-site/README.md` and `lucid-site/bridge/bridge-actions.js`, then rebuild.

## Run the checks

```sh
npm run build        # regenerate the generated files (network JSON, bridge, manifests, recorded samples)
npm run check        # generated files are current, no em dashes, no old product name
npm test             # check + all unit and end-to-end tests
npm run test:key-leak
```

The end-to-end tests run the real runtime code in Node against a fake OpenAI-compatible provider and a fake web that serves the sites' real files. They cover:

- the key leak test, with the marker key `sk-LEAKTEST-0000`;
- offline, throttled and CORS-blocked cases, where the sample, the agreement and the sign-up form keep working;
- fail closed: a broken manifest, a missing or broken network file, the wrong network, an unlisted peer or a bridge that cannot open all stop the call, and nothing else is contacted;
- decline: nothing is sent to Lucid;
- the five agreement fixtures with a scripted model;
- the layer 2 proxy.

Optional live run of the fixtures on a real model, with your own key (never committed):

```sh
LUCID_LIVE_KEY=<your key> npm run live:fixtures
```

It uses `alibaba/qwen3.8-flash` on `https://api.otari.ai/api/v1` and applies the same checks as the scripted tests.

## Deploy

See [docs/deployment.md](docs/deployment.md): host choice, `_headers`, exact commands and the Stage 1 checklist.

## Licences

Lucid is licensed under Apache-2.0 (`LICENSE`). The browser runtime in each `runtime/` folder and the build skill are from [agentic-web](https://github.com/cognizant-ai-labs/agentic-web) by Cognizant AI Labs, Apache-2.0, and are copied unchanged. Their licences are in each site folder and credited in `NOTICE`.

## Honest limits

- The scripted tests prove the pipeline and the checks. No live model run has been done in the build environment, so the quality of `alibaba/qwen3.8-flash` on the fixtures is unverified until you run `npm run live:fixtures`.
- No real browser test was run in the build environment (a headless browser could not be installed). The end-to-end tests use the real runtime in Node with a request recorder. The checks in a real Chrome, Firefox and phone are listed as pending in `docs/deployment.md`.
- PDF files are not read. Paste the text or use a `.txt` file.
- The action bridge carries at most 64 KB of JSON per call. Past that, the calling site checks quotes itself. See [docs/bridge-limits.md](docs/bridge-limits.md).
- Connecting with Otari or OpenRouter leaves the page, so a loaded agreement is lost and must be loaded again.
- Lucid can miss a clause or misread one. It is a plain-language summary and not legal advice.
- Nothing is deployed yet. The URLs in the manifests are local addresses until you deploy.
