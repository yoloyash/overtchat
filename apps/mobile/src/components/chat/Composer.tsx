import { ErrorNotice } from "@/components/ErrorNotice";
import { Ionicons } from "@expo/vector-icons";
import type { ImageGenerationOptions, ModelBrandIconId } from "@overtchat/shared";
import type { FileUIPart } from "ai";
import * as Haptics from "expo-haptics";
import { TextInputWrapper } from "expo-paste-input";
import { memo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import Svg, { Path } from "react-native-svg";
import { ImageOptions } from "./ImageOptions";
import { ModelBrandIcon } from "@/components/ModelBrandIcon";
import type { AttachmentMeta } from "@/lib/chat/attachments";
import { dictationErrorMessage } from "@/lib/chat/message";
import { useTheme } from "@/lib/theme";
import { toastError } from "@/lib/toast";
import { useDictation } from "@/lib/useDictation";
import { MessageQueue, type MessageQueueProps } from "./MessageQueue";
import { AttachmentChip } from "./AttachmentChip";
import {
  SlashCommandList,
  type SlashCommandRow,
  type SlashCommandSection,
} from "./SlashCommandList";
import {
  CHAT_SLASH_COMMANDS,
  CHAT_SLASH_COMMAND_GROUPS,
  chatSlashCommandQuery,
  exactChatSlashCommand,
  filterChatSlashCommands,
  type ChatSlashCommand,
  type ChatSlashCommandName,
} from "@/lib/chat/slashCommands";

const AUDIO_LINES_PATHS = [
  "M2 10v3",
  "M6 6v11",
  "M10 3v18",
  "M14 8v7",
  "M18 5v13",
  "M22 10v3",
] as const;

const SLASH_COMMAND_ICONS: Record<ChatSlashCommandName, SlashCommandRow["icon"]> = {
  search: "globe-outline",
  openui: "grid-outline",
  mcp: "server-outline",
  attach: "attach-outline",
  dictate: "mic-outline",
  compact: "contract-outline",
  model: "hardware-chip-outline",
  new: "create-outline",
  chats: "search-outline",
  settings: "settings-outline",
};

/**
 * What the slash commands need from the chat screen. A reason, when set, means
 * the command cannot run now: its row is disabled and shows the reason.
 */
export interface ComposerCommandActions {
  searchUnavailableReason?: string;
  onToggleSearch: () => void;
  openuiUnavailableReason?: string;
  onToggleOpenUI: () => void;
  /** Absent when no MCP server is set up, which leaves the command out. */
  mcp?: { unavailableReason?: string; onOpen: () => void };
  compactUnavailableReason?: string;
  onNewChat: () => void;
  onSearchChats: () => void;
  onOpenSettings: () => void;
}

/**
 * Runs a task with the busy flag up, lowering it however the task ends. It
 * lives outside the component because the React Compiler leaves a component
 * holding try/finally unoptimized.
 */
async function whileBusy<T>(setBusy: (busy: boolean) => void, task: () => Promise<T>): Promise<T> {
  setBusy(true);
  try {
    return await task();
  } finally {
    setBusy(false);
  }
}

/** A sent message loaded into the composer to be edited and sent again. */
export interface ComposerEdit {
  messageId: string;
  text: string;
}

function ComposerView({
  chatQueue,
  editing = null,
  onCancelEdit,
  voiceInstalled = false,
  voiceEligible = false,
  voiceAvailable = false,
  voiceActive = false,
  voiceUnavailableReason,
  textInputDisabled = false,
  endVoiceDisabled = false,
  onStartVoice,
  onEndVoice,
  onBeforeDictate,
  configured,
  modelLoading = false,
  streaming,
  searchAvailable,
  searchRequested,
  openuiRequested = false,
  imageOptions, imageModel, imageSupportsQuality, imageConfiguredSize, onImageOptions,
  modelLabel,
  modelIconId,
  thinkingLevelLabel,
  attachments,
  attachmentMeta,
  uploading,
  uploadError,
  isAdmin,
  onClearSearch,
  onClearOpenUI,
  onOpenModelPicker,
  onOpenAddSheet,
  commandActions,
  onRemoveAttachment,
  onDismissUploadError,
  onPasteImages,
  onSubmit,
  onStop,
}: {
  chatQueue: MessageQueueProps;
  /**
   * The message being edited. The draft is put aside meanwhile and comes back
   * once the edit is sent or cancelled.
   */
  editing?: ComposerEdit | null;
  onCancelEdit?: () => void;
  voiceInstalled?: boolean;
  voiceEligible?: boolean;
  voiceAvailable?: boolean;
  voiceActive?: boolean;
  voiceUnavailableReason?: string;
  textInputDisabled?: boolean;
  endVoiceDisabled?: boolean;
  onStartVoice?: () => void;
  onEndVoice?: () => void;
  onBeforeDictate?: () => void;
  configured: boolean;
  modelLoading?: boolean;
  streaming: boolean;
  searchAvailable: boolean;
  searchRequested: boolean;
  openuiRequested?: boolean;
  imageOptions?: ImageGenerationOptions;
  imageModel?: string | null;
  imageSupportsQuality?: boolean;
  imageConfiguredSize?: string;
  onImageOptions?: (value: ImageGenerationOptions | undefined) => void;
  modelLabel?: string;
  modelIconId?: ModelBrandIconId;
  thinkingLevelLabel?: string;
  attachments: FileUIPart[];
  attachmentMeta: Record<string, AttachmentMeta>;
  uploading: boolean;
  uploadError: string | null;
  isAdmin: boolean;
  onClearSearch: () => void;
  onClearOpenUI?: () => void;
  onOpenModelPicker: () => void;
  onOpenAddSheet: () => void;
  commandActions: ComposerCommandActions;
  onRemoveAttachment: (index: number) => void;
  onDismissUploadError: () => void;
  onPasteImages: (uris: string[]) => void;
  onSubmit: (text: string, attachments: FileUIPart[]) => void | boolean | Promise<boolean>;
  onStop: () => void;
}) {
  const { colors, radii, fonts } = useTheme();
  const { t } = useTranslation();
  const resolvedVoiceUnavailableReason =
    voiceUnavailableReason ?? t("chat.composer.unavailable.voiceUnavailable");
  const [input, setInput] = useState("");

  // Starting an edit puts the draft aside and loads the message; ending it
  // gives the draft back. Only a different message starts a new edit.
  const editingId = editing?.messageId ?? null;
  const [loadedEditId, setLoadedEditId] = useState<string | null>(null);
  const [draftAside, setDraftAside] = useState<string | null>(null);
  if (editingId !== loadedEditId) {
    setLoadedEditId(editingId);
    if (editing) {
      if (draftAside === null) setDraftAside(input);
      setInput(editing.text);
    } else if (draftAside !== null) {
      setInput(draftAside);
      setDraftAside(null);
    }
  }

  const dictation = useDictation((text) => {
    setInput((prev) => {
      const trimmed = prev.trimEnd();
      return trimmed ? `${trimmed} ${text}` : text;
    });
  });

  const [submitting, setSubmitting] = useState(false);

  function startDictation() {
    if (dictation.status !== "idle") return;
    onBeforeDictate?.();
    void dictation.start();
  }

  function toggleMic() {
    Haptics.selectionAsync().catch(() => {});
    if (dictation.status === "recording") void dictation.stop();
    else startDictation();
  }

  function openAdd() {
    Haptics.selectionAsync().catch(() => { });
    onOpenAddSheet();
  }

  function clearSearch() {
    Haptics.selectionAsync().catch(() => { });
    onClearSearch();
  }

  function openModelPicker() {
    Haptics.selectionAsync().catch(() => {});
    onOpenModelPicker();
  }

  function slashCommandUnavailableReason(name: ChatSlashCommandName) {
    if (name === "search") return commandActions.searchUnavailableReason;
    if (name === "openui") return commandActions.openuiUnavailableReason;
    if (name === "mcp") return commandActions.mcp?.unavailableReason;
    if (name === "compact") return commandActions.compactUnavailableReason;
    // The stop button takes the microphone's place while a reply is running,
    // so a recording started then could not be ended.
    if (name === "dictate" && streaming)
      return t("chat.composer.unavailable.waitForResponse");
    return undefined;
  }

  function runSlashCommand(name: ChatSlashCommandName) {
    Haptics.selectionAsync().catch(() => {});
    setInput("");
    if (name === "search") commandActions.onToggleSearch();
    else if (name === "openui") commandActions.onToggleOpenUI();
    else if (name === "mcp") commandActions.mcp?.onOpen();
    else if (name === "attach") onOpenAddSheet();
    else if (name === "dictate") startDictation();
    else if (name === "compact") void onSubmit("/compact", []);
    else if (name === "model") onOpenModelPicker();
    else if (name === "new") commandActions.onNewChat();
    else if (name === "chats") commandActions.onSearchChats();
    else commandActions.onOpenSettings();
  }

  // Voice takes what is typed as speech to send, so it has no commands.
  const slashCommands: (ChatSlashCommand & SlashCommandRow)[] =
    voiceActive || textInputDisabled
      ? []
      : CHAT_SLASH_COMMANDS.filter(
          (command) => command.name !== "mcp" || commandActions.mcp,
        ).map((command) => ({
          ...command,
          title: t(`chat.commands.items.${command.name}.title`),
          description: t(`chat.commands.items.${command.name}.description`),
          icon: SLASH_COMMAND_ICONS[command.name],
          active:
            (command.name === "search" && searchRequested) ||
            (command.name === "openui" && openuiRequested),
          unavailableReason: slashCommandUnavailableReason(command.name),
          onPress: () => runSlashCommand(command.name),
        }));

  const slashQuery = chatSlashCommandQuery(input);
  const slashMatches =
    slashQuery === null ? [] : filterChatSlashCommands(slashCommands, slashQuery);
  const slashSections: SlashCommandSection[] = CHAT_SLASH_COMMAND_GROUPS.map(
    (group) => ({
      label: t(`chat.commands.groups.${group}`),
      rows: slashMatches.filter((command) => command.group === group),
    }),
  ).filter((section) => section.rows.length > 0);

  async function submit() {
    const text = input.trim();
    if (uploading || !configured || submitting || textInputDisabled) return;
    // Sending a command typed in full runs it, as its row would. One that
    // cannot run now stays in the box, where the list says why.
    const command = exactChatSlashCommand(slashCommands, text);
    if (command) {
      if (command.unavailableReason === undefined) runSlashCommand(command.name);
      return;
    }
    if (!text && attachments.length === 0) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => { });
    const sent = await whileBusy(setSubmitting, async () => onSubmit(text, attachments));
    // A sent edit gives the draft back, which the end of the edit restores.
    if (sent !== false && !editing) setInput(current => current.trim() === text ? "" : current);
  }

  const canSend =
    (input.trim().length > 0 || attachments.length > 0) &&
    !uploading &&
    !submitting &&
    !textInputDisabled &&
    configured;
  const showVoiceButton =
    !voiceActive &&
    !streaming &&
    voiceInstalled &&
    voiceEligible &&
    !input.trim() &&
    attachments.length === 0 &&
    !uploading &&
    dictation.status === "idle";
  const showAttachmentsRow = attachments.length > 0 || uploading;

  return (
    <View style={styles.wrapper}>
      <MessageQueue {...chatQueue} />
      {dictation.error && (
        <ErrorNotice
          message={dictationErrorMessage(dictation.error, isAdmin, t)}
          onDismiss={dictation.clearError}
          action={
            dictation.error.kind === "empty" || dictation.error.kind === "other" ||
            (dictation.error.kind === "stt_unavailable" &&
              !["speech_disabled", "speech_not_configured", "speech_provider_auth"].includes(dictation.error.code ?? ""))
              ? { label: t("chat.dictation.recordAgain"), onPress: toggleMic }
              : undefined
          }
        />
      )}
      {imageOptions && onImageOptions ? <ImageOptions value={imageOptions} model={imageModel} supportsQuality={imageSupportsQuality} configuredSize={imageConfiguredSize} onChange={onImageOptions} onClose={() => onImageOptions(undefined)} /> : null}
      {uploadError && <ErrorNotice message={uploadError} onDismiss={onDismissUploadError} />}
      {slashSections.length > 0 && <SlashCommandList sections={slashSections} />}

      <View
        style={[
          styles.bar,
          {
            backgroundColor: colors.card,
            borderColor: colors.border,
            borderRadius: radii.xxl,
          },
        ]}
      >
        {editing && (
          <View style={styles.editingRow}>
            <Ionicons name="pencil" size={14} color={colors.mutedForeground} />
            <Text
              numberOfLines={1}
              style={[
                styles.editingText,
                { color: colors.mutedForeground, fontFamily: fonts.sansMedium },
              ]}
            >
              {t("chat.composer.editing.title")}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("chat.composer.editing.cancel")}
              hitSlop={8}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                onCancelEdit?.();
              }}
            >
              <Ionicons name="close" size={18} color={colors.mutedForeground} />
            </Pressable>
          </View>
        )}
        {showAttachmentsRow && (
          <View style={styles.attachRow}>
            {attachments.map((att, i) => (
              <AttachmentChip
                key={`${att.url}-${i}`}
                attachment={att}
                meta={attachmentMeta[att.url]}
                onRemove={() => onRemoveAttachment(i)}
              />
            ))}
            {uploading ? (
              <View
                style={[
                  styles.uploadingChip,
                  {
                    backgroundColor: colors.muted,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                  },
                ]}
              >
                <Ionicons
                  name="cloud-upload-outline"
                  size={16}
                  color={colors.mutedForeground}
                />
                <Text
                  style={[
                    styles.uploadingText,
                    {
                      color: colors.mutedForeground,
                      fontFamily: fonts.sansMedium,
                    },
                  ]}
                >
                  {t("common.states.uploading")}
                </Text>
              </View>
            ) : null}
          </View>
        )}

        <TextInputWrapper
          style={styles.inputWrapper}
          onPaste={(payload) => {
            if (!voiceActive && payload.type === "images") onPasteImages(payload.uris);
          }}
        >
          <TextInput
            value={input}
            onChangeText={setInput}
            editable={
              configured &&
              !textInputDisabled &&
              !submitting &&
              dictation.status !== "transcribing"
            }
            multiline
            placeholder={
              textInputDisabled
                ? t("chat.composer.resumeVoicePlaceholder")
                : configured
                  ? t("chat.mobile.composer.messagePlaceholder")
                  : modelLoading
                    ? t("chat.composer.loadingModelPlaceholder")
                    : t("chat.composer.noModelsPlaceholder")
            }
            placeholderTextColor={colors.mutedForeground}
            style={[
              styles.input,
              { color: colors.foreground, fontFamily: fonts.sansRegular },
            ]}
          />
        </TextInputWrapper>

        <View style={styles.controlsRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              searchAvailable
                ? t("chat.mobile.addToChat.title")
                : t("chat.mobile.composer.addToChatNoSearch")
            }
            accessibilityState={{ disabled: voiceActive || textInputDisabled }}
            disabled={voiceActive || textInputDisabled}
            onPress={openAdd}
            style={({ pressed }) => [
              styles.iconHitTarget,
              {
                opacity:
                  voiceActive || textInputDisabled ? 0.4 : pressed ? 0.7 : 1,
              },
            ]}
          >
            <View
              style={[
                styles.secondaryButtonSurface,
                {
                  borderColor: colors.border,
                  borderRadius: radii.pill,
                },
              ]}
            >
              <Ionicons name="add" size={19} color={colors.mutedForeground} />
            </View>
          </Pressable>

          {searchRequested && !voiceActive ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("chat.mobile.composer.turnOffSearch")}
              accessibilityState={{ selected: true }}
              onPress={clearSearch}
              style={({ pressed }) => [
                styles.iconHitTarget,
                { opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <View
                style={[
                  styles.secondaryButtonSurface,
                  {
                    backgroundColor: colors.accent,
                    borderColor: "transparent",
                    borderRadius: radii.pill,
                  },
                ]}
              >
                <Ionicons
                  name="globe-outline"
                  size={18}
                  color={colors.foreground}
                />
              </View>
            </Pressable>
          ) : null}
          {openuiRequested ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("chat.mobile.composer.turnOffOpenUI")}
              accessibilityState={{ selected: true }}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                onClearOpenUI?.();
              }}
              style={({ pressed }) => [
                styles.iconHitTarget,
                { opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <View
                style={[
                  styles.secondaryButtonSurface,
                  {
                    backgroundColor: colors.accent,
                    borderColor: "transparent",
                    borderRadius: radii.pill,
                  },
                ]}
              >
                <Ionicons
                  name="grid-outline"
                  size={18}
                  color={colors.foreground}
                />
              </View>
            </Pressable>
          ) : null}

          {modelLabel ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                thinkingLevelLabel
                  ? t("chat.mobile.composer.modelAndThinking", {
                      model: modelLabel,
                      thinking: thinkingLevelLabel,
                    })
                  : t("chat.mobile.composer.modelLabel", { model: modelLabel })
              }
              accessibilityState={{ disabled: textInputDisabled }}
              disabled={textInputDisabled}
              onPress={openModelPicker}
              style={({ pressed }) => [
                styles.modelHitTarget,
                { opacity: textInputDisabled ? 0.5 : pressed ? 0.8 : 1 },
              ]}
            >
              <View
                style={[
                  styles.modelButtonSurface,
                  {
                    backgroundColor: colors.muted,
                    borderRadius: radii.pill,
                  },
                ]}
              >
                <ModelBrandIcon
                  iconId={modelIconId}
                  color={colors.mutedForeground}
                  size={15}
                  style={styles.modelButtonIcon}
                />
                <Text
                  numberOfLines={1}
                  ellipsizeMode="tail"
                  style={[
                    styles.modelButtonLabel,
                    {
                      color: colors.foreground,
                      fontFamily: fonts.sansMedium,
                    },
                  ]}
                >
                  {modelLabel}
                </Text>
                {thinkingLevelLabel ? (
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.modelButtonThinking,
                      {
                        color: colors.mutedForeground,
                        fontFamily: fonts.sansMedium,
                      },
                    ]}
                  >
                    {thinkingLevelLabel}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          ) : null}

          <View style={styles.controlsSpacer} />

          {!voiceActive && !streaming && !canSend ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                dictation.status === "recording"
                  ? t("chat.dictation.stop")
                  : dictation.status === "transcribing"
                    ? t("chat.dictation.transcribing")
                    : t("chat.mobile.dictation.start")
              }
              disabled={dictation.status === "transcribing"}
              onPress={toggleMic}
              style={({ pressed }) => [
                styles.iconHitTarget,
                {
                  opacity:
                    dictation.status === "transcribing"
                      ? 0.6
                      : pressed
                        ? 0.7
                        : 1,
                },
              ]}
            >
              <View
                style={[
                  styles.secondaryButtonSurface,
                  {
                    backgroundColor:
                      dictation.status === "recording"
                        ? colors.destructive
                        : "transparent",
                    borderColor:
                      dictation.status === "recording"
                        ? "transparent"
                        : colors.border,
                    borderRadius: radii.pill,
                  },
                ]}
              >
                <Ionicons
                  name={dictation.status === "recording" ? "stop" : "mic"}
                  size={dictation.status === "recording" ? 15 : 19}
                  color={
                    dictation.status === "recording"
                      ? colors.background
                      : colors.mutedForeground
                  }
                />
              </View>
            </Pressable>
          ) : null}

          {streaming && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("chat.composer.stopGenerating")}
              onPress={onStop}
              style={({ pressed }) => [
                styles.iconHitTarget,
                { opacity: pressed ? 0.85 : 1 },
              ]}
            >
              <View
                style={[
                  styles.primaryButtonSurface,
                  {
                    backgroundColor: colors.secondary,
                    borderRadius: radii.pill,
                  },
                ]}
              >
                <Ionicons
                  name="stop"
                  size={15}
                  color={colors.secondaryForeground}
                />
              </View>
            </Pressable>
          )}
          {voiceActive && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("chat.composer.endVoiceSession")}
              accessibilityState={{ disabled: endVoiceDisabled }}
              disabled={endVoiceDisabled}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
                  () => {},
                );
                onEndVoice?.();
              }}
              style={({ pressed }) => [
                styles.iconHitTarget,
                {
                  opacity: endVoiceDisabled ? 0.4 : pressed ? 0.85 : 1,
                },
              ]}
            >
              <View
                style={[
                  styles.secondaryButtonSurface,
                  {
                    backgroundColor: colors.secondary,
                    borderColor: "transparent",
                    borderRadius: radii.pill,
                  },
                ]}
              >
                <Ionicons
                  name="close"
                  size={19}
                  color={colors.secondaryForeground}
                />
              </View>
            </Pressable>
          )}
          {showVoiceButton ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("chat.composer.startVoiceConversation")}
              accessibilityHint={
                !voiceAvailable ? resolvedVoiceUnavailableReason : undefined
              }
              accessibilityState={{ disabled: !voiceAvailable }}
              onPress={() => {
                if (!voiceAvailable) {
                  toastError(resolvedVoiceUnavailableReason);
                  return;
                }
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
                  () => {},
                );
                onStartVoice?.();
              }}
              style={({ pressed }) => [
                styles.iconHitTarget,
                {
                  opacity: !voiceAvailable ? 0.4 : pressed ? 0.85 : 1,
                },
              ]}
            >
              <View
                style={[
                  styles.primaryButtonSurface,
                  {
                    backgroundColor: colors.primary,
                    borderRadius: radii.pill,
                  },
                ]}
              >
                <Svg
                  accessible={false}
                  width={18}
                  height={18}
                  viewBox="0 0 24 24"
                  fill="none"
                >
                  {AUDIO_LINES_PATHS.map((d) => (
                    <Path
                      key={d}
                      d={d}
                      stroke={colors.primaryForeground}
                      strokeWidth={2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ))}
                </Svg>
              </View>
            </Pressable>
          ) : (
            (canSend || !streaming) && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  streaming ? t("chat.composer.queueMessage") : t("chat.composer.sendMessage")
                }
                accessibilityState={{
                  disabled: !canSend,
                  busy: submitting || uploading,
                }}
                disabled={!canSend}
                onPress={submit}
                style={({ pressed }) => [
                  styles.iconHitTarget,
                  {
                    opacity: !canSend ? 0.4 : pressed ? 0.85 : 1,
                  },
                ]}
              >
                <View
                  style={[
                    styles.primaryButtonSurface,
                    {
                      backgroundColor: colors.primary,
                      borderRadius: radii.pill,
                    },
                  ]}
                >
                  {submitting || uploading ? (
                    <ActivityIndicator
                      size="small"
                      color={colors.primaryForeground}
                    />
                  ) : (
                    <Ionicons
                      name="arrow-up"
                      size={19}
                      color={colors.primaryForeground}
                    />
                  )}
                </View>
              </Pressable>
            )
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: 6 },
  bar: {
    flexDirection: "column",
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 4,
  },
  editingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 8,
    paddingTop: 4,
  },
  editingText: { flex: 1, fontSize: 13 },
  attachRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    paddingHorizontal: 6,
    paddingTop: 4,
  },
  uploadingChip: {
    height: 64,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  uploadingText: { fontSize: 12 },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  inputWrapper: { alignSelf: "stretch" },
  modelHitTarget: {
    height: 48,
    maxWidth: 210,
    minWidth: 0,
    flexShrink: 1,
    justifyContent: "center",
  },
  modelButtonSurface: {
    height: 36,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
  },
  modelButtonIcon: { flexShrink: 0 },
  modelButtonLabel: { flexShrink: 1, minWidth: 0, fontSize: 13 },
  modelButtonThinking: { flexShrink: 0, fontSize: 13 },
  controlsSpacer: { flex: 1 },
  iconHitTarget: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryButtonSurface: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
  },
  primaryButtonSurface: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  input: {
    minHeight: 42,
    maxHeight: 162,
    fontSize: 16,
    lineHeight: 22,
    paddingHorizontal: 6,
    paddingTop: 10,
    paddingBottom: 10,
  },
});

/** The composer does not depend on the reply being written, so it sits out those updates. */
export const Composer = memo(ComposerView);
