import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import {
  openE2eDatabase,
  resetE2eDatabase,
  setupUrl,
} from "./helpers/database";

const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=";
let provider: Server;
let baseUrl: string;
let failure = false;
let hold = false;
let chatFailure = false;
let customImages = false;
let customEditSizes = false;
const requests: Array<{
  url: string;
  body: string;
  contentType: string;
  authorization?: string;
}> = [];
const chatRequests: Array<Record<string, unknown>> = [];

function imageModelId(): string {
  const db = openE2eDatabase();
  try {
    return (
      db
        .prepare("SELECT id FROM model_configs WHERE model_type = 'image'")
        .get() as { id: string }
    ).id;
  } finally {
    db.close();
  }
}

/** Leaves a test about one backend with only the image model it adds. */
function removeImageModels() {
  const db = openE2eDatabase();
  try {
    db.prepare("DELETE FROM model_configs WHERE model_type = 'image'").run();
  } finally {
    db.close();
  }
}

function imageUsageRows() {
  const db = openE2eDatabase();
  try {
    return db
      .prepare(
        `SELECT provider_id AS providerId, model, input_tokens AS inputTokens,
                output_tokens AS outputTokens, cost_source AS costSource,
                total_cost_nano_usd AS totalCostNanoUsd
         FROM generation_usage WHERE context = 'image'`,
      )
      .all();
  } finally {
    db.close();
  }
}

