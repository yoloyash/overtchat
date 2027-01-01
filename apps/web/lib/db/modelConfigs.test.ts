import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { ModelConfigSchema } from "@/lib/model-config/schema";
import { ModelRouterInputSchema } from "@/lib/model-config/router";

vi.mock("server-only", () => ({}));

const databasePath = path.join(
  os.tmpdir(),
  `overtchat-model-configs-${process.pid}-${Date.now()}.db`,
);
process.env.DATABASE_URL = databasePath;

const raw = new Database(databasePath);
raw.exec(`
  CREATE TABLE model_configs (
    id TEXT PRIMARY KEY NOT NULL,
    label TEXT NOT NULL,
    model_type TEXT DEFAULT 'chat' NOT NULL,
    provider_id TEXT DEFAULT 'custom' NOT NULL,
    api_format TEXT DEFAULT 'openai-chat' NOT NULL,
    base_url TEXT NOT NULL,
    api_key TEXT,
    headers TEXT,
    model TEXT NOT NULL,
    pricing TEXT,
    context_window INTEGER,
    discovered_context_window INTEGER,
    discovered_capabilities TEXT,
    reasoning_override TEXT,
    system_prompt TEXT,
    provider_options TEXT,
    tool_calling_enabled INTEGER DEFAULT true NOT NULL,
    enabled INTEGER DEFAULT true NOT NULL,
    task_model INTEGER DEFAULT false NOT NULL,
    image_default INTEGER DEFAULT false NOT NULL,
    image_model_id TEXT,
    credential_scope TEXT DEFAULT 'shared' NOT NULL,
    router TEXT,
    sort_order INTEGER DEFAULT 0 NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    updated_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer))
  );
  CREATE UNIQUE INDEX model_configs_imageDefault_idx
    ON model_configs (image_default)
    WHERE image_default = true;
  CREATE UNIQUE INDEX model_configs_taskModel_idx
    ON model_configs (task_model)
    WHERE task_model = true;
  CREATE TABLE user (id TEXT PRIMARY KEY NOT NULL);
  CREATE TABLE model_config_user_credentials (
    model_config_id TEXT NOT NULL REFERENCES model_configs(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    api_key TEXT,
    base_url TEXT,
    created_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    updated_at INTEGER NOT NULL DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)),
    PRIMARY KEY (model_config_id, user_id)
  );
`);

let modelConfigDb: typeof import("./modelConfigs");
let modelRouterDb: typeof import("./modelRouters");

beforeAll(async () => {
  modelConfigDb = await import("./modelConfigs");
  modelRouterDb = await import("./modelRouters");
});

beforeEach(() => {
  raw.exec(`
    DELETE FROM model_configs;
    INSERT INTO model_configs (id, label, base_url, model, enabled)
    VALUES
      ('chat-model', 'Chat model', 'https://example.test/v1', 'chat', true),
      ('hidden-model', 'Hidden model', 'https://example.test/v1', 'hidden', false);
  `);
});

afterAll(() => {
  raw.close();
  fs.rmSync(databasePath, { force: true });
});

it("saves configured order atomically and rejects duplicate, missing, or unknown IDs", async () => {
  expect(
    modelConfigDb.reorderModelConfigs(["hidden-model", "chat-model"]),
  ).toBe(true);
  expect(
    (await modelConfigDb.listModelConfigs()).map((model) => model.id),
  ).toEqual(["hidden-model", "chat-model"]);
  for (const ids of [
    ["chat-model"],
    ["chat-model", "chat-model"],
    ["chat-model", "missing"],
  ]) {
    expect(modelConfigDb.reorderModelConfigs(ids)).toBe(false);
    expect(
      (await modelConfigDb.listModelConfigs()).map((model) => model.id),
    ).toEqual(["hidden-model", "chat-model"]);
  }
});

