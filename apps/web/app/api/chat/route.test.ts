import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/notifications/chat", () => ({ notifyChatComplete: mocks.notifyChatComplete }));
import { createContextCheckpoint } from "@/lib/chat/context-checkpoint";
import { countTextTokens } from "@/lib/chat/context-budget";
import type { MessageStats } from "@/lib/chat/stats";

const mocks = vi.hoisted(() => {
  const webTools = {
    web_search: { description: "search" },
    fetch_url: { description: "fetch" },
  };
  const chatTools = { ...webTools };

  return {
    notifyChatComplete: vi.fn().mockResolvedValue(undefined),
    getSession: vi.fn(),
    parseChatRequest: vi.fn(),
    chatRequestFingerprint: vi.fn(),
    getChat: vi.fn(),
    getMessages: vi.fn(),
    clearActiveStreamId: vi.fn(),
    commitChatTurn: vi.fn(),
    completeChatStream: vi.fn(),
    failChatStream: vi.fn(),
    getChatGeneration: vi.fn(),
    getChatGenerationByRequestId: vi.fn(),
    inlineUploads: vi.fn(),
    modelConfigForUser: vi.fn((row: unknown) => row),
    getSandboxStatus: vi.fn(),
    getModelConfig: vi.fn(),
    routeTurn: vi.fn(),
    tryRecordGenerationUsage: vi.fn(),
    getServerCapability: vi.fn(),
    listChatMcpServers: vi.fn(),
    acquireMcpBinding: vi.fn(),
    releaseMcpBinding: vi.fn(),
    getProject: vi.fn(),
    getActivePersonalization: vi.fn(),
    ensureChatTitle: vi.fn(),
    getProvider: vi.fn(),
    modelIconForModel: vi.fn(),
    catalogEntryFor: vi.fn(),
    catalogPricingFor: vi.fn(),
    resolveModelCapabilities: vi.fn(),
    resolveModelContextWindow: vi.fn(),
    createConfiguredLanguageModel: vi.fn(),
    cancelRegister: vi.fn(),
    cancelUnregister: vi.fn(),
    cancelHas: vi.fn(),
    publishReply: vi.fn(),
    replyStreamResponse: vi.fn(),
    currentDateSystemPrompt: vi.fn(),
    consumeStream: vi.fn(),
    generateText: vi.fn(),
    convertToModelMessages: vi.fn(),
    createWebTools: vi.fn(),
    createImageTools: vi.fn(),
    getImageCapability: vi.fn(),
    createMemoryTools: vi.fn(),
    createGmailTools: vi.fn(),
    gmailOfferedToolNames: vi.fn(),
    gmailToolPrompt: vi.fn(),
    gmailAccess: vi.fn(),
    gmailReconnectPrompt: vi.fn(),
    createCalendarTools: vi.fn(),
    createScheduledTaskTools: vi.fn(),
    scheduledTasksPrompt: vi.fn(),
    calendarAccess: vi.fn(),
    calendarReconnectPrompt: vi.fn(),
    agentStream: vi.fn(),
    isStepCount: vi.fn(),
    toUIMessageStream: vi.fn(),
    createUIMessageStream: vi.fn(),
    createUIMessageStreamResponse: vi.fn(),
    agentSettings: [] as Array<Record<string, unknown>>,
    agentStreamArgs: [] as Array<Record<string, unknown>>,
    uiStreamOptions: undefined as Record<string, unknown> | undefined,
    outerUiStreamOptions: undefined as Record<string, unknown> | undefined,
    uiChunks: [] as Array<Record<string, unknown>>,
    mergedUiStream: undefined as ReadableStream<unknown> | undefined,
    responseOptions: undefined as Record<string, unknown> | undefined,
    responseStream: undefined as ReadableStream<string> | undefined,
    chatTools,
    memoryTools: {
      set_memory: { description: "set memory" },
      delete_memory: { description: "delete memory" },
    },
    toolOrder: ["web_search", "fetch_url"],
    memoryToolOrder: ["set_memory", "delete_memory"],
    gmailTools: {
      gmail_search: { description: "search mail" },
      gmail_read_thread: { description: "read thread" },
      gmail_create_draft: { description: "create draft" },
    },
    // The last is a tool these chats' client is not given, so it cannot run.
    gmailToolOrder: [
      "gmail_search",
      "gmail_read_thread",
      "gmail_create_draft",
      "gmail_compose",
    ],
    gmailPrompt: "stable gmail instruction",
    calendarTools: { calendar_list_events: { description: "events" } },
    calendarToolOrder: ["calendar_list_events"],
    calendarPrompt: "stable calendar instruction",
    citationPrompt: "stable web citation instruction",
    currentDatePrompt: "Current date: 2026-07-22.",
  };
});

vi.mock("server-only", () => ({}));
vi.mock("ai", async (importOriginal) => ({
  ...await importOriginal<typeof import("ai")>(),
  generateText: mocks.generateText,
  consumeStream: mocks.consumeStream,
  convertToModelMessages: mocks.convertToModelMessages,
  createUIMessageStream: mocks.createUIMessageStream,
  createUIMessageStreamResponse: mocks.createUIMessageStreamResponse,
  isStepCount: mocks.isStepCount,
  ToolLoopAgent: class MockToolLoopAgent {
    constructor(settings: Record<string, unknown>) {
      mocks.agentSettings.push(settings);
    }

    stream(args: Record<string, unknown>) {
      mocks.agentStreamArgs.push(args);
      return mocks.agentStream(args);
    }
  },
  toUIMessageStream: mocks.toUIMessageStream,
}));
vi.mock("@/lib/images/tools", () => ({
  createImageTools: mocks.createImageTools,
  getImageCapability: mocks.getImageCapability,
  IMAGE_TOOL_PROMPT: "Image tools",
  withImageReferences: (messages: unknown) => messages,
}));
vi.mock("@/lib/tools", () => ({
  createWebTools: mocks.createWebTools,
  CHAT_TOOL_ORDER: mocks.toolOrder,
  WEB_TOOL_NAMES: mocks.toolOrder,
  WEB_SEARCH_CITATION_PROMPT: mocks.citationPrompt,
}));
vi.mock("@/lib/personalization/tools", () => ({
  createMemoryTools: mocks.createMemoryTools,
  MEMORY_TOOL_ORDER: mocks.memoryToolOrder,
}));
vi.mock("@/lib/integrations/gmail-tools", () => ({
  createGmailTools: mocks.createGmailTools,
  gmailAccess: mocks.gmailAccess,
  gmailReconnectPrompt: mocks.gmailReconnectPrompt,
  gmailOfferedToolNames: mocks.gmailOfferedToolNames,
  gmailToolPrompt: mocks.gmailToolPrompt,
  GMAIL_TOOL_ORDER: mocks.gmailToolOrder,
}));
vi.mock("@/lib/integrations/calendar-tools", () => ({
  createCalendarTools: mocks.createCalendarTools,
  calendarAccess: mocks.calendarAccess,
  calendarReconnectPrompt: mocks.calendarReconnectPrompt,
  CALENDAR_TOOL_ORDER: mocks.calendarToolOrder,
  CALENDAR_TOOL_PROMPT: mocks.calendarPrompt,
}));
vi.mock("@/lib/scheduled-tasks/tools", () => ({
  createScheduledTaskTools: mocks.createScheduledTaskTools,
  SCHEDULED_TASKS_SKILL_DESCRIPTION: "Schedule a prompt to run by itself.",
  scheduledTasksPrompt: mocks.scheduledTasksPrompt,
}));
vi.mock("@/lib/chat/current-date", () => ({
  currentDateSystemPrompt: mocks.currentDateSystemPrompt,
}));
vi.mock("@/lib/auth/server", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/lib/chat/request", () => {
  class ChatRequestError extends Error {
    readonly status: number;

    constructor(message: string, status = 400) {
      super(message);
      this.name = "ChatRequestError";
      this.status = status;
    }
  }
  return {
    chatRequestFingerprint: mocks.chatRequestFingerprint,
    ChatRequestError,
    parseChatRequest: mocks.parseChatRequest,
  };
});
vi.mock("@/lib/db/chats", () => ({
  getChat: mocks.getChat,
  getMessages: mocks.getMessages,
}));
vi.mock("@/lib/db/chatTurns", () => ({
  clearActiveStreamId: mocks.clearActiveStreamId,
  commitChatTurn: mocks.commitChatTurn,
  completeChatStream: mocks.completeChatStream,
  failChatStream: mocks.failChatStream,
  getChatGeneration: mocks.getChatGeneration,
  getChatGenerationByRequestId: mocks.getChatGenerationByRequestId,
}));
vi.mock("@/lib/db/uploads", () => ({ inlineUploads: mocks.inlineUploads }));
vi.mock("@/lib/sandbox/client", () => ({
  getSandboxStatus: mocks.getSandboxStatus,
  readSandboxGuide: vi.fn(async () => "# Charts\n\nUse matplotlib."),
  runInSandbox: vi.fn(),
}));
vi.mock("@/lib/db/modelConfigs", () => ({
  getModelConfig: mocks.getModelConfig,
  modelConfigForUser: mocks.modelConfigForUser,
}));
vi.mock("@/lib/chat/routing/route", () => ({ routeTurn: mocks.routeTurn }));
vi.mock("@/lib/db/generationUsage", () => ({
  tryRecordGenerationUsage: mocks.tryRecordGenerationUsage,
}));
vi.mock("@/lib/db/serverCapabilities", () => ({
  getServerCapability: mocks.getServerCapability,
}));
vi.mock("@/lib/db/mcpServers", () => ({
  listChatMcpServers: mocks.listChatMcpServers,
}));
vi.mock("@/lib/mcp/manager", () => ({
  acquireMcpBinding: mocks.acquireMcpBinding,
}));
vi.mock("@/lib/db/projects", () => ({ getProject: mocks.getProject }));
vi.mock("@/lib/db/project-files", () => ({
  listProjectChatFiles: async () => [],
}));
vi.mock("@/lib/db/personalization", () => ({
  getActivePersonalization: mocks.getActivePersonalization,
}));
vi.mock("@/lib/title", () => ({
  ensureChatTitle: mocks.ensureChatTitle,
}));
vi.mock("@/lib/providers/catalog", () => ({
  getProvider: mocks.getProvider,
  modelIconForModel: mocks.modelIconForModel,
}));
vi.mock("@/lib/providers/server/registry", () => ({
  createConfiguredLanguageModel: mocks.createConfiguredLanguageModel,
}));
vi.mock("@/lib/providers/server/model-catalog", () => ({
  catalogEntryFor: mocks.catalogEntryFor,
  catalogPricingFor: mocks.catalogPricingFor,
  resolveModelContextWindow: mocks.resolveModelContextWindow,
  resolveModelCapabilities: mocks.resolveModelCapabilities,
}));
vi.mock("@/lib/streams/cancel-registry", () => ({
  register: mocks.cancelRegister,
  unregister: mocks.cancelUnregister,
  has: mocks.cancelHas,
}));
vi.mock("@/lib/streams/reply-events", () => ({
  publishReply: mocks.publishReply,
  keepReplyAlive: (work: Promise<unknown>) => void work,
}));
vi.mock("@/lib/streams/http", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/streams/http")>(),
  replyStreamResponse: mocks.replyStreamResponse,
}));

import { ProviderConfigurationError } from "@/lib/providers/server/errors";
import { POST } from "./route";
import { runChat } from "@/lib/chat/run";

const messages = [
  {
    id: "user-message",
    role: "user" as const,
    parts: [{ type: "text" as const, text: "Hello" }],
  },
];

const convertedMessages = [{ role: "user", content: "Hello" }];
const parsedRequest = {
  messages,
  modelConfigId: "model-config",
  chatId: "chat",
  clientRequestId: "client-request",
  webSearchEnabled: true,
  forceSearch: false,
  timeZone: "America/Los_Angeles",
  projectId: null,
  action: { type: "submit" as const },
  temporary: false,
};

const modelConfig = {
  id: "model-config",
  label: "Test model",
  providerId: "custom" as const,
  apiFormat: "openai-chat" as const,
  baseUrl: "https://example.test/v1",
  apiKey: "key",
  model: "test-model",
  pricing: null,
  contextWindow: null,
  discoveredContextWindow: null,
  discoveredCapabilities: null,
  systemPrompt: null,
  providerOptions: null,
  toolCallingEnabled: true,
  enabled: true,
  sortOrder: 0,
};

function request(headers: Record<string, string> = {}): Request {
  return new Request("http://server.test/api/chat", {
    method: "POST",
    headers: { Origin: "exp://mobile", ...headers },
    body: "{}",
  });
}

/** A send from a client that reads the reply from the stream route. */
const receiptRequest = () => request({ Accept: "application/json" });

