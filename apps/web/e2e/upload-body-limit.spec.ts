import { expect, test } from "@playwright/test";
import { resetE2eDatabase, setupUrl } from "./helpers/database";

test.beforeEach(resetE2eDatabase);

test("accepts an upload above the proxy's default body limit", async ({ page }) => {
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Upload Limit Admin");
  await page.locator("#email").fill("upload-limit@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");

  // Next buffers proxied request bodies at 10 MB by default. A larger
  // multipart body used to arrive truncated, so formData() failed and the
  // upload route answered 500 before its own 20 MB image limit could apply.
  const bytes = Buffer.alloc(12 * 1024 * 1024);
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
