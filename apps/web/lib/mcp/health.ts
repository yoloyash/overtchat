import "server-only";
import type { McpServerRow } from "@/lib/db/mcpServers";
import type { McpServerHealth } from "@/lib/mcp/schema";
import { connectMcpServer } from "@/lib/mcp/runtime";

export async function checkMcpServerHealth(
  server: McpServerRow,
): Promise<McpServerHealth> {
  const startedAt = Date.now();
  try {
    const connection = await connectMcpServer(server);
    const tools = Object.entries(connection.rawTools).map(([name, tool]) => ({
      name,
      description: typeof tool.description === "string" ? tool.description : "",
    }));
    await connection.close();
    return {
      ok: true,
      elapsedMs: Date.now() - startedAt,
      toolCount: tools.length,
      tools,
    };
  } catch (error) {
    return {
      ok: false,
      elapsedMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
