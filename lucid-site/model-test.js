// A small check that the visitor's model and key work, and that the model makes tool calls.
// Lucid cannot review without tool calls. The check sends a one-line prompt and a dummy
// tool: no agreement text is involved.
import { Findings } from "./findings.js";

/**
 * Checks a model through the runtime's LLM client.
 */
export class ModelTest {
  /**
   * The dummy tool offered to the model.
   */
  static TOOL = {
    type: "function",
    function: {
      name: "lucid_ping",
      description: "Call this tool to show that tool calls work.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  };

  /**
   * Ask the model to call the dummy tool.
   *
   * :param llm: The runtime's LlmClient, with a chat() method.
   * :param model: The model name.
   * :return: {ok, title, detail}, with the reason and next step when it fails.
   */
  static async run(llm, model) {
    try {
      const reply = await llm.chat({
        model,
        messages: [{ role: "user", content: "Call the lucid_ping tool now. Do not write anything else." }],
        tools: [ModelTest.TOOL],
        origin: "lucid-model-test",
      });
      if (reply.toolCalls && reply.toolCalls.length) {
        return { ok: true, title: "The model works", detail: `${model} answered and made a tool call.` };
      }
      const none = Findings.explainError("The model made no tool calls");
      return { ok: false, title: none.title, detail: none.detail };
    } catch (error) {
      const why = Findings.explainError(error);
      return { ok: false, title: why.title, detail: why.detail };
    }
  }
}
