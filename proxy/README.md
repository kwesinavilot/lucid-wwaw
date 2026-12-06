# Layer 2: publisher-funded proxy (judging only)

Lucid's design is bring your own key. This proxy exists so a judge can try the sites without a key. It is **off by default** and is not Lucid's product model. Do not describe it as one.

## What it does

`worker.js` is a Cloudflare Worker.

- Takes `POST` on exactly two paths: `/lucid_agreement_review/v1/chat/completions` (Lucid's page) and `/brightloan_assistant/v1/chat/completions` (Brightloan's page, which also runs the Lucid network). Everything else is a 404. These are the two network paths of this project: Lucid's, and Brightloan's, whose page also runs the Lucid network and needs its own router path for the model calls of its front man.
- Forwards only the model `alibaba/qwen3.8-flash`, fixes `max_tokens` (default 2000), and drops every other field.
- Adds the site's key from the `PROVIDER_KEY` secret. It never takes a key from a visitor: a request with an `Authorization` or `x-api-key` header is refused and nothing is forwarded.
- Hard spend cap: `DAILY_CALL_CAP` calls and `DAILY_TOKEN_CAP` estimated tokens per UTC day for the whole site. Also set a spending limit on the provider key itself, because the Worker's count is an estimate.
- Per-IP rate limit: `RATE_LIMIT` calls per `RATE_WINDOW_SECONDS`. Counters use a hash of the IP address.
- Checks the `Origin` header against `ALLOWED_ORIGINS` and answers the CORS preflight. Limit replies are `text/plain` so the page shows them as written.
- Logs nothing. The source has no console calls and stores no request or reply body. `proxy/tests/proxy.test.mjs` checks this.

Counters live in memory unless you bind a KV namespace named `LIMITS` (see `wrangler.toml`). Memory counters reset when the Worker restarts, so bind KV and set the provider-side cap for real use.

## Turn it on

These steps are manual and need your Cloudflare account and funded provider key.

1. Edit `ALLOWED_ORIGINS` in `wrangler.toml` to the two deployed site origins.
2. `cd proxy && npx wrangler deploy`, then `npx wrangler secret put PROVIDER_KEY`.
3. In `lucid-site/agent-manifest.json` set `llm_router.base_url` to `https://<worker host>/lucid_agreement_review/v1` and `llm_router.publisher_funded` to `true`. Keep `byok_router` as `https://api.otari.ai/api/v1`. In `brightloan-site/agent-manifest.json` do the same with `/brightloan_assistant/v1`.
4. Add the Worker's origin to `connect-src` in each site's `index.html` Content-Security-Policy and in `_headers`, keeping the two equal (a test checks this).
5. Run `npm run build` and `npm test`, then open each site with no saved key. The first line of model settings should say the site pays, and the browser's network panel should show calls to the Worker with no `Authorization` header. The Worker has no log to check, by design.

A visitor who adds their own key moves to `byok_router`, and the runtime never sends that key to the proxy.

To turn layer 2 off, set `publisher_funded` back to `false` and restore `base_url` to `https://api.otari.ai/api/v1`.

## Tests

```sh
node --test "proxy/tests/*.test.mjs"
```
