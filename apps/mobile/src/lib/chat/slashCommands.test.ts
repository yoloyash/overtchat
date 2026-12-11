import { describe, expect, it } from "vitest";
import {
  CHAT_SLASH_COMMANDS,
  chatSlashCommandQuery,
  exactChatSlashCommand,
  filterChatSlashCommands,
} from "./slashCommands";

describe("chatSlashCommandQuery", () => {
  it("opens for a bare slash and for a single typed token", () => {
    expect(chatSlashCommandQuery("/")).toBe("");
    expect(chatSlashCommandQuery("/Com")).toBe("com");
  });

  it("stays closed for anything that is not one slash token", () => {
    for (const draft of ["", "hello", "/etc/hosts", "and/or", "/model gpt", " /compact", "/compact ", "find /co"]) {
      expect(chatSlashCommandQuery(draft)).toBeNull();
    }
  });
});

describe("filterChatSlashCommands", () => {
  const names = (query: string) =>
    filterChatSlashCommands(CHAT_SLASH_COMMANDS, query).map((command) => command.name);

  it("lists every command for an empty query", () => {
    expect(names("")).toEqual([
      "search",
      "openui",
      "mcp",
      "attach",
      "dictate",
      "compact",
      "model",
      "new",
      "chats",
      "settings",
    ]);
  });

  it("matches by name prefix, then by keyword", () => {
    expect(names("co")).toEqual(["compact", "settings"]);
    expect(names("mod")).toEqual(["model"]);
    expect(names("photo")).toEqual(["attach"]);
    expect(names("summ")).toEqual(["compact"]);
    expect(names("s")).toEqual(["search", "settings", "mcp", "dictate", "compact", "model"]);
  });

  it("does not match inside a word, so one letter keeps the list short", () => {
    expect(names("pact")).toEqual([]);
    expect(names("a")).toEqual(["attach"]);
    expect(names("zzz")).toEqual([]);
  });
});

describe("exactChatSlashCommand", () => {
  const name = (draft: string) =>
    exactChatSlashCommand(CHAT_SLASH_COMMANDS, draft)?.name ?? null;

  it("names a command typed in full, whatever its case", () => {
    expect(name("/new")).toBe("new");
    expect(name("/Settings")).toBe("settings");
    expect(name("  /compact  ")).toBe("compact");
  });

  it("leaves a partial name, a bare slash and a longer draft as messages", () => {
    for (const draft of ["/", "/co", "/news", "/new chat", "use /new", "new"]) {
      expect(name(draft)).toBeNull();
    }
  });
});
