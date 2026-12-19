import { expect, test } from "@playwright/test";
import { openE2eDatabase, resetE2eDatabase, setupUrl } from "./helpers/database";

test.beforeEach(resetE2eDatabase);

test("an MCP call is one line that opens to readable input and output", async ({ page }) => {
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
      next: "end-of-payload",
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
            { type: "text", text: "Two rooms have no sensor.\nCheck the hallway." },
            { type: "text", text: JSON.stringify(structuredContent) },
          ],
        },
      },
      {
        type: "dynamic-tool",
        toolName: "mcp__home_assistant__set_temperature",
        toolCallId: "set",
        state: "output-available",
        input: { entity_id: "climate.attic" },
        output: { isError: true, content: [{ type: "text", text: "Entity not found" }] },
      },
      { type: "text", text: "Heating history loaded." },
    ]), 1);
  } finally {
    db.close();
  }

  await page.goto("/chat/mcp-display");
  await expect(page.getByText("Heating history loaded.")).toBeVisible();
  await page.getByRole("button", { name: /Home Assistant · set temperature failed/ }).click();
  const call = page.getByRole("button", { name: "Home Assistant · search Done", exact: true });
  await expect(call).toHaveAttribute("aria-expanded", "false");
  await expect(
    page.getByRole("button", { name: "Home Assistant · set temperature Failed", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("climate", { exact: false })).toHaveCount(0);

  await call.click();
  await expect(page.locator("pre[aria-label='Input']")).toContainText('"domain_filter": "climate"');
  const output = page.locator("pre[aria-label='Output']");
  // Text reads as written, and the structured copy is printed once, indented.
  await expect(output).toContainText("Two rooms have no sensor.\nCheck the hallway.", {
    useInnerText: true,
  });
  await expect(output).toContainText('"entities": [');
  await expect(output).not.toContainText("structuredContent");
  await expect(output).toHaveCSS("overflow-y", "auto");

  await expect(output).not.toContainText("end-of-payload");
  await page.getByRole("button", { name: /^Show all \([\d,]+ characters\)$/ }).click();
  await expect(output).toContainText("end-of-payload");
  expect((await output.innerText()).match(/climate\.living_room/g)).toHaveLength(43);
});
