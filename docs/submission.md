# Submission text

## Name

Lucid, with Brightloan as a demo partner site.

## What it is

Lucid is an open agentic website that reads an agreement in your browser and lists the clauses that could cost you money or rights, in plain words. Each finding carries a quote, and the quote is checked against the text. A quote that cannot be found is removed, and the page says so. Lucid runs on the visitor's own model key, so the agreement is never sent to a Lucid server. There is no Lucid server.

Brightloan is an invented lender with a sign-up form and about 2,500 words of terms. Its assistant can ask Lucid's network to review those terms. A consent card asks first. If you allow it, Lucid's network is fetched from Lucid's published files and runs in your own browser on your key. Your name, email and loan amount are never sent to Lucid. Brightloan checks every quote again against its own terms before it marks anything as verified, and highlights the quotes in its terms.

## What existed before and what was built in the submission period

Lucid existed before this challenge as a Kiroween browser extension. The agent network, the manifest, the Brightloan site and the cross-site flow described here were built during the submission period. That covers:

- the agent network `lucid_agreement_review` and its four agents and four read actions;
- the manifest, the bridge and the consent flow between two sites;
- the Brightloan demo site and its assistant;
- the shared tools below, the five agreement fixtures and the tests;
- the recorded sample and the judging-only proxy.

The browser runtime and the build skill come from the open agentic-web project (Apache-2.0) and are copied unchanged.

## How it uses the open agentic web

- Both sites publish `agent-manifest.json` and a compiled network file with CORS enabled, so any other site or tool can read them.
- Brightloan calls Lucid by its network URL. The runtime fetches Lucid's published network and runs it locally. Brightloan's manifest lists Lucid in `allowed_peers` with a closed peer policy. Lucid's bridge shares two reads (`verify_quotes`, `search_text`) with the Brightloan origin only.
- Calls fail closed. A broken manifest, a blocked origin, a wrong network or a bridge that cannot open stops the call with a message, and nothing is sent anywhere else.

## Potential impact

Any site that shows a long agreement can add a "review these terms" button that calls Lucid, with the visitor's consent and key. Three pieces are shared so others can reuse them:

- `shared/verify-quotes`: a small dependency-free module that checks a model's quotes against a text (Unicode and whitespace tolerant, with ranges back into the original text, and section-aware truncation at 60,000 characters).
- `fixtures/`: five agreements with the findings they should produce (planted clauses, harmless look-alikes, a missing data clause, a prompt injection, and a very long agreement), plus a runner and an opt-in live script.
- The Brightloan example: a complete second site that calls Lucid, with tests for what it may and may not send.

## Model access

The design is bring your own key. Layer 2, a publisher-funded proxy, exists for judging only so that a judge can try the sites without a key. It has a hard spend cap, a per-IP rate limit, allows only `alibaba/qwen3.8-flash` and two paths, logs nothing from bodies and never receives a visitor's own key. It is off by default and is not Lucid's product model. Layer 3 is a recorded sample that plays back a saved review with no model.

## Privacy

The key never appears in a URL, in a request to the other site's origin, in a trace, in a prompt or in the console. The agreement is held in memory only. A marker-key test checks this. See the table in the README.

## Honest limits

No live model run, no real browser test and no public deployment were done in the build environment. They are listed as pending in `docs/deployment.md`. PDF files are not read. The bridge carries 64 KB of JSON at most, with a documented fallback.
