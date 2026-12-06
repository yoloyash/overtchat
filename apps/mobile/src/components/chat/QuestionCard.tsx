import { createContext, useContext, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import { useTranslation } from "react-i18next";
import type { UIMessage } from "ai";
import {
  MAX_QUESTION_TEXT,
  addQuestionFiles,
  answeredQuestion,
  questionAnswerError,
  questionAnswerRows,
  questionAttachments,
  questionChoices,
  questionDraftValue,
  questionFileLimit,
  questionFilesFit,
  questionUploads,
  sameQuestionFiles,
  toggleQuestionChoice,
  validQuestionValue,
  type QuestionField,
  type QuestionFile,
  type QuestionInput,
  type QuestionResponse,
  type QuestionToolPart,
  type QuestionValue,
} from "@overtchat/shared";
import { authFetch, getApiBase, uploadFile } from "@/lib/api";
import {
  DOCUMENT_PICKER_TYPES,
  matchesPickerType,
} from "@/lib/chat/attachments";
import {
  clearQuestionDraft,
  questionDraftKey,
  readQuestionDraft,
  saveQuestionDraft,
} from "@/lib/chat/question-drafts";
import { useTheme } from "@/lib/theme";

type ChatQuestions = { chatId: string; files: readonly QuestionFile[] };

export const ChatQuestionsContext = createContext<ChatQuestions | null>(null);

/**
 * The value for `ChatQuestionsContext`. It changes only when the chat or its
 * uploads do, so a streamed chunk does not re-render every question card.
 */
export function useChatQuestions(
  chatId: string,
  messages: readonly UIMessage[],
): ChatQuestions {
  const files = questionAttachments(messages);
  const [value, setValue] = useState<ChatQuestions>({ chatId, files });
  if (value.chatId !== chatId || !sameQuestionFiles(value.files, files)) {
    const next = { chatId, files };
    setValue(next);
    return next;
  }
  return value;
}

export function QuestionCard({
  part,
  streamId,
  imagesAllowed,
}: {
  part: QuestionToolPart;
  /** The waiting reply, only while this client can still answer. */
  streamId?: string;
  imagesAllowed: boolean;
}) {
  const { t } = useTranslation();
  const { colors, fonts } = useTheme();
  const chat = useContext(ChatQuestionsContext);
  const { input, output } = part;
  const draftKey =
    chat && streamId
      ? questionDraftKey(chat.chatId, streamId, part.toolCallId)
      : undefined;
  useEffect(() => {
    // A closed question no longer needs its draft. A recycled open row unmounts
    // without running this, so its draft survives FlashList recycling.
    if (draftKey && part.state !== "input-available")
      clearQuestionDraft(draftKey);
  }, [draftKey, part.state]);
  if (part.state === "input-streaming") return null;
  const answered = answeredQuestion(part);
  if (answered && input) {
    const rows = questionAnswerRows(input, answered, {
      yes: t("chat.questions.yes"),
      no: t("chat.questions.no"),
    });
    return (
      <View
        style={[
          styles.summary,
          { borderColor: colors.border, backgroundColor: colors.card },
        ]}
      >
        <View style={[styles.summaryHeader, { backgroundColor: colors.muted }]}>
          <Ionicons name="checkmark" size={18} color={colors.primary} />
          <Text
            style={[
              styles.caption,
              { color: colors.foreground, fontFamily: fonts.sansMedium },
            ]}
          >
            {t("chat.questions.answered")}
          </Text>
        </View>
        {rows.map((row) => (
          <View
            key={row.key}
            style={[styles.summaryRow, { borderColor: colors.border }]}
          >
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>
              {row.label}
            </Text>
            <Text
              selectable
              style={[
                styles.summaryValue,
                { color: colors.foreground, fontFamily: fonts.sansMedium },
              ]}
            >
              {row.value}
            </Text>
          </View>
        ))}
      </View>
    );
  }
  if (part.state === "input-available" && input && chat && streamId) {
    return (
      <QuestionEditor
        key={`${streamId}:${part.toolCallId}`}
        input={input}
        chat={chat}
        streamId={streamId}
        toolCallId={part.toolCallId}
        imagesAllowed={imagesAllowed}
      />
    );
  }
  const status =
    output?.status === "skipped"
      ? "chat.questions.skipped"
      : output?.status === "expired"
        ? "chat.questions.expired"
        : "chat.questions.closed";
  return (
    <Text style={[styles.status, { color: colors.mutedForeground }]}>
      {t(status)}
    </Text>
  );
}

function QuestionEditor({
  input,
  chat,
  streamId,
  toolCallId,
  imagesAllowed,
}: {
  input: QuestionInput;
  chat: ChatQuestions;
  streamId: string;
  toolCallId: string;
  imagesAllowed: boolean;
}) {
  const { t } = useTranslation();
  const { colors, fonts } = useTheme();
  const draftKey = questionDraftKey(chat.chatId, streamId, toolCallId);
  const [step, setStep] = useState(
    () => readQuestionDraft(draftKey)?.step ?? 0,
  );
  const [draft, setDraft] = useState<QuestionValue[][]>(
    () =>
      readQuestionDraft(draftKey)?.answers ??
      input.questions.map(({ fields }) => fields.map(() => null)),
  );
  const [uploads, setUploads] = useState<QuestionFile[]>(
    () => readQuestionDraft(draftKey)?.uploads ?? [],
  );
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState<string>();
  const question = input.questions[step];
  const previous = input.questions[step - 1];
  const next = input.questions[step + 1];
  const answers = draft.map((row) => row.map(questionDraftValue));
  const complete = question.fields.every((field, position) =>
    validQuestionValue(field, answers[step][position]),
  );
  const busy = sending || uploading || closed;
  const existingFiles = chat.files.filter(
    (file) => imagesAllowed || !file.mediaType.startsWith("image/"),
  );
  const pickerTypes = [
    ...DOCUMENT_PICKER_TYPES,
    ...(imagesAllowed ? ["image/*"] : []),
  ];

  useEffect(() => {
    saveQuestionDraft(draftKey, { step, answers: draft, uploads });
  }, [draftKey, step, draft, uploads]);

  function change(position: number, value: QuestionValue) {
    setDraft((current) =>
      current.map((row, index) =>
        index === step
          ? row.map((item, field) => (field === position ? value : item))
          : row,
      ),
    );
  }

  function move(index: number) {
    setError(undefined);
    setStep(index);
  }

  function addFiles(position: number, added: QuestionFile[]) {
    const result = addQuestionFiles(input, answers, step, position, added);
    if ("limit" in result) {
      setError(t("chat.questions.fileLimit", { count: result.limit }));
      return;
    }
    setError(undefined);
    setUploads((files) => [...files, ...added]);
    change(position, { uploads: result.uploads });
  }

  // The async handlers below use promise chains instead of try/finally, which
  // would make the React Compiler skip this component.
  async function pickFiles(position: number) {
    if (busy) return;
    const fieldLimit = questionFileLimit(question.fields[position]);
    setUploading(true);
    setError(undefined);
    await DocumentPicker.getDocumentAsync({
      multiple: fieldLimit > 1,
      copyToCacheDirectory: true,
      type: pickerTypes,
    })
      .then(async (result) => {
        if (result.canceled) return;
        const limit = questionFilesFit(
          input,
          answers,
          step,
          position,
          result.assets.length,
        );
        if (limit !== null) {
          setError(t("chat.questions.fileLimit", { count: limit }));
          return;
        }
        if (
          result.assets.some(
            (asset) =>
              !matchesPickerType(asset.mimeType, pickerTypes, asset.name),
          )
        ) {
          setError(t("chat.questions.fileType"));
          return;
        }
        const uploaded = await Promise.all(
          result.assets.map(async (asset) => {
            const file = await uploadFile({
              uri: asset.uri,
              name: asset.name,
              type: asset.mimeType ?? "application/octet-stream",
            });
            return {
              url: file.url,
              filename: file.filename ?? asset.name,
              mediaType: file.mediaType,
            };
          }),
        );
        addFiles(position, uploaded);
      })
      .catch((failure) => {
        setError(
          failure instanceof Error
            ? failure.message
            : t("chat.questions.uploadFailed"),
        );
      });
    setUploading(false);
  }

  async function send(response: QuestionResponse) {
    if (busy) return;
    setSending(true);
    setError(undefined);
    const path = `/api/chat/${encodeURIComponent(chat.chatId)}/questions`;
    await authFetch(`${getApiBase()}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ streamId, toolCallId, response }),
    })
      .then(async (result) => {
        if (result.ok) {
          clearQuestionDraft(draftKey);
          setClosed(true);
          return;
        }
        const failure = questionAnswerError(
          result.status,
          await result.json().catch(() => null),
        );
        if (failure.code === "question_closed") {
          clearQuestionDraft(draftKey);
          setClosed(true);
        }
        setError(failure.message);
      })
      .catch(() => {
        setError(t("chat.questions.failed"));
      });
    setSending(false);
  }

  const submitLabel = next
    ? "chat.questions.next"
    : previous
      ? "chat.questions.sendAll"
      : "chat.questions.send";

  return (
    <View
      style={[
        styles.editor,
        { borderColor: colors.border, backgroundColor: colors.card },
      ]}
    >
      <View style={[styles.editorHeader, { borderColor: colors.border }]}>
        <Ionicons
          name="chatbubble-outline"
          size={18}
          color={colors.mutedForeground}
        />
        <Text
          style={[
            styles.caption,
            styles.grow,
            { color: colors.foreground, fontFamily: fonts.sansMedium },
          ]}
        >
          {t("chat.questions.title")}
        </Text>
        {input.questions.length > 1 && (
          <Text style={[styles.caption, { color: colors.mutedForeground }]}>
            {t("chat.questions.progress", {
              current: step + 1,
              total: input.questions.length,
            })}
          </Text>
        )}
      </View>
      <View style={styles.body}>
        <Text
          accessibilityRole="header"
          style={[
            styles.title,
            { color: colors.foreground, fontFamily: fonts.sansSemiBold },
          ]}
        >
          {question.title}
        </Text>
        {!!question.description && (
          <Text style={[styles.description, { color: colors.mutedForeground }]}>
            {question.description}
          </Text>
        )}
        {question.fields.map((field, position) => (
          <QuestionControl
            key={`${step}-${position}`}
            field={field}
            value={draft[step][position]}
            showLabel={question.fields.length > 1 || !isChoiceField(field)}
            disabled={busy}
            uploads={uploads}
            existingFiles={existingFiles}
            onChange={(value) => change(position, value)}
            onPick={() => void pickFiles(position)}
            onAddFile={(file) => addFiles(position, [file])}
          />
        ))}
        {!!error && (
          <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
            {error}
          </Text>
        )}
        {(uploading || sending || (closed && !error)) && (
          <Text
            accessibilityLiveRegion="polite"
            style={{ color: colors.mutedForeground }}
          >
            {t(uploading ? "chat.questions.uploading" : "chat.questions.sending")}
          </Text>
        )}
      </View>
      {(previous || next) && (
        <View style={[styles.neighbors, { borderColor: colors.border }]}>
          {previous && (
            <Neighbor
              label={t("chat.questions.previousQuestion")}
              title={previous.title}
            />
          )}
          {next && (
            <Neighbor
              label={t("chat.questions.nextQuestion")}
              title={next.title}
              alignRight={Boolean(previous)}
            />
          )}
        </View>
      )}
      <View style={styles.actions}>
        {previous && (
          <Action
            label={t("chat.questions.back")}
            disabled={busy}
            onPress={() => move(step - 1)}
          />
        )}
        <View style={styles.grow} />
        <Action
          label={t("chat.questions.skip")}
          disabled={busy}
          onPress={() => void send({ status: "skipped" })}
        />
        <Action
          primary
          label={t(submitLabel)}
          disabled={busy || !complete}
          onPress={() => {
            if (next) move(step + 1);
            else void send({ status: "answered", answers });
          }}
        />
      </View>
    </View>
  );
}

function isChoiceField(field: QuestionField): boolean {
  return (
    field.type === "select" ||
    field.type === "multiselect" ||
    field.type === "boolean"
  );
}

function QuestionControl({
  field,
  value,
  showLabel,
  disabled,
  uploads,
  existingFiles,
  onChange,
  onPick,
  onAddFile,
}: {
  field: QuestionField;
  value: QuestionValue;
  showLabel: boolean;
  disabled: boolean;
  uploads: readonly QuestionFile[];
  existingFiles: readonly QuestionFile[];
  onChange: (value: QuestionValue) => void;
  onPick: () => void;
  onAddFile: (file: QuestionFile) => void;
}) {
  const { t } = useTranslation();
  const { colors, fonts } = useTheme();
  const [showFiles, setShowFiles] = useState(false);
  const label = field.optional
    ? `${field.label} (${t("chat.questions.optional")})`
    : field.label;
  const inputStyle = [
    styles.input,
    { color: colors.foreground, borderColor: colors.border },
  ];
  const legend = (showLabel || field.optional) && (
    <Text
      style={[
        styles.legend,
        { color: colors.foreground, fontFamily: fonts.sansMedium },
      ]}
    >
      {label}
    </Text>
  );
  const description = !!field.description && (
    <Text style={[styles.fieldDescription, { color: colors.mutedForeground }]}>
      {field.description}
    </Text>
  );

  if (isChoiceField(field)) {
    const selection = questionChoices(value);
    const multiple = field.type === "multiselect";
    const options: { label: string; description?: string }[] =
      field.type === "boolean"
        ? [{ label: t("chat.questions.yes") }, { label: t("chat.questions.no") }]
        : (field.options ?? []);
    return (
      <View style={styles.field}>
        {legend}
        {description}
        {options.map((option, index) => (
          <Choice
            key={index}
            label={option.label}
            description={option.description}
            checked={
              field.type === "boolean"
                ? value === (index === 0)
                : (selection?.choices.includes(index) ?? false)
            }
            multiple={multiple}
            disabled={disabled}
            onPress={() =>
              onChange(
                field.type === "boolean"
                  ? index === 0
                  : toggleQuestionChoice(field, value, index),
              )
            }
          />
        ))}
        {field.allowOther && field.type !== "boolean" && (
          <Choice
            label={t("chat.questions.ownAnswer")}
            checked={selection?.other !== undefined}
            multiple={multiple}
            disabled={disabled}
            onPress={() => onChange(toggleQuestionChoice(field, value, "other"))}
          />
        )}
        {selection?.other !== undefined && (
          <TextInput
            accessibilityLabel={t("chat.questions.ownAnswer")}
            style={inputStyle}
            maxLength={MAX_QUESTION_TEXT}
            editable={!disabled}
            value={selection.other}
            onChangeText={(text) => onChange({ ...selection, other: text })}
            multiline
          />
        )}
        {field.optional && value !== null && (
          <Action
            label={t("chat.questions.skip")}
            disabled={disabled}
            onPress={() => onChange(null)}
          />
        )}
      </View>
    );
  }

  if (field.type === "file") {
    const selected = questionUploads(value);
    const available = existingFiles.filter(
      (file) => !selected.includes(file.url),
    );
    const pickLabel =
      questionFileLimit(field) > 1
        ? "chat.questions.selectFiles"
        : selected.length
          ? "chat.questions.replaceFile"
          : "chat.questions.selectFile";
    return (
      <View style={styles.field}>
        {legend}
        {description}
        <Action label={t(pickLabel)} disabled={disabled} onPress={onPick} />
        {available.length > 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showFiles }}
            disabled={disabled}
            onPress={() => setShowFiles((shown) => !shown)}
            style={styles.disclosure}
          >
            <Text style={{ color: colors.mutedForeground }}>
              {t("chat.questions.fromChat")}
            </Text>
          </Pressable>
        )}
        {showFiles &&
          available.map((file) => (
            <Action
              key={file.url}
              label={file.filename}
              disabled={disabled}
              onPress={() => onAddFile(file)}
            />
          ))}
        {selected.map((url) => {
          const filename =
            [...uploads, ...existingFiles].find((item) => item.url === url)
              ?.filename ?? "";
          return (
            <View
              key={url}
              style={[styles.selectedFile, { borderColor: colors.border }]}
            >
              <Text style={[styles.grow, { color: colors.foreground }]}>
                {filename}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("chat.questions.removeFile", { filename })}
                disabled={disabled}
                onPress={() =>
                  onChange({ uploads: selected.filter((item) => item !== url) })
                }
                style={styles.removeFile}
              >
                <Ionicons name="close" size={18} color={colors.foreground} />
              </Pressable>
            </View>
          );
        })}
      </View>
    );
  }

  return (
    <View style={styles.field}>
      {legend}
      {description}
      <TextInput
        accessibilityLabel={label}
        editable={!disabled}
        value={typeof value === "string" ? value : ""}
        style={inputStyle}
        onChangeText={onChange}
        maxLength={MAX_QUESTION_TEXT}
        multiline
      />
    </View>
  );
}

function Choice({
  label,
  description,
  checked,
  multiple,
  disabled,
  onPress,
}: {
  label: string;
  description?: string;
  checked: boolean;
  multiple: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const { colors, fonts } = useTheme();
  const icon = multiple
    ? checked
      ? "checkbox"
      : "square-outline"
    : checked
      ? "radio-button-on"
      : "radio-button-off";
  return (
    <Pressable
      accessibilityRole={multiple ? "checkbox" : "radio"}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.choice,
        {
          borderColor: checked ? colors.ring : colors.border,
          backgroundColor: checked ? colors.accent : colors.card,
        },
      ]}
    >
      <Ionicons
        name={icon}
        size={22}
        color={checked ? colors.primary : colors.mutedForeground}
      />
      <View style={styles.choiceText}>
        <Text
          style={[
            styles.legend,
            { color: colors.foreground, fontFamily: fonts.sansMedium },
          ]}
        >
          {label}
        </Text>
        {!!description && (
          <Text
            style={[styles.fieldDescription, { color: colors.mutedForeground }]}
          >
            {description}
          </Text>
        )}
      </View>
    </Pressable>
  );
}

function Neighbor({
  label,
  title,
  alignRight,
}: {
  label: string;
  title: string;
  alignRight?: boolean;
}) {
  const { colors } = useTheme();
  const textAlign = alignRight ? "right" : "left";
  return (
    <View style={styles.neighbor}>
      <Text
        style={[styles.neighborLabel, { textAlign, color: colors.mutedForeground }]}
      >
        {label}
      </Text>
      <Text style={[styles.neighborTitle, { textAlign, color: colors.foreground }]}>
        {title}
      </Text>
    </View>
  );
}

function Action({
  label,
  primary,
  disabled,
  onPress,
}: {
  label: string;
  primary?: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const { colors, fonts } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.action,
        {
          opacity: disabled ? 0.55 : 1,
          backgroundColor: primary ? colors.primary : colors.muted,
        },
      ]}
    >
      <Text
        style={[
          styles.actionText,
          {
            color: primary ? colors.primaryForeground : colors.foreground,
            fontFamily: fonts.sansMedium,
          },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  caption: { fontSize: 13 },
  status: { padding: 12 },
  summary: { borderWidth: 1, borderRadius: 13, overflow: "hidden" },
  summaryHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  summaryRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 10,
    borderTopWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  summaryLabel: { flex: 1 },
  summaryValue: { flex: 2 },
  editor: { borderWidth: 1, borderRadius: 16 },
  editorHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  body: { gap: 14, padding: 16 },
  title: { fontSize: 18, lineHeight: 24 },
  description: { fontSize: 15, lineHeight: 21 },
  neighbors: {
    flexDirection: "row",
    gap: 18,
    marginHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  neighbor: { flex: 1, minWidth: 0, gap: 3 },
  neighborLabel: { fontSize: 12, lineHeight: 16 },
  neighborTitle: { fontSize: 13, lineHeight: 18 },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingTop: 4,
    paddingBottom: 12,
  },
  field: { gap: 8 },
  legend: { fontSize: 15, lineHeight: 20 },
  fieldDescription: { fontSize: 13, lineHeight: 18 },
  input: {
    minHeight: 48,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    fontSize: 15,
  },
  disclosure: { minHeight: 48, justifyContent: "center", paddingHorizontal: 4 },
  selectedFile: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingLeft: 8,
    borderWidth: 1,
    borderRadius: 8,
  },
  removeFile: { padding: 12 },
  choice: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 11,
    borderWidth: 1,
  },
  choiceText: { flex: 1, gap: 2 },
  action: {
    minHeight: 48,
    minWidth: 76,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  actionText: { fontSize: 15 },
});
