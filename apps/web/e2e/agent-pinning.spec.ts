import { expect, test, type Locator, type Page } from "@playwright/test";
import { agentAttentionFixture, setupAgentAttention } from "./helpers/agent-attention";
import { resetE2eDatabase } from "./helpers/database";

test.beforeEach(resetE2eDatabase);

function section(page: Page, name: string) {
  return page.getByRole("region", { name, exact: true });
}

/** The session titles in a list, without the state a screen reader hears first. */
async function expectRows(list: Locator, titles: string[]) {
  await expect
    .poll(() =>
      list
        .getByRole("link")
        .evaluateAll((links) =>
          links.map((link) => link.getAttribute("title")?.split(" · ")[0]),
        ),
    )
    .toEqual(titles);
}

async function dragRow(page: Page, from: Locator, to: Locator) {
  const start = (await from.boundingBox())!;
  const end = (await to.boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  // A row is picked up once it has moved far enough not to be a click.
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2 + 8, { steps: 4 });
  await expect(page.locator("li[data-dragging]").first()).toBeVisible();
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 15 });
  await page.mouse.up();
  // The dropped row slides into place before another can be picked up.
  await expect(page.locator("li[data-dragging]")).toHaveCount(0);
}

test("pinned sessions lead both groupings in the order they are dragged into", async ({
  page,
}) => {
  const connections = agentAttentionFixture();
  const { pins } = await setupAgentAttention(page, connections);
  await page.getByRole("button", { name: /^Agents/ }).click();
  await page.waitForURL("**/agents/new?**");

  const menu = page.getByRole("menu", { name: "Session actions" });
  const pinned = section(page, "Pinned");
  await expect(pinned).toHaveCount(0);

  // A pinned session leaves its status group; the newest pin goes first.
  async function pin(group: string, title: RegExp) {
    await section(page, group).getByRole("link", { name: title }).click({ button: "right" });
    await menu.getByRole("menuitem", { name: "Pin session" }).click();
  }
  await pin("Done", /^Old refactor/);
  await expectRows(pinned, ["Old refactor"]);
  await expect(section(page, "Done")).toHaveCount(0);
  expect(pins).toEqual([{ sessionId: "seen", change: { pinned: true } }]);
  await pin("Ready to review", /Add pagination/);
  await pin("Working", /Write the docs/);
  await expectRows(pinned, ["Write the docs", "Add pagination", "Old refactor"]);
  await expect(section(page, "Working")).toHaveCount(0);
  // A pinned row still says what its session needs.
  await expect(pinned.getByRole("link", { name: /^Finished: Add pagination/ })).toBeVisible();
  await expect(pinned.getByRole("link", { name: /^Working: Write the docs/ })).toBeVisible();

  // Dragging a row moves it, and does not open it.
  await dragRow(
    page,
    pinned.getByRole("link", { name: /Old refactor/ }),
    pinned.getByRole("link", { name: /Write the docs/ }),
  );
  await expectRows(pinned, ["Old refactor", "Write the docs", "Add pagination"]);
  expect(pins.at(-1)).toEqual({
    sessionId: "seen",
    change: { pinned: true, before: "working" },
  });
  await expect(page).toHaveURL(/\/agents\/new\?/);
  await dragRow(
    page,
    pinned.getByRole("link", { name: /Old refactor/ }),
    pinned.getByRole("link", { name: /Add pagination/ }),
  );
  await expectRows(pinned, ["Write the docs", "Add pagination", "Old refactor"]);
  expect(pins.at(-1)).toEqual({
    sessionId: "seen",
    change: { pinned: true, before: null },
  });

  // The order is the server's, so it is there after a reload.
  await page.reload();
  await expectRows(pinned, ["Write the docs", "Add pagination", "Old refactor"]);

  // The group folds like the others, and stays folded.
  await pinned.getByRole("button", { name: "Pinned" }).click();
  await expect(pinned.getByRole("link")).toHaveCount(0);
  await page.reload();
  await expect(pinned.getByRole("button", { name: "Pinned" })).toHaveAttribute("aria-expanded", "false");
  await pinned.getByRole("button", { name: "Pinned" }).click();

  // Grouped by workspace, pinned sessions are listed once, above the folders.
  await page.getByRole("button", { name: "Agent list options", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Workspace" }).click();
  const workspaces = page.getByRole("list", { name: "Agent workspaces", exact: true });
  await expectRows(pinned, ["Write the docs", "Add pagination", "Old refactor"]);
  await page.getByRole("button", { name: "Expand api" }).click();
  await expect(workspaces.getByRole("link", { name: /Old refactor/ })).toHaveCount(0);
  // Both of the folder's sessions are pinned: it lists none, but is not empty.
  await expect(workspaces.getByText("No sessions")).toHaveCount(0);

  // Unpinning returns a session to its folder.
  await pinned.getByRole("link", { name: /Old refactor/ }).click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Unpin session" }).click();
  await expectRows(pinned, ["Write the docs", "Add pagination"]);
  await expect(workspaces.getByRole("link", { name: /^Old refactor/ })).toBeVisible();
  expect(pins.at(-1)).toEqual({ sessionId: "seen", change: { pinned: false } });

  // A click still opens a pinned session.
  await pinned.getByRole("link", { name: /Add pagination/ }).click();
  await page.waitForURL("**/agents/ready");
});

test("a server that cannot pin offers no pin action", async ({ page }) => {
  const connections = agentAttentionFixture();
  for (const item of connections.flatMap((connection) =>
    connection.workspaces.flatMap((workspace) => workspace.sessions),
  )) {
    delete item.pinOrder;
  }
  await setupAgentAttention(page, connections);
  await page.getByRole("button", { name: /^Agents/ }).click();
  await page.waitForURL("**/agents/new?**");
  await section(page, "Done").getByRole("link", { name: /^Old refactor/ }).click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Session actions" });
  await expect(menu.getByRole("menuitem").first()).toHaveText("Mark as unread");
  await expect(menu.getByRole("menuitem", { name: "Pin session" })).toHaveCount(0);
});
