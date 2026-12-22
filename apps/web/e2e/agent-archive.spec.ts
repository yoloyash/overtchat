import { expect, test } from "@playwright/test";
import { agentAttentionFixture, setupAgentAttention } from "./helpers/agent-attention";
import { resetE2eDatabase } from "./helpers/database";

test.beforeEach(resetE2eDatabase);

test("archive and restore a session across the two sidebar groupings", async ({ page }) => {
  const connections = agentAttentionFixture();
  const sessions = connections.flatMap(connection =>
    connection.workspaces.flatMap(workspace => workspace.sessions),
  );
  const session = sessions.find(item => item.id === "seen")!;
  session.archivedAt = null;
  await setupAgentAttention(page, connections);
  await page.route("**/api/agent-sessions/seen/archive", route => {
    session.archivedAt = route.request().postDataJSON().archived ? Date.now() : null;
    return route.fulfill({ status: 204 });
  });
  await page.getByRole("button", { name: /^Agents/ }).click();
  const row = page.getByRole("link", { name: /^Old refactor/ });
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Archive session" }).click();
  const archive = page.getByRole("button", { name: "Archived (1)", exact: true });
  await expect(archive).toHaveAttribute("aria-expanded", "false");
  await expect(row).toHaveCount(0);
  await page.getByRole("button", { name: "Agent list options", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Workspace" }).click();
  await archive.click();
  await page.reload();
  await expect(archive).toHaveAttribute("aria-expanded", "true");
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Restore session" }).click();
  await expect(archive).toHaveCount(0);
  await page.getByRole("button", { name: "Expand api" }).click();
  await expect(row).toBeVisible();
});
