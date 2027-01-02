"use client";

import { useCallback, useMemo } from "react";
import {
  chosenImageModel,
  imageModelOptions,
  type ImageCapability,
  type ImageModelOption,
} from "@overtchat/shared";
import { useLocalStorage } from "@/lib/useLocalStorage";

const STORAGE_KEY = "overtchat_chat_image_models";
/** Picks are kept for this many chats, the ones picked in longest ago going first. */
const MAX_REMEMBERED_CHATS = 200;

/** Signing out leaves no record on the device of which chats picked what. */
export function clearChatImageModels(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage that cannot be reached holds nothing to clear.
  }
}

/**
 * The image model a chat creates with. A pick is remembered for the chat on
 * this device and sent with each of its messages, so a later edit runs on the
 * same model as the image it changes.
 */
export function useChatImageModel(
  chatId: string,
  capability: ImageCapability | undefined,
  /** The image model the chat's model prefers, used until one is picked. */
  preferredId?: string,
): {
  models: ImageModelOption[];
  model: ImageModelOption | undefined;
  /** Set once a model was picked for this chat and is still offered. */
  pickedId: string | undefined;
  pick: (modelId: string) => void;
} {
  const [picks, setPicks] = useLocalStorage<Record<string, string>>(
    STORAGE_KEY,
    {},
  );
  const models = useMemo(() => imageModelOptions(capability), [capability]);
  const picked = picks[chatId];
  const model = chosenImageModel(models, picked, preferredId);
  const pick = useCallback(
    (modelId: string) => {
      const rest = Object.entries(picks).filter(([id]) => id !== chatId);
      setPicks(
        Object.fromEntries(
          [...rest, [chatId, modelId]].slice(-MAX_REMEMBERED_CHATS),
        ),
      );
    },
    [chatId, picks, setPicks],
  );
  return {
    models,
    model,
    pickedId: picked && model?.id === picked ? picked : undefined,
    pick,
  };
}
