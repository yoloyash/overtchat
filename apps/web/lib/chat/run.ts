import { withResponseStyle, withTurnResponseStyle } from "@/lib/chat/response-style";
import { withReplayableToolCalls } from "@/lib/chat/tool-replay";
import { notifyChatComplete } from "@/lib/notifications/chat";
import {
  consumeStream,
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  JsonToSseTransformStream,
  generateText,
  isStepCount,
  ToolLoopAgent,
  toUIMessageStream,
  type LanguageModelUsage,
  type TextStreamPart,
  type ToolSet,
  type PrepareStepFunction,
} from "ai";
import { ChatContextManager } from "@/lib/chat/compaction";
import {
  countTextTokens,
  countToolTokens,
  resolveContextBudget,
} from "@/lib/chat/context-budget";
import {
  createContextCheckpoint,
  restoreContextCheckpoint,
} from "@/lib/chat/context-checkpoint";
import {
  CONTEXT_STATUS_DATA_TYPE,
  isManualCompactionMessage,
  readMessageRouting,
  canContinueMessage,
  joinContinuationTextParts,
  type ContextCompactionStats,
  type ContextStatus,
} from "@overtchat/shared";
import {
  configuredOutputTokens,
  withSummaryOutputBudget,
} from "@/lib/providers/server/output-budget";
import {
  codeExecutionFiles,
  isCodeExecutionPart,
  isDocumentOutput,
  isDocumentToolPart,
  isImageToolPart,
  OPENUI_PRESENT_TOOL_NAME,
  isGeneratedImage,
  modelSupportsChatReasoningLevel,
} from "@overtchat/shared";
import type { MessageStats } from "@/lib/chat/stats";
import {
  INFERENCE_ACTIVITY_DATA_TYPE,
  type InferenceActivity,
} from "@/lib/chat/inference-activity";
import {
  createImageTools,
  getImageCapability,
  IMAGE_TOOL_PROMPT,
  withImageReferences,
} from "@/lib/images/tools";
import {
  createOpenUITools,
  hasSuccessfulOpenUI,
  OPENUI_TOOL_ORDER,
} from "@/lib/openui/tools";
import {
  withOpenUIActionContext,
  withRecentOpenUIPrograms,
  withSubmittedOpenUIAction,
} from "@/lib/openui/actions";
import { currentDateSystemPrompt } from "@/lib/chat/current-date";
import {
  assertChatAttachments,
  rejectAttachmentDownloads,
} from "@/lib/chat/attachment-security";
import { projectSystemPrompt } from "@/lib/chat/project-prompt";
import {
  markAnthropicConversationCacheBoundary,
  markAnthropicSystemCacheBoundary,
  promptCacheKeyForChat,
  withOpenAIPromptCacheKey,
} from "@/lib/chat/prompt-cache";
import {
  CHAT_TOOL_ORDER,
  createWebTools,
  WEB_TOOL_NAMES,
  WEB_SEARCH_CITATION_PROMPT,
} from "@/lib/tools";
import {
  chatRequestFingerprint,
  ChatRequestError,
  type ParsedChatRequest,
} from "@/lib/chat/request";
import {
  ChatHistoryConflictError,
  reconstructPersistedMessages,
} from "@/lib/chat/history";
import { getChat, getMessages } from "@/lib/db/chats";
import { getServerCapability } from "@/lib/db/serverCapabilities";
import {
  clearActiveStreamId,
  commitChatTurn,
  completeChatStream,
  failChatStream,
  getChatGeneration,
  getChatGenerationByRequestId,
  type ChatGenerationRow,
  type CompletedGenerationUsage,
  type CompletedImageUsage,
} from "@/lib/db/chatTurns";
import { inlineUploads } from "@/lib/db/uploads";
import {
  attachmentTokenBudget,
  isDocumentFile,
  listChatFiles,
  readChunkTokens,
} from "@/lib/chat/chat-files";
import { createFileTools, FILE_TOOL_ORDER } from "@/lib/chat/file-tools";
import {
  createDocumentTools,
  DOCUMENT_TOOL_ORDER,
  DOCUMENT_TOOL_PROMPT,
} from "@/lib/documents/tools";
import { getSandboxStatus, readSandboxGuide } from "@/lib/sandbox/client";
import {
  CODE_EXECUTION_TOOL_ORDER,
  codeExecutionPrompt,
  createCodeExecutionTools,
} from "@/lib/sandbox/tools";
import { getModelConfig, modelConfigForUser } from "@/lib/db/modelConfigs";
import { routeTurn } from "@/lib/chat/routing/route";
import { tryRecordGenerationUsage } from "@/lib/db/generationUsage";
import { getProject } from "@/lib/db/projects";
import { listProjectChatFiles } from "@/lib/db/project-files";
import { getActivePersonalization } from "@/lib/db/personalization";
import { resolveChatSkills, type ChatSkill } from "@/lib/skills/registry";
import { availableSkillsPrompt, skillDocument } from "@/lib/skills/prompt";
import {
  createSkillTools,
  SKILL_TOOL_ORDER,
  toolsOfSkills,
} from "@/lib/skills/tools";
import { bridgeToolStream, withBridgedToolCalls } from "@/lib/skills/bridge";
import {
  ensureSkillDocuments,
  loadedSkills,
  withSkillDocuments,
  withSkillRequests,
} from "@/lib/skills/context";
import { listChatMcpServers } from "@/lib/db/mcpServers";
import { acquireMcpBinding } from "@/lib/mcp/manager";
import { ensureChatTitle } from "@/lib/title";
import { getProvider, modelIconForModel } from "@/lib/providers/catalog";
import {
  memorySystemPrompt,
  userProfileSystemPrompt,
} from "@/lib/personalization/prompt";
import {
  createMemoryTools,
  MEMORY_TOOL_ORDER,
} from "@/lib/personalization/tools";
import { isProviderConfigurationError } from "@/lib/providers/server/errors";
import {
  estimateGenerationCost,
  sumEstimatedGenerationCosts,
  type EstimatedGenerationCost,
} from "@/lib/providers/server/model-cost";
import {
  resolveModelCapabilities,
  resolveModelContextWindow,
} from "@/lib/providers/server/model-catalog";
import { createConfiguredLanguageModel } from "@/lib/providers/server/registry";
import { readReasoningOverride } from "@/lib/model-config/reasoning-override";
import { readLlamaCppInferenceActivity } from "@/lib/providers/server/llamacpp-activity";
import * as cancelRegistry from "@/lib/streams/cancel-registry";
import { replyStreamResponse, wantsReplyReceipt } from "@/lib/streams/http";
import { keepReplyAlive, publishReply } from "@/lib/streams/reply-events";

export interface ChatPrincipal {
  id: string;
  role?: string | null;
}