function existingChat(activeStreamId: string | null = null) {
  return {
    id: "chat",
    userId: "user",
    projectId: null,
    title: "Existing chat",
    kind: "text" as const,
    activeStreamId,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

describe("chat route setup boundary", () => {
  beforeAll(() => {
    // Building the real tokenizer's vocabulary can exceed a test's 5s budget
    // on a busy runner. Pay that one-time cost in setup, keeping route tests
    // on the default timeout and exercising the real token counts.
    countTextTokens("Initialize the chat tokenizer.");
  }, 30_000);

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.agentSettings.length = 0;
    mocks.agentStreamArgs.length = 0;
    mocks.uiStreamOptions = undefined;
    mocks.outerUiStreamOptions = undefined;
    mocks.uiChunks.length = 0;
    mocks.mergedUiStream = undefined;
    mocks.responseOptions = undefined;
    mocks.responseStream = undefined;

    mocks.getSession.mockResolvedValue({ user: { id: "user" } });
    mocks.parseChatRequest.mockResolvedValue({ ...parsedRequest });
    mocks.chatRequestFingerprint.mockReturnValue("request-fingerprint");
    mocks.getModelConfig.mockResolvedValue({ ...modelConfig });
    mocks.getServerCapability.mockReturnValue({ provider: "bundled" });
    mocks.listChatMcpServers.mockResolvedValue([]);
    mocks.releaseMcpBinding.mockResolvedValue(undefined);
    mocks.acquireMcpBinding.mockResolvedValue({
      tools: {},
      release: mocks.releaseMcpBinding,
    });
    mocks.getChat.mockResolvedValue(null);
    mocks.getChatGenerationByRequestId.mockResolvedValue(null);
    mocks.getChatGeneration.mockResolvedValue(null);
    mocks.getMessages.mockResolvedValue([]);
    mocks.getProject.mockResolvedValue(null);
    mocks.getActivePersonalization.mockResolvedValue(null);
    mocks.createConfiguredLanguageModel.mockReturnValue({
      model: "language-model",
      providerOptions: undefined,
      promptCacheStrategy: undefined,
    });
    mocks.resolveModelCapabilities.mockReturnValue(undefined);
    mocks.createWebTools.mockReturnValue(mocks.chatTools);
    mocks.createImageTools.mockReturnValue({});
    mocks.getImageCapability.mockReturnValue({ available: false, model: null });
    mocks.createMemoryTools.mockReturnValue(mocks.memoryTools);
    mocks.createGmailTools.mockReturnValue(mocks.gmailTools);
    mocks.gmailOfferedToolNames.mockReturnValue(mocks.gmailToolOrder);
    mocks.gmailToolPrompt.mockReturnValue(mocks.gmailPrompt);
    mocks.gmailAccess.mockReturnValue({ status: "unavailable" });
    mocks.gmailReconnectPrompt.mockReturnValue("stable gmail reconnect notice");
    mocks.createCalendarTools.mockReturnValue(mocks.calendarTools);
    mocks.createScheduledTaskTools.mockReturnValue({});
    mocks.scheduledTasksPrompt.mockReturnValue("Scheduled tasks: instructions.");
    mocks.calendarAccess.mockReturnValue({ status: "unavailable" });
    mocks.calendarReconnectPrompt.mockReturnValue(
      "stable calendar reconnect notice",
    );
    mocks.inlineUploads.mockResolvedValue(messages);
    mocks.convertToModelMessages.mockResolvedValue(convertedMessages);
    mocks.getProvider.mockReturnValue({
      label: "Custom",
      iconId: null,
    });
    mocks.modelIconForModel.mockReturnValue(null);
    mocks.resolveModelContextWindow.mockReturnValue(128_000);
    mocks.isStepCount.mockReturnValue("stop-at-50");
    mocks.cancelHas.mockReturnValue(false);
    mocks.commitChatTurn.mockReturnValue("committed");
    mocks.completeChatStream.mockReturnValue(true);
    mocks.failChatStream.mockReturnValue(true);
    mocks.publishReply.mockResolvedValue(undefined);
    mocks.replyStreamResponse.mockImplementation(
      () => new Response("stream", { status: 200 }),
    );
    mocks.clearActiveStreamId.mockResolvedValue(undefined);
    mocks.ensureChatTitle.mockResolvedValue(null);
    mocks.currentDateSystemPrompt.mockReturnValue(mocks.currentDatePrompt);
    mocks.consumeStream.mockResolvedValue(undefined);
    mocks.agentStream.mockImplementation(async () => ({
      stream: new ReadableStream(),
    }));
    mocks.toUIMessageStream.mockImplementation(
      (options: Record<string, unknown>) => {
        mocks.uiStreamOptions = options;
        return options.stream;
      },
    );
    mocks.createUIMessageStream.mockImplementation(
      (options: Record<string, unknown>) => {
        mocks.outerUiStreamOptions = options;
        const execute = options.execute as (event: {
          writer: {
            write(part: Record<string, unknown>): void;
            merge(stream: ReadableStream<unknown>): void;
          };
        }) => void;
        execute({
          writer: {
            write(part) {
              mocks.uiChunks.push(part);
            },
            merge(stream) {
              mocks.mergedUiStream = stream;
            },
          },
        });
        return new ReadableStream();
      },
    );
    mocks.createUIMessageStreamResponse.mockImplementation(
      (options: Record<string, unknown>) => {
        mocks.responseOptions = options;
        const consumeSseStream = options.consumeSseStream as
          | ((event: { stream: ReadableStream<string> }) => Promise<void>)
          | undefined;
        if (consumeSseStream) {
          mocks.responseStream = new ReadableStream<string>();
          void consumeSseStream({ stream: mocks.responseStream });
        }
        return new Response("stream", {
          status: 200,
          headers: options.headers as Headers,
        });
      },
    );
  });

  it("returns a configuration error without mutating chat", async () => {
    const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.createConfiguredLanguageModel.mockImplementation(() => {
      throw new ProviderConfigurationError("unsupported Bedrock model");
    });

    const response = await POST(request());

    expect(response.status).toBe(503);
    await expect(response.text()).resolves.toContain(
      "unsupported Bedrock model",
    );
    expect(mocks.inlineUploads).not.toHaveBeenCalled();
    expect(mocks.commitChatTurn).not.toHaveBeenCalled();
    expect(mocks.cancelRegister).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it("rejects remote attachments before saving or starting a generation", async () => {
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      messages: [{
        ...messages[0],
        parts: [{ type: "file", mediaType: "image/png", url: "http://internal/image.png" }],
      }],
    });
    const response = await POST(request());
    expect(response.status).toBe(400);
    expect(await response.text()).toContain("Edit the original message");
    expect(mocks.inlineUploads).not.toHaveBeenCalled();
    expect(mocks.commitChatTurn).not.toHaveBeenCalled();
    expect(mocks.agentStream).not.toHaveBeenCalled();
  });

  it.each([true, false])("disables automatic attachment downloads with tools enabled=%s", async (toolCallingEnabled) => {
    mocks.getModelConfig.mockResolvedValue({ ...modelConfig, toolCallingEnabled });
    await POST(request());
    const download = mocks.agentSettings[0]?.experimental_download as (urls: unknown[]) => Promise<unknown>;
    await expect(download([{ url: new URL("http://internal/image.png"), isUrlSupportedByModel: true }]))
      .rejects.toThrow("must provide file data instead");
  });

  it.each([
    [
      "upload",
      () => mocks.inlineUploads.mockRejectedValue(new Error("ENOENT")),
    ],
    [
      "conversion",
      () =>
        mocks.convertToModelMessages.mockRejectedValue(
          new Error("invalid message"),
        ),
    ],
  ])("does not mutate chat when %s preparation fails", async (_name, fail) => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    fail();

    const response = await POST(request());

    expect(response.status).toBe(500);
    expect(mocks.commitChatTurn).not.toHaveBeenCalled();
    expect(mocks.cancelRegister).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it("does not mutate chat when MCP preparation fails", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.listChatMcpServers.mockResolvedValue([{ id: "reference" }]);
    mocks.acquireMcpBinding.mockRejectedValue(
      new Error("MCP configuration failed"),
    );

    const response = await POST(request());

    expect(response.status).toBe(500);
    expect(mocks.commitChatTurn).not.toHaveBeenCalled();
    expect(mocks.cancelRegister).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it("gives a turn the MCP servers chosen for its chat", async () => {
    const selection = () => mocks.listChatMcpServers.mock.calls.at(-1)?.[2];
    const stored = () => mocks.commitChatTurn.mock.calls.at(-1)?.[0].mcpServerIds;

    // Nobody chose: the servers on in the user's settings.
    await POST(request());
    expect(selection()).toBeNull();
    expect(stored()).toBeUndefined();

    // The chat has a choice and this client says nothing: the chat's.
    mocks.getChat.mockResolvedValue({
      ...existingChat(),
      mcpServerIds: ["home"],
    });
    await POST(request());
    expect(selection()).toEqual(["home"]);
    expect(stored()).toBeUndefined();

    // The client chose again: its choice, which the turn saves.
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      mcpServerIds: [],
    });
    await POST(request());
    expect(selection()).toEqual([]);
    expect(stored()).toEqual([]);
  });

  it("rejects disabled configurations before provider preparation", async () => {
    mocks.getModelConfig.mockResolvedValue({ ...modelConfig, enabled: false });

    const response = await POST(request());

    expect(response.status).toBe(404);
    expect(mocks.createConfiguredLanguageModel).not.toHaveBeenCalled();
    expect(mocks.commitChatTurn).not.toHaveBeenCalled();
  });

  it("runs a per-user model on the signed-in user's own credential", async () => {
    const own = {
      ...modelConfig,
      apiKey: "user-key",
      baseUrl: "https://user.test/v1",
    };
    mocks.modelConfigForUser.mockReturnValue(own);

    await POST(request());

    expect(mocks.modelConfigForUser).toHaveBeenCalledWith(
      expect.objectContaining({ id: modelConfig.id }),
      "user",
    );
    expect(mocks.createConfiguredLanguageModel).toHaveBeenCalledWith(
      expect.objectContaining({
        apiKey: "user-key",
        baseUrl: "https://user.test/v1",
      }),
    );
    // Title generation falls back to the same connection.
    expect(mocks.ensureChatTitle).toHaveBeenCalledWith(
      expect.objectContaining({ fallbackModelConfig: own }),
    );
  });

  it.each([false, true])(
    "never re-enables OpenUI merely because history contains a card (supported=%s)",
    async (supported) => {
      const history = [
        {
          id: "card",
          role: "assistant",
          parts: [
            {
              type: "tool-present_openui",
              toolCallId: "t",
              state: "output-available",
              input: { ui: 'root = Card([TextContent("Saved answer")])' },
              output: { displayed: true },
            },
          ],
        },
      ];
      mocks.getChat.mockResolvedValue(existingChat());
      mocks.getMessages.mockResolvedValue(history);
      mocks.parseChatRequest.mockResolvedValue({
        ...parsedRequest,
        openuiSupported: supported,
        openuiEnabled: false,
      });
      expect((await POST(request())).status).toBe(200);
      // The tool is offered wherever a client renders it; the language
      // arrives only with the skill, which nothing here loaded.
      if (supported) {
        expect(mocks.agentSettings[0].tools).toHaveProperty("present_openui");
      } else {
        expect(mocks.agentSettings[0].tools ?? {}).not.toHaveProperty(
          "present_openui",
        );
      }
      expect(mocks.agentSettings[0].instructions).not.toEqual(
        expect.objectContaining({
          content: expect.stringContaining("Interactive UI (OpenUI)"),
        }),
      );
      expect(
        mocks.convertToModelMessages.mock.calls[0][1].tools,
      ).toHaveProperty("present_openui");
    },
  );

  it("rejects a forced card that cannot fit before committing a turn", async () => {
    mocks.resolveModelContextWindow.mockReturnValue(4096);
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      openuiSupported: true,
      forceOpenUI: true,
    });
    expect((await POST(request())).status).toBe(400);
    expect(mocks.commitChatTurn).not.toHaveBeenCalled();
    expect(mocks.agentStream).not.toHaveBeenCalled();
  });

  it("removes OpenUI after two unsuccessful presentations so the next step can answer in text", async () => {
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      openuiSupported: true,
      openuiEnabled: true,
    });
    expect((await POST(request())).status).toBe(200);
    const prepare = mocks.agentSettings[0].prepareStep as (
      input: object,
    ) => Promise<{ activeTools?: string[]; instructions?: string }>;
    const prepared = await prepare({
      messages: convertedMessages,
      steps: [
        { toolCalls: [{ toolName: "present_openui" }] },
        { toolCalls: [{ toolName: "present_openui" }] },
      ],
      stepNumber: 2,
    });
    expect(prepared.activeTools).not.toContain("present_openui");
    expect(prepared.instructions).toContain("readable Markdown");
  });

  it("persists a validated card action and rejects a source outside owned history", async () => {
    const action = {
      messageId: "card",
      toolCallId: "t",
      message: "Book",
      context: { ticket: "T-42" },
    };
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      openuiSupported: true,
      openuiAction: action,
    });
    expect((await POST(request())).status).toBe(409);
    expect(mocks.commitChatTurn).not.toHaveBeenCalled();
    mocks.getChat.mockResolvedValue(existingChat());
    mocks.getMessages.mockResolvedValue([
      {
        id: "card",
        role: "assistant",
        parts: [
          {
            type: "tool-present_openui",
            toolCallId: "t",
            state: "output-available",
            input: { ui: "root = Card([])" },
            output: { displayed: true },
          },
        ],
      },
    ]);
    expect((await POST(request())).status).toBe(200);
    expect(mocks.commitChatTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        userMessage: expect.objectContaining({
          metadata: expect.objectContaining({ openuiAction: action }),
        }),
      }),
    );
  });

  it("reconstructs saved model context from persisted history", async () => {
    const storedMessages = [
      {
        id: "stored-user",
        role: "user" as const,
        parts: [{ type: "text" as const, text: "Earlier question" }],
      },
      {
        id: "stored-assistant",
        role: "assistant" as const,
        parts: [{ type: "text" as const, text: "Earlier answer" }],
      },
    ];
    mocks.getChat.mockResolvedValue(existingChat());
    mocks.getMessages.mockResolvedValue(storedMessages);

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.inlineUploads).toHaveBeenCalledWith(
      [...storedMessages, ...messages],
      "user",
      expect.objectContaining({ tokenBudget: 30_720, readerAvailable: true }),
    );
    expect(mocks.uiStreamOptions?.originalMessages).toEqual([
      ...storedMessages,
      ...messages,
    ]);
  });

  it("regenerates from an explicit saved assistant target", async () => {
    const storedUser = {
      id: "user-message",
      role: "user" as const,
      parts: [{ type: "text" as const, text: "Hello" }],
    };
    const storedAssistant = {
      id: "assistant-message",
      role: "assistant" as const,
      parts: [{ type: "text" as const, text: "Previous answer" }],
    };
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      action: {
        type: "regenerate",
        targetAssistantMessageId: "assistant-message",
      },
    });
    mocks.getChat.mockResolvedValue(existingChat());
    mocks.getMessages.mockResolvedValue([storedUser, storedAssistant]);

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.inlineUploads).toHaveBeenCalledWith(
      [storedUser],
      "user",
      expect.objectContaining({ tokenBudget: 30_720 }),
    );
    expect(mocks.commitChatTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        truncateFromMessageId: "assistant-message",
        userMessage: undefined,
      }),
    );
  });

  it("retries a committed user turn without inserting it twice", async () => {
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      action: { type: "retry", userMessageId: "user-message" },
    });
    mocks.getChat.mockResolvedValue(existingChat());
    mocks.getMessages.mockResolvedValue(messages);

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.commitChatTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        truncateFromMessageId: undefined,
        userMessage: undefined,
      }),
    );
  });

  it("persists a retry when the first turn was never committed", async () => {
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      action: { type: "retry", userMessageId: "user-message" },
    });

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.commitChatTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        truncateFromMessageId: undefined,
        userMessage: { id: "user-message", parts: messages[0].parts },
      }),
    );
  });

  it("rejects a stale saved-history edit before model preparation", async () => {
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      action: { type: "edit", targetUserMessageId: "missing-user-message" },
    });
    mocks.getChat.mockResolvedValue(existingChat());
    mocks.getMessages.mockResolvedValue([]);

    const response = await POST(request());

    expect(response.status).toBe(409);
    expect(mocks.createConfiguredLanguageModel).not.toHaveBeenCalled();
    expect(mocks.commitChatTurn).not.toHaveBeenCalled();
  });

  it("prepares an edit before atomically truncating and replacing it", async () => {
    const events: string[] = [];
    const editedMessage = {
      ...messages[0],
      id: "edited-user-message",
    };
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      messages: [editedMessage],
      action: { type: "edit", targetUserMessageId: "edited-user-message" },
    });
    mocks.getChat.mockResolvedValue(existingChat());
    mocks.getMessages.mockResolvedValue([
      {
        id: "edited-user-message",
        role: "user",
        parts: [{ type: "text", text: "Old" }],
      },
      {
        id: "old-assistant-message",
        role: "assistant",
        parts: [{ type: "text", text: "Old answer" }],
      },
    ]);
    mocks.createConfiguredLanguageModel.mockImplementation(() => {
      events.push("model");
      return {
        model: "language-model",
        providerOptions: undefined,
        promptCacheStrategy: undefined,
      };
    });
    mocks.inlineUploads.mockImplementation(async () => {
      events.push("uploads");
      return [editedMessage];
    });
    mocks.convertToModelMessages.mockImplementation(async () => {
      events.push("convert");
      return convertedMessages;
    });
    mocks.cancelRegister.mockImplementation(() => events.push("register"));
    mocks.commitChatTurn.mockImplementation(() => {
      events.push("commit");
      return "committed";
    });
    mocks.agentStream.mockImplementation(async () => {
      events.push("stream");
      return { stream: new ReadableStream() };
    });

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(events).toEqual([
      "model",
      "uploads",
      "convert",
      "register",
      "commit",
      "stream",
    ]);
    expect(mocks.commitChatTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        truncateFromMessageId: "edited-user-message",
        userMessage: {
          id: "edited-user-message",
          parts: editedMessage.parts,
        },
      }),
    );
  });

  it("unregisters the controller when the atomic claim throws", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.commitChatTurn.mockImplementation(() => {
      throw new Error("database unavailable");
    });

    const response = await POST(request());
    const streamId = mocks.cancelRegister.mock.calls[0][0];

    expect(response.status).toBe(500);
    expect(mocks.cancelUnregister).toHaveBeenCalledWith(streamId);
    expect(mocks.agentStream).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it("cleans the controller and active claim when stream setup throws", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.agentStream.mockRejectedValue(new Error("stream setup failed"));

    const response = await POST(request());
    const claim = mocks.commitChatTurn.mock.calls[0][0];

    expect(response.status).toBe(500);
    expect(mocks.cancelUnregister).toHaveBeenCalledWith(claim.streamId);
    expect(mocks.failChatStream).toHaveBeenCalledWith({
      chatId: "chat",
      streamId: claim.streamId,
      error: "stream setup failed",
    });
    consoleSpy.mockRestore();
  });

  it.each([true, false])(
    "notifies only when completion owns the saved stream (committed=%s)",
    async (committed) => {
      mocks.completeChatStream.mockReturnValue(committed);
      await POST(request());
      const onEnd = mocks.uiStreamOptions?.onEnd as (
        event: unknown,
      ) => Promise<void>;
      await onEnd({
        isAborted: false,
        responseMessage: {
          id: "answer",
          role: "assistant",
          parts: [{ type: "text", text: "Done" }],
        },
      });
      expect(mocks.notifyChatComplete).toHaveBeenCalledTimes(committed ? 1 : 0);
      if (committed)
        expect(
          mocks.completeChatStream.mock.invocationCallOrder[0],
        ).toBeLessThan(mocks.notifyChatComplete.mock.invocationCallOrder[0]);
    },
  );

  it.each(["pending", "rejected"])(
    "finishes saving and cleaning up the stream when push submission is %s",
    async (status) => {
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      let finishPush!: () => void;
      const push = new Promise<void>((resolve) => {
        finishPush = resolve;
      });
      mocks.notifyChatComplete.mockImplementationOnce(() =>
        status === "pending"
          ? push
          : Promise.reject(new Error("push unavailable")),
      );
      try {
        await POST(request());
        const claim = mocks.commitChatTurn.mock.calls[0][0];
        const onEnd = mocks.uiStreamOptions?.onEnd as (
          event: unknown,
        ) => Promise<void>;
        await onEnd({
          isAborted: false,
          responseMessage: {
            id: "answer",
            role: "assistant",
            parts: [{ type: "text", text: "Done" }],
          },
        });
        expect(mocks.completeChatStream).toHaveBeenCalledTimes(1);
        expect(mocks.notifyChatComplete).toHaveBeenCalledTimes(1);
        expect(mocks.cancelUnregister).toHaveBeenCalledWith(claim.streamId);
        expect(mocks.failChatStream).not.toHaveBeenCalled();
        if (status === "rejected")
          expect(consoleSpy).toHaveBeenCalledWith(
            "[push] Could not send chat notification.",
          );
      } finally {
        finishPush();
        consoleSpy.mockRestore();
      }
    },
  );

  it("continues canonical history and applies prefill options only to the initial step", async () => {
    const answer = { id: "answer", role: "assistant", parts: [{ type: "text", text: "partial" }] };
    const history = [...messages, answer];
    mocks.parseChatRequest.mockResolvedValue({ ...parsedRequest, messages: [answer],
      action: { type: "continue", targetAssistantMessageId: answer.id } });
    mocks.getChat.mockResolvedValue(existingChat());
    mocks.getMessages.mockResolvedValue(history);
    mocks.createConfiguredLanguageModel.mockReturnValue({ model: "language-model",
      providerOptions: { vllm: { max_tokens: 24 } },
      assistantContinuationOptions: { vllm: { max_tokens: 24, continue_final_message: true, add_generation_prompt: false } },
    });
    expect((await POST(request())).status).toBe(200);
    expect(mocks.commitChatTurn).toHaveBeenCalledWith(expect.objectContaining({
      continueMessage: answer, userMessage: undefined, truncateFromMessageId: undefined,
    }));
    expect(mocks.uiStreamOptions?.originalMessages).toEqual(history);
    const prepare = mocks.agentSettings[0].prepareStep as (input: object) => Promise<Record<string, unknown>>;
    const base = { messages: convertedMessages, steps: [] };
    expect(await prepare({ ...base, stepNumber: 0 })).toMatchObject({ providerOptions: {
      vllm: { max_tokens: 24, continue_final_message: true, add_generation_prompt: false },
    } });
    expect(await prepare({ ...base, stepNumber: 1 })).toMatchObject({ providerOptions: { vllm: { max_tokens: 24 } } });
  });

  describe("a chat on a router", () => {
    const router = {
      ...modelConfig,
      id: "router",
      label: "Auto",
      baseUrl: "",
      model: "router",
      router: {
        patterns: [],
        conditions: [{ condition: "needs care", modelConfigId: "picked" }],
        defaultModelConfigId: "picked",
        scoring: { modelConfigId: "scorer", threshold: 0.5 },
      },
    };
    const picked = {
      ...modelConfig,
      id: "picked",
      label: "Picked model",
      model: "picked-model",
      systemPrompt: "Picked model's own instructions.",
    };
    const routing = {
      modelConfigId: "picked",
      modelLabel: "Picked model",
      rule: "condition" as const,
    };
    const scoringUsage = {
      occurredAt: new Date(0),
      providerId: "custom" as const,
      model: "scorer-model",
      inputTokens: 90,
      outputTokens: 8,
      totalTokens: 98,
      finishReason: "stop",
    };
    type Metadata = (event: { part: Record<string, unknown> }) => unknown;

    beforeEach(() => {
      mocks.parseChatRequest.mockResolvedValue({
        ...parsedRequest,
        modelConfigId: "router",
        reasoningLevel: "high",
      });
      mocks.getModelConfig.mockResolvedValue(router);
      mocks.routeTurn.mockResolvedValue({
        modelConfig: picked,
        routing,
        usage: scoringUsage,
      });
    });

    it("answers on the model the router picks, with that model's own settings", async () => {
      expect((await POST(request())).status).toBe(200);

      expect(mocks.routeTurn).toHaveBeenCalledWith(
        expect.objectContaining({
          router,
          userId: "user",
          chatId: "chat",
          messages,
          needsTools: false,
          keep: null,
          defaultOnly: false,
        }),
      );
      // A thinking level was chosen for the router, not for this model.
      expect(mocks.createConfiguredLanguageModel).toHaveBeenCalledWith(
        expect.objectContaining({
          model: "picked-model",
          reasoningLevel: "default",
        }),
      );
      expect(JSON.stringify(mocks.agentSettings[0])).toContain(
        "Picked model's own instructions.",
      );
      // The chat stays on the router, so its next turn is routed again.
      expect(mocks.commitChatTurn).toHaveBeenCalledWith(
        expect.objectContaining({ modelConfigId: "router" }),
      );
      expect(mocks.ensureChatTitle).toHaveBeenCalledWith(
        expect.objectContaining({ fallbackModelConfig: picked }),
      );
    });

    it("names the picked model on the reply from its first event", async () => {
      await POST(request());
      const messageMetadata = mocks.uiStreamOptions?.messageMetadata as Metadata;

      expect(messageMetadata({ part: { type: "start" } })).toEqual({ routing });
      expect(
        messageMetadata({
          part: {
            type: "finish",
            finishReason: "stop",
            totalUsage: {
              inputTokens: 100,
              inputTokenDetails: {},
              outputTokens: 10,
              totalTokens: 110,
            },
          },
        }),
      ).toEqual({
        routing,
        stats: expect.objectContaining({ model: "picked-model" }),
      });
    });

    it("records what scoring spent once the turn is saved", async () => {
      await POST(request());

      expect(mocks.tryRecordGenerationUsage).toHaveBeenCalledTimes(1);
      expect(mocks.tryRecordGenerationUsage).toHaveBeenCalledWith({
        id: expect.any(String),
        userId: "user",
        chatId: "chat",
        context: "routing",
        ...scoringUsage,
      });
    });

    it("records nothing for a pattern match or a repeated request", async () => {
      mocks.routeTurn.mockResolvedValue({
        modelConfig: picked,
        routing: { ...routing, rule: "pattern" },
        usage: null,
      });
      await POST(request());
      expect(mocks.tryRecordGenerationUsage).not.toHaveBeenCalled();

      mocks.routeTurn.mockResolvedValue({
        modelConfig: picked,
        routing,
        usage: scoringUsage,
      });
      mocks.commitChatTurn.mockReturnValue("duplicate");
      mocks.getChatGenerationByRequestId.mockResolvedValue({
        streamId: "earlier-stream",
        status: "streaming",
      });
      await POST(request());
      expect(mocks.tryRecordGenerationUsage).not.toHaveBeenCalled();
    });

    it("asks for a model with tools when the turn needs them", async () => {
      mocks.parseChatRequest.mockResolvedValue({
        ...parsedRequest,
        modelConfigId: "router",
        forceSearch: true,
      });

      await POST(request());

      expect(mocks.routeTurn).toHaveBeenCalledWith(
        expect.objectContaining({ needsTools: true }),
      );
    });

    it("keeps a continued reply on the model that began it", async () => {
      const answer = {
        id: "answer",
        role: "assistant",
        parts: [{ type: "text", text: "partial" }],
        metadata: { routing },
      };
      mocks.parseChatRequest.mockResolvedValue({
        ...parsedRequest,
        modelConfigId: "router",
        messages: [answer],
        action: { type: "continue", targetAssistantMessageId: answer.id },
      });
      mocks.getChat.mockResolvedValue(existingChat());
      mocks.getMessages.mockResolvedValue([...messages, answer]);

      expect((await POST(request())).status).toBe(200);

      expect(mocks.routeTurn).toHaveBeenCalledWith(
        expect.objectContaining({ keep: routing, defaultOnly: false }),
      );
    });

    it("stops naming a routed model on a reply another model continues", async () => {
      const answer = {
        id: "answer",
        role: "assistant",
        parts: [{ type: "text", text: "partial" }],
        metadata: { routing },
      };
      mocks.parseChatRequest.mockResolvedValue({
        ...parsedRequest,
        messages: [answer],
        action: { type: "continue", targetAssistantMessageId: answer.id },
      });
      mocks.getModelConfig.mockResolvedValue({ ...modelConfig });
      mocks.getChat.mockResolvedValue(existingChat());
      mocks.getMessages.mockResolvedValue([...messages, answer]);

      expect((await POST(request())).status).toBe(200);
      const messageMetadata = mocks.uiStreamOptions?.messageMetadata as Metadata;

      expect(mocks.routeTurn).not.toHaveBeenCalled();
      expect(messageMetadata({ part: { type: "start" } })).toEqual({
        routing: null,
      });
    });

    it("compacts on the default model without routing the conversation", async () => {
      mocks.parseChatRequest.mockResolvedValue({
        ...parsedRequest,
        modelConfigId: "router",
        action: { type: "compact" },
        temporary: true,
      });

      await POST(request());

      expect(mocks.routeTurn).toHaveBeenCalledWith(
        expect.objectContaining({ defaultOnly: true, keep: null }),
      );
    });

    it("schedules a task on the router, not on the model picked for this turn", async () => {
      mocks.parseChatRequest.mockResolvedValue({
        ...parsedRequest,
        modelConfigId: "router",
        webSearchEnabled: false,
        scheduledTasksSupported: true,
      });

      await POST(request());

      expect(mocks.createScheduledTaskTools).toHaveBeenLastCalledWith({
        userId: "user",
        timeZone: "America/Los_Angeles",
        modelConfigId: "router",
      });
    });

    it("says so when the router has no model left to answer", async () => {
      mocks.routeTurn.mockResolvedValue(null);

      const response = await POST(request());

      expect(response.status).toBe(400);
      await expect(response.text()).resolves.toContain(
        "This router has no model to answer with",
      );
      expect(mocks.commitChatTurn).not.toHaveBeenCalled();
      expect(mocks.agentStream).not.toHaveBeenCalled();
    });

    it("does not route a chat on an ordinary model", async () => {
      mocks.parseChatRequest.mockResolvedValue({ ...parsedRequest });
      mocks.getModelConfig.mockResolvedValue({ ...modelConfig });

      await POST(request());
      const messageMetadata = mocks.uiStreamOptions?.messageMetadata as Metadata;

      expect(mocks.routeTurn).not.toHaveBeenCalled();
      expect(messageMetadata({ part: { type: "start" } })).toBeUndefined();
      expect(mocks.tryRecordGenerationUsage).not.toHaveBeenCalled();
    });
  });

  it("refuses to continue an interrupted tool input before claiming a stream", async () => {
    const answer = { id: "answer", role: "assistant", parts: [
      { type: "dynamic-tool", toolName: "lookup", toolCallId: "call", state: "input-streaming" },
    ] };
    mocks.parseChatRequest.mockResolvedValue({ ...parsedRequest, messages: [answer],
      action: { type: "continue", targetAssistantMessageId: answer.id } });
    mocks.getChat.mockResolvedValue(existingChat());
    mocks.getMessages.mockResolvedValue([...messages, answer]);
    expect((await POST(request())).status).toBe(400);
    expect(mocks.commitChatTurn).not.toHaveBeenCalled();
    expect(mocks.agentStream).not.toHaveBeenCalled();
  });

  it("persists a partial assistant when the user aborts", async () => {
    await POST(request());
    const claim = mocks.commitChatTurn.mock.calls[0][0];
    const onEnd = mocks.uiStreamOptions?.onEnd as (
      event: unknown,
    ) => Promise<void>;

    await onEnd({
      isAborted: true,
      responseMessage: {
        id: "assistant-message",
        role: "assistant",
        parts: [{ type: "text", text: "Partial" }],
      },
    });

    expect(mocks.completeChatStream).toHaveBeenCalledWith({
      chatId: "chat",
      streamId: claim.streamId,
      assistantMessage: {
        id: "assistant-message",
        parts: [{ type: "text", text: "Partial" }],
      },
      status: "aborted",
    });
    expect(mocks.notifyChatComplete).not.toHaveBeenCalled();
    expect(mocks.cancelUnregister).toHaveBeenCalledWith(claim.streamId);
  });

  it("does not persist a partial assistant when the provider stream errors", async () => {
    const providerError = new Error("provider failed");
    let observedRead: Promise<ReadableStreamReadResult<unknown>> | undefined;
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.agentStream.mockResolvedValue({
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue({ type: "error", error: providerError });
          controller.close();
        },
      }),
    });
    mocks.toUIMessageStream.mockImplementation(
      (options: Record<string, unknown>) => {
        mocks.uiStreamOptions = options;
        const stream = options.stream as ReadableStream<unknown>;
        observedRead = stream.getReader().read();
        return new ReadableStream();
      },
    );

    await POST(request());
    await observedRead;
    const claim = mocks.commitChatTurn.mock.calls[0][0];
    const onEnd = mocks.uiStreamOptions?.onEnd as (
      event: unknown,
    ) => Promise<void>;

    await onEnd({
      isAborted: false,
      responseMessage: {
        id: "assistant-message",
        role: "assistant",
        parts: [{ type: "text", text: "Broken partial" }],
      },
    });

    expect(mocks.completeChatStream).toHaveBeenCalledWith({
      chatId: "chat",
      streamId: claim.streamId,
      assistantMessage: undefined,
      status: "error",
      error: "provider failed",
    });
    expect(mocks.notifyChatComplete).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it("keeps finished document versions when the provider stream later errors", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    let observedRead: Promise<ReadableStreamReadResult<unknown>> | undefined;
    mocks.agentStream.mockResolvedValue({
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue({ type: "error", error: new Error("provider failed") });
          controller.close();
        },
      }),
    });
    mocks.toUIMessageStream.mockImplementation((options: Record<string, unknown>) => {
      mocks.uiStreamOptions = options;
      observedRead = (options.stream as ReadableStream<unknown>).getReader().read();
      return new ReadableStream();
    });

    await POST(request());
    await observedRead;
    const document = {
      type: "tool-create_document",
      toolCallId: "doc",
      state: "output-available",
      input: { title: "Plan", type: "markdown", content: "Body" },
      output: { id: "plan", title: "Plan", type: "markdown", version: 1, content: "Body" },
    };
    await (mocks.uiStreamOptions?.onEnd as (event: unknown) => Promise<void>)({
      isAborted: false,
      responseMessage: {
        id: "assistant-message",
        role: "assistant",
        parts: [
          document,
          { type: "tool-update_document", toolCallId: "pending", state: "input-available", input: { id: "plan" } },
          { type: "text", text: "Broken partial" },
        ],
      },
    });

    expect(mocks.completeChatStream).toHaveBeenCalledWith(
      expect.objectContaining({
        assistantMessage: { id: "assistant-message", parts: [document] },
        status: "error",
      }),
    );
    consoleSpy.mockRestore();
  });

  describe("model-created documents", () => {
    it("offers document tools to clients that render them", async () => {
      mocks.parseChatRequest.mockResolvedValue({ ...parsedRequest, documentsSupported: true });

      expect((await POST(request())).status).toBe(200);

      expect(mocks.agentSettings[0].toolOrder).toEqual([
        "web_search",
        "fetch_url",
        "create_document",
        "update_document",
        "read_document",
      ]);
      expect(Object.keys(mocks.agentSettings[0].tools as object)).toEqual(
        expect.arrayContaining(["create_document", "update_document"]),
      );
      expect(
        (mocks.agentSettings[0].instructions as { content: string }).content,
      ).toContain("Use create_document for substantial standalone content");
    });

    it.each([
      ["clients without a renderer", {}, {}],
      ["voice answers", { documentsSupported: true, responseStyle: "voice" }, {}],
      ["models without tool calling", { documentsSupported: true }, { toolCallingEnabled: false }],
    ])("keeps document tools away from %s", async (_name, requestOverrides, modelOverrides) => {
      mocks.parseChatRequest.mockResolvedValue({ ...parsedRequest, ...requestOverrides });
      mocks.getModelConfig.mockResolvedValue({ ...modelConfig, ...modelOverrides });

      expect((await POST(request())).status).toBe(200);

      expect(Object.keys((mocks.agentSettings[0].tools ?? {}) as object)).not.toContain(
        "create_document",
      );
      expect(JSON.stringify(mocks.agentSettings[0].instructions ?? "")).not.toContain(
        "create_document",
      );
      // Saved documents still replay through the tool definitions.
      expect(Object.keys(mocks.convertToModelMessages.mock.calls[0][1].tools)).toEqual(
        expect.arrayContaining(["create_document", "update_document"]),
      );
    });
  });

  describe("code execution", () => {
    const sandbox = {
      state: "available",
      info: {
        tier: "slim",
        version: "0.1.0",
        packages: { pandas: "2.2.3" },
        tools: [],
        skills: [{ name: "charts", description: "Make charts.", path: "/opt/skills/charts/SKILL.md" }],
        limits: {
          timeout_seconds: 60,
          max_timeout_seconds: 300,
          max_input_bytes: 1_000_000,
          max_output_files: 20,
          max_output_bytes: 1_000_000,
        },
      },
    };

    it("offers run_python to clients that render runs when the sandbox is healthy", async () => {
      mocks.parseChatRequest.mockResolvedValue({ ...parsedRequest, codeExecutionSupported: true });
      mocks.getSandboxStatus.mockResolvedValue(sandbox);

      expect((await POST(request())).status).toBe(200);

      const settings = mocks.agentSettings[0];
      expect(settings.toolOrder).toEqual(["web_search", "fetch_url", "run_python", "view_skill"]);
      expect(Object.keys(toolsOf(settings))).not.toContain("call_tool");
      expect(await toolsOf(settings).view_skill.execute({ id: "charts" }, {})).toContain("# Charts");
      expect(
        (mocks.agentSettings[0].instructions as { content: string }).content,
      ).toContain("charts (/opt/skills/charts/SKILL.md): Make charts.");
      expect(mocks.inlineUploads.mock.calls[0][2]).toMatchObject({ codeExecution: true });
    });

    it.each([
      ["clients without a renderer", {}, {}, false],
      ["voice answers", { codeExecutionSupported: true, responseStyle: "voice" }, {}, false],
      ["models without tool calling", { codeExecutionSupported: true }, { toolCallingEnabled: false }, false],
      ["an unavailable sandbox", { codeExecutionSupported: true }, {}, true],
    ])("keeps run_python away from %s", async (_name, requestOverrides, modelOverrides, probed) => {
      mocks.parseChatRequest.mockResolvedValue({ ...parsedRequest, ...requestOverrides });
      mocks.getModelConfig.mockResolvedValue({ ...modelConfig, ...modelOverrides });
      mocks.getSandboxStatus.mockResolvedValue({ state: "unreachable", error: "down" });

      expect((await POST(request())).status).toBe(200);

      expect(mocks.getSandboxStatus).toHaveBeenCalledTimes(probed ? 1 : 0);
      expect(Object.keys((mocks.agentSettings[0].tools ?? {}) as object)).not.toContain("run_python");
      expect(JSON.stringify(mocks.agentSettings[0].instructions ?? "")).not.toContain("run_python");
      expect(mocks.inlineUploads.mock.calls[0][2]).toMatchObject({ codeExecution: false });
      // Earlier runs still replay through the tool definition.
      expect(Object.keys(mocks.convertToModelMessages.mock.calls[0][1].tools)).toContain("run_python");
    });

    it("keeps runs that returned files when the provider stream later errors", async () => {
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      let observedRead: Promise<ReadableStreamReadResult<unknown>> | undefined;
      mocks.agentStream.mockResolvedValue({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: "error", error: new Error("provider failed") });
            controller.close();
          },
        }),
      });
      mocks.toUIMessageStream.mockImplementation((options: Record<string, unknown>) => {
        mocks.uiStreamOptions = options;
        observedRead = (options.stream as ReadableStream<unknown>).getReader().read();
        return new ReadableStream();
      });

      await POST(request());
      await observedRead;
      const output = { exitCode: 0, timedOut: false, durationMs: 5, stdout: "", stderr: "" };
      const withFiles = {
        type: "tool-run_python",
        toolCallId: "chart",
        state: "output-available",
        input: { code: "plt.show()" },
        output: {
          ...output,
          files: [{ id: "f1", url: "/api/uploads/f1", name: "chart.png", mediaType: "image/png", size: 10 }],
        },
      };
      await (mocks.uiStreamOptions?.onEnd as (event: unknown) => Promise<void>)({
        isAborted: false,
        responseMessage: {
          id: "assistant-message",
          role: "assistant",
          parts: [
            { type: "tool-run_python", toolCallId: "print", state: "output-available", input: { code: "print(1)" }, output: { ...output, files: [] } },
            withFiles,
            { type: "text", text: "Broken partial" },
          ],
        },
      });

      expect(mocks.completeChatStream).toHaveBeenCalledWith(
        expect.objectContaining({
          assistantMessage: { id: "assistant-message", parts: [withFiles] },
          status: "error",
        }),
      );
      consoleSpy.mockRestore();
    });
  });

  it("does not discard an assistant for an ordinary UI tool error", async () => {
    await POST(request());
    const claim = mocks.commitChatTurn.mock.calls[0][0];
    const onError = mocks.uiStreamOptions?.onError as (error: unknown) => string;
    const onEnd = mocks.uiStreamOptions?.onEnd as (
      event: unknown,
    ) => Promise<void>;

    expect(onError(new Error("tool execution failed"))).toBe(
      "tool execution failed",
    );
    await onEnd({
      isAborted: false,
      responseMessage: {
        id: "assistant-message",
        role: "assistant",
        parts: [{ type: "text", text: "Recovered answer" }],
      },
    });

    expect(mocks.completeChatStream).toHaveBeenCalledWith({
      chatId: "chat",
      streamId: claim.streamId,
      assistantMessage: {
        id: "assistant-message",
        parts: [{ type: "text", text: "Recovered answer" }],
      },
      status: "complete",
    });
  });

  it("reads a temporary reply to its end so abort cleanup runs", async () => {
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      temporary: true,
    });

    await POST(request());

    expect(mocks.responseOptions?.consumeSseStream).toBe(mocks.consumeStream);
    expect(mocks.consumeStream).toHaveBeenCalledWith({
      stream: mocks.responseStream,
    });
    expect(mocks.publishReply).not.toHaveBeenCalled();
  });

  it("answers a temporary send with the reply even when a receipt is asked for", async () => {
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      temporary: true,
    });

    const response = await POST(receiptRequest());

    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe("stream");
    expect(mocks.publishReply).not.toHaveBeenCalled();
  });

  it("publishes a saved chat's reply whoever reads it", async () => {
    await POST(request());
    const claim = mocks.commitChatTurn.mock.calls[0][0];

    expect(mocks.publishReply).toHaveBeenCalledExactlyOnceWith(
      claim.streamId,
      expect.any(ReadableStream),
    );
    expect(mocks.createUIMessageStreamResponse).not.toHaveBeenCalled();
    expect(mocks.consumeStream).not.toHaveBeenCalled();
  });

  it("answers a send with the reply for a client from before receipts", async () => {
    const response = await POST(request());
    const claim = mocks.commitChatTurn.mock.calls[0][0];

    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe("stream");
    expect(mocks.replyStreamResponse).toHaveBeenCalledExactlyOnceWith(
      claim.streamId,
    );
    // The reply is registered before anything reads it.
    expect(mocks.publishReply.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.replyStreamResponse.mock.invocationCallOrder[0],
    );
  });

  it("answers a send with a receipt naming the reply", async () => {
    const response = await POST(receiptRequest());
    const claim = mocks.commitChatTurn.mock.calls[0][0];

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("application/json");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      streamId: claim.streamId,
    });
    expect(mocks.publishReply).toHaveBeenCalledExactlyOnceWith(
      claim.streamId,
      expect.any(ReadableStream),
    );
    expect(mocks.replyStreamResponse).not.toHaveBeenCalled();
  });

  it("blocks a second request while the claimed stream is active", async () => {
    mocks.getChat.mockResolvedValue(existingChat("existing-stream"));
    mocks.cancelHas.mockReturnValue(true);

    const response = await POST(request());

    expect(response.status).toBe(409);
    expect(mocks.createConfiguredLanguageModel).not.toHaveBeenCalled();
    expect(mocks.commitChatTurn).not.toHaveBeenCalled();
  });

  it("blocks a second request when another server owns the durable run", async () => {
    mocks.getChat.mockResolvedValue(existingChat("existing-stream"));
    mocks.getChatGeneration.mockResolvedValue({
      id: "existing-stream",
      chatId: "chat",
      userId: "user",
      clientRequestId: "other-client-request",
      requestFingerprint: "other-request-fingerprint",
      status: "running",
      error: null,
      responseMessageId: null,
      startedAt: new Date(),
      completedAt: null,
    });

    const response = await POST(request());

    expect(response.status).toBe(409);
    expect(mocks.cancelHas).toHaveBeenCalledWith("existing-stream");
    expect(mocks.createConfiguredLanguageModel).not.toHaveBeenCalled();
    expect(mocks.commitChatTurn).not.toHaveBeenCalled();
  });

  it("reattaches an exact duplicate start without invoking the model", async () => {
    mocks.getChatGenerationByRequestId.mockResolvedValue({
      id: "existing-stream",
      chatId: "chat",
      userId: "user",
      clientRequestId: "client-request",
      requestFingerprint: "request-fingerprint",
      status: "running",
      error: null,
      responseMessageId: null,
      startedAt: new Date(),
      completedAt: null,
    });
    mocks.replyStreamResponse.mockReturnValue(
      new Response("resumed", { status: 200 }),
    );

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(response.headers.get("X-OvertChat-Generation")).toBe("resumed");
    expect(mocks.replyStreamResponse).toHaveBeenCalledWith("existing-stream");
    expect(mocks.getModelConfig).not.toHaveBeenCalled();
    expect(mocks.agentStream).not.toHaveBeenCalled();
    expect(mocks.commitChatTurn).not.toHaveBeenCalled();
  });

  it("never restarts a completed duplicate submission", async () => {
    mocks.getChatGenerationByRequestId.mockResolvedValue({
      id: "completed-stream",
      chatId: "chat",
      userId: "user",
      clientRequestId: "client-request",
      requestFingerprint: "request-fingerprint",
      status: "complete",
      error: null,
      responseMessageId: "assistant-message",
      startedAt: new Date(),
      completedAt: new Date(),
    });

    const response = await POST(request());

    expect(response.status).toBe(409);
    await expect(response.text()).resolves.toBe(
      "Generation request was already completed",
    );
    expect(mocks.replyStreamResponse).not.toHaveBeenCalled();
    expect(mocks.getModelConfig).not.toHaveBeenCalled();
    expect(mocks.agentStream).not.toHaveBeenCalled();
  });

  it("refuses a duplicate start whose reply cannot be read here", async () => {
    mocks.getChatGenerationByRequestId.mockResolvedValue({
      id: "existing-stream",
      chatId: "chat",
      userId: "user",
      clientRequestId: "client-request",
      requestFingerprint: "request-fingerprint",
      status: "running",
      error: null,
      responseMessageId: null,
      startedAt: new Date(),
      completedAt: null,
    });
    mocks.replyStreamResponse.mockReturnValue(null);

    const response = await POST(request());

    expect(response.status).toBe(409);
    expect(mocks.agentStream).not.toHaveBeenCalled();
  });

  it.each(["running", "complete", "error", "aborted"] as const)(
    "gives a repeated send its receipt again when the reply is %s",
    async (status) => {
      mocks.getChatGenerationByRequestId.mockResolvedValue({
        id: "existing-stream",
        chatId: "chat",
        userId: "user",
        clientRequestId: "client-request",
        requestFingerprint: "request-fingerprint",
        status,
        error: null,
        responseMessageId: null,
        startedAt: new Date(),
        completedAt: status === "running" ? null : new Date(),
      });

      const response = await POST(receiptRequest());

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({
        streamId: "existing-stream",
      });
      expect(mocks.replyStreamResponse).not.toHaveBeenCalled();
      expect(mocks.getModelConfig).not.toHaveBeenCalled();
      expect(mocks.agentStream).not.toHaveBeenCalled();
      expect(mocks.commitChatTurn).not.toHaveBeenCalled();
    },
  );

  it("refuses a repeated request id that carries a different message", async () => {
    mocks.getChatGenerationByRequestId.mockResolvedValue({
      id: "existing-stream",
      chatId: "chat",
      userId: "user",
      clientRequestId: "client-request",
      requestFingerprint: "another-fingerprint",
      status: "running",
      error: null,
      responseMessageId: null,
      startedAt: new Date(),
      completedAt: null,
    });

    const response = await POST(receiptRequest());

    expect(response.status).toBe(409);
    await expect(response.text()).resolves.toBe(
      "Client request ID was already used",
    );
  });

  it("continues an existing voice chat through ordinary text generation", async () => {
    mocks.getChat.mockResolvedValue({ ...existingChat(), kind: "voice" });
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(mocks.commitChatTurn).toHaveBeenCalled();
    expect(mocks.agentStream).toHaveBeenCalled();
  });

  it("uses automatic tools normally and forces only the first requested step", async () => {
    await POST(request());
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      forceSearch: true,
    });
    await POST(request());

    const [automatic, forced] = mocks.agentSettings;
    for (const settings of [automatic, forced]) {
      expect(settings).toEqual(
        expect.objectContaining({
          tools: mocks.chatTools,
          toolOrder: mocks.toolOrder,
          instructions: {
            role: "system",
            content: `${mocks.citationPrompt}\n\n${mocks.currentDatePrompt}`,
          },
          toolChoice: "auto",
          stopWhen: "stop-at-50",
        }),
      );
      expect(settings).not.toHaveProperty("runtimeContext");
      expect(settings).not.toHaveProperty("toolApproval");
    }
    expect(automatic.prepareStep).toEqual(expect.any(Function));
    const prepareStep = forced.prepareStep as (options: {
      stepNumber: number;
      messages: unknown[];
      steps: unknown[];
    }) => Promise<unknown>;
    expect(
      await prepareStep({
        stepNumber: 0,
        messages: convertedMessages,
        steps: [],
      }),
    ).toEqual({
      messages: convertedMessages,
      activeTools: mocks.toolOrder,
      toolChoice: "required",
    });
    expect(
      await prepareStep({
        stepNumber: 1,
        messages: convertedMessages,
        steps: [],
      }),
    ).toEqual({ messages: convertedMessages });
    expect(automatic.tools).toBe(forced.tools);
    expect(automatic.instructions).toEqual(forced.instructions);
    expect(mocks.currentDateSystemPrompt).toHaveBeenCalledWith(
      parsedRequest.timeZone,
    );
    expect(mocks.toUIMessageStream.mock.calls[0][0].tools).toBe(
      mocks.chatTools,
    );
    expect(mocks.toUIMessageStream.mock.calls[1][0].tools).toBe(
      mocks.chatTools,
    );
    expect(mocks.createWebTools).toHaveBeenCalledWith({
      userId: "user",
      supportsImageInput: true,
    });
    expect(mocks.convertToModelMessages).toHaveBeenCalledWith(messages, {
      tools: expect.objectContaining(mocks.chatTools),
      ignoreIncompleteToolCalls: true,
    });
  });

  it("marks fetched images unavailable to an explicitly text-only model", async () => {
    mocks.resolveModelCapabilities.mockReturnValue({
      inputModalities: ["text"],
    });

    await POST(request());

    expect(mocks.createWebTools).toHaveBeenCalledWith({
      userId: "user",
      supportsImageInput: false,
    });
    expect(mocks.createConfiguredLanguageModel).toHaveBeenCalledWith(
      expect.objectContaining({ supportsImageInput: false }),
    );
  });

  it("forwards a discovered reasoning level to a local runtime", async () => {
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      reasoningLevel: "low",
    });
    mocks.getModelConfig.mockResolvedValue({
      ...modelConfig,
      providerId: "llamacpp",
      apiFormat: "auto",
    });
    mocks.resolveModelCapabilities.mockReturnValue({
      reasoningControls: {
        toggle: true,
        defaultLevel: "low",
        efforts: ["low"],
      },
    });

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.createConfiguredLanguageModel).toHaveBeenCalledWith(
      expect.objectContaining({
        providerId: "llamacpp",
        reasoningLevel: "low",
      }),
    );
  });

  it("forwards a custom level's request fields", async () => {
    const off = { chat_template_kwargs: { thinking: false } };
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      reasoningLevel: "off",
    });
    mocks.getModelConfig.mockResolvedValue({
      ...modelConfig,
      providerId: "vllm",
      apiFormat: "auto",
      reasoningOverride: {
        defaultLevel: "on",
        requests: { on: { chat_template_kwargs: { thinking: true } }, off },
      },
    });
    mocks.resolveModelCapabilities.mockReturnValue({
      reasoningControls: { toggle: true, defaultLevel: "on" },
    });

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.createConfiguredLanguageModel).toHaveBeenCalledWith(
      expect.objectContaining({ reasoningLevel: "off", reasoningRequest: off }),
    );
  });

  it("rejects levels a custom configuration does not define", async () => {
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      reasoningLevel: "on",
    });
    mocks.getModelConfig.mockResolvedValue({
      ...modelConfig,
      providerId: "vllm",
      apiFormat: "auto",
      reasoningOverride: {
        defaultLevel: "high",
        requests: { off: {}, high: { reasoning_effort: "high" } },
      },
    });
    mocks.resolveModelCapabilities.mockReturnValue({
      reasoningControls: { toggle: true, defaultLevel: "high", efforts: ["high"] },
    });

    const response = await POST(request());

    expect(response.status).toBe(400);
    expect(mocks.createConfiguredLanguageModel).not.toHaveBeenCalled();
  });

  it("rejects reasoning levels absent from discovered controls", async () => {
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      reasoningLevel: "low",
    });
    mocks.resolveModelCapabilities.mockReturnValue({
      reasoningControls: {
        toggle: true,
        defaultLevel: "medium",
        efforts: ["medium"],
      },
    });

    const response = await POST(request());

    expect(response.status).toBe(400);
    expect(await response.text()).toBe(
      "Reasoning level low is unavailable for this model",
    );
    expect(mocks.createConfiguredLanguageModel).not.toHaveBeenCalled();
  });

  describe("attached document reading", () => {
    const documentMessage = {
      id: "user-message",
      role: "user" as const,
      parts: [
        {
          type: "file" as const,
          url: "/api/uploads/doc",
          mediaType: "application/pdf",
          filename: "report.pdf",
        },
        { type: "text" as const, text: "Summarize the report" },
      ],
    };

    it("offers file tools when a document is only partly included", async () => {
      mocks.parseChatRequest.mockResolvedValue({
        ...parsedRequest,
        messages: [documentMessage],
      });
      mocks.inlineUploads.mockImplementation(
        async (value: unknown, _userId: string, options: { onPartial?: (id: string) => void }) => {
          options.onPartial?.("doc");
          return value;
        },
      );

      expect((await POST(request())).status).toBe(200);

      expect(mocks.inlineUploads).toHaveBeenCalledWith(
        [documentMessage],
        "user",
        expect.objectContaining({
          tokenBudget: 30_720,
          readerAvailable: true,
          fileNames: new Map([["doc", "report.pdf"]]),
        }),
      );
      expect(Object.keys(mocks.agentSettings[0].tools as object)).toEqual([
        "web_search",
        "fetch_url",
        "read_file",
        "search_files",
      ]);
      expect(mocks.agentSettings[0].toolOrder).toEqual([
        "web_search",
        "fetch_url",
        "read_file",
        "search_files",
      ]);
    });

    it("keeps file tools out when every document fits", async () => {
      mocks.parseChatRequest.mockResolvedValue({
        ...parsedRequest,
        webSearchEnabled: false,
        messages: [documentMessage],
      });
      mocks.inlineUploads.mockImplementation(async (value: unknown) => value);

      expect((await POST(request())).status).toBe(200);

      expect(mocks.agentSettings[0]).not.toHaveProperty("tools");
      // Earlier reads in history still convert while the tools are not offered.
      expect(
        Object.keys(mocks.convertToModelMessages.mock.calls[0][1].tools),
      ).toEqual(expect.arrayContaining(["read_file", "search_files"]));
    });

    it("offers file tools for documents attached before a checkpoint", async () => {
      const history = [
        documentMessage,
        { id: "a1", role: "assistant" as const, parts: [{ type: "text" as const, text: "It covers Q3." }] },
        { id: "u2", role: "user" as const, parts: [{ type: "text" as const, text: "Thanks" }] },
      ];
      const checkpoint = createContextCheckpoint(history, "u2", "The user shared report.pdf.");
      mocks.parseChatRequest.mockResolvedValue({
        ...parsedRequest,
        webSearchEnabled: false,
        temporary: true,
        messages: [
          ...history,
          {
            id: "a2",
            role: "assistant" as const,
            parts: [{ type: "text" as const, text: "Anytime" }],
            metadata: { contextCheckpoint: checkpoint },
          },
          { id: "u3", role: "user" as const, parts: [{ type: "text" as const, text: "What was the net revenue?" }] },
        ],
      });
      mocks.inlineUploads.mockImplementation(async (value: unknown) => value);

      expect((await POST(request())).status).toBe(200);

      expect(mocks.inlineUploads.mock.calls[0][0].map((m: { id: string }) => m.id)).not.toContain(
        "user-message",
      );
      expect(Object.keys(mocks.agentSettings[0].tools as object)).toEqual([
        "read_file",
        "search_files",
      ]);
    });

    it("keeps file tools out when the model cannot call tools", async () => {
      mocks.getModelConfig.mockResolvedValue({ ...modelConfig, toolCallingEnabled: false });
      mocks.parseChatRequest.mockResolvedValue({
        ...parsedRequest,
        messages: [documentMessage],
      });
      mocks.inlineUploads.mockImplementation(
        async (value: unknown, _userId: string, options: { onPartial?: (id: string) => void }) => {
          options.onPartial?.("doc");
          return value;
        },
      );

      expect((await POST(request())).status).toBe(200);

      expect(mocks.inlineUploads).toHaveBeenCalledWith(
        [documentMessage],
        "user",
        expect.objectContaining({ readerAvailable: false }),
      );
      expect(mocks.agentSettings[0]).not.toHaveProperty("tools");
    });

    it("budgets attachments for models with unknown context windows", async () => {
      mocks.resolveModelContextWindow.mockReturnValue(undefined);
      expect((await POST(request())).status).toBe(200);
      expect(mocks.inlineUploads).toHaveBeenCalledWith(
        messages,
        "user",
        expect.objectContaining({ tokenBudget: 16_000 }),
      );
    });
  });

  it("removes web tools when the capability is disabled", async () => {
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      webSearchEnabled: false,
      forceSearch: true,
    });

    await POST(request());

    expect(mocks.agentSettings[0]).toEqual(
      expect.objectContaining({
        model: "language-model",
        instructions: {
          role: "system",
          content: mocks.currentDatePrompt,
        },
      }),
    );
    expect(mocks.agentSettings[0]).not.toHaveProperty("tools");
    expect(mocks.agentSettings[0]).not.toHaveProperty("toolOrder");
    expect(mocks.agentSettings[0]).not.toHaveProperty("toolChoice");
    expect(mocks.toUIMessageStream).toHaveBeenCalledWith(
      expect.objectContaining({ tools: undefined }),
    );
  });

  it("forwards llama.cpp prompt progress as transient UI data", async () => {
    mocks.getModelConfig.mockResolvedValue({
      ...modelConfig,
      providerId: "llamacpp",
      apiFormat: "auto",
    });
    mocks.getProvider.mockReturnValue({ label: "llama.cpp", iconId: null });
    mocks.agentStream.mockResolvedValue({
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue({
            type: "raw",
            rawValue: {
              choices: [{ delta: { content: null }, finish_reason: null }],
              prompt_progress: {
                total: 2_048,
                cache: 0,
                processed: 1_536,
                time_ms: 3_200,
              },
            },
          });
          controller.close();
        },
      }),
    });

    await POST(request());

    expect(mocks.agentSettings[0]).toMatchObject({
      include: { rawChunks: true },
    });
    expect(mocks.outerUiStreamOptions).toBeDefined();
    expect(mocks.mergedUiStream).toBeDefined();

    const observed = mocks.uiStreamOptions?.stream as ReadableStream<unknown>;
    await observed.pipeTo(new WritableStream());

    expect(mocks.uiChunks).toEqual([
      {
        type: "data-inference-activity",
        transient: true,
        data: {
          phase: "prompt",
          completedTokens: 1_536,
          totalTokens: 2_048,
          cachedTokens: 0,
          elapsedMs: 3_200,
          progress: 0.75,
          tokensPerSecond: 480,
        },
      },
    ]);
  });

  it("uses persistent MCP tools without web tools", async () => {
    const mcpTool = { description: "MCP echo" };
    const mcpTools = {
      mcp__reference__abc1234__echo__def12: mcpTool,
    };
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      webSearchEnabled: false,
      forceSearch: true,
    });
    mocks.listChatMcpServers.mockResolvedValue([{ id: "reference" }]);
    mocks.acquireMcpBinding.mockResolvedValue({
      tools: mcpTools,
      release: mocks.releaseMcpBinding,
    });
    mocks.agentStream.mockResolvedValue({
      stream: new ReadableStream({
        start(controller) {
          controller.close();
        },
      }),
    });

    await POST(request());

    expect(mocks.agentSettings[0]).toEqual(
      expect.objectContaining({
        tools: mcpTools,
        toolOrder: Object.keys(mcpTools),
        toolChoice: "auto",
      }),
    );
    expect(mocks.agentSettings[0]?.prepareStep).toEqual(expect.any(Function));
    expect(mocks.toUIMessageStream).toHaveBeenCalledWith(
      expect.objectContaining({ tools: mcpTools }),
    );
    expect(mocks.acquireMcpBinding).toHaveBeenCalledWith(
      { userId: "user", chatId: "chat" },
      [{ id: "reference" }],
    );
    const observed = mocks.uiStreamOptions?.stream as
      ReadableStream<unknown> | undefined;
    await observed?.pipeTo(new WritableStream());
    expect(mocks.releaseMcpBinding).toHaveBeenCalledOnce();
  });

  it("releases an MCP binding when the atomic chat claim fails", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.listChatMcpServers.mockResolvedValue([{ id: "reference" }]);
    mocks.commitChatTurn.mockImplementation(() => {
      throw new Error("database unavailable");
    });

    const response = await POST(request());

    expect(response.status).toBe(500);
    expect(mocks.releaseMcpBinding).toHaveBeenCalledOnce();
    expect(mocks.agentStream).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it("labels project context between model and web instructions", async () => {
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      projectId: "project",
    });
    mocks.getProject.mockResolvedValue({
      id: "project",
      name: "Research",
      instructions: "project instructions",
    });
    mocks.getModelConfig.mockResolvedValue({
      ...modelConfig,
      systemPrompt: "model instructions",
    });

    await POST(request());

    expect(mocks.agentSettings[0].instructions).toEqual({
      role: "system",
      content: [
        "model instructions",
        [
          "Project context:",
          'You are working in a project named "Research".',
          "",
          "User-provided project instructions:",
          "project instructions",
        ].join("\n"),
        mocks.citationPrompt,
        mocks.currentDatePrompt,
      ].join("\n\n"),
    });
  });

  it("injects populated personalization and registers memory tools", async () => {
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      webSearchEnabled: false,
    });
    mocks.getActivePersonalization.mockResolvedValue({
      personalization: {
        enabled: true,
        preferredName: "Boomer",
        occupation: "Engineer",
        about: null,
      },
      memories: [
        {
          id: "memory",
          key: "response_style",
          value: "Prefer concise answers.",
          createdAt: "2026-08-28T00:00:00.000Z",
          updatedAt: "2026-08-28T00:00:00.000Z",
        },
      ],
    });

    await POST(request());

    expect(mocks.agentSettings[0]).toEqual(
      expect.objectContaining({
        tools: mocks.memoryTools,
        toolOrder: mocks.memoryToolOrder,
        instructions: {
          role: "system",
          content: [
            "# User profile\nPreferred name: Boomer\nOccupation: Engineer",
            "# Existing memory about the user\n- `response_style`: Prefer concise answers.",
            mocks.currentDatePrompt,
          ].join("\n\n"),
        },
      }),
    );
    expect(mocks.createMemoryTools).toHaveBeenCalledWith("user");
  });

  it("omits empty personalization context while leaving memory tools available", async () => {
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      webSearchEnabled: false,
    });
    mocks.getActivePersonalization.mockResolvedValue({
      personalization: {
        enabled: true,
        preferredName: null,
        occupation: null,
        about: null,
      },
      memories: [],
    });

    await POST(request());

    expect(mocks.agentSettings[0]).toEqual(
      expect.objectContaining({
        tools: mocks.memoryTools,
        instructions: {
          role: "system",
          content: mocks.currentDatePrompt,
        },
      }),
    );
  });

  type Settings = Record<string, unknown>;
  const content = (settings: Settings) =>
    (settings.instructions as { content: string }).content;
  const toolsOf = (settings: Settings) =>
    settings.tools as Record<
      string,
      { execute: (input: unknown, options: unknown) => Promise<unknown> }
    >;
  type ReplayedMessage = {
    role: string;
    parts: { type: string; text?: string; input?: unknown }[];
  };
  const replayed = () =>
    mocks.convertToModelMessages.mock.calls.at(-1)![0] as ReplayedMessage[];
  const textsOf = (message: ReplayedMessage) =>
    message.parts.flatMap((part) => (part.type === "text" ? [part.text] : []));

  it("loads a connector's skill into every chat when the user chose that", async () => {
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      webSearchEnabled: false,
    });
    mocks.gmailAccess.mockReturnValue({ status: "available", alwaysOn: true });

    await POST(request());

    expect(mocks.gmailAccess).toHaveBeenCalledWith("user");
    // This client did not say it shows a written email as a card.
    expect(mocks.createGmailTools).toHaveBeenCalledWith("user", {
      compose: false,
      send: false,
    });
    expect(mocks.gmailToolPrompt).toHaveBeenCalledWith({ compose: false, send: false });
    const settings = mocks.agentSettings[0];
    expect(Object.keys(toolsOf(settings))).toEqual(["view_skill", "call_tool"]);
    expect(settings.toolOrder).toEqual(["view_skill", "call_tool"]);
    const system = content(settings);
    expect(
      system.startsWith(
        '<skill id="gmail" name="Gmail">\nstable gmail instruction\n\nTools of this skill.',
      ),
    ).toBe(true);
    expect(system).toContain('{"name":"gmail_search","description":"search mail"');
    expect(system).not.toContain("<available_skills>");
    expect(system.endsWith(`</skill>\n\n${mocks.currentDatePrompt}`)).toBe(true);
  });

  it("has a model compose emails only for a client that shows them", async () => {
    const supported = {
      ...parsedRequest,
      webSearchEnabled: false,
      gmailComposeSupported: true,
    };
    mocks.gmailAccess.mockReturnValue({ status: "available", alwaysOn: true });
    // The draft tool still runs, but a model is not told about it.
    mocks.gmailOfferedToolNames.mockReturnValue(["gmail_search", "gmail_read_thread"]);
    mocks.createGmailTools.mockReturnValue({
      ...mocks.gmailTools,
      gmail_create_draft: {
        description: "create draft",
        execute: vi.fn().mockResolvedValue({ draftId: "r-1" }),
      },
    });

    mocks.parseChatRequest.mockResolvedValue(supported);
    await POST(request());
    expect(mocks.createGmailTools).toHaveBeenLastCalledWith("user", {
      compose: true,
      send: false,
    });
    expect(mocks.gmailToolPrompt).toHaveBeenLastCalledWith({ compose: true, send: false });
    const settings = mocks.agentSettings[0];
    const system = content(settings);
    expect(system).toContain('{"name":"gmail_search"');
    expect(system).not.toContain('"name":"gmail_create_draft"');
    await expect(
      toolsOf(settings).call_tool.execute(
        { tool_name: "gmail_create_draft", params: {} },
        {},
      ),
    ).resolves.toEqual({ draftId: "r-1" });

    // A spoken answer has no card to press Send on.
    mocks.parseChatRequest.mockResolvedValue({ ...supported, responseStyle: "voice" });
    await POST(request());
    expect(mocks.createGmailTools).toHaveBeenLastCalledWith("user", {
      compose: false,
      send: false,
    });

    // Sending is the user's choice in Settings, whatever the client shows.
    mocks.gmailAccess.mockReturnValue({
      status: "available",
      alwaysOn: true,
      sendWithoutAsking: true,
    });
    await POST(request());
    expect(mocks.createGmailTools).toHaveBeenLastCalledWith("user", {
      compose: false,
      send: true,
    });
    expect(mocks.gmailToolPrompt).toHaveBeenLastCalledWith({ compose: false, send: true });
  });

  it("keeps skills from a model that cannot call tools and from an unconnected user", async () => {
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      webSearchEnabled: false,
    });

    await POST(request());

    expect(mocks.createGmailTools).not.toHaveBeenCalled();
    expect(mocks.agentSettings[0]).not.toHaveProperty("tools");
    expect(content(mocks.agentSettings[0])).not.toContain("skill");

    mocks.gmailAccess.mockReturnValue({ status: "available", alwaysOn: true });
    mocks.getModelConfig.mockResolvedValue({
      ...modelConfig,
      toolCallingEnabled: false,
    });

    await POST(request());

    expect(mocks.createGmailTools).not.toHaveBeenCalled();
    expect(mocks.agentSettings.at(-1)).not.toHaveProperty("tools");
    expect(content(mocks.agentSettings.at(-1)!)).not.toContain("skill");
  });

  it("offers the scheduled tasks skill to a client that has the Scheduled page", async () => {
    const off = { ...parsedRequest, webSearchEnabled: false };
    mocks.parseChatRequest.mockResolvedValue(off);
    await POST(request());
    expect(mocks.createScheduledTaskTools).not.toHaveBeenCalled();
    expect(mocks.agentSettings[0]).not.toHaveProperty("tools");

    mocks.parseChatRequest.mockResolvedValue({ ...off, scheduledTasksSupported: true });
    await POST(request());
    // A new task runs on this chat's model, with times on the user's clock.
    expect(mocks.createScheduledTaskTools).toHaveBeenLastCalledWith({
      userId: "user",
      timeZone: "America/Los_Angeles",
      modelConfigId: "model-config",
    });
    expect(mocks.scheduledTasksPrompt).toHaveBeenLastCalledWith(
      "America/Los_Angeles",
      undefined,
    );
    const settings = mocks.agentSettings.at(-1)!;
    expect(Object.keys(toolsOf(settings))).toEqual(["view_skill", "call_tool"]);
    expect(content(settings)).toContain(
      "<available_skills>\n<skill>\n<id>scheduled_tasks</id>\n<name>Scheduled tasks</name>",
    );
    expect(content(settings)).not.toContain("Scheduled tasks: instructions.");
    expect(
      await toolsOf(settings).view_skill.execute({ id: "scheduled_tasks" }, {}),
    ).toContain('<skill id="scheduled_tasks" name="Scheduled tasks">\nScheduled tasks: instructions.');

    // A chat that is not kept has nowhere to say what it scheduled.
    mocks.createScheduledTaskTools.mockClear();
    mocks.parseChatRequest.mockResolvedValue({
      ...off,
      scheduledTasksSupported: true,
      temporary: true,
    });
    await POST(request());
    expect(mocks.createScheduledTaskTools).not.toHaveBeenCalled();
    expect(content(mocks.agentSettings.at(-1)!)).not.toContain("<available_skills>");
  });

  it("runs an unattended turn under the task's name, without sending mail or scheduling more", async () => {
    mocks.gmailAccess.mockReturnValue({
      status: "available",
      alwaysOn: false,
      sendWithoutAsking: true,
    });
    const unattendedRequest = {
      ...parsedRequest,
      reasoningLevel: "default" as const,
      webSearchEnabled: false,
      gmailComposeSupported: true,
      scheduledTasksSupported: true,
    };
    const onUserMessage = vi.fn();
    const response = await runChat(
      new Request("http://scheduled-task.invalid/"),
      { id: "user", role: "user" },
      unattendedRequest,
      { unattended: { title: "Morning news" }, onUserMessage },
    );
    expect(response.status).toBe(200);

    // The chat is created with the task's name, and no title is generated.
    expect(mocks.commitChatTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Morning news",
        scheduledTaskName: "Morning news",
      }),
    );
    expect(mocks.ensureChatTitle).not.toHaveBeenCalled();
    expect(onUserMessage).toHaveBeenCalledOnce();
    // An email waits as a card whatever the account allows; a task sets up no tasks.
    expect(mocks.createGmailTools).toHaveBeenCalledWith("user", { compose: true, send: false });
    expect(mocks.createScheduledTaskTools).not.toHaveBeenCalled();
    expect(content(mocks.agentSettings[0])).not.toContain("scheduled_tasks");

    const onEnd = mocks.uiStreamOptions?.onEnd as (event: unknown) => Promise<void>;
    const parts = [{ type: "text", text: "Done" }];
    await onEnd({
      isAborted: false,
      responseMessage: { id: "answer", role: "assistant", parts },
    });
    expect(mocks.notifyChatComplete).toHaveBeenCalledWith(
      "user",
      "chat",
      expect.any(String),
      parts,
      "Morning news",
    );

    // The same request from someone at the keyboard may send.
    await runChat(request(), { id: "user", role: "user" }, unattendedRequest);
    expect(mocks.createGmailTools).toHaveBeenLastCalledWith("user", { compose: true, send: true });
    expect(mocks.commitChatTurn).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ title: expect.anything() }),
    );
  });

  it("stops a turn when its caller's signal fires", async () => {
    const caller = new AbortController();
    await runChat(
      new Request("http://scheduled-task.invalid/"),
      { id: "user", role: "user" },
      { ...parsedRequest, reasoningLevel: "default" },
      { signal: caller.signal },
    );
    const signal = mocks.agentStreamArgs[0].abortSignal as AbortSignal;
    expect(signal.aborted).toBe(false);
    caller.abort();
    expect(signal.aborted).toBe(true);
  });

  it("lists a connected connector as a skill, and loads it where a message asks", async () => {
    const off = { ...parsedRequest, webSearchEnabled: false };
    mocks.parseChatRequest.mockResolvedValue(off);
    mocks.gmailAccess.mockReturnValue({ status: "available", alwaysOn: false });
    mocks.inlineUploads.mockImplementation(async (messages: unknown) => messages);

    await POST(request());

    const settings = mocks.agentSettings[0];
    expect(Object.keys(toolsOf(settings))).toEqual(["view_skill", "call_tool"]);
    const system = content(settings);
    expect(system).toContain(
      "<available_skills>\n<skill>\n<id>gmail</id>\n<name>Gmail</name>",
    );
    expect(system).not.toContain("stable gmail instruction");
    expect(system).not.toContain("/gmail");
    expect(textsOf(replayed().at(-1)!)).toEqual(["Hello"]);
    // A model loads the skill by viewing it.
    expect(await toolsOf(settings).view_skill.execute({ id: "gmail" }, {})).toContain(
      '<skill id="gmail" name="Gmail">\nstable gmail instruction',
    );

    // The user asked for Gmail with this message: the message records it,
    // and the skill's text travels beside it, not in the system prompt.
    mocks.parseChatRequest.mockResolvedValue({ ...off, gmailEnabled: true });
    await POST(request());
    expect(mocks.commitChatTurn).toHaveBeenLastCalledWith(
      expect.objectContaining({
        userMessage: expect.objectContaining({
          metadata: expect.objectContaining({ skills: ["gmail"] }),
        }),
      }),
    );
    expect(textsOf(replayed().at(-1)!)).toEqual([
      "Hello",
      expect.stringContaining('<skill id="gmail" name="Gmail">\nstable gmail instruction'),
    ]);
    expect(content(mocks.agentSettings.at(-1)!)).toBe(system);

    // A chat that used Gmail replays its calls as the call_tool calls the
    // model made, and attaches nothing again.
    mocks.parseChatRequest.mockResolvedValue({
      ...off,
      messages: [
        { id: "m1", role: "user", parts: [{ type: "text", text: "/gmail any mail?" }] },
        {
          id: "m2",
          role: "assistant",
          parts: [
            {
              type: "tool-gmail_search",
              toolCallId: "call-1",
              state: "output-available",
              input: { query: "in:inbox" },
              output: { messages: [], hasMore: false },
            },
            // Written where another client of this chat could show it.
            {
              type: "tool-gmail_compose",
              toolCallId: "call-2",
              state: "output-available",
              input: { body: "Hello" },
              output: { emailId: "e-1", status: "not_sent" },
            },
            { type: "text", text: "Nothing new." },
          ],
        },
        { id: "m3", role: "user", parts: [{ type: "text", text: "/gmail and from Grace?" }] },
      ],
    });
    await POST(request());
    const history = replayed();
    expect(textsOf(history[0])).toEqual([
      "/gmail any mail?",
      expect.stringContaining('<skill id="gmail"'),
    ]);
    expect(history[1].parts[0]).toEqual(
      expect.objectContaining({
        type: "tool-call_tool",
        input: { tool_name: "gmail_search", params: { query: "in:inbox" } },
      }),
    );
    // So is a call of a tool this request cannot run.
    expect(history[1].parts[1]).toEqual(
      expect.objectContaining({
        type: "tool-call_tool",
        input: { tool_name: "gmail_compose", params: { body: "Hello" } },
      }),
    );
    expect(textsOf(history[2])).toEqual(["/gmail and from Grace?"]);
  });

  it("explains an ended sign-in through the skill, with no tools to run", async () => {
    const off = { ...parsedRequest, webSearchEnabled: false };
    mocks.parseChatRequest.mockResolvedValue(off);
    mocks.gmailAccess.mockReturnValue({ status: "needs_reconnect", alwaysOn: true });

    await POST(request());
    expect(mocks.gmailReconnectPrompt).toHaveBeenCalled();
    expect(mocks.createGmailTools).not.toHaveBeenCalled();
    const system = content(mocks.agentSettings[0]);
    expect(system).toContain(
      '<skill id="gmail" name="Gmail">\nstable gmail reconnect notice\n</skill>',
    );
    expect(system).not.toContain("Tools of this skill");

    mocks.gmailAccess.mockReturnValue({ status: "needs_reconnect", alwaysOn: false });
    await POST(request());
    const settings = mocks.agentSettings.at(-1)!;
    expect(content(settings)).toContain("<id>gmail</id>");
    expect(content(settings)).not.toContain("reconnect notice");
    expect(await toolsOf(settings).view_skill.execute({ id: "gmail" }, {})).toContain(
      "stable gmail reconnect notice",
    );
    expect(
      await toolsOf(settings).call_tool.execute(
        { tool_name: "gmail_search", params: { query: "x" } },
        {},
      ),
    ).toContain('Tool "gmail_search" is not available');

    // A model that cannot call tools could not use Gmail either way.
    mocks.getModelConfig.mockResolvedValue({
      ...modelConfig,
      toolCallingEnabled: false,
    });
    await POST(request());
    expect(JSON.stringify(mocks.agentSettings.at(-1))).not.toContain("gmail");
  });

  it("offers the calendar beside Gmail, each as the user set it", async () => {
    const off = { ...parsedRequest, webSearchEnabled: false };
    mocks.parseChatRequest.mockResolvedValue(off);
    mocks.gmailAccess.mockReturnValue({ status: "available", alwaysOn: false });
    mocks.calendarAccess.mockReturnValue({ status: "available", alwaysOn: false });
    mocks.inlineUploads.mockImplementation(async (messages: unknown) => messages);

    // Both listed, Gmail first.
    await POST(request());
    expect(mocks.calendarAccess).toHaveBeenCalledWith("user");
    let system = content(mocks.agentSettings[0]);
    expect(system.indexOf("<id>gmail</id>")).toBeGreaterThan(-1);
    expect(system.indexOf("<id>calendar</id>")).toBeGreaterThan(system.indexOf("<id>gmail</id>"));
    expect(Object.keys(toolsOf(mocks.agentSettings[0]))).toEqual(["view_skill", "call_tool"]);

    // The calendar in every chat: its text in the system prompt, Gmail still listed.
    mocks.calendarAccess.mockReturnValue({ status: "available", alwaysOn: true });
    await POST(request());
    system = content(mocks.agentSettings.at(-1)!);
    expect(system).toContain('<skill id="calendar" name="Google Calendar">\nstable calendar instruction');
    expect(system).toContain('{"name":"calendar_list_events"');
    expect(system).toContain("<id>gmail</id>");
    expect(system).not.toContain("<id>calendar</id>");
    expect(system.indexOf("<skill id=")).toBeLessThan(system.indexOf("<available_skills>"));

    // Both in every chat: two blocks, Gmail's first, and nothing left to list.
    mocks.gmailAccess.mockReturnValue({ status: "available", alwaysOn: true });
    await POST(request());
    system = content(mocks.agentSettings.at(-1)!);
    expect(system.indexOf('<skill id="gmail"')).toBeLessThan(system.indexOf('<skill id="calendar"'));
    expect(system).not.toContain("<available_skills>");

    // The user asked for the calendar with this message.
    mocks.gmailAccess.mockReturnValue({ status: "available", alwaysOn: false });
    mocks.calendarAccess.mockReturnValue({ status: "available", alwaysOn: false });
    mocks.parseChatRequest.mockResolvedValue({ ...off, calendarEnabled: true });
    await POST(request());
    expect(mocks.commitChatTurn).toHaveBeenLastCalledWith(
      expect.objectContaining({
        userMessage: expect.objectContaining({
          metadata: expect.objectContaining({ skills: ["calendar"] }),
        }),
      }),
    );
    expect(textsOf(replayed().at(-1)!)).toEqual([
      "Hello",
      expect.stringContaining('<skill id="calendar" name="Google Calendar">'),
    ]);
  });

  it("offers present_openui and the Interactive UI skill wherever a client renders it", async () => {
    const supported = { ...parsedRequest, webSearchEnabled: false, openuiSupported: true };
    mocks.parseChatRequest.mockResolvedValue(supported);
    mocks.inlineUploads.mockImplementation(async (messages: unknown) => messages);

    await POST(request());
    let settings = mocks.agentSettings[0];
    expect(Object.keys(toolsOf(settings))).toEqual(["present_openui", "view_skill", "call_tool"]);
    expect(settings.toolOrder).toEqual(["view_skill", "call_tool", "present_openui"]);
    expect(settings.stopWhen).toEqual(["stop-at-50", expect.any(Function)]);
    expect(content(settings)).toContain("<id>interactive_ui</id>");
    expect(content(settings)).not.toContain("Interactive UI (OpenUI):");
    expect(await toolsOf(settings).view_skill.execute({ id: "interactive_ui" }, {})).toContain(
      '<skill id="interactive_ui" name="Interactive UI">\nInteractive UI (OpenUI):',
    );

    // The switch loads it into every chat.
    mocks.parseChatRequest.mockResolvedValue({ ...supported, openuiEnabled: true });
    await POST(request());
    settings = mocks.agentSettings.at(-1)!;
    expect(content(settings)).toContain('<skill id="interactive_ui" name="Interactive UI">\nInteractive UI (OpenUI):');
    expect(content(settings)).not.toContain("<available_skills>");

    // A one-message request loads it for that message and asks for an interface.
    mocks.parseChatRequest.mockResolvedValue({ ...supported, forceOpenUI: true });
    await POST(request());
    expect(mocks.commitChatTurn).toHaveBeenLastCalledWith(
      expect.objectContaining({
        userMessage: expect.objectContaining({
          metadata: expect.objectContaining({ skills: ["interactive_ui"] }),
        }),
      }),
    );
    expect(textsOf(replayed().at(-1)!)).toEqual([
      "Hello",
      expect.stringContaining('<skill id="interactive_ui"'),
      expect.stringContaining("The user selected Interactive UI for this message"),
    ]);

    // Without a renderer, or spoken, there is nothing to offer.
    mocks.parseChatRequest.mockResolvedValue({ ...supported, openuiSupported: false });
    await POST(request());
    expect(mocks.agentSettings.at(-1)).not.toHaveProperty("tools");
    expect(content(mocks.agentSettings.at(-1)!)).not.toContain("interactive_ui");
    mocks.parseChatRequest.mockResolvedValue({ ...supported, responseStyle: "voice" });
    await POST(request());
    expect(mocks.agentSettings.at(-1)).not.toHaveProperty("tools");
  });

  it("does not load or expose personalization in temporary chats", async () => {
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      temporary: true,
      webSearchEnabled: false,
    });

    await POST(request());

    expect(mocks.getActivePersonalization).not.toHaveBeenCalled();
    expect(mocks.createMemoryTools).not.toHaveBeenCalled();
    expect(mocks.agentSettings[0]).not.toHaveProperty("tools");
  });

  it.each([
    ["openai", "gpt-5.6-sol"],
    ["bedrock", "openai.gpt-5.6-sol"],
  ] as const)(
    "uses a stable per-chat cache routing key for %s GPT-5.6",
    async (providerId, model) => {
      mocks.getModelConfig.mockResolvedValue({
        ...modelConfig,
        providerId,
        apiFormat: "auto",
        model,
      });
      mocks.createConfiguredLanguageModel.mockReturnValue({
        model: "language-model",
        providerOptions: { openai: { reasoningEffort: "high" } },
        promptCacheStrategy: { kind: "openai" },
      });

      await POST(request());

      expect(mocks.agentSettings[0]).toMatchObject({
        providerOptions: {
          openai: {
            reasoningEffort: "high",
            promptCacheKey: expect.stringMatching(
              /^chat:[A-Za-z0-9_-]{43}$/,
            ),
          },
        },
        instructions: {
          role: "system",
          content: `${mocks.citationPrompt}\n\n${mocks.currentDatePrompt}`,
        },
      });
      expect(mocks.agentStreamArgs[0].messages).toBe(convertedMessages);
    },
  );

  it("applies the adapter-provided Anthropic cache strategy", async () => {
    mocks.createConfiguredLanguageModel.mockReturnValue({
      model: "language-model",
      providerOptions: undefined,
      promptCacheStrategy: {
        kind: "anthropic",
        cacheControl: { type: "ephemeral", ttl: "1h" },
      },
    });

    await POST(request());

    expect(mocks.agentSettings[0].instructions).toEqual({
      role: "system",
      content: `${mocks.citationPrompt}\n\n${mocks.currentDatePrompt}`,
      providerOptions: {
        anthropic: {
          cacheControl: { type: "ephemeral", ttl: "1h" },
        },
      },
    });
    expect(mocks.agentStreamArgs[0].messages).toEqual([
      {
        role: "user",
        content: "Hello",
        providerOptions: {
          anthropic: {
            cacheControl: { type: "ephemeral", ttl: "1h" },
          },
        },
      },
    ]);
    expect(convertedMessages).toEqual([
      { role: "user", content: "Hello" },
    ]);
  });

  it("omits all tool machinery for a tool-incapable model", async () => {
    mocks.getModelConfig.mockResolvedValue({
      ...modelConfig,
      toolCallingEnabled: false,
    });

    await POST(request());

    expect(mocks.createConfiguredLanguageModel).toHaveBeenCalledWith(
      expect.objectContaining({ toolCallingEnabled: false }),
    );
    expect(mocks.agentSettings[0]).toEqual(
      expect.objectContaining({
        model: "language-model",
        instructions: {
          role: "system",
          content: mocks.currentDatePrompt,
        },
      }),
    );
    expect(mocks.agentSettings[0]).not.toHaveProperty("tools");
    expect(mocks.agentSettings[0]).not.toHaveProperty("toolOrder");
    expect(mocks.agentSettings[0]).not.toHaveProperty("toolApproval");
    expect(mocks.agentSettings[0]).not.toHaveProperty("toolChoice");
    expect(mocks.toUIMessageStream).toHaveBeenCalledWith(
      expect.objectContaining({ tools: undefined }),
    );
  });

  it("uses identical system instructions and tools for voice and text turns", async () => {
    mocks.inlineUploads.mockImplementation(async (value) => value);
    await POST(request());
    const text = mocks.agentSettings[0];
    mocks.parseChatRequest.mockResolvedValue({ ...parsedRequest, responseStyle: "voice" });
    await POST(request());
    const voice = mocks.agentSettings[1];
    expect(voice.instructions).toEqual(text.instructions);
    expect(voice.tools).toEqual(text.tools);
    expect(voice.toolOrder).toEqual(text.toolOrder);
    expect(voice.providerOptions).toEqual(text.providerOptions);
    expect(mocks.commitChatTurn).toHaveBeenLastCalledWith(expect.objectContaining({
      userMessage: { id: "user-message", parts: messages[0].parts, metadata: { responseStyle: "voice-v1" } },
    }));
    const voiceInput = mocks.convertToModelMessages.mock.calls.at(-1)?.[0];
    expect(JSON.stringify(voiceInput)).toContain("For this response only");
    expect(JSON.stringify(mocks.convertToModelMessages.mock.calls[0][0])).not.toContain("For this response only");
  });

  it("keeps prompt content and persisted UI messages unchanged", async () => {
    const originalMessages = structuredClone(messages);

    await POST(request());

    expect(mocks.agentStreamArgs[0].messages).toBe(convertedMessages);
    expect(mocks.uiStreamOptions?.originalMessages).toEqual(messages);
    expect(mocks.commitChatTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        userMessage: { id: "user-message", parts: messages[0].parts },
      }),
    );
    expect(mocks.ensureChatTitle).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user",
        fallbackModelConfig: modelConfig,
      }),
    );
    expect(messages).toEqual(originalMessages);
    expect(mocks.agentSettings[0]).not.toHaveProperty("runtimeContext");
  });

  it.each([false, true])(
    "compacts regular chat and carries checkpoints in response metadata (temporary=%s)",
    async (temporary) => {
      const old = {
        id: "old-user",
        role: "user" as const,
        parts: [
          {
            type: "text" as const,
            text: "Remember ORCHID-47. " + "reference ".repeat(10000),
          },
        ],
      };
      const history = [old, ...messages];
      const modelHistory = history.map((message) => ({
        role: message.role,
        content: message.parts[0].text,
      }));
      mocks.parseChatRequest.mockResolvedValue({
        ...parsedRequest,
        messages: history,
        temporary,
      });
      mocks.inlineUploads.mockResolvedValue(history);
      mocks.convertToModelMessages.mockResolvedValue(modelHistory);
      mocks.resolveModelContextWindow.mockReturnValue(4096);
      mocks.generateText.mockResolvedValue({
        text: "The launch code is ORCHID-47.",
        usage: {
          inputTokens: 100,
          outputTokens: 10,
          totalTokens: 110,
          inputTokenDetails: {},
        },
      });
      await POST(request());
      const prepare = mocks.agentSettings[0].prepareStep as (
        input: object,
      ) => Promise<{ messages: Array<{ content: string }> }>;
      const prepared = await prepare({
        messages: modelHistory,
        steps: [],
        stepNumber: 0,
      });
      expect(prepared.messages[0].content).toContain("ORCHID-47");
      expect(prepared.messages.at(-1)?.content).toBe("Hello");
      expect(mocks.agentSettings[0].maxOutputTokens).toBeUndefined();
      expect(mocks.uiStreamOptions?.originalMessages).toEqual(history);
      expect(mocks.uiChunks).toContainEqual({
        type: "data-context-status",
        data: "compacted",
        transient: true,
      });
      const metadata = (
        mocks.uiStreamOptions?.messageMetadata as (
          input: object,
        ) => Record<string, unknown>
      )({
        part: {
          type: "finish",
          finishReason: "stop",
          totalUsage: {
            inputTokens: 200,
            outputTokens: 20,
            totalTokens: 220,
            inputTokenDetails: {},
          },
        },
      });
      expect(metadata.contextCheckpoint).toMatchObject({
        boundaryMessageId: "user-message",
        summary: expect.stringContaining("ORCHID-47"),
      });
      await (mocks.uiStreamOptions?.onEnd as (input: object) => Promise<void>)({
        responseMessage: {
          id: "response",
          role: "assistant",
          parts: [{ type: "text", text: "Answer" }],
          metadata,
        },
        isAborted: false,
      });
      if (temporary) {
        expect(mocks.commitChatTurn).not.toHaveBeenCalled();
        expect(mocks.completeChatStream).not.toHaveBeenCalled();
      } else {
        expect(mocks.completeChatStream).toHaveBeenCalledWith(
          expect.objectContaining({
            assistantMessage: expect.objectContaining({ metadata }),
            usage: expect.objectContaining({
              inputTokens: 200 + 100 * mocks.generateText.mock.calls.length,
            }),
          }),
        );
      }
    },
  );

  it.each([false, true])(
    "runs compact-only through the owned stream without generating an answer (temporary=%s)",
    async (temporary) => {
      const history = [
        {
          id: "u1",
          role: "user",
          parts: [{ type: "text", text: "Remember ORCHID-47" }],
        },
        {
          id: "a1",
          role: "assistant",
          parts: [{ type: "text", text: "Okay" }],
        },
        { id: "u2", role: "user", parts: [{ type: "text", text: "Continue" }] },
        {
          id: "a2",
          role: "assistant",
          parts: [{ type: "text", text: "Ready" }],
        },
      ];
      mocks.parseChatRequest.mockResolvedValue({
        ...parsedRequest,
        action: { type: "compact" },
        messages: temporary ? history : history.slice(-1),
        temporary,
      });
      mocks.getChat.mockResolvedValue(
        temporary ? null : { id: "chat", title: "Saved chat" },
      );
      mocks.getMessages.mockResolvedValue(history);
      mocks.inlineUploads.mockResolvedValue(history);
      mocks.convertToModelMessages.mockResolvedValue(
        history.map((m) => ({ role: m.role, content: m.parts[0].text })),
      );
      mocks.generateText.mockResolvedValue({
        text: "The code is ORCHID-47",
        usage: {
          inputTokens: 100,
          outputTokens: 10,
          totalTokens: 110,
          inputTokenDetails: {},
        },
      });
      expect((await POST(request())).status).toBe(200);
      const reader = (
        mocks.uiStreamOptions!.stream as ReadableStream<Record<string, unknown>>
      ).getReader();
      const parts: Record<string, unknown>[] = [];
      while (true) {
        const next = await reader.read();
        if (next.done) break;
        parts.push(next.value);
      }
      expect(parts.map((p) => p.type)).toEqual(["start", "finish"]);
      expect(mocks.agentStream).not.toHaveBeenCalled();
      expect(mocks.uiStreamOptions?.originalMessages).toBeUndefined();
      const metadata = (
        mocks.uiStreamOptions!.messageMetadata as (
          input: object,
        ) => Record<string, unknown>
      )({ part: parts.at(-1) });
      expect(metadata).toMatchObject({
        contextStatus: "manual-compacted",
        contextCheckpoint: {
          boundaryMessageId: "u2",
          summary: "The code is ORCHID-47",
        },
      });
      await (mocks.uiStreamOptions!.onEnd as (input: object) => Promise<void>)({
        responseMessage: {
          id: "marker",
          role: "assistant",
          parts: [],
          metadata,
        },
        isAborted: false,
      });
      if (temporary) {
        expect(mocks.commitChatTurn).not.toHaveBeenCalled();
        expect(mocks.completeChatStream).not.toHaveBeenCalled();
      } else {
        expect(mocks.commitChatTurn).toHaveBeenCalledWith(
          expect.objectContaining({
            userMessage: undefined,
            truncateFromMessageId: undefined,
          }),
        );
        expect(mocks.completeChatStream).toHaveBeenCalledWith(
          expect.objectContaining({
            assistantMessage: { id: "marker", parts: [], metadata },
            usage: expect.objectContaining({
              inputTokens: 100,
              outputTokens: 10,
            }),
          }),
        );
      }
      expect(mocks.notifyChatComplete).not.toHaveBeenCalled();
    },
  );

  it("does not save a replacement checkpoint or answer after a failed manual summary", async () => {
    const history = [
      {
        id: "u1",
        role: "user",
        parts: [{ type: "text", text: "Important old fact" }],
      },
      {
        id: "u2",
        role: "user",
        parts: [{ type: "text", text: "Current request" }],
      },
    ];
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      action: { type: "compact" },
      messages: history.slice(-1),
    });
    mocks.getChat.mockResolvedValue({ id: "chat", title: "Saved" });
    mocks.getMessages.mockResolvedValue(history);
    mocks.inlineUploads.mockResolvedValue(history);
    mocks.convertToModelMessages.mockResolvedValue(
      history.map((m) => ({ role: m.role, content: m.parts[0].text })),
    );
    mocks.generateText.mockRejectedValue(new Error("Summarizer unavailable"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await POST(request());
      const reader = (
        mocks.uiStreamOptions!.stream as ReadableStream<Record<string, unknown>>
      ).getReader();
      const parts: Record<string, unknown>[] = [];
      while (true) {
        const next = await reader.read();
        if (next.done) break;
        parts.push(next.value);
      }
      expect(parts.map((p) => p.type)).toEqual(["start", "error"]);
      expect((parts[1].error as Error).message).toContain(
        "previous checkpoint are unchanged",
      );
      await (mocks.uiStreamOptions!.onEnd as (input: object) => Promise<void>)({
        responseMessage: {
          id: "marker",
          role: "assistant",
          parts: [],
          metadata: { contextStatus: "manual-compacting" },
        },
        isAborted: false,
      });
      expect(mocks.completeChatStream).toHaveBeenCalledWith(
        expect.objectContaining({
          assistantMessage: undefined,
          status: "error",
        }),
      );
      expect(mocks.agentStream).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  it("keeps ordinary chat working when the model window is unknown", async () => {
    mocks.resolveModelContextWindow.mockReturnValue(undefined);
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(mocks.commitChatTurn).toHaveBeenCalled();
    expect(mocks.agentStream).toHaveBeenCalled();
    expect(mocks.generateText).not.toHaveBeenCalled();
    const prepare = mocks.agentSettings[0].prepareStep as (input: unknown) => Promise<unknown>;
    expect(await prepare({ messages: convertedMessages, steps: [], stepNumber: 0 }))
      .toMatchObject({ messages: convertedMessages });
  });

  it("retains a saved checkpoint when switching to an unknown-window model", async () => {
    const history = [
      { id: "u1", role: "user" as const, parts: [{ type: "text" as const, text: "Remember ORCHID-47" }] },
      { id: "a1", role: "assistant" as const, parts: [{ type: "text" as const, text: "Okay" }] },
      { id: "u2", role: "user" as const, parts: [{ type: "text" as const, text: "Continue" }] },
    ];
    const checkpoint = createContextCheckpoint(history, "u2", "The code is ORCHID-47");
    const requestMessages = [...history, {
      id: "a2", role: "assistant" as const, parts: [{ type: "text" as const, text: "Ready" }],
      metadata: { contextCheckpoint: checkpoint },
    }, { id: "u3", role: "user" as const, parts: [{ type: "text" as const, text: "What is the code?" }] }];
    mocks.resolveModelContextWindow.mockReturnValue(undefined);
    mocks.parseChatRequest.mockResolvedValue({ ...parsedRequest, temporary: true, messages: requestMessages });
    mocks.inlineUploads.mockImplementation(async (value) => value);
    mocks.convertToModelMessages.mockImplementation(async (value) => value.map((m: typeof history[number]) => ({ role: m.role, content: m.parts[0].text })));
    expect((await POST(request())).status).toBe(200);
    const sent = mocks.agentStreamArgs[0].messages as { content: string }[];
    expect(sent[0].content).toContain("The code is ORCHID-47");
    expect(sent).toHaveLength(4);
    expect(sent.at(-1)?.content).toBe("What is the code?");
    expect(mocks.generateText).not.toHaveBeenCalled();
  });

  it.each([512, 64000])("preserves a configured %s-token reply limit", async (limit) => {
    const providerOptions = { custom: { max_tokens: limit, temperature: 0.3 } };
    mocks.createConfiguredLanguageModel.mockReturnValue({ model: "language-model", providerOptions });
    expect((await POST(request())).status).toBe(200);
    expect(mocks.agentSettings[0].maxOutputTokens).toBeUndefined();
    expect(mocks.agentSettings[0].providerOptions).toEqual(providerOptions);
  });

  it("rejects an impossible output reservation before claiming a stream", async () => {
    mocks.resolveModelContextWindow.mockReturnValue(4096);
    mocks.createConfiguredLanguageModel.mockReturnValue({
      model: "language-model", providerOptions: { custom: { max_tokens: 8192 } },
    });
    expect((await POST(request())).status).toBe(400);
    expect(mocks.commitChatTurn).not.toHaveBeenCalled();
  });

  it("requests a context window for explicit compaction before claiming a stream", async () => {
    mocks.resolveModelContextWindow.mockReturnValue(undefined);
    mocks.parseChatRequest.mockResolvedValue({ ...parsedRequest, action: { type: "compact" }, temporary: true });
    const response = await POST(request());
    expect(response.status).toBe(400);
    expect(await response.text()).toContain("context window");
    expect(mocks.commitChatTurn).not.toHaveBeenCalled();
    expect(mocks.agentStream).not.toHaveBeenCalled();
  });

  it("emits provider cache token details in finish metadata", async () => {
    await POST(request());
    const messageMetadata = mocks.uiStreamOptions?.messageMetadata as (event: {
      part: Record<string, unknown>;
    }) => unknown;

    const metadata = messageMetadata({
      part: {
        type: "finish",
        finishReason: "stop",
        totalUsage: {
          inputTokens: 100,
          inputTokenDetails: {
            cacheReadTokens: 80,
            cacheWriteTokens: 5,
            noCacheTokens: 15,
          },
          outputTokens: 10,
          totalTokens: 110,
        },
      },
    });

    expect(metadata).toEqual({
      stats: expect.objectContaining({
        contextTokens: 110,
        contextWindow: 128_000,
        cacheReadTokens: 80,
        cacheWriteTokens: 5,
        uncachedInputTokens: 15,
        responseTokens: 10,
        totalTokens: 110,
        finishReason: "stop",
      }),
    });
  });

  it("records reported generation usage with the saved assistant", async () => {
    await POST(request());
    const messageMetadata = mocks.uiStreamOptions?.messageMetadata as (event: {
      part: Record<string, unknown>;
    }) => unknown;
    const onEnd = mocks.uiStreamOptions?.onEnd as (event: {
      responseMessage: {
        id: string;
        parts: Array<{ type: string; text: string }>;
      };
    }) => Promise<void>;

    messageMetadata({
      part: {
        type: "finish",
        finishReason: "stop",
        totalUsage: {
          inputTokens: 100,
          inputTokenDetails: {
            cacheReadTokens: 80,
            cacheWriteTokens: 5,
            noCacheTokens: 15,
          },
          outputTokens: 10,
          totalTokens: 110,
        },
      },
    });
    await onEnd({
      responseMessage: {
        id: "assistant-message",
        parts: [{ type: "text", text: "Hello" }],
      },
    });

    expect(mocks.completeChatStream).toHaveBeenCalledWith({
      chatId: "chat",
      streamId: expect.any(String),
      assistantMessage: {
        id: "assistant-message",
        parts: [{ type: "text", text: "Hello" }],
      },
      status: "complete",
      usage: {
        occurredAt: expect.any(Date),
        providerId: "custom",
        model: "test-model",
        inputTokens: 100,
        uncachedInputTokens: 15,
        outputTokens: 10,
        cacheReadTokens: 80,
        cacheWriteTokens: 5,
        totalTokens: 110,
        finishReason: "stop",
      },
    });
  });

  it("records configured model pricing with chat usage", async () => {
    mocks.getModelConfig.mockResolvedValue({
      ...modelConfig,
      pricing: {
        input: 2,
        output: 8,
        cacheRead: 0.2,
        cacheWrite: 2.5,
      },
    });

    await POST(request());
    const messageMetadata = mocks.uiStreamOptions?.messageMetadata as (event: {
      part: Record<string, unknown>;
    }) => unknown;
    const onEnd = mocks.uiStreamOptions?.onEnd as (event: {
      responseMessage: {
        id: string;
        parts: Array<{ type: string; text: string }>;
      };
    }) => Promise<void>;

    messageMetadata({
      part: {
        type: "finish",
        finishReason: "stop",
        totalUsage: {
          inputTokens: 100,
          inputTokenDetails: {
            cacheReadTokens: 80,
            cacheWriteTokens: 5,
            noCacheTokens: 15,
          },
          outputTokens: 10,
          totalTokens: 110,
        },
      },
    });
    await onEnd({
      responseMessage: {
        id: "assistant-message",
        parts: [{ type: "text", text: "Hello" }],
      },
    });

    expect(mocks.completeChatStream).toHaveBeenCalledWith(
      expect.objectContaining({
        usage: expect.objectContaining({
          costSource: "model_config",
          inputCostNanoUsd: 30_000,
          outputCostNanoUsd: 80_000,
          cacheReadCostNanoUsd: 16_000,
          cacheWriteCostNanoUsd: 12_500,
          totalCostNanoUsd: 138_500,
        }),
      }),
    );
  });

  it("keeps the chat model's cost and records image charges separately", async () => {
    mocks.getModelConfig.mockResolvedValue({
      ...modelConfig,
      pricing: { input: 2, output: 8, cacheRead: 0.2, cacheWrite: 2.5 },
    });

    await POST(request());
    const { onUsage } = mocks.createImageTools.mock.calls[0][0] as {
      onUsage: (usage: Record<string, unknown>) => void;
    };
    const image = {
      toolCallId: "kite",
      occurredAt: new Date("2026-10-27T12:00:00.000Z"),
      providerId: "google",
      model: "gemini-3.1-flash-image",
      outputTokens: 1_290,
      totalCostNanoUsd: 77_405_000,
    };
    onUsage(image);
    const messageMetadata = mocks.uiStreamOptions?.messageMetadata as (event: {
      part: Record<string, unknown>;
    }) => unknown;
    const onEnd = mocks.uiStreamOptions?.onEnd as (event: {
      responseMessage: {
        id: string;
        parts: Array<{ type: string; text: string }>;
      };
    }) => Promise<void>;

    messageMetadata({
      part: {
        type: "finish",
        finishReason: "stop",
        totalUsage: {
          inputTokens: 100,
          inputTokenDetails: {
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            noCacheTokens: 100,
          },
          outputTokens: 10,
          totalTokens: 110,
        },
      },
    });
    await onEnd({
      responseMessage: {
        id: "assistant-message",
        parts: [{ type: "text", text: "Here is your kite" }],
      },
    });

    expect(mocks.completeChatStream).toHaveBeenCalledWith(
      expect.objectContaining({
        usage: expect.objectContaining({
          model: modelConfig.model,
          totalCostNanoUsd: 280_000,
        }),
        imageUsage: [image],
      }),
    );
  });

  it("uses latest-step context and prices each tool-loop request tier", async () => {
    mocks.getModelConfig.mockResolvedValue({
      ...modelConfig,
      providerId: "openai",
      apiFormat: "auto",
      model: "tiered-model",
    });
    mocks.catalogEntryFor.mockReturnValue({
      cost: {
        input: 1,
        output: 2,
        tiers: [
          {
            input: 10,
            output: 20,
            tier: { type: "context", size: 150 },
          },
        ],
      },
    });
    mocks.catalogPricingFor.mockReturnValue({
      input: 1,
      output: 2,
      cacheRead: 1,
      cacheWrite: 1,
      tiered: true,
    });
    mocks.agentStream.mockResolvedValue({
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue({
            type: "finish-step",
            usage: {
              inputTokens: 100,
              inputTokenDetails: {
                noCacheTokens: 100,
                cacheReadTokens: 0,
                cacheWriteTokens: 0,
              },
              outputTokens: 20,
            },
          });
          controller.enqueue({
            type: "finish-step",
            usage: {
              inputTokens: 160,
              inputTokenDetails: {
                noCacheTokens: 160,
                cacheReadTokens: 0,
                cacheWriteTokens: 0,
              },
              outputTokens: 30,
            },
          });
          controller.close();
        },
      }),
    });

    await POST(request());

    const observed = mocks.uiStreamOptions
      ?.stream as ReadableStream<Record<string, unknown>>;
    const reader = observed.getReader();
    while (!(await reader.read()).done) {
      // Consume the observed stream so finish-step callbacks run.
    }

    const messageMetadata = mocks.uiStreamOptions?.messageMetadata as (event: {
      part: Record<string, unknown>;
    }) => { stats: MessageStats };
    const metadata = messageMetadata({
      part: {
        type: "finish",
        finishReason: "stop",
        totalUsage: {
          inputTokens: 260,
          inputTokenDetails: {
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            noCacheTokens: 260,
          },
          outputTokens: 50,
          totalTokens: 310,
        },
      },
    });

    expect(metadata.stats).toMatchObject({
      contextTokens: 190,
      responseTokens: 50,
      totalTokens: 310,
    });

    const onEnd = mocks.uiStreamOptions?.onEnd as (event: {
      responseMessage: {
        id: string;
        parts: Array<{ type: string; text: string }>;
      };
    }) => Promise<void>;
    await onEnd({
      responseMessage: {
        id: "assistant-message",
        parts: [{ type: "text", text: "Done" }],
      },
    });

    expect(mocks.completeChatStream).toHaveBeenCalledWith(
      expect.objectContaining({
        usage: expect.objectContaining({
          costSource: "models.dev",
          inputCostNanoUsd: 1_700_000,
          outputCostNanoUsd: 640_000,
          totalCostNanoUsd: 2_340_000,
        }),
      }),
    );
  });

  it("persists assistant message metadata at stream completion", async () => {
    await POST(request());
    const onEnd = mocks.uiStreamOptions?.onEnd as (event: {
      responseMessage: {
        id: string;
        parts: Array<{ type: string; text: string }>;
        metadata?: Record<string, unknown>;
      };
    }) => Promise<void>;

    await onEnd({
      responseMessage: {
        id: "assistant-message",
        parts: [{ type: "text", text: "Hello" }],
        metadata: { stats: { contextTokens: 110, contextWindow: 128_000 } },
      },
    });

    expect(mocks.completeChatStream).toHaveBeenCalledWith({
      chatId: "chat",
      streamId: expect.any(String),
      assistantMessage: {
        id: "assistant-message",
        parts: [{ type: "text", text: "Hello" }],
        metadata: {
          stats: { contextTokens: 110, contextWindow: 128_000 },
        },
      },
      status: "complete",
    });
  });
  it.each([false, true])("leaves image sequencing automatic and respects explicit search (%s)", async (forceSearch) => {
    mocks.parseChatRequest.mockResolvedValue({
      ...parsedRequest,
      forceSearch,
      imageGeneration: { size: "auto", quality: "auto" },
    });
    mocks.getImageCapability.mockReturnValue({ available: true, model: "image-model" });
    const imageTools = {
      generate_image: { description: "Generate image" },
      edit_image: { description: "Edit image" },
    };
    mocks.createImageTools.mockReturnValue(imageTools);

    await POST(request());

      const settings = mocks.agentSettings[0];
      expect(settings.tools).toMatchObject({
        ...mocks.chatTools,
        ...imageTools,
      });
      expect(settings.toolChoice).toBe("auto");
      expect(settings.instructions).toMatchObject({
        content: expect.stringContaining(
          "The user selected Create image for this turn.",
        ),
      });
      if (forceSearch) {
        const prepareStep = settings.prepareStep as (options: {
          stepNumber: number;
          messages: unknown[];
          steps: unknown[];
        }) => Promise<unknown>;
        expect(
          await prepareStep({
            stepNumber: 0,
            messages: convertedMessages,
            steps: [],
          }),
        ).toEqual({
          messages: convertedMessages,
          activeTools: mocks.toolOrder,
          toolChoice: "required",
        });
        expect(
          await prepareStep({
            stepNumber: 1,
            messages: convertedMessages,
            steps: [],
          }),
        ).toEqual({ messages: convertedMessages });
      } else {
        expect(settings.prepareStep).toEqual(expect.any(Function));
      }
    },
  );

  it("rejects explicit image requests before persistence when unavailable", async () => {
    mocks.getSession.mockResolvedValue({ user: { id: "user" } });
    mocks.parseChatRequest.mockResolvedValue({ ...parsedRequest, imageGeneration: { size: "auto", quality: "auto" } });
    mocks.getChatGenerationByRequestId.mockResolvedValue(null);
    mocks.getChat.mockResolvedValue(null);
    mocks.getModelConfig.mockResolvedValue({ ...modelConfig });
    mocks.getImageCapability.mockReturnValue({ available: false, model: null });
    mocks.commitChatTurn.mockClear();
    const response = await POST(request());
    expect(response.status).toBe(400);
    expect(mocks.commitChatTurn).not.toHaveBeenCalled();
  });
  it.each([true, false])("registers image tools according to chat tool calling (%s)", async (enabled) => {
    mocks.getModelConfig.mockResolvedValue({ ...modelConfig, toolCallingEnabled: enabled });
    mocks.getImageCapability.mockReturnValue({ available: true, model: "gpt-image-1" });
    const generate = { description: "Generate image" };
    const edit = { description: "Edit image" };
    mocks.createImageTools.mockReturnValue({ generate_image: generate, edit_image: edit });
    await POST(request());
    if (enabled) {
      expect(mocks.agentSettings[0].tools).toMatchObject({ generate_image: generate, edit_image: edit });
    } else {
      expect(mocks.agentSettings[0]).not.toHaveProperty("tools");
    }
  });

});