it("appends new models and preserves order when an old editor submits a configuration", async () => {
  modelConfigDb.reorderModelConfigs(["hidden-model", "chat-model"]);
  const input = ModelConfigSchema.parse({
    label: "A new model",
    providerId: "custom",
    apiFormat: "openai-chat",
    baseUrl: "https://example.test/v1",
    model: "new",
    sortOrder: 0,
  });
  const created = await modelConfigDb.createModelConfig(input);
  expect(
    (await modelConfigDb.listModelConfigs()).map((model) => model.id),
  ).toEqual(["hidden-model", "chat-model", created.id]);
  await modelConfigDb.updateModelConfig("chat-model", input);
  expect(
    (await modelConfigDb.listModelConfigs()).map((model) => model.id),
  ).toEqual(["hidden-model", "chat-model", created.id]);
});

it("adds several models after the existing ones in the given order, or none of them", async () => {
  modelConfigDb.reorderModelConfigs(["hidden-model", "chat-model"]);
  const input = (model: string) =>
    ModelConfigSchema.parse({
      label: model,
      providerId: "custom",
      apiFormat: "openai-chat",
      baseUrl: "https://example.test/v1",
      model,
    });

  const created = modelConfigDb.createModelConfigs([
    input("zeta"),
    input("alpha"),
    input("mid"),
  ]);
  expect(created.map((model) => model.model)).toEqual(["zeta", "alpha", "mid"]);
  expect(
    (await modelConfigDb.listModelConfigs()).map((model) => model.model),
  ).toEqual(["hidden", "chat", "zeta", "alpha", "mid"]);

  // One row the table rejects takes the rest of its batch with it.
  expect(() =>
    modelConfigDb.createModelConfigs([
      input("kept-out"),
      { ...input("broken"), label: null as unknown as string },
    ]),
  ).toThrow();
  expect(
    (await modelConfigDb.listModelConfigs()).map((model) => model.model),
  ).toEqual(["hidden", "chat", "zeta", "alpha", "mid"]);
});

it("keeps request headers through saves that omit them and clears them on null", async () => {
  const model = {
    label: "Gateway",
    providerId: "custom",
    apiFormat: "openai-chat",
    baseUrl: "https://gateway.test/v1",
    model: "gateway",
  };
  const headers = { "x-session": "{{CHAT_ID}}", "X-Team": "search" };
  const created = await modelConfigDb.createModelConfig(
    ModelConfigSchema.parse({ ...model, headers }),
  );
  expect(created.headers).toEqual(headers);
  expect(modelConfigDb.toAdminModelConfig(created).headers).toEqual(headers);

  // A client that predates headers, or the list's enable toggle.
  const renamed = await modelConfigDb.updateModelConfig(
    created.id,
    ModelConfigSchema.parse({ ...model, label: "Renamed" }),
  );
  expect(renamed).toMatchObject({ label: "Renamed", headers });

  const cleared = await modelConfigDb.updateModelConfig(
    created.id,
    ModelConfigSchema.parse({ ...model, headers: null }),
  );
  expect(cleared?.headers).toBeNull();

  const plain = await modelConfigDb.createModelConfig(
    ModelConfigSchema.parse({ ...model, label: "No headers" }),
  );
  expect(plain.headers).toBeNull();
  await modelConfigDb.deleteModelConfig(created.id);
  await modelConfigDb.deleteModelConfig(plain.id);
});

describe("task model assignment", () => {
  it("assigns a model that is hidden from chat", () => {
    const result = modelConfigDb.setTaskModelConfig("hidden-model");

    expect(result).toMatchObject({
      status: "updated",
      modelConfig: {
        id: "hidden-model",
        enabled: false,
        taskModel: true,
      },
    });
    expect(modelConfigDb.getTaskModelConfig()?.id).toBe("hidden-model");
  });

  it("atomically replaces the previous assignment", () => {
    modelConfigDb.setTaskModelConfig("chat-model");
    modelConfigDb.setTaskModelConfig("hidden-model");

    expect(modelConfigDb.getTaskModelConfig()?.id).toBe("hidden-model");
    expect(
      raw
        .prepare(
          "SELECT count(*) AS count FROM model_configs WHERE task_model = true",
        )
        .get(),
    ).toEqual({ count: 1 });
  });

  it("keeps the current assignment when the requested model is missing", () => {
    modelConfigDb.setTaskModelConfig("chat-model");

    expect(modelConfigDb.setTaskModelConfig("missing")).toEqual({
      status: "not_found",
    });
    expect(modelConfigDb.getTaskModelConfig()?.id).toBe("chat-model");
  });

  it("clears back to the active chat model fallback", () => {
    modelConfigDb.setTaskModelConfig("chat-model");

    expect(modelConfigDb.setTaskModelConfig(null)).toEqual({
      status: "updated",
      modelConfig: null,
    });
    expect(modelConfigDb.getTaskModelConfig()).toBeNull();
  });

  it("returns to fallback when the assigned model is deleted", async () => {
    modelConfigDb.setTaskModelConfig("hidden-model");

    await modelConfigDb.deleteModelConfig("hidden-model");

    expect(modelConfigDb.getTaskModelConfig()).toBeNull();
  });
});

