// Shared setup for Brightloan's tests: loads the built network and manifest, registers the
// page's actions in the runtime's real registry, and builds the runner context the engine
// would pass to runAgent. No DOM stand-in is needed: Brightloan's actions touch no page element.
import { readFile } from "node:fs/promises";
import { ActionRegistry } from "../runtime/actions.js";
import { AgentNetwork } from "../runtime/kernel.js";
import { buildToolTable } from "../runtime/runner.js";
import { TraceBus } from "../runtime/trace.js";
import { registerActions } from "../site-actions.js";

export const NETWORK_NAME = "brightloan_assistant";
export const BASE = "http://localhost:8081";

/**
 * Helpers for the test files.
 */
export class Helpers {
  /**
   * Read the built network and the manifest.
   *
   * :return: {config, manifest, network}.
   */
  static async load() {
    const config = JSON.parse(await readFile(new URL(`../${NETWORK_NAME}.network.json`, import.meta.url), "utf8"));
    const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
    return { config, manifest, network: new AgentNetwork(config, NETWORK_NAME) };
  }

  /**
   * The scope the page's actions are registered under.
   *
   * :return: {base, network}.
   */
  static scope() {
    return { base: BASE, network: NETWORK_NAME };
  }

  /**
   * Create a registry with the page's actions registered.
   *
   * :return: The registry.
   */
  static async registry() {
    const registry = new ActionRegistry();
    await registerActions({ register: registry.register.bind(registry, Helpers.scope()) });
    return registry;
  }

  /**
   * Run one action by name through the registry, as a tool call would, with its schema checked.
   *
   * :param registry: The registry.
   * :param name: The action name.
   * :param args: The arguments.
   * :return: The receipt's result.
   * :raises Error: When the arguments fail the schema.
   */
  static async run(registry, name, args) {
    const entry = registry.catalog(Helpers.scope()).find((e) => e.name === name);
    if (!entry) {
      throw new Error(`Action ${name} is not registered.`);
    }
    const plan = registry.prepare({ kind: "action", action: entry.ref, arguments: args });
    const receipts = await registry.execute(plan, async () => true, `test-${name}`);
    return receipts[0];
  }

  /**
   * Build the runner context.
   *
   * :param loaded: The result of load().
   * :param registry: The registry.
   * :param model: The scripted model.
   * :return: The context for runAgent.
   */
  static context(loaded, registry, model) {
    return {
      network: loaded.network,
      manifest: loaded.manifest,
      actions: registry,
      baseOrigin: BASE,
      displayOrigin: new URL(BASE).host,
      trace: new TraceBus(),
      isTop: true,
      frontMan: loaded.network.findFrontMan(),
      history: [],
      llm: model,
      confirmWebsiteActions: async () => true,
    };
  }

  /**
   * The tool names an agent is offered.
   *
   * :param loaded: The result of load().
   * :param ctx: The context.
   * :param agent: The agent name.
   * :return: The sorted tool names.
   */
  static async toolsOf(loaded, ctx, agent) {
    const spec = loaded.network.getAgentSpec(agent);
    const table = await buildToolTable(ctx, spec, [], null);
    return [...table.toolByName.keys()].sort();
  }
}
