import { expect, test } from "@playwright/test";
import { openE2eDatabase, resetE2eDatabase, setupUrl } from "./helpers/database";

test.beforeEach(resetE2eDatabase);

test("large MCP results stay compact and expand inline without losing details", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(await setupUrl());
  await page.locator("#name").fill("MCP Tester");
  await page.locator("#email").fill("mcp-display@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");

  const db = openE2eDatabase();
  try {
    const owner = db.prepare("SELECT id FROM user LIMIT 1").get() as { id: string };
    db.prepare(
      "INSERT INTO chats (id, user_id, title) VALUES ('mcp-display', ?, 'Heating history')",
    ).run(owner.id);
    const structuredContent = {
      entities: Array.from({ length: 43 }, () => "climate.living_room"),
      history: "x".repeat(20_000),
    };
    db.prepare(
      "INSERT INTO messages (id, chat_id, role, parts, created_at) VALUES (?, 'mcp-display', ?, ?, ?)",
    ).run("mcp-answer", "assistant", JSON.stringify([
      {
        type: "dynamic-tool",
        toolName: "mcp__home_assistant__search",
        toolCallId: "search",
        state: "output-available",
        input: { domain_filter: "climate" },
        output: {
          structuredContent,
          content: [
            { type: "text", text: JSON.stringify(structuredContent) },
            { type: "resource_link", uri: "file:///report.json", name: "Report" },
          ],
        },
      },
      { type: "text", text: "Heating history loaded." },
    ]), 1);
  } finally {
    db.close();
  }

  await page.goto("/chat/mcp-display");
  await expect(page.getByText("Heating history loaded.")).toBeVisible();
  await page.getByRole("button", { name: /Home Assistant.*search/i }).click();
  const output = page.getByRole("button", { name: /^Output/i });
  await expect(output).toContainText("entities: [43]");
  await expect(page.getByText("climate.living_room", { exact: false })).toHaveCount(0);

  await output.click();
  const details = page.locator("pre[aria-label='Output']");
  await expect(details).toContainText("climate.living_room");
  await expect(details).not.toContainText("file:///report.json");
  await expect(details).toHaveCSS("overflow-y", "auto");
  await page.getByRole("button", { name: "Show more", exact: true }).click();
  await expect(details).toContainText("file:///report.json");
});