describe("image model selection", () => {
  const input = ModelConfigSchema.parse({
    label: "Pictures",
    modelType: "image",
    providerId: "openai",
    apiFormat: "auto",
    baseUrl: "https://api.openai.com/v1",
    apiKey: "test-key",
    model: "gpt-image-1",
  });

  const imageIds = () =>
    modelConfigDb.listImageModelConfigs().map((row) => row.id);

  it("keeps several image models enabled beside the chat and task models", async () => {
    modelConfigDb.setTaskModelConfig("chat-model");
    const first = await modelConfigDb.createModelConfig(input);
    const second = await modelConfigDb.createModelConfig({
      ...input,
      model: "gpt-image-1.5",
    });
    // The first one enabled is the default; a later one leaves it alone.
    expect(first.imageDefault).toBe(true);
    expect(second.imageDefault).toBe(false);
    expect(imageIds()).toEqual([first.id, second.id]);
    await modelConfigDb.updateModelConfig(first.id, input);
    expect(imageIds()).toEqual([first.id, second.id]);
    expect((await modelConfigDb.getModelConfig("chat-model"))?.enabled).toBe(
      true,
    );
    expect(modelConfigDb.getTaskModelConfig()?.id).toBe("chat-model");
  });

  it("keeps the default where it is when the list is reordered, and marks the first one switched on", async () => {
    const off = await modelConfigDb.createModelConfig({
      ...input,
      enabled: false,
    });
    expect(off.imageDefault).toBe(false);
    const first = await modelConfigDb.createModelConfig({
      ...input,
      model: "gpt-image-1.5",
    });
    expect(first.imageDefault).toBe(true);
    const on = await modelConfigDb.updateModelConfig(off.id, input);
    expect(on?.imageDefault).toBe(false);
    // The one switched on later sits first in the list, and is still not
    // the default.
    expect(imageIds()).toEqual([first.id, off.id]);
  });

  it("puts the marked default first and falls back to list order while it is off", async () => {
    const first = await modelConfigDb.createModelConfig(input);
    const second = await modelConfigDb.createModelConfig({
      ...input,
      model: "gpt-image-1.5",
    });
    expect(modelConfigDb.setDefaultImageModelConfig(second.id)).toMatchObject({
      status: "updated",
      modelConfig: { id: second.id, imageDefault: true },
    });
    expect(imageIds()).toEqual([second.id, first.id]);

    await modelConfigDb.updateModelConfig(second.id, {
      ...input,
      model: "gpt-image-1.5",
      enabled: false,
    });
    expect(imageIds()).toEqual([first.id]);
    expect(modelConfigDb.setDefaultImageModelConfig(second.id)).toEqual({
      status: "disabled",
    });
    // Switching it back on restores it as the default.
    await modelConfigDb.updateModelConfig(second.id, {
      ...input,
      model: "gpt-image-1.5",
    });
    expect(imageIds()).toEqual([second.id, first.id]);

    modelConfigDb.setDefaultImageModelConfig(first.id);
    expect(imageIds()).toEqual([first.id, second.id]);
    expect(
      raw
        .prepare("SELECT id FROM model_configs WHERE image_default = true")
        .all(),
    ).toEqual([{ id: first.id }]);
  });

  it("marks only image models as the default, and unmarks one that becomes a chat model", async () => {
    expect(modelConfigDb.setDefaultImageModelConfig("chat-model")).toEqual({
      status: "not_found",
    });
    expect(modelConfigDb.setDefaultImageModelConfig("missing")).toEqual({
      status: "not_found",
    });
    const image = await modelConfigDb.createModelConfig(input);
    modelConfigDb.setDefaultImageModelConfig(image.id);
    const chat = ModelConfigSchema.parse({
      label: "Now a chat model",
      providerId: "openai",
      apiFormat: "auto",
      baseUrl: "https://api.openai.com/v1",
      apiKey: "test-key",
      model: "gpt-5",
    });
    await modelConfigDb.updateModelConfig(image.id, chat);
    expect((await modelConfigDb.getModelConfig(image.id))?.imageDefault).toBe(
      false,
    );
    expect(imageIds()).toEqual([]);
  });

  it("saves a chat model's image model, and drops it when that stops being an image model", async () => {
    const chat = ModelConfigSchema.parse({
      label: "Chat model",
      providerId: "custom",
      apiFormat: "openai-chat",
      baseUrl: "https://example.test/v1",
      model: "chat",
    });
    const preferred = async (id = "chat-model") =>
      (await modelConfigDb.getModelConfig(id))?.imageModelId;
    const image = await modelConfigDb.createModelConfig(input);
    await modelConfigDb.updateModelConfig("chat-model", {
      ...chat,
      imageModelId: image.id,
    });
    expect(await preferred()).toBe(image.id);
    // A save from a client that does not send the field leaves it alone.
    await modelConfigDb.updateModelConfig("chat-model", chat);
    expect(await preferred()).toBe(image.id);
    // Only an image model can be named.
    await modelConfigDb.updateModelConfig("chat-model", {
      ...chat,
      imageModelId: "hidden-model",
    });
    expect(await preferred()).toBeNull();
    const added = await modelConfigDb.createModelConfig({
      ...chat,
      imageModelId: "missing",
    });
    expect(await preferred(added.id)).toBeNull();

    await modelConfigDb.updateModelConfig("chat-model", {
      ...chat,
      imageModelId: image.id,
    });
    await modelConfigDb.updateModelConfig(added.id, {
      ...chat,
      imageModelId: image.id,
    });
    await modelConfigDb.updateModelConfig(image.id, {
      ...chat,
      imageModelId: image.id,
    });
    expect(await preferred()).toBeNull();
    // Nor does the model that stopped being an image model name itself.
    expect(await preferred(image.id)).toBeNull();
    const second = await modelConfigDb.createModelConfig(input);
    await modelConfigDb.updateModelConfig(added.id, {
      ...chat,
      imageModelId: second.id,
    });
    await modelConfigDb.deleteModelConfig(second.id);
    expect(await preferred(added.id)).toBeNull();
  });

  it("allows disabling or deleting the last image model, and rejects image task assignment", async () => {
    const image = await modelConfigDb.createModelConfig(input);
    expect(modelConfigDb.setTaskModelConfig(image.id)).toEqual({
      status: "not_found",
    });
    await modelConfigDb.updateModelConfig(image.id, {
      ...input,
      enabled: false,
    });
    expect(imageIds()).toEqual([]);
    await modelConfigDb.updateModelConfig(image.id, input);
    await modelConfigDb.deleteModelConfig(image.id);
    expect(imageIds()).toEqual([]);
  });

  it("clears a task assignment when a chat model becomes an image model", async () => {
    modelConfigDb.setTaskModelConfig("chat-model");
    await modelConfigDb.updateModelConfig("chat-model", input);
    expect(modelConfigDb.getTaskModelConfig()).toBeNull();
    expect(imageIds()).toEqual(["chat-model"]);
  });
});

