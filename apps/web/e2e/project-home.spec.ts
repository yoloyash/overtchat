import { expect, test, type Page } from "@playwright/test";
import { openE2eDatabase, resetE2eDatabase, setupUrl } from "./helpers/database";

test.beforeEach(resetE2eDatabase);

async function createAccountAndProject(page: Page) {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Project Admin");
  await page.locator("#email").fill("project-admin@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");

  const db = openE2eDatabase();
  const now = Date.now();
  try {
    const user = db.prepare("SELECT id FROM user LIMIT 1").get() as
      { id: string } | undefined;
    if (!user) throw new Error("Signup user was not created");
    db.prepare(
      `INSERT INTO projects (id, user_id, name, instructions, created_at, updated_at)
       VALUES ('home-project', ?, 'Launch plan', 'Answer as a release manager.', ?, ?)`,
    ).run(user.id, now, now);
    const insertModel = db.prepare(
      `INSERT INTO model_configs (
        id, label, provider_id, api_format, base_url, api_key, model,
        tool_calling_enabled, enabled, sort_order, created_at, updated_at
      ) VALUES (?, ?, 'custom', 'openai-chat', 'http://127.0.0.1:1/v1',
        'test-key', ?, 0, 1, ?, ?, ?)`,
    );
    insertModel.run("first-model", "First Model", "first", 0, now, now);
    insertModel.run("project-model", "Project Model", "project", 1, now, now);
    const insertChat = db.prepare(
      `INSERT INTO chats (id, user_id, project_id, title, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    insertChat.run("in-project", user.id, "home-project", "Rollout checklist", now, now);
    insertChat.run("outside", user.id, null, "Unrelated chat", now, now);
  } finally {
    db.close();
  }
}

test("a project's default model starts its new chats and survives model removal", async ({
  page,
}) => {
  await createAccountAndProject(page);
  await page.goto("/projects/home-project");

  await expect(page.getByRole("heading", { name: "Launch plan" })).toBeVisible();
  await expect(page.getByText("Answer as a release manager.")).toBeVisible();
  const chats = page.getByRole("region", { name: "Chats" });
  await expect(chats.getByRole("link", { name: /Rollout checklist/ })).toBeVisible();
  await expect(chats.getByText("Unrelated chat")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "First Model", exact: true }),
  ).toBeVisible();

  await page.getByRole("combobox", { name: "Default model" }).click();
  await page.getByRole("option", { name: "Project Model" }).click();
  await expect(
    page.getByRole("button", { name: "Project Model", exact: true }),
  ).toBeVisible();

  // A fresh visit starts with the saved project default.
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Project Model", exact: true }),
  ).toBeVisible();
  // Chats outside the project keep the account default.
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "First Model", exact: true }),
  ).toBeVisible();

  const requests: { modelConfigId: string; projectId: string | null }[] = [];
  await page.route("**/api/chat", async (route) => {
    requests.push(route.request().postDataJSON());
    await route.abort();
  });
  await page.goto("/projects/home-project");
  await page.getByPlaceholder("Message…").fill("Draft the announcement");
  await page.getByLabel("Send message").click();
  await expect.poll(() => requests.length).toBe(1);
  expect(requests[0]).toMatchObject({
    modelConfigId: "project-model",
    projectId: "home-project",
  });
  await page.unroute("**/api/chat");

  const rejected = await page.request.patch("/api/projects/home-project", {
    data: { defaultModelId: "missing-model" },
  });
  expect(rejected.status()).toBe(400);

  const db = openE2eDatabase();
  try {
    db.pragma("foreign_keys = ON");
    db.prepare("DELETE FROM model_configs WHERE id = 'project-model'").run();
  } finally {
    db.close();
  }
  await page.goto("/projects/home-project");
  await expect(
    page.getByRole("button", { name: "First Model", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Default model" })).toContainText(
    "Account default",
  );
});

test("project chats link back to their project", async ({ page }) => {
  await createAccountAndProject(page);
  await page.goto("/chat/in-project");
  const crumb = page
    .locator("header[data-titlebar]")
    .getByRole("link", { name: "Launch plan" });
  await expect(crumb).toBeVisible();
  await crumb.click();
  await page.waitForURL("**/projects/home-project");
  await expect(page.getByRole("heading", { name: "Launch plan" })).toBeVisible();
});

test("a project wears the icon and color it was given", async ({ page }) => {
  await createAccountAndProject(page);
  const sidebarIcon = (name: string) =>
    page
      .getByRole("link", { name, exact: true })
      .locator("[data-project-icon]");

  // A name is enough for a new project; it starts as a plain folder.
  await page.getByRole("button", { name: "New project" }).click();
  const create = page.getByRole("dialog", { name: "New project" });
  await create.locator("#project-name").fill("Taxes");
  await expect(create.getByRole("radio")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await page.waitForURL("**/projects/**");
  await expect(sidebarIcon("Taxes")).toHaveAttribute(
    "data-project-icon",
    "folder",
  );

  // The icon beside the name opens the choice of icon and color.
  await page.getByRole("button", { name: "New project" }).click();
  await create.locator("#project-name").fill("Dog walks");
  await create.getByRole("button", { name: "Change icon and color" }).click();
  await expect(create.getByRole("radio", { name: "Folder" })).toBeChecked();
  await expect(create.getByRole("radio", { name: "Gray" })).toBeChecked();
  await create.getByRole("radio", { name: "Dog" }).click();
  await create.getByRole("button", { name: "Create", exact: true }).click();
  await expect(sidebarIcon("Dog walks")).toHaveAttribute(
    "data-project-icon",
    "dog",
  );
  const created = await page.request
    .get("/api/projects")
    .then((response) => response.json());
  expect(
    created.projects.find((p: { name: string }) => p.name === "Dog walks"),
  ).toMatchObject({ icon: "dog", color: null });

  await page.goto("/projects/home-project");
  await expect(sidebarIcon("Launch plan")).toHaveAttribute(
    "data-project-icon",
    "folder",
  );
  await page.getByRole("button", { name: "Change icon and color" }).click();
  const edit = page.getByRole("dialog", { name: "Change icon and color" });
  await edit.getByRole("radio", { name: "Blue" }).click();
  await edit.getByPlaceholder("Search icons").fill("startup");
  await edit.getByRole("radio", { name: "Launch" }).click();
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toBeHidden();

  await page.reload();
  await expect(sidebarIcon("Launch plan")).toHaveAttribute(
    "data-project-icon",
    "rocket",
  );
  const project = await page.request
    .get("/api/projects/home-project")
    .then((response) => response.json());
  expect(project.project).toMatchObject({ icon: "rocket", color: "blue" });

  // An emoji of one's own takes the place of the symbol.
  await page.getByRole("button", { name: "Change icon and color" }).click();
  await expect(edit.getByRole("tab", { name: "Symbols" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await edit.getByRole("tab", { name: "Emoji" }).click();
  await edit.getByRole("textbox", { name: "Your own emoji" }).fill("🏖️");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toBeHidden();

  await page.reload();
  await expect(sidebarIcon("Launch plan")).toHaveAttribute(
    "data-project-icon",
    "🏖️",
  );
  await page.getByRole("button", { name: "Change icon and color" }).click();
  await expect(edit.getByRole("tab", { name: "Emoji" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(edit.getByRole("radio", { name: "🏖️" })).toBeChecked();
  const withEmoji = await page.request
    .get("/api/projects/home-project")
    .then((response) => response.json());
  expect(withEmoji.project).toMatchObject({ icon: "🏖️", color: "blue" });
});
