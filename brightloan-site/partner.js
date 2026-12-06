// The one place that names the partner site, for the code. Change LUCID_ORIGIN when Lucid is
// hosted, then change the same origin in the three files that cannot import this one, as
// docs/deployment.md lists:
//   brightloan_assistant.hocon  ("tools" of brightloan_front, and "link_labels")
//   agent-manifest.json         ("allowed_peers")
//   _headers and the CSP in index.html  (connect-src and frame-src)
// tests/network.test.mjs fails if any of them disagrees with this constant.

/**
 * Where Lucid is served. Locally Lucid runs on 127.0.0.1 and Brightloan on localhost, so
 * the runtime's key cookie never reaches the other site.
 */
export const LUCID_ORIGIN = "http://127.0.0.1:8080";

/**
 * The name of Lucid's network, and its full URL, which is the partner tool's address.
 */
export const LUCID_NETWORK = "lucid_agreement_review";
export const LUCID_NETWORK_URL = `${LUCID_ORIGIN}/${LUCID_NETWORK}`;