describe("per-user credentials", () => {
  beforeEach(() => {
    raw.exec(`
      DELETE FROM model_config_user_credentials;
      DELETE FROM user;
      INSERT INTO user (id) VALUES ('alice'), ('bob');
      UPDATE model_configs
        SET credential_scope = 'user', api_key = 'model-own-key'
        WHERE id = 'chat-model';
    `);
  });

  it("runs a per-user model on the person's own key and endpoint, else the model's", async () => {
    const row = (await modelConfigDb.getModelConfig("chat-model"))!;
    // Nothing of their own yet: the model's own connection.
    expect(modelConfigDb.modelConfigForUser(row, "alice")).toMatchObject({
      apiKey: "model-own-key",
      baseUrl: "https://example.test/v1",
    });

    modelConfigDb.setModelUserCredential("chat-model", "alice", {
      apiKey: "alice-key",
      baseUrl: null,
    });
    modelConfigDb.setModelUserCredential("chat-model", "bob", {
      apiKey: null,
      baseUrl: "https://bob.test/v1",
    });

    expect(modelConfigDb.modelConfigForUser(row, "alice")).toMatchObject({
      apiKey: "alice-key",
      baseUrl: "https://example.test/v1",
    });
    // Only an endpoint of their own: the model's key goes to it.
    expect(modelConfigDb.modelConfigForUser(row, "bob")).toMatchObject({
      apiKey: "model-own-key",
      baseUrl: "https://bob.test/v1",
    });
  });

  it("leaves shared models unchanged for everyone", async () => {
    const row = (await modelConfigDb.getModelConfig("hidden-model"))!;
    expect(row.credentialScope).toBe("shared");
    expect(modelConfigDb.modelConfigForUser(row, "alice")).toBe(row);
  });

  it("keeps the stored key when a write omits it, and clears it on null", () => {
    modelConfigDb.setModelUserCredential("chat-model", "alice", {
      apiKey: "alice-key",
      baseUrl: null,
    });
    modelConfigDb.setModelUserCredential("chat-model", "alice", {
      apiKey: undefined, // omitted: keep the stored key
      baseUrl: "https://alice.test/v1",
    });
    expect(modelConfigDb.getModelUserCredential("chat-model", "alice")).toMatchObject({
      apiKey: "alice-key",
      baseUrl: "https://alice.test/v1",
    });
    // Administrators see the key, as they do the model's own.
    expect(modelConfigDb.listModelUserCredentials("chat-model")).toEqual([
      expect.objectContaining({
        userId: "alice",
        apiKey: "alice-key",
        baseUrl: "https://alice.test/v1",
      }),
    ]);
    modelConfigDb.setModelUserCredential("chat-model", "alice", {
      apiKey: null,
      baseUrl: null,
    });
    expect(modelConfigDb.getModelUserCredential("chat-model", "alice")?.apiKey).toBeNull();
  });

  it("lists, deletes, and cascades credentials with their user and model", () => {
    modelConfigDb.setModelUserCredential("chat-model", "alice", { apiKey: "a", baseUrl: null });
    modelConfigDb.setModelUserCredential("chat-model", "bob", { apiKey: "b", baseUrl: null });
    const people = () =>
      modelConfigDb.listModelUserCredentials("chat-model").map((c) => c.userId);
    expect(people()).toEqual(["alice", "bob"]);
    expect(modelConfigDb.deleteModelUserCredential("chat-model", "alice")).toBe(true);
    expect(modelConfigDb.deleteModelUserCredential("chat-model", "alice")).toBe(false);
    expect(people()).toEqual(["bob"]);

    raw.pragma("foreign_keys = ON");
    raw.exec("DELETE FROM user WHERE id = 'bob'");
    expect(modelConfigDb.getModelUserCredential("chat-model", "bob")).toBeNull();
  });

  it("never makes a per-user model the task model", async () => {
    expect(modelConfigDb.setTaskModelConfig("chat-model")).toEqual({ status: "per_user" });
    expect(modelConfigDb.getTaskModelConfig()).toBeNull();

    raw.exec("UPDATE model_configs SET credential_scope = 'shared' WHERE id = 'chat-model'");
    expect(modelConfigDb.setTaskModelConfig("chat-model").status).toBe("updated");
    const input = ModelConfigSchema.parse({
      label: "Chat model",
      providerId: "custom",
      apiFormat: "openai-chat",
      baseUrl: "https://example.test/v1",
      model: "chat",
      credentialScope: "user",
    });
    expect((await modelConfigDb.updateModelConfig("chat-model", input))?.taskModel).toBe(false);
    expect(modelConfigDb.getTaskModelConfig()).toBeNull();
  });
});