test.beforeAll(async () => {
  provider = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = Buffer.concat(chunks).toString();
    if (req.url === "/v1/images/models") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          data: [
            {
              id: "qwen/qwen-image-2.1-turbo",
              architecture: {
                input_modalities: ["text", "image"],
                output_modalities: ["image"],
              },
            },
            {
              id: "openai/gpt-5-image",
              architecture: {
                input_modalities: ["text", "image"],
                output_modalities: ["image"],
              },
            },
          ],
        }),
      );
      return;
    }
    if (req.url === "/v1/images" && req.method === "POST") {
      requests.push({
        url: req.url,
        body,
        contentType: String(req.headers["content-type"]),
        authorization: req.headers.authorization,
      });
      const payload = JSON.parse(body);
      const editing = Array.isArray(payload.input_references);
      const valid =
        payload.model === "qwen/qwen-image-2.1-turbo" &&
        payload.n === 1 &&
        req.headers.authorization === "Bearer private-router-key" &&
        (!editing ||
          payload.input_references[0]?.image_url?.url ===
            `data:image/png;base64,${png}`);
      res.writeHead(valid ? 200 : 400, {
        "Content-Type": "application/json",
      });
      res.end(
        JSON.stringify(
          valid
            ? {
                created: 1,
                data: [{ b64_json: png, media_type: "image/png" }],
                usage: {
                  prompt_tokens: 12,
                  completion_tokens: 4_175,
                  total_tokens: 4_187,
                  cost: 0.0184,
                  is_byok: false,
                  cost_details: {
                    upstream_inference_cost: 0.0184,
                    upstream_inference_prompt_cost: 0,
                    upstream_inference_completions_cost: 0.0184,
                  },
                },
              }
            : {
                error: {
                  message: "Unexpected OpenRouter image request",
                  code: 400,
                },
              },
        ),
      );
      return;
    }
    if (req.url?.includes("/images/")) {
      requests.push({
        url: req.url,
        body,
        contentType: String(req.headers["content-type"]),
        authorization: req.headers.authorization,
      });
      if (customEditSizes) {
        const editing = req.url === "/v1/images/edits";
        const form = editing
          ? await new Response(Buffer.concat(chunks), {
              headers: { "Content-Type": String(req.headers["content-type"]) },
            }).formData()
          : undefined;
        const payload = form ? Object.fromEntries(form) : JSON.parse(body);
        const reference = form?.get("image[]");
        const valid =
          (editing || req.url === "/v1/images/generations") &&
          payload.model === "local-images" &&
          payload.size === (editing ? "512x512" : "1024x1024") &&
          payload.prompt === (editing ? "Make the kite blue" : "A red kite") &&
          payload.response_format === "b64_json" &&
          (!editing ||
            (reference instanceof File &&
              Buffer.from(await reference.arrayBuffer()).equals(
                Buffer.from(png, "base64"),
              )));
        res.writeHead(valid ? 200 : 400, {
          "Content-Type": "application/json",
        });
        res.end(
          JSON.stringify(
            valid
              ? { data: [{ b64_json: png }] }
              : { error: "Wrong size or reference for image operation" },
          ),
        );
        return;
      }
      if (customImages) {
        const payload = JSON.parse(body);
        const expected = {
          model: "flux2-klein-4b",
          prompt: "A red kite",
          n: 1,
          size: "512x512",
          seed: 7,
          response_format: payload.response_format,
        };
        const valid =
          req.url === "/v1/images/generations" &&
          !req.headers.authorization &&
          ["b64_json", "url"].includes(payload.response_format) &&
          Object.keys(payload).length === Object.keys(expected).length &&
          Object.entries(expected).every(
            ([key, value]) => payload[key] === value,
          );
        res.writeHead(valid ? 200 : 400, {
          "Content-Type": "application/json",
        });
        res.end(
          JSON.stringify(
            valid
              ? {
                  data: [
                    payload.response_format === "url"
                      ? { url: `data:image/png;base64,${png}` }
                      : { b64_json: png },
                  ],
                  usage: {
                    prompt_tokens: 7,
                    completion_tokens: 1_000,
                    total_tokens: 1_007,
                  },
                }
              : { error: "Invalid Halogen-compatible request" },
          ),
        );
        return;
      }
      if (hold) return; // The client must abort this operation when Stop is pressed.
      res.writeHead(failure ? 503 : 200, {
        "Content-Type": "application/json",
      });
      res.end(
        JSON.stringify(
          failure
            ? {
                error: {
                  message: "Image provider is unavailable",
                  type: "server_error",
                },
              }
            : {
                data: [{ b64_json: png }],
                usage: {
                  input_tokens: 12,
                  output_tokens: 4_160,
                  total_tokens: 4_172,
                },
              },
        ),
      );
      return;
    }
    if (req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "gpt-image-1" }] }));
      return;
    }
    if (req.url?.includes(":generateContent")) {
      requests.push({
        url: req.url,
        body,
        contentType: String(req.headers["content-type"]),
        authorization: req.headers.authorization,
      });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          candidates: [
            {
              content: {
                role: "model",
                parts: [{ inlineData: { mimeType: "image/png", data: png } }],
              },
              finishReason: "STOP",
            },
          ],
          usageMetadata: {
            promptTokenCount: 1,
            candidatesTokenCount: 2,
            totalTokenCount: 3,
          },
        }),
      );
      return;
    }
    const payload = JSON.parse(body);
    if (!payload.stream) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          id: "title",
          object: "chat.completion",
          created: 1,
          model: "image-test-chat",
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: "Kite images" },
              finish_reason: "stop",
            },
          ],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }),
      );
      return;
    }
    chatRequests.push(payload);
    const lastUser = payload.messages
      .filter((message: { role: string }) => message.role === "user")
      .at(-1);
    const userText =
      typeof lastUser.content === "string"
        ? lastUser.content
        : lastUser.content
            .filter((part: { type: string }) => part.type === "text")
            .map((part: { text: string }) => part.text)
            .join("\n");
    const afterTool = payload.messages.at(-1).role === "tool";
    const edit = /make.*blue/i.test(userText);
    const referenceText: string = payload.messages
      .filter((message: { role: string }) => message.role === "tool")
      .map((message: { content: string }) => message.content)
      .join("\n");
    const reference =
      /"id":"([a-zA-Z0-9_-]+)"/.exec(userText)?.[1] ??
      Array.from(referenceText.matchAll(/"id":"([a-zA-Z0-9_-]+)"/g)).at(
        -1,
      )?.[1];
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const event = (delta: unknown, finish: string | null) =>
      res.write(
        `data: ${JSON.stringify({ id: "image-test", object: "chat.completion.chunk", created: 1, model: "image-test-chat", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`,
      );
    if (afterTool && chatFailure) {
      res.end(
        `data: ${JSON.stringify({ error: { message: "Chat model failed after image creation", type: "server_error" } })}\n\ndata: [DONE]\n\n`,
      );
      return;
    }
    if (
      afterTool ||
      !payload.tools?.some(
        (tool: { function?: { name?: string } }) =>
          tool.function?.name === "generate_image",
      )
    ) {
      event({ role: "assistant", content: "Done." }, null);
      event({}, "stop");
    } else {
      event(
        {
          role: "assistant",
          tool_calls: [
            {
              index: 0,
              id: `image-${chatRequests.length}`,
              type: "function",
              function: {
                name: edit ? "edit_image" : "generate_image",
                arguments: JSON.stringify({
                  prompt: edit ? "Make the kite blue" : "A red kite",
                  ...(customImages
                    ? { size: "1024x1024", quality: "low" }
                    : {}),
                  ...(edit ? { image_ids: [reference] } : {}),
                }),
              },
            },
          ],
        },
        null,
      );
      event({}, "tool_calls");
    }
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) =>
    provider.listen(0, "127.0.0.1", resolve),
  );
  baseUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}/v1`;
});

test.afterAll(async () => {
  provider.closeAllConnections();
  await new Promise<void>((resolve) => provider.close(() => resolve()));
});

test.beforeEach(async ({ page }) => {
  resetE2eDatabase();
  requests.length = 0;
  chatRequests.length = 0;
  failure = false;
  hold = false;
  chatFailure = false;
  customImages = false;
  customEditSizes = false;
  await page.goto(await setupUrl());
  await page.locator("#name").fill("Image Admin");
  await page.locator("#email").fill("image@overtchat-test.local");
  await page.locator("#password").fill("test-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/");
  const model = await page.request.post("/api/model-configs", {
    data: {
      label: "Image test chat",
      providerId: "custom",
      apiFormat: "openai-chat",
      baseUrl,
      model: "image-test-chat",
      toolCallingEnabled: true,
    },
  });
  expect(model.ok()).toBeTruthy();
  const db = openE2eDatabase();
  try {
    db.prepare("UPDATE model_configs SET discovered_capabilities = ?").run(
      JSON.stringify({ inputModalities: ["text"], toolCall: true }),
    );
    db.prepare(
      "UPDATE server_capabilities SET provider = 'disabled' WHERE id = 'search'",
    ).run();
  } finally {
    db.close();
  }
  await page.goto("/settings/models/new");
  await page.locator("#p-model-type").click();
  await page.getByRole("option", { name: "Image", exact: true }).click();
  await page.locator("#p-base-url").fill(baseUrl);
  await page.locator("#p-model").fill("gpt-image-1");
  await page.locator("#p-api-key").fill("private-image-key");
  await page.locator("#p-label").fill("OpenAI pictures");
  const save = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/model-configs") &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Add model", exact: true }).click();
  expect((await save).ok()).toBeTruthy();
  await page.goto("/");
});

test("creates, persists, downloads and edits images with a text-only chat model", async ({
  page,
  playwright,
}) => {
  const publicConfig = await (
    await page.request.get("/api/capabilities")
  ).json();
  expect(publicConfig.capabilities.images).toEqual({
    available: true,
    model: "gpt-image-1",
    supportsQuality: true,
    models: [
      {
        id: imageModelId(),
        label: "OpenAI pictures",
        model: "gpt-image-1",
        supportsQuality: true,
        supportsEditing: true,
      },
    ],
  });
  expect(JSON.stringify(publicConfig)).not.toContain("private-image-key");
  await page
    .getByRole("button", { name: "Add to message", exact: true })
    .click();
  await page.getByRole("menuitem", { name: /Create image/ }).click();
  await page
    .getByLabel("Image size", { exact: true })
    .selectOption("1536x1024");
  await page.getByLabel("Image quality", { exact: true }).selectOption("low");
  await page.locator("textarea").fill("A red kite");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator("[data-image-generation] img")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Edit / Use as reference" }),
  ).toBeEnabled();
  expect(requests).toHaveLength(1);
  expect(JSON.parse(requests[0].body)).toMatchObject({
    model: "gpt-image-1",
    size: "1536x1024",
    quality: "low",
    n: 1,
  });
  expect(chatRequests[0].tool_choice).toBe("auto");
  expect(JSON.stringify(chatRequests[0].messages)).toContain(
    "The user selected Create image for this turn.",
  );
  await expect(
    page
      .locator("[data-image-generation]")
      .getByRole("button", { name: /Retry|Try again/ }),
  ).toHaveCount(0);
  const imageUrl = (await page
    .locator("[data-image-generation] img")
    .getAttribute("src"))!;
  expect(await (await page.request.get(imageUrl)).body()).toEqual(
    Buffer.from(png, "base64"),
  );
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download", exact: true }).click();
  expect((await download).suggestedFilename()).toBe("generated-image.png");
  await page.reload();
  await expect(page.locator("[data-image-generation] img")).toHaveAttribute(
    "src",
    imageUrl,
  );
  const library = await (await page.request.get("/api/library")).json();
  expect(JSON.stringify(library)).toContain(imageUrl);
  await page.getByRole("button", { name: "Edit / Use as reference" }).click();
  await page.locator("textarea").fill("Make it blue");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator("[data-image-generation] img")).toHaveCount(2);
  expect(requests).toHaveLength(2);
  expect(requests[1].url).toBe("/v1/images/edits");
  expect(requests[1].contentType).toContain("multipart/form-data");
  expect(requests[1].body).toContain("Make the kite blue");
  expect(JSON.stringify(chatRequests)).not.toContain("data:image/");
  expect(JSON.stringify(chatRequests)).not.toContain("private-image-key");
  await expect(
    page.getByRole("button", { name: "Edit / Use as reference" }).last(),
  ).toBeEnabled();
  // References from tool history remain usable without attaching the image again.
  await page.locator("textarea").fill("Make it blue again");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect.poll(() => requests.length).toBe(3);
  await expect(
    page.getByRole("button", { name: "Edit / Use as reference" }).last(),
  ).toBeEnabled();
  expect(requests[2].url).toBe("/v1/images/edits");
  await page.screenshot({
    path: "/tmp/overtchat-images-chat.png",
    fullPage: true,
  });

  const anonymous = await playwright.request.newContext();
  try {
    expect(
      (await anonymous.get(new URL(imageUrl, page.url()).href)).status(),
    ).toBe(401);
  } finally {
    await anonymous.dispose();
  }
  const db = openE2eDatabase();
  let owner: string;
  try {
    owner = (
      db
        .prepare("SELECT user_id FROM uploads WHERE id = ?")
        .get(imageUrl.split("/").at(-1)) as { user_id: string }
    ).user_id;
    // An authenticated user still cannot read another owner's image.
    db.pragma("foreign_keys = OFF");
    db.prepare("UPDATE uploads SET user_id = 'another-user' WHERE id = ?").run(
      imageUrl.split("/").at(-1),
    );
  } finally {
    db.close();
  }
  expect((await page.request.get(imageUrl)).status()).toBe(404);
  const restore = openE2eDatabase();
  try {
    restore
      .prepare("UPDATE uploads SET user_id = ? WHERE id = ?")
      .run(owner, imageUrl.split("/").at(-1));
  } finally {
    restore.close();
  }
});

test("shows provider failure without automatic retries and preserves settings on reply regeneration", async ({
  page,
}) => {
  failure = true;
  await page
    .getByRole("button", { name: "Add to message", exact: true })
    .click();
  await page.getByRole("menuitem", { name: /Create image/ }).click();
  await page.getByLabel("Image quality", { exact: true }).selectOption("low");
  await page.locator("textarea").fill("A red kite");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(
    page.getByText("Image provider is unavailable", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Regenerate", exact: true }),
  ).toBeEnabled();
  await expect(
    page
      .locator("[data-image-generation]")
      .getByRole("button", { name: /Retry|Try again/ }),
  ).toHaveCount(0);
  expect(requests).toHaveLength(1);
  failure = false;
  await page.reload();
  await page.getByRole("button", { name: "Regenerate", exact: true }).click();
  await expect(page.locator("[data-image-generation] img")).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(JSON.parse(requests[1].body).quality).toBe("low");
  expect(chatRequests.at(-1)?.tool_choice).toBe("auto");
});

test("stops an image operation without generating another image", async ({
  page,
}) => {
  hold = true;
  await page.locator("textarea").fill("Generate an image of a red kite");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect.poll(() => requests.length).toBe(1);
  await expect(
    page.getByText("Creating image…", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Stop generating", exact: true })
    .click();
  await expect(
    page.getByText(/Image generation stopped/).first(),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByText(/Image generation stopped/).first(),
  ).toBeVisible();
  expect(requests).toHaveLength(1);
});

test("retains a completed image when the subsequent chat model step fails", async ({
  page,
}) => {
  chatFailure = true;
  await page.locator("textarea").fill("Generate an image of a red kite");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator("[data-image-generation] img")).toBeVisible();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "Chat model failed after image creation" }),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator("[data-image-generation] img")).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(imageUsageRows()).toEqual([
    expect.objectContaining({ model: "gpt-image-1", outputTokens: 4_160 }),
  ]);
});

test("prices images at administrator rates and shows them beside chat usage", async ({
  page,
}) => {
  await test.step("enter input and output rates for the image model", async () => {
    await page.goto(`/settings/models/${imageModelId()}`);
    const section = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Usage cost" }) });
    await expect(section).toContainText("No catalog pricing");
    await section.getByRole("switch", { name: "Custom pricing" }).click();
    await expect(page.locator("#p-price-cache-read")).toHaveCount(0);
    await expect(page.locator("#p-price-cache-write")).toHaveCount(0);
    await page.locator("#p-price-input").fill("5");
    await page.locator("#p-price-output").fill("40");
    const save = page.waitForResponse(
      (response) =>
        response.url().includes("/api/model-configs/") &&
        response.request().method() === "PATCH",
    );
    await page.getByRole("button", { name: "Save changes" }).click();
    expect((await save).ok()).toBeTruthy();
  });

  await test.step("record the image apart from the unpriced chat model", async () => {
    await page.goto("/");
    await page.locator("textarea").fill("Generate an image of a red kite");
    await page
      .getByRole("button", { name: "Send message", exact: true })
      .click();
    await expect(page.locator("[data-image-generation] img")).toBeVisible();
    await expect.poll(imageUsageRows).toEqual([
      {
        providerId: "openai",
        model: "gpt-image-1",
        inputTokens: 12,
        outputTokens: 4_160,
        costSource: "model_config",
        totalCostNanoUsd: 166_460_000,
      },
    ]);
  });

  await test.step("show image cost in the usage popover", async () => {
    await page.reload();
    const usage = page.getByTitle("Usage");
    await expect(usage).toContainText("$0.166");
    await usage.click();
    await expect(page.getByRole("region", { name: "Session" })).toHaveCount(0);
    const images = page.getByRole("region", { name: "Images" });
    await expect(images).toContainText("1 image");
    await expect(images).toContainText("$0.166");
    await expect(images.getByText("Input").locator("..")).toContainText("12");
    await expect(images.getByText("Output").locator("..")).toContainText(
      "4,160",
    );
  });
});

test("deduplicates a repeated chat start and keeps temporary images out of saved chats", async ({
  page,
}) => {
  const configs = await (await page.request.get("/api/model-configs")).json();
  const request = {
    chatId: "image-idempotency",
    clientRequestId: "image-intent",
    modelConfigId: configs.modelConfigs[0].id,
    messages: [
      {
        id: "image-user",
        role: "user",
        parts: [{ type: "text", text: "Generate a kite" }],
      },
    ],
    action: { type: "submit" },
    imageGeneration: { size: "auto", quality: "auto" },
  };
  expect((await page.request.post("/api/chat", { data: request })).ok()).toBe(
    true,
  );
  expect(requests).toHaveLength(1);
  const repeated = await page.request.post("/api/chat", { data: request });
  expect(repeated.status()).toBe(409);
  expect(await repeated.text()).toBe(
    "Generation request was already completed",
  );
  expect(requests).toHaveLength(1);
  const temporary = await page.request.post("/api/chat", {
    data: {
      ...request,
      chatId: "image-temporary",
      clientRequestId: "temporary-intent",
      temporary: true,
    },
  });
  expect(temporary.ok()).toBe(true);
  expect(await temporary.text()).toContain("tool-output-available");
  expect(requests).toHaveLength(2);
  const db = openE2eDatabase();
  try {
    expect(
      db.prepare("SELECT id FROM chats WHERE id = 'image-temporary'").get(),
    ).toBeUndefined();
    expect(
      db
        .prepare(
          "SELECT id FROM chat_generations WHERE chat_id = 'image-temporary'",
        )
        .get(),
    ).toBeUndefined();
  } finally {
    db.close();
  }
});

test("picks between OpenAI and Gemini in a chat, follows the default elsewhere, and removes tools when none is enabled", async ({
  page,
}) => {
  const publicModels = (
    await (await page.request.get("/api/model-configs")).json()
  ).modelConfigs;
  expect(publicModels).toHaveLength(1);
  expect(publicModels[0].label).toBe("Image test chat");
  await page.goto("/settings/services");
  await expect(
    page.getByRole("heading", { name: "Images", exact: true }),
  ).toHaveCount(0);
  await page.goto("/settings/models/new");
  await page.locator("#p-model-type").click();
  await page.getByRole("option", { name: "Image", exact: true }).click();
  await page.locator("#p-provider").click();
  await expect(
    page.getByRole("option", { name: "Anthropic", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("option", { name: "Google Gemini", exact: true })
    .click();
  await expect(page.locator("#p-base-url")).toHaveValue(
    "https://generativelanguage.googleapis.com/v1beta",
  );
  await page.locator("#p-base-url").fill(baseUrl);
  await page.locator("#p-model").fill("studio-art");
  await page.locator("#p-api-key").fill("google-image-key");
  await page.locator("#p-label").fill("Gemini pictures");
  await expect(page.getByText("Tool calling", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Test connection", { exact: true })).toHaveCount(
    0,
  );
  await page.screenshot({
    path: "/tmp/overtchat-image-model-editor.png",
    fullPage: true,
  });
  const saveGoogle = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/model-configs") &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Add model", exact: true }).click();
  const created = await saveGoogle;
  expect(created.ok()).toBe(true);
  const google = (await created.json()).modelConfig;
  const adminModels = (
    await (await page.request.get("/api/model-configs?admin=1")).json()
  ).modelConfigs;
  // Adding an image model leaves the one already enabled switched on.
  const openai = imageModelId();
  expect(
    adminModels
      .filter(
        (model: { modelType: string; enabled: boolean }) =>
          model.modelType === "image" && model.enabled,
      )
      .map((model: { id: string }) => model.id),
  ).toEqual([openai, google.id]);
  expect(
    (
      await page.request.put("/api/model-configs/task-model", {
        data: { modelConfigId: google.id },
      })
    ).status(),
  ).toBe(404);
  expect(
    (
      await page.request.post(`/api/model-configs/${google.id}/health`)
    ).status(),
  ).toBe(400);
  expect(
    (
      await page.request.post("/api/chat", {
        data: {
          modelConfigId: google.id,
          chatId: "invalid-image-chat",
          clientRequestId: "invalid-image-intent",
          action: { type: "submit" },
          messages: [
            {
              id: "user",
              role: "user",
              parts: [{ type: "text", text: "Hello" }],
            },
          ],
        },
      })
    ).status(),
  ).toBe(404);
  await page.goto("/settings/models");
  await expect(
    page.getByRole("switch", { name: "Disable OpenAI pictures", exact: true }),
  ).toBeChecked();
  await page.getByRole("combobox", { name: "Task model" }).click();
  await expect(
    page.getByRole("option", { name: "Gemini pictures" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  // The first enabled image model is the default until another is chosen.
  await expect(
    page.getByRole("combobox", { name: "Default image model" }),
  ).toContainText("OpenAI pictures");
  await page.goto("/");
  await page
    .getByRole("button", { name: "Add to message", exact: true })
    .click();
  await expect(page.getByRole("menuitem", { name: /Create image/ })).toContainText(
    "OpenAI pictures",
  );
  await page.getByRole("menuitem", { name: /Create image/ }).click();
  // Size and quality follow the model the chat creates with.
  await expect(page.getByLabel("Image quality", { exact: true })).toBeVisible();
  await page
    .getByLabel("Image model", { exact: true })
    .selectOption({ label: "Gemini pictures" });
  await expect(page.getByLabel("Image quality", { exact: true })).toHaveCount(
    0,
  );
  await page
    .getByLabel("Image size", { exact: true })
    .selectOption("1536x1024");
  await page.locator("textarea").fill("A red kite");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator("[data-image-generation] img")).toBeVisible();
  expect(requests[0].url).toBe("/v1/models/studio-art:generateContent");
  await page.locator("[data-image-generation] summary").click();
  await expect(page.locator("[data-image-generation]")).toContainText(
    "Requested format: Landscape (3:2)",
  );
  await expect(page.locator("[data-image-generation]")).not.toContainText(
    "1536x1024",
  );
  expect(
    JSON.parse(requests[0].body).generationConfig.imageConfig.aspectRatio,
  ).toBe("3:2");
  await expect(
    page.getByRole("button", { name: "Stop generating", exact: true }),
  ).toHaveCount(0);
  // A later message in the chat stays on the picked model without Create
  // image being opened again.
  await page.locator("textarea").fill("Make it blue");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator("[data-image-generation] img")).toHaveCount(2);
  expect(requests[1].url).toBe("/v1/models/studio-art:generateContent");
  expect(JSON.parse(requests[1].body).contents[0].parts).toContainEqual({
    inlineData: { mimeType: "image/png", data: png },
  });
  await expect(
    page.getByRole("button", { name: "Stop generating", exact: true }),
  ).toHaveCount(0);
  const chatUrl = page.url();

  // Another chat has no pick, so it creates with the default.
  await page.goto("/");
  await page.locator("textarea").fill("A red kite");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator("[data-image-generation] img")).toBeVisible();
  expect(requests[2].url).toBe("/v1/images/generations");
  await page.goto("/settings/models");
  const defaulted = page.waitForResponse((response) =>
    response.url().endsWith("/api/model-configs/image-default"),
  );
  await page.getByRole("combobox", { name: "Default image model" }).click();
  await page.getByRole("option", { name: "Gemini pictures" }).click();
  expect((await defaulted).ok()).toBe(true);
  await expect(
    page.getByRole("combobox", { name: "Default image model" }),
  ).toContainText("Gemini pictures");
  await page.goto("/");
  await page.locator("textarea").fill("A red kite");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator("[data-image-generation] img")).toBeVisible();
  expect(requests[3].url).toBe("/v1/models/studio-art:generateContent");

  // A chat model can name its own image model, which its chats then create
  // with in place of the default.
  await page.goto(`/settings/models/${publicModels[0].id}`);
  await page.locator("#p-image-model").click();
  await page.getByRole("option", { name: "OpenAI pictures" }).click();
  const preferred = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/model-configs/${publicModels[0].id}`) &&
      response.request().method() === "PATCH",
  );
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  expect((await preferred).ok()).toBe(true);
  await page.goto("/");
  await page
    .getByRole("button", { name: "Add to message", exact: true })
    .click();
  await expect(page.getByRole("menuitem", { name: /Create image/ })).toContainText(
    "OpenAI pictures",
  );
  await page.keyboard.press("Escape");
  await page.locator("textarea").fill("A red kite");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator("[data-image-generation] img")).toBeVisible();
  expect(requests[4].url).toBe("/v1/images/generations");
  // The chat that picked a model keeps it.
  await page.goto(chatUrl);
  await page
    .getByRole("button", { name: "Add to message", exact: true })
    .click();
  await expect(page.getByRole("menuitem", { name: /Create image/ })).toContainText(
    "Gemini pictures",
  );
  await page.keyboard.press("Escape");

  // Switching the picked model off sends its chat back to what is left.
  const toggled = (id: string) =>
    page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/model-configs/${id}`) &&
        response.request().method() === "PATCH",
    );
  await page.goto("/settings/models");
  const googleOff = toggled(google.id);
  await page
    .getByRole("switch", { name: "Disable Gemini pictures", exact: true })
    .click();
  expect((await googleOff).ok()).toBe(true);
  // One enabled image model leaves no default to choose.
  await expect(
    page.getByRole("combobox", { name: "Default image model" }),
  ).toHaveCount(0);
  await page.goto(chatUrl);
  await expect(page.locator("[data-image-generation] img")).toHaveCount(2);
  await page
    .getByRole("button", { name: "Add to message", exact: true })
    .click();
  await expect(page.getByRole("menuitem", { name: /Create image/ })).toContainText(
    "OpenAI pictures",
  );
  await page.getByRole("menuitem", { name: /Create image/ }).click();
  await expect(page.getByLabel("Image model", { exact: true })).toHaveCount(0);
  await page
    .getByRole("button", { name: "Remove image request", exact: true })
    .click();
  await page.locator("textarea").fill("Make it blue");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator("[data-image-generation] img")).toHaveCount(3);
  expect(requests[5].url).toBe("/v1/images/edits");

  await page.goto("/settings/models");
  const openaiOff = toggled(openai);
  await page
    .getByRole("switch", { name: "Disable OpenAI pictures", exact: true })
    .click();
  expect((await openaiOff).ok()).toBe(true);
  await page.goto(chatUrl);
  await expect(page.locator("[data-image-generation] img")).toHaveCount(3);
  await page
    .getByRole("button", { name: "Add to message", exact: true })
    .click();
  // Wait for the menu so the absence check below inspects its items.
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(
    page.getByRole("menuitem", { name: /Create image/ }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  const requestCount = chatRequests.length;
  await page.locator("textarea").fill("Hello again");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Stop generating", exact: true }),
  ).toHaveCount(0);
  await expect.poll(() => chatRequests.length).toBeGreaterThan(requestCount);
  await expect
    .poll(() => chatRequests.at(-1)?.tools ?? [])
    .not.toContainEqual(
      expect.objectContaining({
        function: expect.objectContaining({ name: "generate_image" }),
      }),
    );
  expect(requests).toHaveLength(6);
});

for (const responseFormat of ["b64_json", "url"] as const) {
  test(`custom image provider saves settings and persists ${responseFormat} PNGs`, async ({
    page,
  }) => {
    customImages = true;
    removeImageModels();
    if (responseFormat === "url")
      await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/settings/models/new");
    await page.locator("#p-model-type").click();
    await page.getByRole("option", { name: "Image", exact: true }).click();
    await page.locator("#p-provider").click();
    await page
      .getByRole("option", { name: "Custom (OpenAI-compatible)", exact: true })
      .click();
    await expect(page.locator("#p-api-format")).toHaveCount(0);
    await page.locator("#p-base-url").fill(baseUrl);
    await page.locator("#p-model").fill("flux2-klein-4b");
    await page.locator("#p-label").fill("Local pictures");
    await page.locator("#p-image-size").fill("512x512");
    await page.locator("#p-image-response-format").selectOption(responseFormat);
    await page.locator("#p-image-extra").fill('{"n": 5}');
    await expect(
      page.getByText("n cannot be set in extra image parameters."),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Add model", exact: true }),
    ).toBeDisabled();
    await page.locator("#p-image-extra").fill('{"seed": 7}');
    await expect(
      page.getByRole("switch", { name: "Supports image editing", exact: true }),
    ).not.toBeChecked();
    await expect(page.locator("#p-api-key")).toHaveValue("");
    const cost = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Usage cost" }) });
    await expect(cost).toContainText("No catalog pricing");
    await cost.getByRole("switch", { name: "Custom pricing" }).click();
    await page.locator("#p-price-input").fill("5");
    await page.locator("#p-price-output").fill("40");
    await page.screenshot({
      path: `/tmp/overtchat-custom-image-settings-${responseFormat}.png`,
      fullPage: true,
    });
    const save = page.waitForResponse(
      (res) =>
        res.url().endsWith("/api/model-configs") &&
        res.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Add model", exact: true }).click();
    const response = await save;
    expect(response.ok()).toBe(true);
    const { modelConfig } = await response.json();
    expect(modelConfig).toMatchObject({
      providerId: "custom",
      apiFormat: "openai-images",
      apiKey: "",
      pricing: { input: 5, output: 40, cacheRead: 0, cacheWrite: 0 },
      providerOptions: {
        size: "512x512",
        responseFormat,
        supportsEditing: false,
        extraBody: { seed: 7 },
      },
    });
    await page.goto(`/settings/models/${modelConfig.id}`);
    await expect(page.locator("#p-image-size")).toHaveValue("512x512");
    await expect(page.locator("#p-image-extra")).toHaveValue(/"seed": 7/);
    const update = page.waitForResponse(
      (res) =>
        res.url().endsWith(`/api/model-configs/${modelConfig.id}`) &&
        res.request().method() === "PATCH",
    );
    await page
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    expect((await update).ok()).toBe(true);
    const capabilities = await (
      await page.request.get("/api/capabilities")
    ).json();
    expect(capabilities.capabilities.images).toMatchObject({
      available: true,
      model: "flux2-klein-4b",
      supportsQuality: false,
      supportsEditing: false,
      configuredSize: "512x512",
    });
    expect(JSON.stringify(capabilities)).not.toContain('"seed"');
    await page.goto("/");
    await page
      .getByRole("button", { name: "Add to message", exact: true })
      .click();
    await page.getByRole("menuitem", { name: /Create image/ }).click();
    await expect(
      page.getByText("Size: 512x512", { exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel("Image size", { exact: true })).toHaveCount(0);
    await expect(page.getByLabel("Image quality", { exact: true })).toHaveCount(
      0,
    );
    await page.locator("textarea").fill("A red kite");
    await page
      .getByRole("button", { name: "Send message", exact: true })
      .click();
    await expect(page.locator("[data-image-generation] img")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Edit / Use as reference" }),
    ).toHaveCount(0);
    expect(requests).toHaveLength(1);
    expect(JSON.parse(requests[0].body)).toEqual({
      model: "flux2-klein-4b",
      prompt: "A red kite",
      n: 1,
      size: "512x512",
      seed: 7,
      response_format: responseFormat,
    });
    expect(requests[0].authorization).toBeUndefined();
    await expect.poll(imageUsageRows).toEqual([
      {
        providerId: "custom",
        model: "flux2-klein-4b",
        inputTokens: 7,
        outputTokens: 1_000,
        costSource: "model_config",
        totalCostNanoUsd: 40_035_000,
      },
    ]);
    const tools = chatRequests[0].tools as Array<{
      function: {
        name: string;
        parameters: { properties: Record<string, unknown> };
      };
    }>;
    expect(tools.some((tool) => tool.function.name === "edit_image")).toBe(
      false,
    );
    expect(
      tools.find((tool) => tool.function.name === "generate_image")?.function
        .parameters.properties,
    ).not.toHaveProperty("size");
    const imageUrl = (await page
      .locator("[data-image-generation] img")
      .getAttribute("src"))!;
    expect(await (await page.request.get(imageUrl)).body()).toEqual(
      Buffer.from(png, "base64"),
    );
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download", exact: true }).click();
    expect((await download).suggestedFilename()).toBe("generated-image.png");
    await page.reload();
    await expect(page.locator("[data-image-generation] img")).toHaveAttribute(
      "src",
      imageUrl,
    );
    await page.locator("[data-image-generation] summary").click();
    await expect(page.locator("[data-image-generation]")).toContainText(
      "Requested format: 512x512",
    );
    expect(
      JSON.stringify(await (await page.request.get("/api/library")).json()),
    ).toContain(imageUrl);
    await page.screenshot({
      path: `/tmp/overtchat-custom-image-chat-${responseFormat}.png`,
      fullPage: true,
    });
  });
}

test("OpenRouter image models are discovered, billed at the reported charge, and edited inline", async ({
  page,
}) => {
  removeImageModels();
  await test.step("add an OpenRouter image model from its image listing", async () => {
    await page.goto("/settings/models/new");
    await page.locator("#p-model-type").click();
    await page.getByRole("option", { name: "Image", exact: true }).click();
    await page.locator("#p-provider").click();
    await page.getByRole("option", { name: "OpenRouter", exact: true }).click();
    await page.locator("#p-base-url").fill(baseUrl);
    await page.locator("#p-api-key").fill("private-router-key");
    // Discovery reads the image listing, not the chat listing the GET stub serves.
    const trigger = page.locator("#p-model");
    await expect(trigger).toContainText("openai/gpt-5-image");
    await trigger.click();
    await page
      .getByRole("option", { name: "qwen/qwen-image-2.1-turbo", exact: true })
      .click();
    await expect(trigger).toContainText("qwen/qwen-image-2.1-turbo");
    await page.locator("#p-label").fill("Router pictures");
    const cost = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Usage cost" }) });
    await expect(cost).toContainText("charge OpenRouter reports");
    await expect(
      cost.getByRole("switch", { name: "Custom pricing" }),
    ).toHaveCount(0);
    const save = page.waitForResponse(
      (res) =>
        res.url().endsWith("/api/model-configs") &&
        res.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Add model", exact: true }).click();
    const response = await save;
    expect(response.ok()).toBe(true);
    expect((await response.json()).modelConfig).toMatchObject({
      providerId: "openrouter",
      apiFormat: "auto",
      model: "qwen/qwen-image-2.1-turbo",
      pricing: null,
      enabled: true,
    });
    const capabilities = await (
      await page.request.get("/api/capabilities")
    ).json();
    expect(capabilities.capabilities.images).toMatchObject({
      available: true,
      model: "qwen/qwen-image-2.1-turbo",
      supportsQuality: true,
    });
  });

  await test.step("generate through the images endpoint and record the reported charge", async () => {
    await page.goto("/");
    await page.locator("textarea").fill("Generate an image of a red kite");
    await page
      .getByRole("button", { name: "Send message", exact: true })
      .click();
    await expect(page.locator("[data-image-generation] img")).toBeVisible();
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe("/v1/images");
    expect(JSON.parse(requests[0].body)).toEqual({
      model: "qwen/qwen-image-2.1-turbo",
      prompt: "A red kite",
      n: 1,
    });
    await expect.poll(imageUsageRows).toEqual([
      {
        providerId: "openrouter",
        model: "qwen/qwen-image-2.1-turbo",
        inputTokens: 12,
        outputTokens: 4_175,
        costSource: "provider",
        totalCostNanoUsd: 18_400_000,
      },
    ]);
  });

  await test.step("edit with the stored image as an inline reference", async () => {
    await page.locator("textarea").fill("Make the kite blue");
    await page
      .getByRole("button", { name: "Send message", exact: true })
      .click();
    await expect(page.locator("[data-image-generation] img")).toHaveCount(2);
    expect(requests).toHaveLength(2);
    const edit = JSON.parse(requests[1].body);
    expect(edit).toMatchObject({
      model: "qwen/qwen-image-2.1-turbo",
      prompt: "Make the kite blue",
      n: 1,
    });
    expect(edit.input_references).toEqual([
      { type: "image_url", image_url: { url: `data:image/png;base64,${png}` } },
    ]);
  });

  await test.step("show the reported charges in the usage popover", async () => {
    await page.reload();
    const usage = page.getByTitle("Usage");
    await expect(usage).toContainText("$0.037");
    await usage.click();
    const images = page.getByRole("region", { name: "Images" });
    await expect(images).toContainText("2 images");
    await expect(images).toContainText("$0.037");
  });
});

test("custom editing size persists and routes generation and edits at different sizes", async ({
  page,
}) => {
  customEditSizes = true;
  removeImageModels();
  await page.goto("/settings/models/new");
  await page.locator("#p-model-type").click();
  await page.getByRole("option", { name: "Image", exact: true }).click();
  await page.locator("#p-provider").click();
  await page
    .getByRole("option", { name: "Custom (OpenAI-compatible)", exact: true })
    .click();
  await page.locator("#p-base-url").fill(baseUrl);
  await page.locator("#p-model").fill("local-images");
  await page.locator("#p-label").fill("Local edit sizes");
  await page.getByLabel("Generation size", { exact: true }).fill("1024x1024");
  const editing = page.getByRole("switch", {
    name: "Supports image editing",
    exact: true,
  });
  await expect(editing).not.toBeChecked();
  await expect(page.getByLabel("Editing size", { exact: true })).toHaveCount(0);
  await editing.click();
  await expect(page.getByLabel("Editing size", { exact: true })).toHaveValue(
    "",
  );
  await expect(
    page.getByLabel("Editing size", { exact: true }),
  ).toHaveAttribute("placeholder", "Same as generation");
  await page.getByLabel("Editing size", { exact: true }).fill("512x512");
  // Disabling and re-enabling editing preserves the configured override.
  await editing.click();
  await expect(page.getByLabel("Editing size", { exact: true })).toHaveCount(0);
  await editing.click();
  await expect(page.getByLabel("Editing size", { exact: true })).toHaveValue(
    "512x512",
  );
  const save = page.waitForResponse(
    (res) =>
      res.url().endsWith("/api/model-configs") &&
      res.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Add model", exact: true }).click();
  const response = await save;
  expect(response.ok()).toBe(true);
  const { modelConfig } = await response.json();
  expect(modelConfig.providerOptions).toMatchObject({
    size: "1024x1024",
    editSize: "512x512",
    supportsEditing: true,
  });
  await page.goto(`/settings/models/${modelConfig.id}`);
  await expect(page.getByLabel("Generation size", { exact: true })).toHaveValue(
    "1024x1024",
  );
  await expect(page.getByLabel("Editing size", { exact: true })).toHaveValue(
    "512x512",
  );
  const imageSettings = page.locator("section").filter({
    has: page.getByRole("heading", {
      name: "Image API settings",
      exact: true,
    }),
  });
  await imageSettings.screenshot({
    path: "/tmp/overtchat-edit-size-desktop.png",
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await imageSettings.screenshot({
    path: "/tmp/overtchat-edit-size-mobile.png",
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 1280, height: 720 });
  const update = page.waitForResponse(
    (res) =>
      res.url().endsWith(`/api/model-configs/${modelConfig.id}`) &&
      res.request().method() === "PATCH",
  );
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  expect((await update).ok()).toBe(true);
  await page.goto("/");
  await page
    .getByRole("button", { name: "Add to message", exact: true })
    .click();
  await page.getByRole("menuitem", { name: /Create image/ }).click();
  await page.locator("textarea").fill("A red kite");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator("[data-image-generation] img")).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Stop generating", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Edit / Use as reference" }).click();
  await page.locator("textarea").fill("Make it blue");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator("[data-image-generation] img")).toHaveCount(2);
  await expect(
    page.getByRole("button", { name: "Stop generating", exact: true }),
  ).toHaveCount(0);
  expect(requests.map((request) => request.url)).toEqual([
    "/v1/images/generations",
    "/v1/images/edits",
  ]);
  await page.reload();
  const cards = page.locator("[data-image-generation]");
  await expect(cards).toHaveCount(2);
  await cards.nth(0).locator("summary").click();
  await cards.nth(1).locator("summary").click();
  await expect(cards.nth(0)).toContainText("Requested format: 1024x1024");
  await expect(cards.nth(1)).toContainText("Requested format: 512x512");
  await page.goto(`/settings/models/${modelConfig.id}`);
  await page.getByLabel("Editing size", { exact: true }).fill("");
  const reset = page.waitForResponse(
    (res) =>
      res.url().endsWith(`/api/model-configs/${modelConfig.id}`) &&
      res.request().method() === "PATCH",
  );
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  const resetResponse = await reset;
  expect(resetResponse.ok()).toBe(true);
  expect(
    (await resetResponse.json()).modelConfig.providerOptions,
  ).not.toHaveProperty("editSize");
  await page.goto(`/settings/models/${modelConfig.id}`);
  await expect(page.getByLabel("Editing size", { exact: true })).toHaveValue(
    "",
  );
});
