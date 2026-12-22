import { expect, test, type Locator } from "@playwright/test";
import { openE2eDatabase, resetE2eDatabase, setupUrl } from "./helpers/database";

test.beforeEach(resetE2eDatabase);

for (const pinWriteDelay of [0, 350]) {
  test(`pins persist, include older chats, and keep their project across sidebar actions (${pinWriteDelay}ms writes)`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    if (pinWriteDelay) {
      await page.route("**/api/chats/*", async (route) => {
        if (route.request().method() === "PATCH") {
          await new Promise((resolve) => setTimeout(resolve, pinWriteDelay));
        }
        await route.continue();
      });
    }
    await page.goto(await setupUrl());
    await page.locator("#name").fill("Pin Test Admin");
    await page.locator("#email").fill("pin-admin@overtchat-test.local");
    await page.locator("#password").fill("test-password-123");
    await page.getByRole("button", { name: "Create account" }).click();
    await page.waitForURL("**/");

    const db = openE2eDatabase();
    const oldTimestamp = Date.now() - 40 * 86_400_000;
    try {
      const owner = db.prepare("SELECT id FROM user LIMIT 1").get() as { id: string };
      db.prepare("INSERT INTO projects (id, user_id, name, instructions) VALUES ('pin-project', ?, 'Pin Project', 'Keep project instructions')")
        .run(owner.id);
      const insert = db.prepare("INSERT INTO chats (id, user_id, title, kind, pinned, updated_at, project_id) VALUES (?, ?, ?, ?, ?, ?, ?)");
      insert.run("old-pin", owner.id, "Old pinned chat", "text", 1, oldTimestamp, null);
      insert.run("project-chat", owner.id, "Project conversation", "voice", 0, Date.now(), "pin-project");
      insert.run("recent-chat", owner.id, "Weekend Ideas", "text", 0, Date.now() + 1, null);
      for (let i = 0; i < 110; i++) {
        insert.run(`filler-${i}`, owner.id, `Recent filler ${i}`, "text", 0, Date.now() - 1000 - i, null);
      }
    } finally {
      db.close();
    }
    const rejectedPatch = await page.request.patch("/api/chats/recent-chat", {
      data: { title: "Changed title", pinned: true, projectId: "missing-project" },
    });
    expect(rejectedPatch.status()).toBe(404);
    const unchangedDb = openE2eDatabase();
    try {
      expect(unchangedDb.prepare("SELECT title, pinned, project_id FROM chats WHERE id = 'recent-chat'").get())
        .toEqual({ title: "Weekend Ideas", pinned: 0, project_id: null });
    } finally {
      unchangedDb.close();
    }
    await page.reload();

    const sidebar = page.locator("[data-desktop-sidebar]");
    const pins = sidebar.getByRole("region", { name: "Pinned chats" });
    await expect(pins.getByRole("link", { name: "Old pinned chat", exact: true })).toBeVisible();
    await expect(sidebar.getByRole("link", { name: "Old pinned chat", exact: true })).toHaveCount(1);
    const row = (root: Locator, name: string) => root.getByRole("link", { name, exact: true }).locator("..");

    // The inline control is keyboard reachable and activates without navigating.
    const weekend = row(sidebar, "Weekend Ideas");
    await weekend.getByRole("link").focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(weekend.getByRole("button", { name: "Pin chat", exact: true })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(pins.getByRole("link", { name: "Weekend Ideas", exact: true })).toBeVisible();
    await expect(page.getByRole("menu", { includeHidden: true })).toHaveCount(0);
    await expect(pins.getByRole("link", { name: "Weekend Ideas", exact: true })).toBeFocused();
    await expect(sidebar.getByRole("link", { name: "Weekend Ideas", exact: true })).toHaveCount(1);
    await expect(pins.getByRole("link")).toHaveText(["Weekend Ideas", "Old pinned chat"]);

    // Keep the closing popup mounted longer than the PATCH. This exposes late
    // trigger focus restoration that can overwrite focus after the row moves.
    await page.addStyleTag({ content: '[role="menu"] { transition-duration: 600ms !important; animation-duration: 600ms !important; }' });
    // Menu items are portaled outside the row, but keyboard focus stays in the sidebar.
    await row(pins, "Weekend Ideas").getByRole("button", { name: "Chat actions" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("menuitem", { name: "Unpin", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menu", { includeHidden: true })).toHaveCount(0);
    await expect(sidebar.getByRole("link", { name: "Weekend Ideas", exact: true })).toBeFocused();
    await expect(pins.getByRole("link", { name: "Weekend Ideas", exact: true })).toHaveCount(0);
    await row(sidebar, "Weekend Ideas").getByRole("button", { name: "Chat actions" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("menuitem", { name: "Pin", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menu", { includeHidden: true })).toHaveCount(0);
    await expect(pins.getByRole("link", { name: "Weekend Ideas", exact: true })).toBeFocused();

    // Project pinning preserves the project, including its move-menu selection.
    await sidebar.getByRole("button", { name: "Expand", exact: true }).click();
    const projectRow = row(sidebar, "Project conversation");
    await projectRow.hover();
    await projectRow.getByRole("button", { name: "Chat actions" }).click();
    await page.getByRole("menuitem", { name: "Pin", exact: true }).click();
    await expect(pins.getByRole("link", { name: "Project conversation", exact: true })).toBeVisible();
    await expect(sidebar.getByRole("link", { name: "Project conversation", exact: true })).toHaveCount(2);
    await page.reload();
    await expect(pins.getByRole("link", { name: "Weekend Ideas", exact: true })).toBeVisible();
    await expect(pins.getByRole("link", { name: "Project conversation", exact: true })).toBeVisible();
    const pinnedProject = row(pins, "Project conversation");
    await page.screenshot({ path: "test-results/chat-pinning-desktop.png" });
    await pinnedProject.hover();
    await pinnedProject.getByRole("button", { name: "Chat actions" }).click();
    await page.getByRole("menuitem", { name: /^Move to/ }).hover();
    await expect(page.getByRole("menuitem", { name: "Pin Project", exact: true })).toBeDisabled();
    await page.getByRole("menuitem", { name: "No project", exact: true }).click();
    await expect(pins.getByRole("link", { name: "Project conversation", exact: true })).toBeVisible();
    await expect(sidebar.getByRole("link", { name: "Project conversation", exact: true })).toHaveCount(1);

    // A failed write leaves the pin in place and exposes a retryable error.
    await page.route("**/api/chats/recent-chat", async (route) => {
      if (route.request().method() === "PATCH") await route.fulfill({ status: 500 });
      else await route.continue();
    });
    await row(pins, "Weekend Ideas").getByRole("button", { name: "Unpin chat", exact: true }).click();
    await expect(page.getByRole("region", { name: "Notifications" }).getByText("Failed to unpin chat", { exact: true })).toBeVisible();
    await expect(pins.getByRole("link", { name: "Weekend Ideas", exact: true })).toBeVisible();
    await page.unroute("**/api/chats/recent-chat");

    // The same controls work in the browser's touch drawer.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Open sidebar" }).click();
    const drawer = page.getByRole("dialog", { name: "Navigation" });
    const mobilePins = drawer.getByRole("region", { name: "Pinned chats" });
    const mobileWeekend = row(mobilePins, "Weekend Ideas");
    await mobileWeekend.getByRole("button", { name: "Chat actions" }).click();
    await drawer.getByRole("menuitem", { name: "Unpin", exact: true }).click();
    await expect(mobilePins.getByRole("link", { name: "Weekend Ideas", exact: true })).toHaveCount(0);
    await expect(drawer.getByRole("link", { name: "Weekend Ideas", exact: true })).toBeVisible();
    await page.screenshot({ path: "test-results/chat-pinning-mobile.png" });

    // Unpinning an old chat does not manufacture activity to keep it in recents.
    await row(mobilePins, "Old pinned chat").getByRole("button", { name: "Unpin chat", exact: true }).click();
    await expect(drawer.getByRole("link", { name: "Old pinned chat", exact: true })).toHaveCount(0);

    const projectPin = row(mobilePins, "Project conversation");
    await projectPin.getByRole("button", { name: "Chat actions" }).click();
    await drawer.getByRole("menuitem", { name: "Delete", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete", exact: true }).click();
    await expect(mobilePins).toHaveCount(0);
    const verificationDb = openE2eDatabase();
    try {
      expect(verificationDb.prepare("SELECT updated_at, pinned FROM chats WHERE id = 'old-pin'").get())
        .toEqual({ updated_at: oldTimestamp, pinned: 0 });
      expect(verificationDb.prepare("SELECT id FROM chats WHERE id = 'project-chat'").get()).toBeUndefined();
    } finally {
      verificationDb.close();
    }
  });
}

test("hides pin controls when an older server does not advertise support", async ({ page }) => {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Legacy Server Admin");
  await page.locator("#email").fill("legacy-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");

  const db = openE2eDatabase();
  try {
    const owner = db.prepare("SELECT id FROM user LIMIT 1").get() as { id: string };
    db.prepare("INSERT INTO chats (id, user_id, title) VALUES ('legacy-chat', ?, 'Legacy conversation')").run(owner.id);
  } finally {
    db.close();
  }
  await page.route("**/api/capabilities", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    delete body.capabilities.chatPinning;
    await route.fulfill({ response, json: body });
  });
  await page.route("**/api/chats", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    for (const chat of body.chats) delete chat.pinned;
    await route.fulfill({ response, json: body });
  });
  await page.reload();
  const sidebar = page.locator("[data-desktop-sidebar]");
  const row = sidebar.getByRole("link", { name: "Legacy conversation", exact: true }).locator("..");
  await expect(row.getByRole("link")).toBeVisible();
  await expect(row.getByRole("button", { name: "Pin chat", exact: true })).toHaveCount(0);
  await row.getByRole("button", { name: "Chat actions" }).click();
  await expect(page.getByRole("menuitem", { name: "Rename", exact: true })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Pin", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // The browser's touch drawer uses the same support gate.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Open sidebar" }).click();
  const drawer = page.getByRole("dialog", { name: "Navigation" });
  const touchRow = drawer.getByRole("link", { name: "Legacy conversation", exact: true }).locator("..");
  await expect(touchRow.getByRole("button", { name: "Pin chat", exact: true })).toHaveCount(0);
  await touchRow.getByRole("button", { name: "Chat actions" }).click();
  await expect(drawer.getByRole("menuitem", { name: "Rename", exact: true })).toBeVisible();
  await expect(drawer.getByRole("menuitem", { name: "Pin", exact: true })).toHaveCount(0);
});

test.describe("touch generation indicators", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  for (const pinningSupported of [false, true]) {
    test(`keeps generation visible beside actions with pinning=${pinningSupported}`, async ({ page }) => {
      await page.route("**/api/chats/active", (route) => route.fulfill({
        json: { activeChatIds: ["touch-recent", "touch-pin"] },
      }));
      if (!pinningSupported) {
        await page.route("**/api/capabilities", async (route) => {
          const response = await route.fetch();
          const body = await response.json();
          delete body.capabilities.chatPinning;
          await route.fulfill({ response, json: body });
        });
      }
      await page.goto(await setupUrl());
      await page.locator("#name").fill("Touch Generation Admin");
      await page.locator("#email").fill("touch-generation@overtchat-test.local");
      await page.locator("#password").fill("test-password-123");
      await page.getByRole("button", { name: "Create account" }).click();
      await page.waitForURL("**/");

      const db = openE2eDatabase();
      try {
        const owner = db.prepare("SELECT id FROM user LIMIT 1").get() as { id: string };
        const insert = db.prepare("INSERT INTO chats (id, user_id, title, pinned, updated_at) VALUES (?, ?, ?, ?, ?)");
        insert.run("touch-recent", owner.id, "A long recent conversation that is still generating", 0, Date.now());
        insert.run("touch-pin", owner.id, "A long pinned conversation that is still generating", Number(pinningSupported), Date.now() - 1);
      } finally {
        db.close();
      }
      await page.reload();
      await page.getByRole("button", { name: "Open sidebar" }).tap();
      const drawer = page.getByRole("dialog", { name: "Navigation" });

      for (const id of ["touch-recent", "touch-pin"]) {
        const row = drawer.locator(`[data-chat-id="${id}"]`);
        const status = row.getByRole("status", { name: /Generating response for/ });
        const actions = row.getByRole("button", { name: "Chat actions" });
        await expect(status).toHaveCSS("opacity", "1");
        await expect(actions).toHaveCSS("opacity", "1");
        // The ring leads the title, as an agent session's state does, and
        // stays clear of the actions.
        async function expectIndicatorSpacing() {
          const bounds = await row.evaluate((element) => {
            const link = element.querySelector("a")!;
            const indicator = element.querySelector('[role="status"]')!.getBoundingClientRect();
            const action = element.querySelector('button[aria-label="Chat actions"]')!.getBoundingClientRect();
            return {
              titleLeft: link.getBoundingClientRect().left + parseFloat(getComputedStyle(link).paddingLeft),
              indicatorLeft: indicator.left,
              indicatorRight: indicator.right,
              actionLeft: action.left,
            };
          });
          expect(Math.abs(bounds.indicatorLeft - bounds.titleLeft)).toBeLessThan(1);
          expect(bounds.indicatorRight).toBeLessThanOrEqual(bounds.actionLeft);
        }
        await expectIndicatorSpacing();

        await actions.tap();
        await expect(drawer.getByRole("menuitem", { name: "Rename", exact: true })).toBeVisible();
        await expect(status).toHaveCSS("opacity", "1");
        await expectIndicatorSpacing();
        await page.keyboard.press("Escape");
        // Closing animates the popup and then restores focus to its trigger.
        // Finish that transition before opening another menu or moving the row.
        await expect(drawer.getByRole("menu", { includeHidden: true })).toHaveCount(0);
      }

      if (pinningSupported) {
        await drawer.locator('[data-chat-id="touch-pin"]').getByRole("button", { name: "Unpin chat" }).tap();
        await expect(drawer.getByRole("region", { name: "Pinned chats" })).toHaveCount(0);
        await expect(drawer.locator('[data-chat-id="touch-pin"]').getByRole("status")).toHaveCSS("opacity", "1");
      }
    });
  }
});
