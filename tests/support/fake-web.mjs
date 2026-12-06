// A fake web for the failure-mode tests. It replaces fetch with a function that serves the two
// sites' real files from disk under their local origins, records every request, and can be told
// to block an origin (as a CORS failure or an offline network does), break a file, or add delay.
import { readFile } from "node:fs/promises";

export const LUCID = "http://127.0.0.1:8080";
export const BRIGHTLOAN = "http://localhost:8081";
const ROOTS = new Map([
  [LUCID, new URL("../../lucid-site/", import.meta.url)],
  [BRIGHTLOAN, new URL("../../brightloan-site/", import.meta.url)],
]);

/**
 * The fake web.
 */
export class FakeWeb {
  /**
   * Create it.
   *
   * :param options: {blocked: origins that fail like CORS or no network, broken: {url: body or status},
   *     delayMs: delay before every answer, passthrough: origins handed to the real fetch}.
   */
  constructor(options = {}) {
    this.blocked = new Set(options.blocked || []);
    this.broken = new Map(Object.entries(options.broken || {}));
    this.delayMs = options.delayMs || 0;
    this.passthrough = new Set(options.passthrough || []);
    this.requests = [];
    this.realFetch = globalThis.fetch;
  }

  /**
   * Install it as the global fetch.
   */
  install() {
    globalThis.fetch = this.fetch.bind(this);
  }

  /**
   * Put the real fetch back.
   */
  uninstall() {
    globalThis.fetch = this.realFetch;
  }

  /**
   * The fake fetch.
   *
   * :param input: A URL or request.
   * :param init: The options.
   * :return: A response.
   * :raises TypeError: With "Failed to fetch" for a blocked origin, as a browser does.
   */
  async fetch(input, init = {}) {
    const url = String(input?.url || input);
    const origin = new URL(url).origin;
    this.requests.push({ url, origin, headers: JSON.stringify(init.headers || {}), body: String(init.body || "") });
    if (this.passthrough.has(origin)) {
      return this.realFetch(input, init);
    }
    if (this.delayMs) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, this.delayMs);
        init.signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(Object.assign(new Error("The operation was aborted"), { name: "AbortError" }));
        }, { once: true });
      });
    }
    if (this.blocked.has(origin)) {
      throw new TypeError("Failed to fetch");
    }
    if (this.broken.has(url)) {
      const value = this.broken.get(url);
      return typeof value === "number" ? new Response("broken", { status: value }) : new Response(value, { status: 200 });
    }
    const root = ROOTS.get(origin);
    if (!root) {
      throw new TypeError("Failed to fetch");
    }
    try {
      const body = await readFile(new URL(new URL(url).pathname.slice(1) || "index.html", root));
      return new Response(body, { status: 200, headers: { "Access-Control-Allow-Origin": "*" } });
    } catch {
      return new Response("not found", { status: 404 });
    }
  }

  /**
   * The origins that got a request.
   *
   * :return: The set of origins.
   */
  origins() {
    return new Set(this.requests.map((r) => r.origin));
  }
}
