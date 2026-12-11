// The chat composer offers a list of commands while the draft is a single
// slash token, such as "/co". A draft that is anything else ("/etc/hosts",
// "and/or", "/model gpt") is a message and never opens the list.

export type ChatSlashCommandName =
  | "search"
  | "openui"
  | "mcp"
  | "attach"
  | "dictate"
  | "compact"
  | "model"
  | "new"
  | "chats"
  | "settings";

export type ChatSlashCommandGroup = "actions" | "navigate";

export interface ChatSlashCommand {
  name: ChatSlashCommandName;
  group: ChatSlashCommandGroup;
  /** Extra terms the filter matches besides the name. */
  keywords: readonly string[];
}

/** In the order the list shows them, which is the web composer's order. */
export const CHAT_SLASH_COMMANDS: readonly ChatSlashCommand[] = [
  { name: "search", group: "actions", keywords: ["web", "browse"] },
  {
    name: "openui",
    group: "actions",
    keywords: ["ui", "chart", "dashboard", "form", "table", "interactive"],
  },
  { name: "mcp", group: "actions", keywords: ["servers", "tools"] },
  {
    name: "attach",
    group: "actions",
    keywords: ["file", "upload", "image", "photo", "pdf"],
  },
  {
    name: "dictate",
    group: "actions",
    keywords: ["voice", "speak", "microphone", "transcribe"],
  },
  { name: "compact", group: "actions", keywords: ["summarize", "context"] },
  { name: "model", group: "actions", keywords: ["models", "switch"] },
  { name: "new", group: "navigate", keywords: [] },
  { name: "chats", group: "navigate", keywords: ["history", "find"] },
  { name: "settings", group: "navigate", keywords: ["preferences", "config"] },
];

export const CHAT_SLASH_COMMAND_GROUPS: readonly ChatSlashCommandGroup[] = [
  "actions",
  "navigate",
];

/**
 * The name typed so far, lowercased, when the whole draft is one slash token;
 * otherwise null. A bare "/" gives the empty string and lists every command.
 */
export function chatSlashCommandQuery(draft: string): string | null {
  const match = /^\/([a-z-]*)$/i.exec(draft);
  return match ? match[1].toLowerCase() : null;
}

/** Commands whose name or a keyword starts with the query; matching names come first. */
export function filterChatSlashCommands<T extends Pick<ChatSlashCommand, "name" | "keywords">>(
  commands: readonly T[],
  query: string,
): T[] {
  if (!query) return [...commands];
  const starts = commands.filter((command) => command.name.startsWith(query));
  const others = commands.filter(
    (command) =>
      !command.name.startsWith(query) &&
      command.keywords.some((keyword) => keyword.startsWith(query)),
  );
  return [...starts, ...others];
}

/**
 * The command a sent draft names in full, or null. Only an exact name counts:
 * "/co" is a message, so sending never runs a command the person did not type.
 */
export function exactChatSlashCommand<T extends Pick<ChatSlashCommand, "name">>(
  commands: readonly T[],
  draft: string,
): T | null {
  const query = chatSlashCommandQuery(draft.trim());
  if (!query) return null;
  return commands.find((command) => command.name === query) ?? null;
}
