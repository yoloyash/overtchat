import { expect, test } from "@playwright/test";
import { resetE2eDatabase, setupUrl } from "./helpers/database";

const MB = 1024 * 1024;

// Next cuts off proxied request bodies at 10 MB by default. A larger multipart
// body used to arrive truncated, so formData() failed and the route answered
// 500 before its own size limit could apply.
test.beforeEach(async ({ page }) => {
  resetE2eDatabase();
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Upload Limit Admin");
  await page.locator("#email").fill("upload-limit@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
});

test("accepts an upload above the proxy's default body limit", async ({ page }) => {
  const bytes = Buffer.alloc(12 * MB);
  const response = await page.request.post("/api/uploads", {
    multipart: {
      file: { name: "large.png", mimeType: "image/png", buffer: bytes },
    },
  });

  expect(response.status()).toBe(200);
  const upload = await response.json();
  expect(upload).toMatchObject({
    filename: "large.png",
    mediaType: "image/png",
    category: "image",
    size: bytes.length,
  });
});

test("reports the image limit for an image that is too large", async ({ page }) => {
  const response = await page.request.post("/api/uploads", {
    multipart: {
      file: { name: "large.png", mimeType: "image/png", buffer: Buffer.alloc(30 * MB) },
    },
  });

  expect(response.status()).toBe(413);
  expect(await response.json()).toEqual({ error: "File exceeds 20MB" });
});

test("imports a chat history close to the import limit", async ({ page }) => {
  // The import route takes files up to 50 MB, the largest body of any route.
  const history = [
    {
      title: "Large import",
      create_time: 1760000000,
      update_time: 1760000000,
      current_node: "message",
      mapping: {
        root: { id: "root", parent: null, children: ["message"], message: null },
        message: {
          id: "message",
          parent: "root",
          children: [],
          message: {
            id: "message",
            author: { role: "user" },
            create_time: 1760000000,
            content: { content_type: "text", parts: ["a ".repeat((49 * MB) / 2)] },
          },
        },
      },
    },
  ];
  const response = await page.request.post("/api/import", {
    multipart: {
      file: {
        name: "conversations.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(history)),
      },
    },
  });

  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({
    format: "chatgpt",
    importedChats: 1,
    importedMessages: 1,
  });
});
