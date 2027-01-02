import { createServer } from "node:http";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export type FixtureReply = { delta: Record<string, unknown>; finish: "stop" | "tool_calls" };

/** Serve scripted OpenAI-compatible replies to an isolated OMP profile. */
export async function startModelFixture(reply: (request: number) => FixtureReply | Promise<FixtureReply>) {
  const root = await mkdtemp(path.join(os.tmpdir(), "overtchat-omp-fixture-"));
  const agentDirectory = path.join(root, "agent");
  await mkdir(agentDirectory);
  const fixture = { root, agentDirectory, requests: 0, server: createServer(async (request, response) => {
    for await (const _ of request) { /* Drain the model request. */ }
    const { delta, finish } = await reply(++fixture.requests);
    // A held reply can outlive the aborted request that asked for it.
    if (response.destroyed) return;
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    const chunk = (delta: unknown, finish_reason: string | null = null) =>
      response.write(`data: ${JSON.stringify({ id: `reply-${fixture.requests}`, object: "chat.completion.chunk", created: 1, model: "fixture", choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
    chunk({ role: "assistant" });
    chunk(delta);
    chunk({}, finish);
    response.end("data: [DONE]\n\n");
  }) };
  await new Promise<void>((resolve) => fixture.server.listen(0, "127.0.0.1", resolve));
  const address = fixture.server.address();
  if (!address || typeof address === "string") throw new Error("Missing model fixture port");
  await writeFile(path.join(agentDirectory, "models.yml"), JSON.stringify({ providers: {
    fixture: { baseUrl: `http://127.0.0.1:${address.port}/v1`, auth: "none", api: "openai-completions", models: [
      { id: "fixture", name: "Fixture", reasoning: false, input: ["text"], contextWindow: 32768, maxTokens: 4096 },
    ] },
  } }));
  return {
    ...fixture,
    get requests() { return fixture.requests; },
    async close() {
      fixture.server.closeAllConnections();
      await new Promise<void>((resolve) => fixture.server.close(() => resolve()));
      await rm(root, { recursive: true, force: true });
    },
  };
}

export function toolCall(id: string, name: string, args: unknown): FixtureReply {
  return {
    delta: { tool_calls: [{ index: 0, id, type: "function", function: { name, arguments: JSON.stringify(args) } }] },
    finish: "tool_calls",
  };
}
