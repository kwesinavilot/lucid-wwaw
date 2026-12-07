# Deployment

## Chosen host: Cloudflare Pages (Netlify works the same way)

Both sites are static. The host must send `Access-Control-Allow-Origin: *` on the public
files so other sites and tools can read them. Cloudflare Pages and Netlify both read a
`_headers` file at the site root, which is the format given in
`references/bundle_and_hosting.md` ("Static hosting"). Use HTTPS in production.

Headers per site (replace `<network>`: `lucid_agreement_review` or `brightloan_assistant`):

```text
/agent-manifest.json
  Access-Control-Allow-Origin: *
/<network>.network.json
  Access-Control-Allow-Origin: *
/links.json
  Access-Control-Allow-Origin: *
/agent-mcp.json
  Access-Control-Allow-Origin: *
/.well-known/nsdeploy.json
  Access-Control-Allow-Origin: *
/.well-known/nsdeploy-agent.json
  Access-Control-Allow-Origin: *
/runtime/sandbox-worker.js
  Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'
```

Do not send `X-Frame-Options` or `frame-ancestors` for `bridge/`. Do not add the CORS
header to anything else.

## Vercel (two projects, no build)

The generated files are committed, so Vercel needs no build. The repository root must not be the project root, because its `npm run build` needs the gitignored `.vendor/aw` skill and fails. Create two Vercel projects from the same repository:

| Project | Root Directory | Framework Preset | Build Command | Output Directory |
| --- | --- | --- | --- | --- |
| Lucid | `lucid-site` | Other | empty | `.` |
| Brightloan | `brightloan-site` | Other | empty | `.` |

Leave Install Command empty too. Vercel does not read `_headers`, so each site has a `vercel.json` with the same CORS and Content-Security-Policy headers. After editing a `_headers` file, regenerate the matching `vercel.json` rules by hand; `tests/vercel-config.test.mjs` fails when they differ.

## Get the build skill

`.vendor/` is not committed. The build and the file server come from the agentic-web skill (Apache-2.0). To fetch it:

```sh
mkdir -p .vendor/aw
curl -L https://codeload.github.com/cognizant-ai-labs/agentic-web/tar.gz/refs/heads/main | tar -xz --strip-components=1 -C .vendor/aw
```

The browser runtime in each site's `runtime/` folder is already copied and must not be edited. The unit and end-to-end tests do not need the skill. `npm run build`, `npm run check` and the local servers do.

## Exact commands

From the repository root, with Node 22:

```sh
npm run build                 # regenerate generated files
npm test                      # check + every test
npm run test:key-leak         # the marker key test alone

# Local, two host names
node .vendor/aw/skills/agentify-website/scripts/serve_site.mjs lucid-site --port 8080 --open-as 127.0.0.1
node .vendor/aw/skills/agentify-website/scripts/serve_site.mjs brightloan-site --port 8081 --open-as localhost
node .vendor/aw/skills/agentify-website/scripts/check_partner.mjs http://127.0.0.1:8080/lucid_agreement_review --origin http://localhost:8081
node .vendor/aw/skills/agentify-website/scripts/check_partner.mjs http://localhost:8081/brightloan_assistant

# Cloudflare Pages, one project per site
npx wrangler pages deploy lucid-site --project-name lucid-agents
npx wrangler pages deploy brightloan-site --project-name brightloan-demo
```

`.agents/tools/check-site.sh` serves a site, runs `check_partner.mjs` and stops the server in one command. When the sites are deployed, replace the local origins in these places, then run `npm run build` and `npm test`: the manifest `allowed_peers` of both sites, `lucid-site/bridge/bridge-actions.js` (`CALLERS`), `brightloan-site/partner.js` (`LUCID_ORIGIN`), the Lucid hocon tool URL in `brightloan-site/brightloan_assistant.hocon`, and the Content-Security-Policy in each `index.html` and `_headers`. Then run `check_partner.mjs` against the public URLs.

## Stage 1 checklist

Done in the build environment:

- [x] Both networks build with no errors (`npm run check`).
- [x] Unit and end-to-end tests pass (`npm test`), including the key leak, offline, CORS, fail-closed and decline tests, and the five fixtures with a scripted model.
- [x] `check_partner.mjs` passes in both directions on local ports (8090 and 8091 here, because 8080 and 8081 were busy).
- [x] README, `docs/submission.md`, `docs/video-script.md` and this file exist.
- [x] Layer 2 proxy source and tests, off by default. Layer 3 recorded sample on both sites.
- [x] No em dashes and no old product name (`npm run check`).

Pending, human only (not doable in the build environment):

- [ ] Public HTTPS URLs for both sites, and the manifests, bridge, `LUCID_ORIGIN` and CSP updated to them.
- [ ] `check_partner.mjs` against the public URLs.
- [ ] The repository validation script, when the organisers publish it.
- [ ] Record the video from `docs/video-script.md` and upload it.
- [ ] Take the screenshots.
- [ ] Check in Chrome, Firefox and on a phone (360 px layout, the consent card, the recorded sample, a real review). A headless browser could not be installed in the build environment, so the tests use the real runtime in Node instead.
- [ ] Claim Otari credits, and run `LUCID_LIVE_KEY=<your key> npm run live:fixtures` on `alibaba/qwen3.8-flash`.
- [ ] Fund and deploy the layer 2 proxy if you want judges to try it without a key (see `proxy/README.md`). Set a spending cap on the provider key.
- [ ] Add the git remote, push the repository, open and merge the pull request (the build agent has no push access in this workspace).

## Manual scenarios (use for the video)

1. Brightloan, Allow once: findings appear in Brightloan's panel and every quote is highlighted in the terms.
2. Brightloan, Decline: the page works, the assistant says the review was not run, nothing was sent to Lucid.
3. Lucid standalone: paste text, ask "can they raise the price?", get an answer with a verified quote, or "not in this agreement".
4. No key set: a clear prompt, no crash. The recorded sample is the fallback for judges without a key.
5. Model returns an invented quote (edit a stub response to simulate it): the finding is dropped and the chat says so.
