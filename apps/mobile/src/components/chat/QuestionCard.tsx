import { createContext, useContext, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import { useTranslation } from "react-i18next";
import {
  MAX_QUESTION_FILES,
  MAX_QUESTION_TEXT,
  questionAnswerErrorKey,
  questionAnswerRows,
  questionDraftValue,
  questionFileLimit,
  toggleQuestionChoice,
  updateQuestionFiles,
  validQuestionValue,
  type QuestionDraftValue,
  type QuestionField,
  type QuestionFile,
  type QuestionInput,
  type QuestionResponse,
  type QuestionToolPart,
} from "@overtchat/shared";
import { authFetch, getApiBase, uploadFile } from "@/lib/api";
import { useTheme } from "@/lib/theme";
import { QuestionDatePicker } from "./QuestionDatePicker";

export const ChatQuestionsContext = createContext<{ chatId: string; files: readonly QuestionFile[] } | null>(null);

export function QuestionCard({ part, streamId, imagesAllowed }: {
  part: QuestionToolPart;
  streamId?: string;
  imagesAllowed: boolean;
}) {
  const { t, i18n } = useTranslation();
  const { colors, fonts } = useTheme();
  const chat = useContext(ChatQuestionsContext);
  if (part.state === "input-streaming") return null;
  if (part.output?.status === "answered" && part.input) {
    const rows = questionAnswerRows(part.input, part.output, {
      yes: t("chat.questions.yes"), no: t("chat.questions.no"), locale: i18n.resolvedLanguage,
    });
    return (
      <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 13, backgroundColor: colors.card, overflow: "hidden" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.muted, paddingHorizontal: 14, paddingVertical: 12 }}>
          <Ionicons name="checkmark" size={18} color={colors.primary} />
          <Text style={{ color: colors.foreground, fontFamily: fonts.sansMedium, fontSize: 13 }}>{t("chat.questions.answered")}</Text>
        </View>
        {rows.map((row) => <View key={row.key} style={{ flexDirection: "row", alignItems: "baseline", gap: 10,
          borderTopWidth: 1, borderColor: colors.border, paddingVertical: 10, paddingHorizontal: 14 }}>
          <Text style={{ flex: 1, color: colors.mutedForeground }}>{row.label}</Text>
          <Text style={{ flex: 2, color: colors.foreground, fontFamily: fonts.sansMedium }} selectable>{row.value}</Text>
        </View>)}
      </View>
    );
  }
  if (part.state === "input-available" && part.input && chat && streamId) {
    return <QuestionEditor key={`${streamId}:${part.toolCallId}`} input={part.input} chat={chat}
      streamId={streamId} toolCallId={part.toolCallId} imagesAllowed={imagesAllowed} />;
  }
  return <Text style={{ color: colors.mutedForeground, padding: 12 }}>
    {t(part.output?.status === "skipped" ? "chat.questions.skipped"
      : part.output?.status === "expired" ? "chat.questions.expired" : "chat.questions.closed")}
  </Text>;
}

