// A fake OpenAI-compatible provider for the end-to-end tests. It listens on a loopback port,
// records every request it gets (URL, headers and body) and replies from a script, as an SSE
// stream, the way the runtime's LlmClient expects.
import { createServer } from "node:http";

/**
 * A scripted provider. Each chat request gets the next step of the script.
 */
export class FakeProvider {
  /**
   * Create the provider.
   *
   * :param steps: The script. A step is {tool, arguments}, {text}, or {status} for an HTTP error.
   * :param options: {delayMs} to wait before every reply, as a slow network does.
   */
  constructor(steps, options = {}) {
    this.steps = steps;
    this.delayMs = options.delayMs || 0;
    this.requests = [];
    this.server = createServer(this.#handle.bind(this));
    this.baseUrl = "";
  }

  /**
   * Start listening on a free loopback port.
   *
   * :return: The base URL, for example http://127.0.0.1:41234.
   */
  async start() {
    await new Promise((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    this.baseUrl = `http://127.0.0.1:${this.server.address().port}`;
    return this.baseUrl;
  }

  /**
   * Stop listening.
   */
  async stop() {
    this.server.closeAllConnections?.();
    await new Promise((resolve) => this.server.close(resolve));
  }

  /**
   * Handle one request.
   *
   * :param req: The request.
   * :param res: The response.
   */
  async #handle(req, res) {
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(chunk);
    }
    const body = Buffer.concat(chunks).toString("utf8");
    this.requests.push({ url: req.url, method: req.method, headers: { ...req.headers }, body });
    const step = this.steps[this.requests.length - 1];
    if (this.delayMs) {
      await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    }
    if (!step) {
      res.writeHead(500, { "Content-Type": "text/plain" });
      res.end("The fake provider ran out of steps.");
      return;
    }
    if (step.status) {
      res.writeHead(step.status, { "Content-Type": "text/plain" });
      res.end(step.message || "error");
      return;
    }
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const send = (delta, finish) => res.write(`data: ${JSON.stringify({ model: "fake-model", choices: [{ delta, finish_reason: finish || null }] })}\n\n`);
    if (step.tool) {
      send({ tool_calls: [{ index: 0, id: `call-${this.requests.length}`, type: "function", function: { name: step.tool, arguments: JSON.stringify(step.arguments || {}) } }] }, "tool_calls");
    } else {
      send({ content: step.text }, "stop");
    }
    res.end("data: [DONE]\n\n");
  }
}
