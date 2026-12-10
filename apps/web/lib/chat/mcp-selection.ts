/** Substring match on the name, as the model submenu matches. */
export function filterMcpServers<T extends { name: string }>(
  servers: readonly T[],
  query: string,
): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...servers];
  return servers.filter((server) => server.name.toLowerCase().includes(q));
}