function QuestionEditor({ input, chat, streamId, toolCallId, imagesAllowed }: {
  input: QuestionInput;
  chat: { chatId: string; files: readonly QuestionFile[] };
  streamId: string;
  toolCallId: string;
  imagesAllowed: boolean;
}) {
  const { t } = useTranslation();
  const { colors, fonts } = useTheme();
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<QuestionDraftValue[][]>(() => input.questions.map(({ fields }) => fields.map(() => null)));
  const [uploads, setUploads] = useState<QuestionFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState<string>();
  const question = input.questions[step];
  const previous = input.questions[step - 1];
  const next = input.questions[step + 1];
  const answers = draft.map((row) => row.map(questionDraftValue));
  const complete = question.fields.every((field, position) => validQuestionValue(field, answers[step][position]));
  const busy = sending || uploading || closed;

  function change(position: number, value: QuestionDraftValue) {
    setDraft((current) => current.map((row, index) =>
      index === step ? row.map((item, field) => field === position ? value : item) : row,
    ));
  }

  function move(index: number) {
    setError(undefined);
    setStep(index);
  }

  function addFiles(position: number, added: QuestionFile[]) {
    const field = question.fields[position];
    const current = answers[step][position];
    const urls = updateQuestionFiles(field, current && typeof current === "object" && "uploads" in current ? current.uploads : [], added);
    const allUrls = new Set(answers.flatMap((row, rowIndex) => row.flatMap((value, fieldIndex) => {
      if (rowIndex === step && fieldIndex === position) return urls;
      return value && typeof value === "object" && "uploads" in value ? value.uploads : [];
    })));
    if (urls.length > questionFileLimit(field) || allUrls.size > MAX_QUESTION_FILES) {
      setError(t("chat.questions.fileLimit", { max: questionFileLimit(field) }));
      return;
    }
    setError(undefined);
    setUploads((files) => [...files, ...added]);
    change(position, { uploads: urls });
  }

  async function pickFiles(position: number) {
    if (busy) return;
    const limit = questionFileLimit(question.fields[position]);
    const types = [
      "application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.ms-excel", "text/*", ...(imagesAllowed ? ["image/*"] : []),
    ];
    setUploading(true);
    setError(undefined);
    await DocumentPicker.getDocumentAsync({ multiple: limit > 1, copyToCacheDirectory: true, type: types })
      .then(async (result) => {
        if (result.canceled) return;
        if (result.assets.length > limit) {
          setError(t("chat.questions.fileLimit", { max: limit }));
          return;
        }
        addFiles(position, await Promise.all(result.assets.map((asset) =>
          uploadFile({ uri: asset.uri, name: asset.name, type: asset.mimeType ?? "application/octet-stream" }),
        )));
      })
      .catch((failure) => {
        setError(failure instanceof Error ? failure.message : t("chat.questions.uploadFailed"));
      });
    setUploading(false);
  }

  async function send(response: QuestionResponse) {
    if (busy) return;
    setSending(true);
    setError(undefined);
    await authFetch(`${getApiBase()}/api/chat/${encodeURIComponent(chat.chatId)}/questions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ streamId, toolCallId, response }),
    })
      .then(async (result) => {
        if (result.ok) setClosed(true);
        else {
          const key = questionAnswerErrorKey(await result.json().catch(() => null));
          if (key === "chat.questions.closed") setClosed(true);
          setError(t(key));
        }
      })
      .catch(() => {
        setError(t("chat.questions.failed"));
      });
    setSending(false);
  }

  return (
    <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 16, backgroundColor: colors.card }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 12,
        borderBottomWidth: 1, borderColor: colors.border }}>
        <Ionicons name="chatbubble-outline" size={18} color={colors.mutedForeground} />
        <Text style={{ flex: 1, color: colors.foreground, fontFamily: fonts.sansMedium, fontSize: 13 }}>{t("chat.questions.title")}</Text>
        {input.questions.length > 1 && <Text style={{ color: colors.mutedForeground, fontSize: 13 }}>
          {t("chat.questions.progress", { current: step + 1, total: input.questions.length })}
        </Text>}
      </View>
      <View style={{ gap: 14, padding: 16 }}>
        <Text accessibilityRole="header" style={{ color: colors.foreground, fontFamily: fonts.sansSemiBold, fontSize: 18, lineHeight: 24 }}>
          {question.title}
        </Text>
        {!!question.description && <Text style={{ color: colors.mutedForeground, fontSize: 15, lineHeight: 21 }}>{question.description}</Text>}
        {question.fields.map((field, position) => (
          <QuestionControl key={`${step}-${position}`} field={field} value={draft[step][position]}
            showLabel={question.fields.length > 1 || field.type !== "select" && field.type !== "multiselect" && field.type !== "boolean"}
            disabled={busy} onChange={(value) => change(position, value)} uploads={uploads}
            existingFiles={chat.files.filter((file) => imagesAllowed || !file.mediaType.startsWith("image/"))}
            onPick={() => void pickFiles(position)} onAddFile={(file) => addFiles(position, [file])}
          />
        ))}
        {!!error && <Text accessibilityRole="alert" style={{ color: colors.destructive }}>{error}</Text>}
        {(sending || closed && !error || uploading) && <Text accessibilityLiveRegion="polite" style={{ color: colors.mutedForeground }}>
          {t(uploading ? "chat.questions.uploading" : "chat.questions.sending")}
        </Text>}
      </View>
      {(previous || next) && <View style={{ flexDirection: "row", gap: 18, marginHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderColor: colors.border }}>
        {previous && <Neighbor label={t("chat.questions.previousQuestion")} title={previous.title} />}
        {next && <Neighbor label={t("chat.questions.nextQuestion")} title={next.title} alignRight={Boolean(previous)} />}
      </View>}
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10,
        paddingHorizontal: 12, paddingTop: 4, paddingBottom: 12 }}>
        {previous && <Action label={t("chat.questions.back")} disabled={busy} onPress={() => move(step - 1)} />}
        <View style={{ flex: 1 }} />
        <Action label={t("chat.questions.skip")} disabled={busy} onPress={() => void send({ status: "skipped" })} />
        <Action primary label={t(next ? "chat.questions.next" : previous ? "chat.questions.sendAll" : "chat.questions.send")}
          disabled={busy || !complete} onPress={() => {
            if (next) move(step + 1);
            else void send({ status: "answered", answers });
          }} />
      </View>
    </View>
  );
}

function QuestionControl({ field, value, showLabel, disabled, uploads, existingFiles, onChange, onPick, onAddFile }: {
  field: QuestionField;
  value: QuestionDraftValue;
  showLabel: boolean;
  disabled: boolean;
  uploads: readonly QuestionFile[];
  existingFiles: readonly QuestionFile[];
  onChange: (value: QuestionDraftValue) => void;
  onPick: () => void;
  onAddFile: (file: QuestionFile) => void;
}) {
  const { t } = useTranslation();
  const { colors, fonts } = useTheme();
  const [showFiles, setShowFiles] = useState(false);
  const label = `${field.label}${field.optional ? ` (${t("chat.questions.optional")})` : ""}`;
  const inputStyle = { color: colors.foreground, minHeight: 48, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: colors.border, fontSize: 15 };
  const legend = (showLabel || field.optional) && <Text style={{ color: colors.foreground, fontFamily: fonts.sansMedium, fontSize: 15, lineHeight: 20 }}>{label}</Text>;
  const description = field.description && <Text style={{ color: colors.mutedForeground, fontSize: 13, lineHeight: 18 }}>{field.description}</Text>;
  if (field.type === "select" || field.type === "multiselect" || field.type === "boolean") {
    const selected = value && typeof value === "object" && "choices" in value ? value : null;
    const options = field.type === "boolean"
      ? [{ label: t("chat.questions.yes"), description: undefined }, { label: t("chat.questions.no"), description: undefined }]
      : field.options ?? [];
    const multiple = field.type === "multiselect";
    return (
      <View style={{ gap: 8 }}>
        {legend}
        {description}
        {options.map((option, index) => <Choice key={index} label={option.label} description={option.description}
          checked={field.type === "boolean" ? value === (index === 0) : selected?.choices.includes(index) ?? false}
          multiple={multiple} disabled={disabled}
          onPress={() => onChange(field.type === "boolean" ? index === 0 : toggleQuestionChoice(field, value, index))} />)}
        {field.allowOther && field.type !== "boolean" && <Choice label={t("chat.questions.ownAnswer")}
          checked={selected?.other !== undefined} multiple={multiple} disabled={disabled}
          onPress={() => onChange(toggleQuestionChoice(field, value, "other"))} />}
        {selected?.other !== undefined && <TextInput accessibilityLabel={t("chat.questions.ownAnswer")} style={inputStyle}
          maxLength={MAX_QUESTION_TEXT} editable={!disabled} value={selected.other}
          onChangeText={(text) => onChange({ ...selected, other: text })} multiline />}
        {field.optional && value !== null && <Action label={t("chat.questions.skip")} disabled={disabled} onPress={() => onChange(null)} />}
      </View>
    );
  }
  if (field.type === "file") {
    const selected = value && typeof value === "object" && "uploads" in value ? value.uploads : [];
    const available = existingFiles.filter((file) => !selected.includes(file.url));
    const multiple = questionFileLimit(field) > 1;
    return (
      <View style={{ gap: 8 }}>
        {legend}
        {description}
        <Action label={t(multiple ? "chat.questions.selectFiles" : selected.length ? "chat.questions.replaceFile" : "chat.questions.selectFile")}
          disabled={disabled} onPress={onPick} />
        {!!available.length && (
          <Pressable disabled={disabled} onPress={() => setShowFiles((value) => !value)}
            accessibilityRole="button" accessibilityState={{ expanded: showFiles }} style={{ minHeight: 48, justifyContent: "center", paddingHorizontal: 4 }}>
            <Text style={{ color: colors.mutedForeground }}>{t("chat.questions.fromChat")}</Text>
          </Pressable>
        )}
        {showFiles && available.map((file) => <Action key={file.url} label={file.filename}
          disabled={disabled} onPress={() => onAddFile(file)} />)}
        {selected.map((url) => {
          const filename = [...uploads, ...existingFiles].find((item) => item.url === url)?.filename ?? "";
          return (
            <View key={url} style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingLeft: 8,
              borderWidth: 1, borderColor: colors.border, borderRadius: 8 }}>
              <Text style={{ flex: 1, color: colors.foreground }}>{filename}</Text>
              <Pressable accessibilityRole="button" disabled={disabled} accessibilityLabel={t("chat.questions.removeFile", { filename })}
                onPress={() => onChange({ uploads: selected.filter((item) => item !== url) })} style={{ padding: 12 }}>
                <Ionicons name="close" size={18} color={colors.foreground} />
              </Pressable>
            </View>
          );
        })}
      </View>
    );
  }
  if (field.type === "date") {
    return (
      <View style={{ gap: 8 }}>
        {description}
        <QuestionDatePicker label={label} value={typeof value === "string" ? value : ""} disabled={disabled} onChange={onChange} />
      </View>
    );
  }
  if (field.type === "dateRange") {
    const range = value && typeof value === "object" && "start" in value ? value : { start: "", end: "" };
    return (
      <View style={{ gap: 8 }}>
        {legend}
        {description}
        <View style={{ flexDirection: "row", gap: 10 }}>
          <QuestionDatePicker label={t("chat.questions.startDate")} value={range.start} disabled={disabled}
            onChange={(start) => onChange({ ...range, start })} />
          <QuestionDatePicker label={t("chat.questions.endDate")} value={range.end} disabled={disabled}
            onChange={(end) => onChange({ ...range, end })} />
        </View>
        {range.start !== "" && range.end !== "" && range.end < range.start &&
          <Text accessibilityLiveRegion="polite" style={{ color: colors.destructive }}>{t("chat.questions.reversedDates")}</Text>}
      </View>
    );
  }
  return (
    <View style={{ gap: 8 }}>
      {legend}
      {description}
      {field.type === "text"
        ? <TextInput accessibilityLabel={label} editable={!disabled} value={typeof value === "string" ? value : ""}
            style={inputStyle} onChangeText={onChange} maxLength={MAX_QUESTION_TEXT} multiline />
        : <TextInput accessibilityLabel={label} editable={!disabled} inputMode="decimal" style={inputStyle}
            value={value && typeof value === "object" && "numberText" in value ? value.numberText : ""}
            onChangeText={(numberText) => onChange({ numberText })} />}
    </View>
  );
}

function Choice({ label, description, checked, multiple, disabled, onPress }: {
  label: string; description?: string; checked: boolean; multiple: boolean; disabled: boolean; onPress: () => void;
}) {
  const { colors, fonts } = useTheme();
  const icon = multiple ? (checked ? "checkbox" : "square-outline") : (checked ? "radio-button-on" : "radio-button-off");
  return (
    <Pressable accessibilityRole={multiple ? "checkbox" : "radio"} accessibilityState={{ checked, disabled }}
      disabled={disabled} onPress={onPress}
      style={{ minHeight: 52, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 10,
        borderRadius: 11, borderWidth: 1, borderColor: checked ? colors.ring : colors.border,
        backgroundColor: checked ? colors.accent : colors.card }}>
      <Ionicons name={icon} size={22} color={checked ? colors.primary : colors.mutedForeground} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: colors.foreground, fontFamily: fonts.sansMedium, fontSize: 15, lineHeight: 20 }}>{label}</Text>
        {!!description && <Text style={{ color: colors.mutedForeground, fontSize: 13, lineHeight: 18 }}>{description}</Text>}
      </View>
    </Pressable>
  );
}

function Neighbor({ label, title, alignRight }: { label: string; title: string; alignRight?: boolean }) {
  const { colors } = useTheme();
  const textAlign = alignRight ? "right" : "left";
  return <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
    <Text style={{ textAlign, fontSize: 12, lineHeight: 16, color: colors.mutedForeground }}>{label}</Text>
    <Text style={{ textAlign, fontSize: 13, lineHeight: 18, color: colors.foreground }}>{title}</Text>
  </View>;
}

function Action({ label, primary, disabled, onPress }: {
  label: string; primary?: boolean; disabled: boolean; onPress: () => void;
}) {
  const { colors, fonts } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      style={{ minHeight: 48, minWidth: 76, flexDirection: "row", alignItems: "center", justifyContent: "center",
        paddingHorizontal: 16, borderRadius: 10, opacity: disabled ? 0.55 : 1,
        backgroundColor: primary ? colors.primary : colors.muted }}>
      <Text style={{ color: primary ? colors.primaryForeground : colors.foreground, fontFamily: fonts.sansMedium, fontSize: 15 }}>
        {label}
      </Text>
    </Pressable>
  );
}
