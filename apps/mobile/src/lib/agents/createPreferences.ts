import * as SecureStore from "expo-secure-store";
import {
  isAgentProviderId,
  type AgentProviderId,
} from "@overtchat/agent-bridge";

/**
 * The model, permission mode and reasoning effort last chosen for each agent,
 * which a new session starts from. The same shape the web keeps in
 * `overtchat:agent-create-preferences`, stored per device.
 */
export type AgentProviderPreferences = {
  model?: string;
  mode?: string;
  thinkingByModel?: Record<string, string>;
};

export type AgentCreatePreferences = {
  providerPreferences?: Partial<
    Record<AgentProviderId, AgentProviderPreferences>
  >;
};

const KEY = "overtchat.agentCreatePreferences";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseProviderPreferences(
  value: unknown,
): AgentProviderPreferences | undefined {
  if (!isRecord(value)) return undefined;
  const { model, mode, thinkingByModel, ...rest } = value;
  if (Object.keys(rest).length) return undefined;
  if (model !== undefined && typeof model !== "string") return undefined;
  if (mode !== undefined && typeof mode !== "string") return undefined;
  if (
    thinkingByModel !== undefined &&
    (!isRecord(thinkingByModel) ||
      !Object.values(thinkingByModel).every((level) => typeof level === "string"))
  )
    return undefined;
  return {
    ...(model !== undefined ? { model } : {}),
    ...(mode !== undefined ? { mode } : {}),
    ...(thinkingByModel !== undefined
      ? { thinkingByModel: thinkingByModel as Record<string, string> }
      : {}),
  };
}

/** Reads stored preferences; anything malformed resets them, as on the web. */
export function parseAgentCreatePreferences(
  value: unknown,
): AgentCreatePreferences {
  if (!isRecord(value)) return {};
  const { providerPreferences, ...rest } = value;
  if (Object.keys(rest).length) return {};
  if (providerPreferences === undefined) return {};
  if (!isRecord(providerPreferences)) return {};
  const parsed: Partial<Record<AgentProviderId, AgentProviderPreferences>> = {};
  for (const [provider, preferences] of Object.entries(providerPreferences)) {
    if (!isAgentProviderId(provider)) return {};
    const entry = parseProviderPreferences(preferences);
    if (!entry) return {};
    parsed[provider] = entry;
  }
  return { providerPreferences: parsed };
}

export function mergeAgentProviderPreferences({
  preferences,
  provider,
  updates,
}: {
  preferences: AgentCreatePreferences;
  provider: AgentProviderId;
  updates: Partial<AgentProviderPreferences>;
}): AgentCreatePreferences {
  const existing = preferences.providerPreferences?.[provider] ?? {};
  return {
    ...preferences,
    providerPreferences: {
      ...preferences.providerPreferences,
      [provider]: {
        ...existing,
        ...updates,
        ...(updates.thinkingByModel
          ? {
              thinkingByModel: {
                ...existing.thinkingByModel,
                ...updates.thinkingByModel,
              },
            }
          : {}),
      },
    },
  };
}

function read(): AgentCreatePreferences {
  try {
    return parseAgentCreatePreferences(
      JSON.parse(SecureStore.getItem(KEY) ?? "{}"),
    );
  } catch {
    return {};
  }
}

export function readAgentProviderPreferences(
  provider: AgentProviderId,
): AgentProviderPreferences | undefined {
  return read().providerPreferences?.[provider];
}

/** Remembers a choice for the next session. Failing to store it is harmless. */
export function rememberAgentProviderPreferences(
  provider: AgentProviderId,
  updates: Partial<AgentProviderPreferences>,
) {
  try {
    SecureStore.setItem(
      KEY,
      JSON.stringify(
        mergeAgentProviderPreferences({
          preferences: read(),
          provider,
          updates,
        }),
      ),
    );
  } catch {
    // The choice still applies to this session; only its memory is lost.
  }
}