export interface ChatExecutionOptions {
  /** Internal voice transport adapter; authorization remains at each entry point. */
  respond?: (stream: ReadableStream<import("ai").UIMessageChunk>) => Promise<Response>;
  onUserMessage?: (message: import("ai").UIMessage) => void;
  voiceSessionId?: string;
  /** Stops the generation, along with the Stop button's own controller. */
  signal?: AbortSignal;
  /**
   * A turn the server starts for the owner with nobody watching, such as a
   * scheduled task. The chat it creates takes this title, the alert that it
   * finished names it, and nothing in it acts for the owner unasked.
   */
  unattended?: { title: string };
}

export async function runChat(
  req: Request,
  principal: ChatPrincipal,
  parsedRequest: ParsedChatRequest,
  options: ChatExecutionOptions = {},
): Promise<Response> {
  const userId = principal.id;
  const {
    messages: requestMessages,
    modelConfigId,
    webSearchEnabled,
    forceSearch,
    openuiEnabled = false,
    forceOpenUI = false,
    gmailEnabled = false,
    calendarEnabled = false,
    imageGeneration,
    imageModelId,
    timeZone,
    chatId,
    projectId,
    action,
    reasoningLevel: requestedReasoningLevel = "default",
    temporary,
    clientRequestId,
  } = parsedRequest;
  const manualCompaction = action.type === "compact";
  const continuing = action.type === "continue";
  const requestFingerprint = chatRequestFingerprint(parsedRequest);

  if (!temporary) {
    const existingGeneration = await getChatGenerationByRequestId(
      userId,
      clientRequestId,
    );
    if (existingGeneration) {
      return duplicateGenerationResponse({
        generation: existingGeneration,
        chatId,
        requestFingerprint,
        receipt: wantsReplyReceipt(req),
      });
    }
  }

  const storedModelConfig = await getModelConfig(modelConfigId);
  if (
    !storedModelConfig ||
    storedModelConfig.modelType === "image" ||
    !storedModelConfig.enabled
  ) {
    return new Response("Model config not found", { status: 404 });
  }

  const existingChat = temporary ? null : await getChat(chatId, userId);
  let staleStreamId: string | null = null;
  if (existingChat?.activeStreamId) {
    const activeGeneration = await getChatGeneration(
      existingChat.activeStreamId,
      userId,
    );
    if (
      cancelRegistry.has(existingChat.activeStreamId) ||
      activeGeneration?.status === "running"
    ) {
      return new Response("Stream already in progress for this chat", {
        status: 409,
      });
    }
    staleStreamId = existingChat.activeStreamId;
  }

  const resolvedProjectId = existingChat?.projectId ?? projectId ?? null;
  const project = resolvedProjectId
    ? await getProject(resolvedProjectId, userId)
    : null;
  if (resolvedProjectId && !project) {
    return new Response("Project not found", { status: 404 });
  }
  // Reference files every chat in the project can read with the file tools.
  const projectFiles = project
    ? await listProjectChatFiles(project.id, userId)
    : [];

  const activePersonalization = temporary
    ? null
    : await getActivePersonalization(userId);
  const personalizationEnabled = activePersonalization !== null;

  let messages = requestMessages;
  let truncateFromMessageId: string | undefined;
  let persistUserMessage = action.type === "submit" || action.type === "retry";
  if (existingChat) {
    try {
      const reconstructed = reconstructPersistedMessages({
        storedMessages: await getMessages(chatId),
        requestMessages,
        action,
      });
      messages = reconstructed.messages;
      truncateFromMessageId = reconstructed.truncateFromMessageId;
      persistUserMessage = reconstructed.persistUserMessage;
    } catch (error) {
      if (error instanceof ChatHistoryConflictError) {
        throw new ChatRequestError(error.message, 409);
      }
      throw error;
    }
  } else if (
    !temporary &&
    (action.type === "edit" ||
      action.type === "regenerate" ||
      manualCompaction ||
      continuing)
  ) {
    throw new ChatRequestError(
      "Chat history changed; refresh and try again",
      409,
    );
  }

  // A router has no connection of its own: it sends the turn to one of its
  // models, chosen on the conversation that model will answer. The chat stays
  // on the router, so its next turn is routed again. Compaction is no question
  // to route, and a continued reply stays with the model that began it.
  const routed = storedModelConfig.router
    ? await routeTurn({
        router: storedModelConfig,
        userId,
        chatId,
        messages,
        needsTools: Boolean(
          forceSearch ||
            imageGeneration ||
            gmailEnabled ||
            calendarEnabled ||
            forceOpenUI,
        ),
        keep: continuing ? readMessageRouting(messages.at(-1) ?? {}) : null,
        defaultOnly: manualCompaction,
        signal: options.signal,
      })
    : null;
  if (storedModelConfig.router && !routed) {
    throw new ChatRequestError(
      "This router has no model to answer with. Ask an administrator to check its default model.",
    );
  }
  // A per-user model runs on this user's own key and endpoint where set.
  const modelConfig =
    routed?.modelConfig ?? modelConfigForUser(storedModelConfig, userId);
  // A thinking level belongs to the model it was picked for, not to whichever
  // one a router chooses.
  const reasoningLevel = routed ? "default" : requestedReasoningLevel;

  const toolCallingEnabled = modelConfig.toolCallingEnabled !== false;
  // Clients advertise a renderer for interactive UI; voice answers stay spoken.
  const interactiveUiOffered =
    parsedRequest.openuiSupported === true &&
    toolCallingEnabled &&
    parsedRequest.responseStyle !== "voice";
  const skills = toolCallingEnabled
    ? await resolveChatSkills({
        userId,
        interactiveUi: { offered: interactiveUiOffered, alwaysOn: openuiEnabled },
        // A spoken answer has no card to press Send on.
        gmailCompose:
          parsedRequest.gmailComposeSupported === true &&
          parsedRequest.responseStyle !== "voice",
        unattended: options.unattended !== undefined,
        // For a client that has the Scheduled page. A task does not schedule
        // tasks, and a chat that is not kept has nowhere to say what it
        // scheduled.
        scheduledTasks:
          parsedRequest.scheduledTasksSupported === true &&
          !temporary &&
          !options.unattended
            ? {
                timeZone,
                // A task scheduled from a chat on a router runs on the router.
                modelConfigId: storedModelConfig.id,
                ...(project ? { project: project.name } : {}),
              }
            : null,
      })
    : [];
  // What the composer asked for with this message: a connector, or an
  // interactive answer. The message remembers it, so the chat keeps it.
  const requestedSkills = (
    [
      [gmailEnabled, "gmail"],
      [calendarEnabled, "calendar"],
      [forceOpenUI, "interactive_ui"],
    ] as const
  ).flatMap(([requested, id]) =>
    requested && skills.some((skill) => skill.id === id) ? [id] : [],
  );
  if (persistUserMessage) {
    messages = withSubmittedOpenUIAction(messages, parsedRequest.openuiAction);
    messages = withSkillRequests(messages, requestedSkills);
    messages = messages.map((message, index) => index === messages.length - 1
      ? withTurnResponseStyle(message, parsedRequest.responseStyle ?? "text")
      : message);
  }
  const continueMessage = continuing ? messages.at(-1) : undefined;
  if (continuing && !canContinueMessage(continueMessage)) {
    throw new ChatRequestError(
      "Only an assistant answer ending in text can be continued.",
    );
  }

  // Everything above and through message conversion is read-only. A saved
  // configuration, missing upload, or malformed message therefore cannot
  // truncate an edit/regenerate branch or persist a partial turn.
  const modelCapabilities = resolveModelCapabilities(
    modelConfig.discoveredCapabilities,
    modelConfig.providerId,
    modelConfig.model,
    modelConfig.reasoningOverride,
  );
  const reasoningOverride = readReasoningOverride(
    modelConfig.reasoningOverride,
  );
  const reasoningRequest =
    reasoningLevel === "default"
      ? undefined
      : reasoningOverride?.requests[reasoningLevel];
  if (
    reasoningLevel !== "default" &&
    (!modelSupportsChatReasoningLevel(modelCapabilities, reasoningLevel) ||
      (reasoningOverride && !reasoningRequest))
  ) {
    throw new ChatRequestError(
      `Reasoning level ${reasoningLevel} is unavailable for this model`,
    );
  }
  const supportsImageInput = modelCapabilities?.inputModalities
    ? modelCapabilities.inputModalities.includes("image")
    : modelCapabilities?.attachment !== false;
  const {
    model,
    providerOptions,
    promptCacheStrategy,
    assistantContinuationOptions,
  } = createConfiguredLanguageModel({
    providerId: modelConfig.providerId,
    apiFormat: modelConfig.apiFormat,
    baseUrl: modelConfig.baseUrl,
    apiKey: modelConfig.apiKey,
    headers: modelConfig.headers,
    chatId,
    model: modelConfig.model,
    providerOptions: modelConfig.providerOptions,
    toolCallingEnabled: modelConfig.toolCallingEnabled,
    supportsImageInput,
    maxOutputTokens: modelCapabilities?.maxOutputTokens,
    reasoningLevel,
    reasoningRequest,
  });
  const provider = getProvider(modelConfig.providerId);
  const contextWindow = resolveModelContextWindow(
    modelConfig.contextWindow,
    modelConfig.discoveredContextWindow,
    modelConfig.providerId,
    modelConfig.model,
  );
  if (manualCompaction && !contextWindow) {
    throw new ChatRequestError(
      "Set this model's context window in Advanced settings to compact this conversation.",
    );
  }
  const contextBudget = contextWindow
    ? resolveContextBudget(
        contextWindow,
        modelCapabilities,
        configuredOutputTokens(providerOptions),
      )
    : undefined;
  if (contextBudget && contextBudget.inputTokens <= 0) {
    throw new ChatRequestError(
      "The configured output limit leaves no room for input. Reduce it or increase the model's context window in Advanced settings.",
    );
  }

  const chatTools = createWebTools({ userId, supportsImageInput });
  const imageUsage: CompletedImageUsage[] = [];
  const imageTools = createImageTools({
    userId,
    chatId,
    messages,
    supportsImageInput,
    options: imageGeneration,
    modelId: imageModelId,
    // The preference is the model the chat is on, which a router stays.
    preferredModelId: storedModelConfig.imageModelId,
    onUsage: (usage) => { imageUsage.push(usage); },
  });
  const imageToolsEnabled =
    modelConfig.toolCallingEnabled !== false && getImageCapability().available;
  if (imageGeneration && !imageToolsEnabled) {
    throw new ChatRequestError("Image generation requires a configured image provider and a chat model with tool calling enabled.");
  }
  assertChatAttachments(messages);
  const restoredContext = restoreContextCheckpoint(messages);
  // Manual markers belong to the transcript, not to the model's conversation.
  restoredContext.messages = restoredContext.messages.filter(
    (message) => !isManualCompactionMessage(message),
  );
  if (
    manualCompaction &&
    restoredContext.messages.filter((message) => message.role === "user")
      .length < 2
  ) {
    throw new ChatRequestError(
      "There are no older turns to compact yet. Continue the conversation first.",
    );
  }
  let contextCheckpoint = restoredContext.checkpoint;
  // A skill the user loads in every chat sits in the system prompt. One this
  // chat loaded sits in the conversation, beside the message that asked for
  // it or in the tool result that read it, and stays there.
  const conversationSkills = loadedSkills(messages, skills).filter(
    (skill) => !skill.alwaysOn,
  );
  const skillFits = (skill: ChatSkill) =>
    !contextBudget ||
    countTextTokens(skillDocument(skill)) +
      countTextTokens(modelConfig.systemPrompt ?? "") +
      countTextTokens(
        JSON.stringify(restoredContext.messages.at(-1)?.parts ?? []),
      ) +
      2048 <
      contextBudget.inputTokens;
  const interactiveUiSkill = skills.find(
    (skill) => skill.id === "interactive_ui",
  );
  if (
    forceOpenUI &&
    interactiveUiSkill &&
    !interactiveUiSkill.alwaysOn &&
    !skillFits(interactiveUiSkill)
  ) {
    throw new ChatRequestError(
      "Interactive UI instructions and this message exceed the model's available context. Choose a larger-context model or shorten the message.",
    );
  }
  // History decoding is independent of whether this turn offers the tool.
  const openuiTools = createOpenUITools();
  // A model runs these through call_tool; the chat and the store see them
  // by their own names.
  const bridgedToolNames = new Set(Object.keys(toolsOfSkills(skills)));
  const replayedToolNames = new Set([
    ...bridgedToolNames,
    ...skills.flatMap((skill) => skill.replayedToolNames ?? []),
  ]);
  // Names come from the whole conversation, so they stay stable when a
  // checkpoint hides the message that attached a file. Project files are
  // never in context, so having any turns the file tools on.
  const chatFiles = listChatFiles(messages, projectFiles);
  const projectUploadIds = new Set(projectFiles.map((file) => file.uploadId));
  // Prompt names match the tool names, which may carry a numbered suffix.
  const projectChatFiles = chatFiles.filter((file) =>
    projectUploadIds.has(file.uploadId),
  );
  const partialUploadIds = new Set<string>();
  // Clients advertise a renderer for runs and their files; voice answers stay
  // spoken. The sandbox must also be healthy.
  const sandboxStatus =
    parsedRequest.codeExecutionSupported === true &&
    toolCallingEnabled &&
    parsedRequest.responseStyle !== "voice"
      ? await getSandboxStatus()
      : null;
  const sandboxInfo =
    sandboxStatus?.state === "available" ? sandboxStatus.info : undefined;
  const codeExecutionEnabled = sandboxInfo !== undefined;
  const skillToolsEnabled = skills.length > 0 || (sandboxInfo?.skills.length ?? 0) > 0;
  const skillTools = skillToolsEnabled
    ? createSkillTools({
        skills,
        fits: skillFits,
        sandboxGuides: sandboxInfo?.skills,
        ...(sandboxInfo ? { loadSandboxGuide: readSandboxGuide } : {}),
      })
    : {};
  const inlined = await inlineUploads(
    imageToolsEnabled
      ? withImageReferences(restoredContext.messages, supportsImageInput)
      : restoredContext.messages,
    userId,
    {
      tokenBudget: attachmentTokenBudget(contextBudget?.inputTokens),
      fileNames: new Map(chatFiles.map((file) => [file.uploadId, file.name])),
      readerAvailable: toolCallingEnabled,
      onPartial: (uploadId) => partialUploadIds.add(uploadId),
      codeExecution: codeExecutionEnabled,
    },
  );
  // Offer file tools only when some attached document is not entirely in the
  // model's context: cut to its budget, or attached before a checkpoint.
  const contextUploadIds = new Set(
    listChatFiles(restoredContext.messages).map((file) => file.uploadId),
  );
  const fileToolsEnabled =
    toolCallingEnabled &&
    chatFiles.some(
      (file) =>
        isDocumentFile(file) &&
        (partialUploadIds.has(file.uploadId) ||
          !contextUploadIds.has(file.uploadId)),
    );
  const fileTools = createFileTools({
    userId,
    files: chatFiles,
    chunkTokens: readChunkTokens(contextBudget?.inputTokens),
  });
  // Clients advertise a document renderer; voice answers stay spoken.
  const documentsEnabled =
    parsedRequest.documentsSupported === true &&
    toolCallingEnabled &&
    parsedRequest.responseStyle !== "voice";
  const documentTools = createDocumentTools({
    userId,
    messages,
    files: chatFiles,
    chunkTokens: readChunkTokens(contextBudget?.inputTokens),
  });
  const codeTools = createCodeExecutionTools({
    userId,
    files: chatFiles,
    supportsImageInput,
    outputTokens: readChunkTokens(contextBudget?.inputTokens),
    info: sandboxInfo,
  });
  const convertedMessages = ensureSkillDocuments(
    await convertToModelMessages(
      withReplayableToolCalls(
        withBridgedToolCalls(
          withSkillDocuments(
            withOpenUIActionContext(
              withRecentOpenUIPrograms(withResponseStyle(inlined)),
            ),
            skills,
          ),
          replayedToolNames,
        ).map((message) =>
          message.role === "assistant"
            ? { ...message, parts: joinContinuationTextParts(message.parts) }
            : message,
        ),
      ),
      {
        tools: {
          ...chatTools,
          ...imageTools,
          ...openuiTools,
          ...fileTools,
          ...documentTools,
          ...codeTools,
          ...skillTools,
        },
        // An intentional stop can persist a tool call before its result arrives.
        // Keep partial text/reasoning, but do not replay an unmatched call.
        ignoreIncompleteToolCalls: true,
      },
    ),
    conversationSkills,
  );
  // A checkpoint remains useful if the next model has an unknown window.
  // Include it once here when automatic budget management is unavailable.
  if (!contextBudget && restoredContext.checkpoint) {
    convertedMessages.unshift({
      role: "assistant",
      content: `Earlier conversation checkpoint:\n${restoredContext.checkpoint.summary}`,
    });
  }
  const modelMessages =
    promptCacheStrategy?.kind === "anthropic"
      ? markAnthropicConversationCacheBoundary(
          convertedMessages,
          promptCacheStrategy.cacheControl,
        )
      : convertedMessages;

  const modelIconId =
    modelIconForModel(modelConfig.model) ?? provider.iconId ?? undefined;
  const requestProviderOptions =
    promptCacheStrategy?.kind === "openai"
      ? withOpenAIPromptCacheKey(providerOptions, promptCacheKeyForChat(chatId))
      : providerOptions;
  const webSearchAvailable =
    getServerCapability("search").provider !== "disabled";
  const webToolsEnabled =
    toolCallingEnabled && webSearchEnabled && webSearchAvailable;
  const systemParts = [
    modelConfig.systemPrompt,
    activePersonalization
      ? userProfileSystemPrompt(activePersonalization.personalization)
      : null,
    activePersonalization
      ? memorySystemPrompt(activePersonalization.memories)
      : null,
    projectSystemPrompt(project, projectChatFiles),
    webToolsEnabled ? WEB_SEARCH_CITATION_PROMPT : null,
    documentsEnabled ? DOCUMENT_TOOL_PROMPT : null,
    sandboxInfo ? codeExecutionPrompt(sandboxInfo) : null,
    imageToolsEnabled ? IMAGE_TOOL_PROMPT : null,
    imageGeneration
      ? "The user selected Create image for this turn. Treat their message as an image generation or editing request. Research with available tools or ask a clarifying question first when needed, then use the image tools when ready."
      : null,
    // Skills the user loads everywhere, then the manifest of the rest.
    ...skills.filter((skill) => skill.alwaysOn).map(skillDocument),
    availableSkillsPrompt(skills),
    currentDateSystemPrompt(timeZone),
  ].filter((value): value is string => Boolean(value && value.trim()));
  const system = systemParts.length ? systemParts.join("\n\n") : undefined;
  const instructions = system
    ? promptCacheStrategy?.kind === "anthropic"
      ? markAnthropicSystemCacheBoundary(
          { role: "system", content: system },
          promptCacheStrategy.cacheControl,
        )
      : { role: "system" as const, content: system }
    : undefined;
  // The servers the user has on in this chat: what this request says, else
  // what the chat was last told, else the ones on in their settings.
  const mcpSelection =
    parsedRequest.mcpServerIds ?? existingChat?.mcpServerIds ?? null;
  const mcpServers = toolCallingEnabled
    ? await listChatMcpServers(
        userId,
        principal.role ?? undefined,
        mcpSelection,
      )
    : [];
  const mcpBinding =
    mcpServers.length > 0
      ? await acquireMcpBinding({ userId, chatId }, mcpServers)
      : null;
  const mcpTools = mcpBinding?.tools ?? {};

  const last = messages[messages.length - 1];
  const streamId = crypto.randomUUID();
  const controller = temporary ? null : new AbortController();
  let streamClaimed = false;

  if (controller) {
    cancelRegistry.register(streamId, controller);
    try {
      const commitResult = commitChatTurn({
        modelConfigId,
        chatId,
        userId,
        projectId: resolvedProjectId,
        streamId,
        clientRequestId,
        requestFingerprint,
        staleStreamId,
        voiceSessionId: options.voiceSessionId,
        truncateFromMessageId,
        mcpServerIds: parsedRequest.mcpServerIds,
        ...(options.unattended
          ? {
              title: options.unattended.title,
              scheduledTaskName: options.unattended.title,
            }
          : {}),
        ...(continueMessage ? { continueMessage } : {}),
        userMessage: persistUserMessage
          ? { id: last.id, parts: last.parts, metadata: last.metadata as Record<string, unknown> | undefined }
          : undefined,
      });

      if (commitResult === "committed") {
        streamClaimed = true;
        if (routed?.usage) {
          tryRecordGenerationUsage({
            id: crypto.randomUUID(),
            userId,
            chatId,
            context: "routing",
            ...routed.usage,
          });
        }
      } else if (commitResult === "duplicate") {
        cancelRegistry.unregister(streamId);
        await mcpBinding?.release();
        const generation = await getChatGenerationByRequestId(
          userId,
          clientRequestId,
        );
        if (!generation) {
          throw new Error("Idempotent generation claim disappeared");
        }
        return duplicateGenerationResponse({
          generation,
          chatId,
          requestFingerprint,
          receipt: wantsReplyReceipt(req),
        });
      } else if (commitResult === "idempotency-conflict") {
        cancelRegistry.unregister(streamId);
        await mcpBinding?.release();
        return new Response("Client request ID was already used", { status: 409 });
      } else if (commitResult === "stream-active") {
        cancelRegistry.unregister(streamId);
        await mcpBinding?.release();
        return new Response("Stream already in progress for this chat", {
          status: 409,
        });
      } else if (commitResult === "history-conflict") {
        cancelRegistry.unregister(streamId);
        await mcpBinding?.release();
        return new Response("Chat history changed; refresh and try again", {
          status: 409,
        });
      } else {
        cancelRegistry.unregister(streamId);
        await mcpBinding?.release();
        return new Response("Not found", { status: 404 });
      }
    } catch (error) {
      cancelRegistry.unregister(streamId);
      await mcpBinding?.release();
      throw error;
    }
  }

  if (persistUserMessage) options.onUserMessage?.(last);

  const startedAt = Date.now();
  let firstTokenAt: number | null = null;
  let lastStepUsage: LanguageModelUsage | null = null;
  const stepCosts: EstimatedGenerationCost[] = [];
  const summaryUsages: LanguageModelUsage[] = [];
  let hasUnpricedStep = false;
  let completedGenerationUsage: CompletedGenerationUsage | undefined;
  let streamError: unknown = null;
  let reportedCompaction: ContextCompactionStats | undefined;
  let emitContextStatus: ((status: ContextStatus) => void) | undefined;
  const pendingContextStatuses: ContextStatus[] = [];

  try {
    // A saved turn outlives its request: only Stop, a voice session ending
    // or the caller's own signal ends it.
    const signals = [
      ...(controller ? [controller.signal] : []),
      ...(options.voiceSessionId || !controller ? [req.signal] : []),
      ...(options.signal ? [options.signal] : []),
    ];
    const abortSignal =
      signals.length === 1 ? signals[0] : AbortSignal.any(signals);
    const hasMcpTools = Object.keys(mcpTools).length > 0;
    const memoryToolsEnabled = toolCallingEnabled && personalizationEnabled;
    const memoryTools = memoryToolsEnabled ? createMemoryTools(userId) : {};
    const toolSources: ToolSet[] = [
      ...(webToolsEnabled ? [chatTools] : []),
      ...(fileToolsEnabled ? [fileTools] : []),
      ...(documentsEnabled ? [documentTools] : []),
      ...(codeExecutionEnabled ? [codeTools] : []),
      ...(imageToolsEnabled ? [imageTools] : []),
      ...(interactiveUiOffered ? [openuiTools] : []),
      ...(memoryToolsEnabled ? [memoryTools] : []),
      ...(skillToolsEnabled ? [skillTools] : []),
      ...(hasMcpTools ? [mcpTools] : []),
    ];
    const agentTools: ToolSet =
      toolSources.length === 1
        ? toolSources[0]
        : Object.assign({}, ...toolSources);
    const agentToolNames = Object.keys(agentTools);
    const toolsEnabled = agentToolNames.length > 0;
    const toolOrder = [
      ...(webToolsEnabled ? CHAT_TOOL_ORDER : []),
      ...(fileToolsEnabled ? FILE_TOOL_ORDER : []),
      ...(documentsEnabled ? DOCUMENT_TOOL_ORDER : []),
      ...(codeExecutionEnabled ? CODE_EXECUTION_TOOL_ORDER : []),
      ...(memoryToolsEnabled ? MEMORY_TOOL_ORDER : []),
      ...SKILL_TOOL_ORDER.filter((name) => Object.hasOwn(skillTools, name)),
      ...(interactiveUiOffered ? OPENUI_TOOL_ORDER : []),
      ...agentToolNames.filter(
        (name) =>
          !(CHAT_TOOL_ORDER as readonly string[]).includes(name) &&
          !(FILE_TOOL_ORDER as readonly string[]).includes(name) &&
          !(DOCUMENT_TOOL_ORDER as readonly string[]).includes(name) &&
          !(CODE_EXECUTION_TOOL_ORDER as readonly string[]).includes(name) &&
          !(MEMORY_TOOL_ORDER as readonly string[]).includes(name) &&
          !(SKILL_TOOL_ORDER as readonly string[]).includes(name) &&
          !(OPENUI_TOOL_ORDER as readonly string[]).includes(name),
      ),
    ];
    const includeProviderActivity = modelConfig.providerId === "llamacpp";
    const streamInclude = includeProviderActivity
      ? { rawChunks: true as const }
      : undefined;
    const contextManager = contextBudget
      ? new ChatContextManager({
          ...contextBudget,
          instructionTokens:
            countTextTokens(system ?? "") +
            (await countToolTokens(agentTools)) +
            32,
          userMessageIds: restoredContext.messages
            .filter((message) => message.role === "user")
            .map((message) => message.id),
          summary: contextCheckpoint?.summary,
          calibration: readContextCalibration(
            messages,
            modelConfig.id,
            modelConfig.model,
          ),
          signal: abortSignal,
          onCheckpoint(boundaryMessageId, summary) {
            contextCheckpoint = createContextCheckpoint(
              messages,
              boundaryMessageId,
              summary,
            );
          },
          onStatus(status) {
            if (emitContextStatus) emitContextStatus(status);
            else pendingContextStatuses.push(status);
          },
          async summarize({ prompt, maxOutputTokens }) {
            const result = await generateText({
              model,
              prompt,
              maxOutputTokens,
              providerOptions: withSummaryOutputBudget(
                requestProviderOptions,
                maxOutputTokens,
              ),
              abortSignal,
              maxRetries: 0,
            });
            summaryUsages.push(result.usage);
            const cost = estimateGenerationCost({
              providerId: modelConfig.providerId,
              model: modelConfig.model,
              usage: result.usage,
              pricing: modelConfig.pricing,
            });
            if (cost) stepCosts.push(cost);
            else hasUnpricedStep = true;
            return result.text;
          },
        })
      : undefined;
    const prepareStep: PrepareStepFunction<ToolSet> = async ({
      messages: stepMessages,
      steps,
      stepNumber,
    }) => {
      // Compaction may have summarized away the text of a loaded skill.
      const prepared = ensureSkillDocuments(
        contextManager
          ? await contextManager.prepare(stepMessages, steps)
          : stepMessages,
        conversationSkills,
      );
      return {
        // Subsequent tool-loop steps must start a fresh assistant turn. Never
        // apply prefill flags to summary generation or ordinary requests.
        ...(continuing && assistantContinuationOptions
          ? {
              providerOptions:
                stepNumber === 0
                  ? assistantContinuationOptions
                  : requestProviderOptions,
            }
          : {}),
        messages:
          promptCacheStrategy?.kind === "anthropic"
            ? markAnthropicConversationCacheBoundary(
                prepared,
                promptCacheStrategy.cacheControl,
              )
            : prepared,
        ...(forceSearch && webToolsEnabled && stepNumber === 0
          ? { activeTools: WEB_TOOL_NAMES, toolChoice: "required" as const }
          : {}),
        ...(interactiveUiOffered && steps.flatMap((step) => step.toolCalls)
          .filter((call) => call.toolName === OPENUI_PRESENT_TOOL_NAME).length >= 2
          ? {
              activeTools: agentToolNames.filter((name) => name !== OPENUI_PRESENT_TOOL_NAME),
              instructions: `${system ?? ""}\nInteractive rendering failed twice. Do not call present_openui again. Give the user the complete answer in readable Markdown instead.`,
            }
          : {}),
      };
    };
    const result = manualCompaction
      ? {
          stream: new ReadableStream<TextStreamPart<ToolSet>>({
            async start(writer) {
              writer.enqueue({ type: "start" });
              try {
                await contextManager!.prepare(modelMessages, [], true);
                writer.enqueue({
                  type: "finish",
                  finishReason: "stop",
                  rawFinishReason: undefined,
                  // Summary usage is accounted separately below; no answer was generated.
                  totalUsage: {
                    inputTokens: 0,
                    outputTokens: 0,
                    totalTokens: 0,
                    inputTokenDetails: {
                      noCacheTokens: 0,
                      cacheReadTokens: 0,
                      cacheWriteTokens: 0,
                    },
                    outputTokenDetails: { textTokens: 0, reasoningTokens: 0 },
                  },
                });
              } catch (error) {
                writer.enqueue(
                  abortSignal.aborted
                    ? { type: "abort" }
                    : { type: "error", error },
                );
              } finally {
                writer.close();
              }
            },
          }),
        }
      : toolsEnabled
        ? await new ToolLoopAgent<never, ToolSet>({
            model,
            experimental_download: rejectAttachmentDownloads,
            instructions,
            tools: agentTools,
            toolOrder,
            stopWhen: interactiveUiOffered
              ? [isStepCount(50), hasSuccessfulOpenUI]
              : isStepCount(50),
            toolChoice: "auto",
            prepareStep,
            providerOptions: requestProviderOptions,
            ...(streamInclude ? { include: streamInclude } : {}),
          }).stream({ messages: modelMessages, abortSignal })
        : await new ToolLoopAgent<never, Record<string, never>>({
            model,
            experimental_download: rejectAttachmentDownloads,
            instructions,
            prepareStep,
            providerOptions: requestProviderOptions,
            ...(streamInclude ? { include: streamInclude } : {}),
          }).stream({ messages: modelMessages, abortSignal });

    if (
      !temporary &&
      !manualCompaction &&
      !options.unattended &&
      (existingChat?.title ?? null) === null
    ) {
      // The reply does not wait for the title: a slow title model would keep
      // a finished reply open. Clients ask for the chat list again until the
      // title lands.
      void ensureChatTitle({
        chatId,
        userId,
        fallbackModelConfig: modelConfig,
      });
    }

    const streamHeaders = new Headers();
    streamHeaders.set("Content-Encoding", "none");
    let emitInferenceActivity:
      ((activity: InferenceActivity) => void) | undefined;
    const observedStream = bridgeToolStream(observeChatStream(
      result.stream as ReadableStream<TextStreamPart<ToolSet>>,
      {
        onFirstToken() {
          firstTokenAt ??= Date.now();
        },
        onFinishStep(usage) {
          lastStepUsage = usage;
          const cost = estimateGenerationCost({
            providerId: modelConfig.providerId,
            model: modelConfig.model,
            usage,
            pricing: modelConfig.pricing,
            cacheWriteTtl:
              promptCacheStrategy?.kind === "anthropic"
                ? (promptCacheStrategy.cacheControl.ttl ?? "5m")
                : undefined,
          });
          if (cost) {
            stepCosts.push(cost);
          } else {
            hasUnpricedStep = true;
          }
        },
        onInferenceActivity(activity) {
          emitInferenceActivity?.(activity);
        },
        onError(error) {
          if (streamError === null) {
            streamError = error;
            console.error("[chat-stream]", error);
          }
        },
        onDone() {
          void mcpBinding?.release();
        },
      },
    ), bridgedToolNames);
    const convertedUiStream = toUIMessageStream({
      stream: observedStream,
      tools: toolsEnabled ? agentTools : undefined,
      sendReasoning: true,
      // A compact-only operation appends a marker rather than continuing the
      // last assistant answer (the SDK's default when history ends in one).
      originalMessages: manualCompaction ? undefined : messages,
      generateMessageId: () => crypto.randomUUID(),
      // This formatter also receives ordinary tool-error parts. Fatal provider
      // errors are recorded by observeChatStream before conversion.
      onError: streamErrorText,
      messageMetadata: ({ part }) => {
        if (part.type === "start" && manualCompaction)
          return { contextStatus: "manual-compacting" };
        // A routed reply names its model from its first event on. A reply a
        // router began and another model continues no longer names one.
        const routing = routed
          ? { routing: routed.routing }
          : continueMessage && readMessageRouting(continueMessage)
            ? { routing: null }
            : undefined;
        if (part.type === "start" && imageGeneration)
          return { imageGeneration, ...routing };
        if (part.type === "start") return routing;
        // A step that follows a compaction says so at once, so the transcript
        // marks it while the reply is still streaming.
        if (part.type === "start-step") {
          if (
            !contextManager?.status ||
            contextManager.compaction === reportedCompaction
          )
            return undefined;
          reportedCompaction = contextManager.compaction;
          return {
            contextStatus: contextManager.status,
            contextCompaction: contextManager.compaction,
          };
        }
        if (part.type !== "finish") return undefined;

        const finishedAt = Date.now();
        const outputTokens = part.totalUsage.outputTokens;
        const contextUsage = lastStepUsage ?? part.totalUsage;
        const stepInputTokens = contextUsage.inputTokens;
        const stepOutputTokens = contextUsage.outputTokens;
        const contextTokens =
          stepInputTokens === undefined && stepOutputTokens === undefined
            ? undefined
            : (stepInputTokens ?? 0) + (stepOutputTokens ?? 0);
        const generationMs =
          firstTokenAt === null ? undefined : finishedAt - firstTokenAt;
        const stats: MessageStats = {
          contextTokens,
          contextWindow,
          cacheReadTokens: part.totalUsage.inputTokenDetails.cacheReadTokens,
          cacheWriteTokens: part.totalUsage.inputTokenDetails.cacheWriteTokens,
          uncachedInputTokens: part.totalUsage.inputTokenDetails.noCacheTokens,
          responseTokens: outputTokens,
          totalTokens: part.totalUsage.totalTokens,
          ttftMs: firstTokenAt === null ? undefined : firstTokenAt - startedAt,
          tps:
            outputTokens === undefined ||
            generationMs === undefined ||
            generationMs <= 0
              ? undefined
              : outputTokens / (generationMs / 1000),
          finishReason: part.finishReason,
          providerLabel: provider.label,
          providerIconId: provider.iconId ?? undefined,
          model: modelConfig.model,
          modelIconId,
        };

        const tokenUsage = [
          part.totalUsage.inputTokens,
          part.totalUsage.inputTokenDetails.noCacheTokens,
          part.totalUsage.outputTokens,
          part.totalUsage.inputTokenDetails.cacheReadTokens,
          part.totalUsage.inputTokenDetails.cacheWriteTokens,
          part.totalUsage.totalTokens,
        ];
        if (tokenUsage.some((value) => value !== undefined)) {
          const sum = (
            read: (usage: LanguageModelUsage) => number | undefined,
          ) => {
            const values = [part.totalUsage, ...summaryUsages]
              .map(read)
              .filter((value): value is number => value !== undefined);
            return values.length
              ? values.reduce((a, b) => a + b, 0)
              : undefined;
          };
          const estimatedCost =
            stepCosts.length > 0 || hasUnpricedStep
              ? hasUnpricedStep
                ? null
                : sumEstimatedGenerationCosts(stepCosts)
              : estimateGenerationCost({
                  providerId: modelConfig.providerId,
                  model: modelConfig.model,
                  usage: part.totalUsage,
                  pricing: modelConfig.pricing,
                  cacheWriteTtl:
                    promptCacheStrategy?.kind === "anthropic"
                      ? (promptCacheStrategy.cacheControl.ttl ?? "5m")
                      : undefined,
                });
          completedGenerationUsage = {
            occurredAt: new Date(finishedAt),
            providerId: modelConfig.providerId,
            model: modelConfig.model,
            inputTokens: sum((usage) => usage.inputTokens),
            uncachedInputTokens: sum(
              (usage) => usage.inputTokenDetails.noCacheTokens,
            ),
            outputTokens: sum((usage) => usage.outputTokens),
            cacheReadTokens: sum(
              (usage) => usage.inputTokenDetails.cacheReadTokens,
            ),
            cacheWriteTokens: sum(
              (usage) => usage.inputTokenDetails.cacheWriteTokens,
            ),
            totalTokens: sum((usage) => usage.totalTokens),
            finishReason: part.finishReason,
            ...(estimatedCost ?? {}),
          };
        } else {
          completedGenerationUsage = undefined;
        }

        return {
          ...(!manualCompaction ? { stats, ...routing } : {}),
          ...(contextCheckpoint ? { contextCheckpoint } : {}),
          ...(contextManager?.status
            ? { contextStatus: contextManager.status }
            : {}),
          ...(contextManager?.compaction
            ? { contextCompaction: contextManager.compaction }
            : {}),
          ...(!manualCompaction &&
          contextManager &&
          contextManager.estimatedInputTokens > 0
            ? {
                contextEstimate: {
                  modelConfigId: modelConfig.id,
                  model: modelConfig.model,
                  estimatedInputTokens: contextManager.estimatedInputTokens,
                  inputTokens: stepInputTokens,
                },
              }
            : {}),
          ...(imageGeneration ? { imageGeneration } : {}),
        };
      },
      onEnd: async ({ responseMessage, isAborted }) => {
        if (temporary) return;
        // Completed images, document versions and files from code runs are
        // durable results even if the subsequent language model step fails.
        // Preserve them while discarding broken text fragments.
        const savedParts = streamError
          ? [
              ...(continueMessage?.parts ?? []),
              ...responseMessage.parts
                .slice(continueMessage?.parts.length ?? 0)
                .filter((part) =>
                  (isImageToolPart(part) &&
                    part.state === "output-available" &&
                    Array.isArray(part.output?.images) &&
                    part.output.images.some(isGeneratedImage)) ||
                  (isDocumentToolPart(part) &&
                    part.state === "output-available" &&
                    isDocumentOutput(part.output)) ||
                  (isCodeExecutionPart(part) &&
                    codeExecutionFiles(part).length > 0),
                ),
            ]
          : responseMessage.parts;
        const savedMetadata = streamError && continueMessage
          ? continueMessage.metadata
          : responseMessage.metadata;
        const assistantMessage =
          savedParts.length > 0 ||
          (manualCompaction &&
            !streamError &&
            !isAborted &&
            contextManager?.status === "manual-compacted")
            ? {
                id: responseMessage.id,
                parts: savedParts,
                ...(savedMetadata &&
                typeof savedMetadata === "object" &&
                !Array.isArray(savedMetadata)
                  ? { metadata: savedMetadata as Record<string, unknown> }
                  : {}),
              }
            : undefined;

        try {
          const completed = completeChatStream({
            chatId,
            streamId,
            assistantMessage,
            status: streamError ? "error" : isAborted ? "aborted" : "complete",
            ...(streamError
              ? {
                  error:
                    streamError instanceof Error
                      ? streamError.message
                      : "Provider stream failed.",
                }
              : {}),
            ...(assistantMessage &&
            completedGenerationUsage &&
            !(continueMessage && streamError)
              ? { usage: completedGenerationUsage }
              : {}),
            ...(imageUsage.length > 0 ? { imageUsage } : {}),
          });
          if (
            completed &&
            !manualCompaction &&
            !streamError &&
            !isAborted &&
            assistantMessage
          ) {
            try {
              void notifyChatComplete(
                userId,
                chatId,
                streamId,
                assistantMessage.parts,
                options.unattended?.title,
              ).catch(() =>
                console.error("[push] Could not send chat notification."),
              );
            } catch {
              console.error("[push] Could not send chat notification.");
            }
          }
        } catch (error) {
          console.error("[persist-assistant]", error);
          try {
            await clearActiveStreamId(chatId, streamId);
          } catch (cleanupError) {
            console.error("[clear-active-stream]", cleanupError);
          }
        } finally {
          cancelRegistry.unregister(streamId);
        }
      },
    });
    const uiStream = createUIMessageStream({
      execute({ writer }) {
        emitContextStatus = (status) =>
          writer.write({
            type: CONTEXT_STATUS_DATA_TYPE,
            data: status,
            transient: true,
          });
        for (const status of pendingContextStatuses) emitContextStatus(status);
        emitInferenceActivity = (activity) => {
          writer.write({
            type: INFERENCE_ACTIVITY_DATA_TYPE,
            data: activity,
            transient: true,
          });
        };
        writer.merge(convertedUiStream);
      },
    });
    if (options.respond) return await options.respond(uiStream);
    if (temporary) {
      // Nothing of a temporary chat is kept, so its reply is the response
      // body and nothing else. Reading it here to the end lets the cleanup
      // above run when the client goes away.
      return createUIMessageStreamResponse({
        stream: uiStream,
        headers: streamHeaders,
        consumeSseStream: consumeStream,
      });
    }

    // A saved chat's reply belongs to no request: it is published in this
    // process and runs to its end whoever is reading. Publishing registers
    // the reply before this returns, so a reader that arrives straight after
    // finds it.
    keepReplyAlive(
      publishReply(
        streamId,
        uiStream.pipeThrough(new JsonToSseTransformStream()),
      ),
    );
    if (wantsReplyReceipt(req)) {
      // The client reads the reply from the stream route, and reads it again
      // from where it left off whenever its connection breaks.
      return Response.json(
        { streamId },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    // A client from before receipts reads the reply as this response's body.
    const response = replyStreamResponse(streamId);
    if (!response) throw new Error("The reply ended before it could be read.");
    return response;
  } catch (error) {
    await mcpBinding?.release();
    controller?.abort();
    if (controller) cancelRegistry.unregister(streamId);
    if (streamClaimed) {
      try {
        failChatStream({
          chatId,
          streamId,
          error: error instanceof Error ? error.message : "Generation setup failed.",
        });
      } catch (cleanupError) {
        console.error("[clear-active-stream]", cleanupError);
      }
    }
    throw error;
  }
}

function readContextCalibration(
  messages: import("ai").UIMessage[],
  modelConfigId: string,
  model: string,
): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    const metadata = messages[i].metadata as
      Record<string, unknown> | undefined;
    const estimate = metadata?.contextEstimate as
      Record<string, unknown> | undefined;
    if (
      messages[i].role === "assistant" &&
      estimate?.modelConfigId === modelConfigId &&
      estimate.model === model &&
      typeof estimate.inputTokens === "number" &&
      typeof estimate.estimatedInputTokens === "number" &&
      estimate.estimatedInputTokens > 0
    ) {
      return Math.max(1, estimate.inputTokens / estimate.estimatedInputTokens);
    }
  }
  return 1;
}

