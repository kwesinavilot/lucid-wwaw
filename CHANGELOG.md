# Changelog

All notable changes to this project are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [0.5.0] - 2026-12-07

### Changed
- Model settings are no longer hidden. On the Lucid settings page the runtime panel and its Advanced section stay open, and the page is a numbered list: Current setup, Connect an account, Or paste a key, Test my model.
- The runtime settings panel is restyled on both sites: 16px text, 14px hints, theme colours that keep 4.5:1 contrast in light and dark, 44px controls, visible focus, a chevron on each summary, and full-width stacked buttons at 360px.
- The assistant status line now says what to do when no key is saved. The Lucid review view marks its empty, no-key and error states with a text label and a border.

### Added
- An "Open model settings" button next to the assistant status on both sites (and a link to the settings page on Lucid). It opens the panel, scrolls to it and focuses the key field. It reads "Model settings" once a key is saved.
- A Current setup card on the Lucid settings page (provider host, model, key saved or not; the key is never shown) and a Test my model result area with loading, success and error states.
- A "Before you start" note on Brightloan about the visitor's own key.
- `tests/ui-contrast.test.mjs` checks the settings colours and sizes, and page tests cover the new button and settings page.

## [0.4.2] - 2026-12-07

### Fixed
- Deploying to Vercel failed because the repository root ran `npm run build`, which needs the gitignored `.vendor/aw` skill. Each site is now deployed as its own Vercel project with Root Directory set to the site folder and no build step.

### Added
- `lucid-site/vercel.json` and `brightloan-site/vercel.json` carry the same CORS and Content-Security-Policy headers as each `_headers` file, since Vercel does not read `_headers`. `tests/vercel-config.test.mjs` keeps them in sync.

## [0.4.1] - 2026-12-07

### Fixed
- `npm run build` no longer crashes after building both networks. The log line assumed a second argument that the recorded sample step does not have in build mode.

### Changed
- `docs/video-script.md` and `docs/deployment.md` now use the five manual scenarios of the spec: Brightloan Allow once, Brightloan Decline, Lucid standalone, no key set, and an invented quote. The recorded sample is named as the fallback for judges without a key. `tests/docs.test.mjs` checks the scenario wording.
- `proxy/README.md` explains why the two allowed paths are the Lucid network path and the Brightloan network path. Brightloan's page needs the second one to run its front man.

## [0.4.0] - 2026-12-07

### Added
- End-to-end tests in `tests/` that run the real runtime in Node against a fake OpenAI-compatible provider and a fake web serving the sites' real files: a key leak test with the marker key `sk-LEAKTEST-0000` (only the provider's `Authorization` header holds it), offline and throttled cases, a CORS-blocked partner, fail-closed cases (broken manifest, missing or broken network file, wrong network, unlisted peer, bridge that cannot open) and a decline test.
- Fixture runner for the five agreements with a scripted model, and an opt-in live script, `npm run live:fixtures` (needs your own key in `LUCID_LIVE_KEY`, never committed).
- Layer 2: publisher-funded proxy source in `proxy/` (Cloudflare Worker) with a daily call and token cap, a per-IP rate limit, one model, two paths, no body logging and no visitor keys, plus tests. Off by default in both manifests. Brightloan's manifest now declares `publisher_funded: false`.
- Layer 3: a recorded sample on both sites ("Play recorded sample"), generated from the fixtures by `scripts/build-recorded-sample.mjs`, labelled as a recording, with no model.
- `README.md` for judges, `docs/submission.md`, `docs/video-script.md`, and the exact commands and Stage 1 checklist in `docs/deployment.md`, with the human-only steps marked pending.
- Root `package.json` with `build`, `check`, `test`, `test:e2e`, `test:key-leak` and `live:fixtures` scripts, and `scripts/check-text.mjs` for the writing rules.

### Changed
- Lucid's service worker cache is now `lucid-shell-v2` and includes `recorded-sample.js`.

### Known limits
- No headless browser could be installed in the build environment, so the key leak test records requests in Node instead of in Chromium.
- No live model run, public deployment or video was done. They are listed as pending in `docs/deployment.md`.

## [0.3.0] - 2026-12-07

### Added
- Brightloan demo site (`brightloan-site/`), an invented company and a second agentic site that calls Lucid. Network `brightloan_assistant` with one agent, `brightloan_front`, whose tools are the read action `get_terms_text` and Lucid's network URL.
- Terms of service of about 2,500 words with five planted risky clauses and two harmless look-alikes, copied to `fixtures/brightloan-terms.txt`. The fixture test for it now runs.
- Sign-up form whose submit is irreversible: it asks the visitor first, never fires on its own, and reports an unknown outcome on a timeout. The assistant cannot tick the terms box or submit.
- "Review these terms" button and a findings panel. Each quote is checked against the terms on Brightloan's side with a copy of `shared/verify-quotes` (with a drift test), and only verified findings are shown and highlighted. Unverified findings are dropped with a note.
- Manifest with `allowed_peers` set to the Lucid origin and a closed peer policy, consent card label, strict CSP and `_headers`.
- Tests for the terms, the action, the request to Lucid (no form fields), submit confirmation, the decline and unavailable paths, and the manifest.

### Fixed
- `Findings.parseJson` in Lucid looped forever on malformed JSON that ends in a closing brace. It now returns no findings.

## [0.2.0] - 2026-12-06

### Added
- Lucid site (`lucid-site/`): agent network `lucid_agreement_review` with agents `lucid_front`, `clause_finder`, `plain_explainer` and `agreement_qa`.
- Four read actions: `get_agreement`, `list_sections`, `search_text`, `verify_quotes`, with a 60,000-character cap cut at a section boundary and an in-memory-only agreement store.
- Bridge sharing `verify_quotes` and `search_text` with the Brightloan origin only (`docs/bridge-limits.md`).
- Pages: home and review, model settings, for site owners, about and privacy. States for empty, loading, streaming, success, no findings, partial, no key, model errors, declined consent and offline.
- Lucid's consent card wording, strict CSP and `_headers`, and an offline service worker.
- Tests for actions, network, bridge, pages, security and findings.

## [0.1.0] - 2026-12-06

### Added
- Repository scaffold, licences and deployment notes.
- `shared/verify-quotes` module with fixtures and tests.
