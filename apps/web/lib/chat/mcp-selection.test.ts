import { describe, expect, it } from "vitest";
import { chatMcpServers, toggleChatMcpServer } from "@overtchat/shared";
import { filterMcpServers } from "./mcp-selection";

const available = [
  { id: "files", name: "Files", enabled: true },
  { id: "home", name: "Home Assistant", enabled: false },
  { id: "issues", name: "Issue tracker", enabled: true },
];

const active = (choice: readonly string[] | null) =>
  chatMcpServers(available, choice)
    .filter((server) => server.active)
    .map((server) => server.id);

describe("a chat's MCP servers", () => {
  it("follows the settings until the chat has a choice of its own", () => {
    expect(active(null)).toEqual(["files", "issues"]);
    expect(active(["home"])).toEqual(["home"]);
    expect(active([])).toEqual([]);
  });

  it("ignores a chosen server the user can no longer use", () => {
    expect(active(["home", "removed"])).toEqual(["home"]);
  });

  it("starts the chat's choice from what is on when one server is switched", () => {
    const fromSettings = chatMcpServers(available, null);
    expect(toggleChatMcpServer(fromSettings, "home")).toEqual([
      "files",
      "home",
      "issues",
    ]);
    expect(toggleChatMcpServer(fromSettings, "files")).toEqual(["issues"]);
    const chosen = chatMcpServers(available, ["issues"]);
    expect(toggleChatMcpServer(chosen, "issues")).toEqual([]);
  });

  it("filters by name for the command's submenu", () => {
    expect(filterMcpServers(available, " ASSIST ").map(({ id }) => id)).toEqual([
      "home",
    ]);
    expect(filterMcpServers(available, "")).toHaveLength(3);
    expect(filterMcpServers(available, "calendar")).toEqual([]);
  });
});