describe("credential scope validation", () => {
  const base = {
    label: "Model",
    providerId: "openai",
    apiFormat: "auto",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt",
  };

  it("lets a per-user model omit its own key, but not a shared one", () => {
    expect(ModelConfigSchema.safeParse({ ...base, credentialScope: "user" }).success).toBe(true);
    expect(ModelConfigSchema.safeParse({ ...base, credentialScope: "shared" }).success).toBe(false);
  });

  it("keeps image models shared", () => {
    const result = ModelConfigSchema.safeParse({
      ...base,
      apiKey: "k",
      modelType: "image",
      credentialScope: "user",
    });
    expect(result.success).toBe(false);
  });

  it("leaves an omitted scope undefined so updates keep the stored one", () => {
    const parsed = ModelConfigSchema.parse({ ...base, apiKey: "k" });
    expect(parsed.credentialScope).toBeUndefined();
  });
});

it("persists custom thinking separately from refreshed detection and resets to automatic", async () => {
  const override = {
    defaultLevel: "on" as const,
    requests: {
      on: { chat_template_kwargs: { thinking: true } },
      off: { chat_template_kwargs: { thinking: false } },
    },
  };
  const detected = {
    reasoningControls: {
      toggle: false,
      defaultLevel: "high" as const,
      efforts: ["high" as const],
    },
  };
  const input = ModelConfigSchema.parse({
    label: "Local",
    providerId: "vllm",
    apiFormat: "auto",
    baseUrl: "http://local/v1",
    model: "test",
    reasoningOverride: override,
  });
  const created = await modelConfigDb.createModelConfig(input);
  const updated = await modelConfigDb.updateModelConfig(created.id, {
    ...input,
    discoveredCapabilities: detected,
  });
  expect(updated?.reasoningOverride).toEqual(override);
  expect(
    modelConfigDb.toAdminModelConfig(updated!).resolvedCapabilities,
  ).toEqual({
    reasoning: true,
    reasoningControls: { toggle: true, defaultLevel: "on" },
  });
  const automatic = await modelConfigDb.updateModelConfig(created.id, {
    ...input,
    reasoningOverride: null,
    discoveredCapabilities: detected,
  });
  expect(
    modelConfigDb.toAdminModelConfig(automatic!).resolvedCapabilities
      ?.reasoningControls,
  ).toEqual(detected.reasoningControls);
  const hidden = await modelConfigDb.updateModelConfig(created.id, {
    ...input,
    reasoningOverride: { requests: {} },
    discoveredCapabilities: detected,
  });
  expect(
    modelConfigDb.toAdminModelConfig(hidden!).resolvedCapabilities
      ?.reasoningControls,
  ).toBeUndefined();
});

