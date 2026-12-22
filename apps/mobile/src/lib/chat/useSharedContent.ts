import { i18n } from "@overtchat/shared/i18n";
import { Directory, File, Paths } from "expo-file-system";
import { router, useSegments } from "expo-router";
import * as Sharing from "expo-sharing";
import { useEffect, useEffectEvent } from "react";
import { Platform } from "react-native";
import { toastError } from "@/lib/toast";
import {
  isSharedFile,
  onShareAnnounced,
  sharedContent,
  sharedFileName,
  takeShareAnnouncement,
  type SharedContent,
  type SharedPayload,
} from "./sharedContent";

/**
 * Opens what another app shared with OvertChat (Android's share sheet) in a
 * new chat. A share waits in the native module until a signed-in user is
 * here, so one that started the app at the sign-in screen opens after it.
 * iOS has no share extension, and without one the module throws.
 */
export function useSharedContent(
  startSharedChat: (content: SharedContent) => void,
) {
  // As for a notification: a screen stacked over the drawer is closed, so
  // the chat opens in the drawer already under it.
  const stacked = useSegments().at(1);
  const overDrawer = stacked !== undefined && stacked !== "(drawer)";
  const open = useEffectEvent((content: SharedContent) => {
    startSharedChat(content);
    if (overDrawer) router.dismissTo("/chat");
    else router.navigate("/chat");
  });

  useEffect(() => {
    if (Platform.OS !== "android") return;
    // One at a time: a second look finds the payloads the first cleared.
    let queue = Promise.resolve();
    const take = () => {
      queue = queue
        .then(async () => {
          const content = await takeShare();
          if (content) open(content);
        })
        .catch(() => {});
    };
    take();
    return onShareAnnounced(take);
  }, []);
}

async function takeShare(): Promise<SharedContent | undefined> {
  const announced = takeShareAnnouncement();
  const payloads = Sharing.getSharedPayloads();
  if (payloads.length === 0) {
    // A share can arrive with nothing in it that this app reads.
    if (announced) toastError(i18n.t("chat.mobile.incomingShare.nothingToAdd"));
    return;
  }
  let resolved: readonly SharedPayload[] = payloads;
  // Only files are resolved: resolving a shared link would fetch it.
  if (payloads.some(isSharedFile)) {
    try {
      resolved = keepSharedFiles(await Sharing.getResolvedSharedPayloadsAsync());
    } catch (error) {
      Sharing.clearSharedPayloads();
      toastError(i18n.t("chat.mobile.incomingShare.readFailed"), error);
      return;
    }
  }
  Sharing.clearSharedPayloads();
  const content = sharedContent(resolved);
  if (content.refused > 0) {
    toastError(i18n.t("chat.mobile.incomingShare.refused", { count: content.refused }));
  }
  if (content.files.length === 0 && !content.text) {
    if (content.refused === 0) toastError(i18n.t("chat.mobile.incomingShare.nothingToAdd"));
    return;
  }
  return content;
}

/**
 * Resolving copies each shared file into a folder that clearing the share
 * empties, and the upload comes after that. So the copies move to a folder of
 * ours first, which holds one share at a time, under names an upload can go
 * by. A copy that could not be made is not there, and its file is left
 * without one.
 */
function keepSharedFiles(payloads: readonly SharedPayload[]): SharedPayload[] {
  const folder = new Directory(Paths.cache, "incoming-share");
  if (folder.exists) folder.delete();
  return payloads.map((payload, index) => {
    if (!isSharedFile(payload) || !payload.contentUri) return payload;
    const copy = new File(payload.contentUri);
    if (!copy.exists) return { ...payload, contentUri: null };
    // A folder each: two shared files can have the same name.
    const kept = new Directory(folder, String(index));
    kept.create({ intermediates: true });
    const name = sharedFileName(
      payload.originalName,
      payload.contentMimeType ?? payload.mimeType ?? "",
    );
    const destination = new File(kept, name);
    copy.moveSync(destination);
    return { ...payload, contentUri: destination.uri, originalName: name };
  });
}