async function duplicateGenerationResponse({
  generation,
  chatId,
  requestFingerprint,
  receipt,
}: {
  generation: ChatGenerationRow;
  chatId: string;
  requestFingerprint: string;
  receipt: boolean;
}): Promise<Response> {
  if (
    generation.chatId !== chatId ||
    generation.requestFingerprint !== requestFingerprint
  ) {
    return new Response("Client request ID was already used", { status: 409 });
  }
  if (receipt) {
    // Sending the same request again is how a client that never saw the
    // answer asks whether it arrived. It gets the receipt it missed, running
    // or finished: the stream route and the generation's status say the rest.
    return Response.json(
      { streamId: generation.id },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  if (generation.status !== "running") {
    return new Response("Generation request was already completed", { status: 409 });
  }

  const response = replyStreamResponse(generation.id);
  if (response) {
    response.headers.set("X-OvertChat-Generation", "resumed");
    return response;
  }
  return new Response("Generation is already in progress", { status: 409 });
}

function observeChatStream(
  stream: ReadableStream<TextStreamPart<ToolSet>>,
  callbacks: {
    onFirstToken(): void;
    onFinishStep(usage: LanguageModelUsage): void;
    onInferenceActivity(activity: InferenceActivity): void;
    onError(error: unknown): void;
    onDone(): void;
  },
): ReadableStream<TextStreamPart<ToolSet>> {
  const reader = stream.getReader();
  let lastActivityPhase: InferenceActivity["phase"] | undefined;
  let lastGenerationActivityAt = 0;

  return new ReadableStream<TextStreamPart<ToolSet>>({
    async pull(controller) {
      try {
        const { done, value: part } = await reader.read();
        if (done) {
          callbacks.onDone();
          controller.close();
          return;
        }

        if (
          (part.type === "text-delta" || part.type === "reasoning-delta") &&
          part.text.length > 0
        ) {
          callbacks.onFirstToken();
        } else if (part.type === "finish-step") {
          callbacks.onFinishStep(part.usage);
        } else if (part.type === "raw") {
          const activity = readLlamaCppInferenceActivity(part.rawValue);
          if (activity) {
            const now = Date.now();
            const phaseChanged = activity.phase !== lastActivityPhase;
            if (
              activity.phase === "prompt" ||
              phaseChanged ||
              now - lastGenerationActivityAt >= 1_000
            ) {
              callbacks.onInferenceActivity(activity);
              lastActivityPhase = activity.phase;
              if (activity.phase === "generation") {
                lastGenerationActivityAt = now;
              }
            }
          }
        } else if (part.type === "error") {
          callbacks.onError(part.error);
        }
        controller.enqueue(part);
      } catch (error) {
        callbacks.onError(error);
        callbacks.onDone();
        controller.error(error);
      }
    },
    cancel(reason) {
      callbacks.onDone();
      return reader.cancel(reason);
    },
  });
}

/**
 * Text shown for a failed stream. Providers reject requests either with an
 * exception or with an error chunk inside the stream; both carry a message.
 */
export function streamErrorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (isRecord(error)) {
    if (typeof error.message === "string") return error.message;
    if (isRecord(error.error) && typeof error.error.message === "string") {
      return error.error.message;
    }
  }
  return "Something went wrong.";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function chatErrorResponse(error: unknown): Response {
  if (error instanceof ChatRequestError) {
    return new Response(error.message, { status: error.status });
  }
  if (isProviderConfigurationError(error)) {
    console.warn("[chat-config]", error.message);
    return new Response(`Model configuration error: ${error.message}`, {
      status: 503,
    });
  }

  console.error("[chat-route]", error);
  return new Response("Unable to start chat generation", { status: 500 });
}