describe("routers", () => {
  const routerInput = (router: Record<string, unknown> = {}) =>
    ModelRouterInputSchema.parse({
      label: "Auto",
      router: {
        patterns: [{ pattern: "^/hidden", modelConfigId: "hidden-model" }],
        conditions: [
          { condition: "is small talk", modelConfigId: "hidden-model" },
          { condition: "needs care", modelConfigId: "chat-model" },
        ],
        defaultModelConfigId: "chat-model",
        scoring: { modelConfigId: "hidden-model", threshold: 0.6 },
        ...router,
      },
    });

  function createRouter(router: Record<string, unknown> = {}) {
    const result = modelRouterDb.createModelRouter(routerInput(router));
    if (result.status !== "saved") throw new Error(result.status);
    return result.modelConfig;
  }

  const order = async () =>
    (await modelConfigDb.listModelConfigs()).map((model) => model.id);

  it("saves a router as a chat model row after the existing models", async () => {
    const router = createRouter();

    expect(router).toMatchObject({
      label: "Auto",
      modelType: "chat",
      enabled: true,
      taskModel: false,
      credentialScope: "shared",
      apiKey: null,
      router: {
        defaultModelConfigId: "chat-model",
        scoring: { modelConfigId: "hidden-model", threshold: 0.6 },
      },
    });
    expect(await order()).toEqual(["chat-model", "hidden-model", router.id]);
    expect(modelConfigDb.toAdminModelConfig(router).router).toEqual(
      router.router,
    );
    expect(
      modelConfigDb.toAdminModelConfig(
        (await modelConfigDb.getModelConfig("chat-model"))!,
      ),
    ).not.toHaveProperty("router");
  });

  it("updates a router and nothing that is not one", () => {
    const router = createRouter();

    expect(
      modelRouterDb.updateModelRouter(router.id, {
        ...routerInput({ patterns: [], conditions: [], scoring: null }),
        label: "Renamed",
        enabled: false,
      }),
    ).toMatchObject({
      status: "saved",
      modelConfig: {
        label: "Renamed",
        enabled: false,
        router: { patterns: [], conditions: [], scoring: null },
      },
    });
    expect(
      modelRouterDb.updateModelRouter("chat-model", routerInput()),
    ).toEqual({ status: "not_found" });
    expect(modelRouterDb.updateModelRouter("missing", routerInput())).toEqual({
      status: "not_found",
    });
  });

  it("only routes to chat models that exist and are not routers", () => {
    const router = createRouter();
    raw.exec(`
      INSERT INTO model_configs (id, label, model_type, base_url, model, enabled)
      VALUES ('image-model', 'Image', 'image', 'https://example.test/v1', 'image', false);
    `);

    for (const [router_, error] of [
      [{ defaultModelConfigId: "missing" }, "no longer exists"],
      [{ defaultModelConfigId: "image-model" }, "only use chat models"],
      [{ defaultModelConfigId: router.id }, "cannot use another router"],
      [
        { scoring: { modelConfigId: router.id, threshold: 0.5 } },
        "cannot use another router",
      ],
    ] as const) {
      expect(modelRouterDb.createModelRouter(routerInput(router_))).toEqual({
        status: "invalid",
        error: expect.stringContaining(error),
      });
      expect(
        modelRouterDb.updateModelRouter(router.id, routerInput(router_)),
      ).toEqual({ status: "invalid", error: expect.stringContaining(error) });
    }
    expect(
      raw.prepare("SELECT count(*) AS count FROM model_configs").get(),
    ).toEqual({ count: 4 });
  });

  it("is never saved as a model or made the task model", async () => {
    const router = createRouter();
    const input = ModelConfigSchema.parse({
      label: "Overwritten",
      providerId: "custom",
      apiFormat: "openai-chat",
      baseUrl: "https://example.test/v1",
      model: "anything",
    });

    expect(await modelConfigDb.updateModelConfig(router.id, input)).toBeNull();
    expect((await modelConfigDb.getModelConfig(router.id))?.label).toBe("Auto");
    expect(modelConfigDb.setTaskModelConfig(router.id)).toEqual({
      status: "not_found",
    });
  });

  it("keeps its place when a client that is not shown routers orders the models", async () => {
    const router = createRouter();
    expect(
      modelConfigDb.reorderModelConfigs([
        router.id,
        "chat-model",
        "hidden-model",
      ]),
    ).toBe(true);

    // An older settings screen lists and orders the models alone.
    expect(
      modelConfigDb.reorderModelConfigs(["hidden-model", "chat-model"]),
    ).toBe(true);
    expect(await order()).toEqual([router.id, "hidden-model", "chat-model"]);

    const second = createRouter();
    modelConfigDb.reorderModelConfigs([
      router.id,
      "hidden-model",
      second.id,
      "chat-model",
    ]);
    expect(
      modelConfigDb.reorderModelConfigs(["chat-model", "hidden-model"]),
    ).toBe(true);
    expect(await order()).toEqual([
      router.id,
      "chat-model",
      second.id,
      "hidden-model",
    ]);

    for (const ids of [
      ["chat-model"],
      [router.id, "chat-model", "hidden-model"],
      [router.id, router.id, "chat-model", "hidden-model"],
      [router.id, second.id, "chat-model", "missing"],
    ]) {
      expect(modelConfigDb.reorderModelConfigs(ids)).toBe(false);
    }
    expect(await order()).toEqual([
      router.id,
      "chat-model",
      second.id,
      "hidden-model",
    ]);
  });

  it("drops a deleted model's routes and still names it as the scoring model", async () => {
    const router = createRouter();

    await modelConfigDb.deleteModelConfig("hidden-model");

    // The other conditions stay for when a scoring model is chosen again.
    const saved = await modelConfigDb.getModelConfig(router.id);
    expect(saved?.enabled).toBe(true);
    expect(saved?.router).toEqual({
      patterns: [],
      conditions: [{ condition: "needs care", modelConfigId: "chat-model" }],
      defaultModelConfigId: "chat-model",
      scoring: { modelConfigId: "hidden-model", threshold: 0.6 },
    });
  });

  it("can be switched off, but not on, while a model it names is gone", async () => {
    const router = createRouter();
    await modelConfigDb.deleteModelConfig("hidden-model");
    const saved = (await modelConfigDb.getModelConfig(router.id))!;
    const input = { label: saved.label, router: saved.router! };

    expect(
      modelRouterDb.updateModelRouter(router.id, { ...input, enabled: false }),
    ).toMatchObject({ status: "saved", modelConfig: { enabled: false } });
    expect(
      modelRouterDb.updateModelRouter(router.id, { ...input, enabled: true }),
    ).toEqual({
      status: "invalid",
      error: expect.stringContaining("no longer exists"),
    });
  });

  it("keeps no scoring model for a router left without conditions", async () => {
    const router = createRouter({
      conditions: [{ condition: "is small talk", modelConfigId: "hidden-model" }],
      scoring: { modelConfigId: "chat-model", threshold: 0.6 },
    });

    await modelConfigDb.deleteModelConfig("hidden-model");

    expect((await modelConfigDb.getModelConfig(router.id))?.router).toEqual({
      patterns: [],
      conditions: [],
      defaultModelConfigId: "chat-model",
      scoring: null,
    });
  });

  it("takes a model that becomes an image model out of its routers", async () => {
    const router = createRouter();

    await modelConfigDb.updateModelConfig(
      "hidden-model",
      ModelConfigSchema.parse({
        label: "Now an image model",
        modelType: "image",
        providerId: "openai",
        apiFormat: "auto",
        baseUrl: "https://example.test/v1",
        apiKey: "key",
        model: "image",
        enabled: false,
      }),
    );

    expect((await modelConfigDb.getModelConfig(router.id))?.router).toMatchObject({
      patterns: [],
      conditions: [{ condition: "needs care", modelConfigId: "chat-model" }],
    });
  });

  it("keeps the routes that still have a model and a scoring model", async () => {
    const router = createRouter({
      patterns: [{ pattern: "^/chat", modelConfigId: "chat-model" }],
      scoring: { modelConfigId: "chat-model", threshold: 0.6 },
      defaultModelConfigId: "chat-model",
    });
    raw.exec(`
      INSERT INTO model_configs (id, label, base_url, model)
      VALUES ('other-model', 'Other', 'https://example.test/v1', 'other');
    `);
    const untouched = createRouter({
      patterns: [],
      conditions: [],
      scoring: null,
      defaultModelConfigId: "other-model",
    });

    await modelConfigDb.deleteModelConfig("hidden-model");

    expect((await modelConfigDb.getModelConfig(router.id))?.router).toEqual({
      patterns: [{ pattern: "^/chat", modelConfigId: "chat-model" }],
      conditions: [{ condition: "needs care", modelConfigId: "chat-model" }],
      defaultModelConfigId: "chat-model",
      scoring: { modelConfigId: "chat-model", threshold: 0.6 },
    });
    expect(await modelConfigDb.getModelConfig(untouched.id)).toMatchObject({
      enabled: true,
      updatedAt: untouched.updatedAt,
    });
  });

  it("switches off a router whose default model is deleted", async () => {
    const router = createRouter();

    await modelConfigDb.deleteModelConfig("chat-model");

    expect(await modelConfigDb.getModelConfig(router.id)).toMatchObject({
      enabled: false,
      router: {
        patterns: [{ pattern: "^/hidden", modelConfigId: "hidden-model" }],
        conditions: [
          { condition: "is small talk", modelConfigId: "hidden-model" },
        ],
        defaultModelConfigId: "chat-model",
        scoring: { modelConfigId: "hidden-model", threshold: 0.6 },
      },
    });
  });

  it("deletes like any model", async () => {
    const router = createRouter();
    await modelConfigDb.deleteModelConfig(router.id);
    expect(await order()).toEqual(["chat-model", "hidden-model"]);
  });
});
