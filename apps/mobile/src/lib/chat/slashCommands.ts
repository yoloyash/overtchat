// The chat composer offers a short list of commands while the draft is a
// single slash token, such as "/co". Like the web composer, a draft that is
// anything else ("/etc/hosts", "and/or", "/model gpt") never opens the list.

export type ChatSlashCommandName = "compact" | "model" | "attach";

export interface ChatSlashCommand {
  name: ChatSlashCommandName;
  /** Extra terms the filter matches besides the name. */
  keywords: readonly string[];
}

export const CHAT_SLASH_COMMANDS: readonly ChatSlashCommand[] = [
  { name: "compact", keywords: ["summarize", "context"] },
  { name: "model", keywords: ["models", "switch"] },
  { name: "attach", keywords: ["photo", "file", "upload"] },
];

/**
 * The name typed so far, lowercased, when the whole draft is one slash token;
 * otherwise null. A bare "/" gives the empty string and lists every command.
 */
export function chatSlashCommandQuery(draft: string): string | null {
  const match = /^\/([a-z-]*)$/i.exec(draft);
  return match ? match[1].toLowerCase() : null;
}

/** Commands whose name or keywords match the query; names that start with it come first. */
export function filterChatSlashCommands(
  commands: readonly ChatSlashCommand[],
  query: string,
): ChatSlashCommand[] {
  if (!query) return [...commands];
  const starts = commands.filter((command) => command.name.startsWith(query));
  const others = commands.filter(
    (command) =>
      !command.name.startsWith(query) &&
      (command.name.includes(query) ||
        command.keywords.some((keyword) => keyword.startsWith(query))),
  );
  return [...starts, ...others];
}
