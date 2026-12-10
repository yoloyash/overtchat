import { describe, expect, it } from "vitest";
import {
  CHAT_SLASH_COMMANDS,
  chatSlashCommandQuery,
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
    expect(names("")).toEqual(["compact", "model", "attach"]);
  });

  it("matches by name prefix, then by keyword", () => {
    expect(names("co")).toEqual(["compact"]);
    expect(names("mod")).toEqual(["model"]);
    expect(names("photo")).toEqual(["attach"]);
    expect(names("summ")).toEqual(["compact"]);
  });

  it("matches inside a name and returns nothing for an unknown command", () => {
    expect(names("pact")).toEqual(["compact"]);
    expect(names("zzz")).toEqual([]);
  });
});
