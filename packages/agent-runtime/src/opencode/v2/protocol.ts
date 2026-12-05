import type {
  AgentModel,
  AgentMode,
  AgentProviderSessionMetadata,
  AgentSessionStats,
  AgentSlashCommand,
} from "@overtchat/agent-bridge";
import type {
  AgentInfo,
  CommandInfo,
  ModelInfo,
  ModelRef,
  SessionInfo,
  SessionMessageAssistant,
  SessionMessageInfo,
  SkillInfo,
} from "@opencode/client";

export function openCodeErrorText(value: unknown): string {
  if (!value) return "OpenCode returned an unknown error.";
  if (typeof value === "string") return value;
  if (value instanceof Error) {
    const detail = Reflect.get(value, "detail");
    return typeof detail === "string" && detail ? detail : value.message;
  }
  if (typeof value === "object") {
    const message = Reflect.get(value, "message");
    if (typeof message === "string" && message) return message;
    const name = Reflect.get(value, "name");
    if (typeof name === "string" && name) return name;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function modelId(ref: Pick<ModelRef, "providerID" | "id">): string {
  return `${ref.providerID}/${ref.id}`;
}

export function parseOpenCodeModels(
  models: ModelInfo[],
  defaultModel?: Pick<ModelRef, "providerID" | "id">,
  configuredModel?: string,
): AgentModel[] {
  const defaultId = defaultModel ? modelId(defaultModel) : undefined;
  return models
    .filter((model) => model.enabled)
    .map((model) => {
      const variantIds = model.variants.map((variant) => variant.id).filter((id) => id !== "default");
      const thinkingOptions = variantIds.length
        ? [
            { id: "default", label: "Default", isDefault: true },
            ...variantIds.map((id) => ({ id, label: id })),
          ]
        : undefined;
      const id = modelId(model);
      const cost = model.cost[0];
      const settings = model.settings as Record<string, unknown> | undefined;
      return {
        provider: "opencode" as const,
        id,
        label: model.name,
        description: [model.providerID, model.family].filter(Boolean).join(" · "),
        isDefault: configuredModel ? configuredModel === id : defaultId === id,
        metadata: { provider: model.providerID, modelId: model.modelID },
        api: model.package ?? "",
        baseUrl: typeof settings?.baseURL === "string" ? settings.baseURL : "",
        reasoning: thinkingOptions !== undefined,
        input: ["text", ...(model.capabilities.input.includes("image") ? (["image"] as const) : [])],
        contextWindow: model.limit.context || null,
        maxTokens: model.limit.output || null,
        ...(thinkingOptions ? { thinkingOptions, defaultThinkingOptionId: "default" } : {}),
        cost: {
          input: cost?.input ?? 0,
          output: cost?.output ?? 0,
          cacheRead: cost?.cache.read ?? 0,
          cacheWrite: cost?.cache.write ?? 0,
        },
      };
    });
}

export function parseOpenCodeModes(agents: AgentInfo[]): AgentMode[] {
  return agents
    .filter((agent) => !agent.hidden && agent.mode !== "subagent")
    // OpenCode addresses an agent by its ID; the name is only for display.
    .map((agent) => ({
      id: agent.id,
      label: (agent.name || agent.id)
        .replace(/[-_]+/gu, " ")
        .replace(/\b\w/gu, (letter) => letter.toUpperCase()),
      description: agent.description ?? `Use the ${agent.name || agent.id} OpenCode agent.`,
    }));
}

/**
 * OpenCode 2 lists skills apart from commands. A skill is offered under its
 * ID, which is what a prompt attaches it by, unless a command has that name.
 */
export function parseOpenCodeCommands(
  commands: CommandInfo[],
  skills: Pick<SkillInfo, "id" | "description">[] = [],
): AgentSlashCommand[] {
  const names = new Set(commands.map((command) => command.name));
  return [
    ...commands.map((command) => ({
      name: command.name,
      ...(command.description ? { description: command.description } : {}),
      source: "custom" as const,
    })),
    ...skills
      .filter((skill) => !names.has(skill.id))
      .map((skill) => ({
        name: skill.id,
        ...(skill.description ? { description: skill.description } : {}),
        source: "skill" as const,
      })),
  ];
}

/**
 * One piece of an assistant reply: a run of text or reasoning, or a tool
 * call. OpenCode 2 has no persistent per-part identity to update in place the
 * way OpenCode 1's parts did; this is the shape both a live reply (built up
 * from `session.text.*` / `session.reasoning.*` / `session.tool.*` events)
 * and a materialized history message (`SessionMessageAssistant.content`)
 * project through the same function.
 */
export type OpenCodeSegment =
  | { kind: "text" | "reasoning"; text: string }
  | {
      kind: "tool";
      id: string;
      name: string;
      input: unknown;
      state:
        | { status: "running" }
        | { status: "completed"; content: string }
        | { status: "error"; error: string };
    };

export function segmentsFromAssistantContent(message: SessionMessageAssistant): OpenCodeSegment[] {
  return message.content.map((part) => {
    if (part.type === "text") return { kind: "text", text: part.text };
    if (part.type === "reasoning") return { kind: "reasoning", text: part.text };
    const state = part.state;
    if (state.status === "completed") {
      return {
        kind: "tool",
        id: part.id,
        name: part.name,
        input: state.input,
        state: { status: "completed", content: toolContentText(state.content) },
      };
    }
    if (state.status === "error") {
      return {
        kind: "tool",
        id: part.id,
        name: part.name,
        input: state.input,
        state: { status: "error", error: openCodeErrorText(state.error) },
      };
    }
    return {
      kind: "tool",
      id: part.id,
      name: part.name,
      input: state.input,
      state: { status: "running" },
    };
  });
}

function toolContentText(content: ReadonlyArray<{ type: "text"; text: string } | { type: "file"; uri: string }> | undefined): string {
  if (!content?.length) return "";
  return content
    .map((item) => (item.type === "text" ? item.text : item.uri))
    .filter(Boolean)
    .join("\n");
}

export function projectOpenCodeSegments(
  messageId: string,
  role: "user" | "assistant",
  timestamp: number,
  segments: readonly OpenCodeSegment[],
  options: { errorMessage?: string; overtchatSubmissionId?: string; userText?: string } = {},
): unknown[] {
  if (role === "user") {
    return [
      {
        id: messageId,
        role: "user",
        content: options.userText ? [{ type: "text", text: options.userText }] : [],
        timestamp,
        ...(options.overtchatSubmissionId ? { overtchatSubmissionId: options.overtchatSubmissionId } : {}),
      },
    ];
  }
  const content = segments.map((segment, index) => {
    if (segment.kind === "tool") {
      return {
        type: "toolCall",
        id: segment.id,
        name: segment.name,
        arguments: segment.input ?? {},
      };
    }
    return {
      type: segment.kind === "reasoning" ? "thinking" : "text",
      [segment.kind === "reasoning" ? "thinking" : "text"]: segment.text,
      id: `${messageId}:${index}`,
    };
  });
  const messages: unknown[] = [
    {
      id: messageId,
      role: "assistant",
      content,
      timestamp,
      ...(options.errorMessage ? { errorMessage: options.errorMessage } : {}),
    },
  ];
  for (const segment of segments) {
    if (segment.kind !== "tool" || segment.state.status === "running") continue;
    messages.push({
      id: `result:${segment.id}`,
      role: "toolResult",
      toolCallId: segment.id,
      toolName: segment.name,
      content: [
        {
          type: "text",
          text: segment.state.status === "completed" ? segment.state.content : segment.state.error,
        },
      ],
      isError: segment.state.status === "error",
      timestamp,
    });
  }
  return messages;
}

/** The OvertChat submission a user message came from, kept in its metadata. */
export function openCodeSubmissionId(
  metadata?: SessionMessageInfo["metadata"],
): string | undefined {
  const id = metadata?.overtchatSubmissionId;
  return typeof id === "string" ? id : undefined;
}

export function projectOpenCodeMessage(message: SessionMessageInfo): unknown[] {
  if (message.type === "user") {
    return projectOpenCodeSegments(message.id, "user", message.time.created, [], {
      userText: message.text,
      overtchatSubmissionId: openCodeSubmissionId(message.metadata),
    });
  }
  if (message.type !== "assistant") return [];
  return projectOpenCodeSegments(
    message.id,
    "assistant",
    message.time.created,
    segmentsFromAssistantContent(message),
    { errorMessage: message.error ? openCodeErrorText(message.error) : undefined },
  );
}

export function projectOpenCodeMessages(messages: SessionMessageInfo[]): unknown[] {
  return messages.flatMap((message) => projectOpenCodeMessage(message));
}

export function parseOpenCodeStats(
  messages: SessionMessageInfo[],
  contextWindow?: number,
): AgentSessionStats {
  let userMessages = 0;
  let assistantMessages = 0;
  let toolCalls = 0;
  let input = 0;
  let output = 0;
  let cacheRead = 0;
  let cacheWrite = 0;
  let cost = 0;
  let contextTokens: number | null = null;
  for (const message of messages) {
    if (message.type === "user") {
      userMessages += 1;
      continue;
    }
    if (message.type === "compaction") {
      cost += ("cost" in message ? message.cost : undefined) ?? 0;
      contextTokens = null;
      continue;
    }
    if (message.type !== "assistant") continue;
    assistantMessages += 1;
    const tokens = message.tokens;
    if (tokens) {
      input += tokens.input;
      output += tokens.output + tokens.reasoning;
      cacheRead += tokens.cache.read;
      cacheWrite += tokens.cache.write;
      const messageTokens =
        tokens.input + tokens.output + tokens.reasoning + tokens.cache.read + tokens.cache.write;
      if (messageTokens > 0) contextTokens = messageTokens;
    }
    cost += message.cost ?? 0;
    toolCalls += message.content.filter((part) => part.type === "tool").length;
  }
  const total = input + output + cacheRead + cacheWrite;
  return {
    sessionFile: null,
    sessionId: null,
    userMessages,
    assistantMessages,
    toolCalls,
    toolResults: toolCalls,
    totalMessages: messages.length,
    tokens: { input, output, cacheRead, cacheWrite, total },
    cost,
    ...(contextWindow
      ? {
          contextUsage: {
            tokens: contextTokens,
            contextWindow,
            percent:
              contextTokens === null ? null : Math.min(100, (contextTokens / contextWindow) * 100),
          },
        }
      : {}),
  };
}

/**
 * Metadata for a listed session. OpenCode can only return a transcript whole
 * or newest-first, so the first prompt and the message count would cost a full
 * history per session. The list reports neither; an open session publishes
 * both from the transcript it has already loaded.
 */
export function openCodeSessionMetadata(session: SessionInfo): AgentProviderSessionMetadata {
  return {
    providerSessionId: session.id,
    providerSessionPath: session.id,
    name: session.title?.trim() || null,
    firstMessage: null,
    messageCount: 0,
    createdAt: new Date(session.time.created),
    modifiedAt: new Date(session.time.updated),
    launchConfig: {
      ...(session.model ? { model: modelId(session.model) } : {}),
      ...(session.model?.variant ? { thinkingOptionId: session.model.variant } : {}),
      ...(session.agent ? { modeId: session.agent } : {}),
    },
  };
}
