/** One MCP server as the composer shows it for the open chat. */
export interface ComposerMcpServer {
  id: string;
  name: string;
  /** Whether this chat's next message is offered its tools. */
  active: boolean;
}

/**
 * The servers a chat may use, each marked on or off. A chat the user chose
 * servers for keeps that choice; any other chat follows the ones they have
 * on in their settings.
 */
export function chatMcpServers(
  available: readonly { id: string; name: string; enabled: boolean }[],
  choice: readonly string[] | null,
): ComposerMcpServer[] {
  return available.map(({ id, name, enabled }) => ({
    id,
    name,
    active: choice ? choice.includes(id) : enabled,
  }));
}

/** The chat's choice after one server is switched. */
export function toggleChatMcpServer(
  servers: readonly ComposerMcpServer[],
  id: string,
): string[] {
  return servers
    .filter((server) => (server.id === id ? !server.active : server.active))
    .map((server) => server.id);
}

/** Substring match on the name, as the model submenu matches. */
export function filterMcpServers<T extends { name: string }>(
  servers: readonly T[],
  query: string,
): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...servers];
  return servers.filter((server) => server.name.toLowerCase().includes(q));
}
