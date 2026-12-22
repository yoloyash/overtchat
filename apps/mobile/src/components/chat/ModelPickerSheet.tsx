import { Ionicons } from "@expo/vector-icons";
import {
  type BottomSheetBackdropProps,
  BottomSheetModal,
  BottomSheetScrollView,
  type BottomSheetScrollViewMethods,
  BottomSheetTextInput,
} from "@gorhom/bottom-sheet";
import { SheetBackdrop, SheetHandle } from "@/components/ui/SheetChrome";
import {
  compactCount,
  type ChatReasoningLevel,
  type ModelReasoningControls,
  type ModelReasoningLevel,
  type PublicModelConfig,
} from "@overtchat/shared";
import type { TFunction } from "i18next";
import * as Haptics from "expo-haptics";
import { useTranslation } from "react-i18next";
import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ModelBrandIcon } from "@/components/ModelBrandIcon";
import { modelCapabilities } from "@/lib/modelCapabilities";
import { rememberRecentModel, useRecentModelIds } from "@/lib/recentModels";
import { useTheme } from "@/lib/theme";
import {
  useModelPreferences,
  useSetDefaultModel,
} from "@/lib/queries/modelPreferences";

export interface ModelPickerSheetRef {
  present: () => void;
  dismiss: () => void;
}

const SEARCH_THRESHOLD = 7;

export const ModelPickerSheet = forwardRef<
  ModelPickerSheetRef,
  {
    models: PublicModelConfig[];
    selectedId: string | null;
    loading?: boolean;
    error?: Error | null;
    reasoningControls?: ModelReasoningControls;
    reasoningLevel: ChatReasoningLevel;
    onSelect: (id: string) => void;
    onSelectReasoningLevel: (level: ChatReasoningLevel) => void;
  }
>(function ModelPickerSheet(
  {
    models,
    selectedId,
    loading = false,
    error = null,
    reasoningControls,
    reasoningLevel,
    onSelect,
    onSelectReasoningLevel,
  },
  ref,
) {
  const { colors, radii, fonts } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const modalRef = useRef<BottomSheetModal>(null);
  const scrollRef = useRef<BottomSheetScrollViewMethods>(null);
  const [search, setSearch] = useState("");
  const [searchExpanded, setSearchExpanded] = useState(false);
  const preferences = useModelPreferences();
  const setDefault = useSetDefaultModel();
  const recentIds = useRecentModelIds();
  const defaultModelId = preferences.data?.defaultModelId;
  const sheetMaxHeight = Math.min(720, Math.round(height * 0.86));
  const ready = !loading && !error;
  const showSearch =
    ready && (models.length > SEARCH_THRESHOLD || searchExpanded);
  const searchTerm = search.trim();
  const selectedModel = models.find((model) => model.id === selectedId);
  const reasoningOptions = useMemo(
    () => reasoningOptionsForControls(reasoningControls),
    [reasoningControls],
  );
  const effectiveReasoningLevel =
    reasoningLevel === "default"
      ? reasoningControls?.defaultLevel
      : reasoningLevel;
  const showThinking = ready && reasoningOptions.length > 1;

  useImperativeHandle(ref, () => ({
    present() {
      void preferences.refetch();
      setSearch("");
      setSearchExpanded(false);
      modalRef.current?.present();
    },
    dismiss() {
      modalRef.current?.dismiss();
    },
  }));

  const filteredModels = useMemo(() => {
    if (!searchTerm) return models;
    const q = searchTerm.toLowerCase();
    return models.filter((m) =>
      [m.label, m.model, m.displayProvider].join(" ").toLowerCase().includes(q),
    );
  }, [models, searchTerm]);

  // Recent models only help when the list is long enough to search.
  const recentModels = useMemo(() => {
    if (searchTerm || models.length <= SEARCH_THRESHOLD) return [];
    return recentIds
      .map((id) => models.find((model) => model.id === id))
      .filter((model): model is PublicModelConfig => model !== undefined);
  }, [models, recentIds, searchTerm]);
  const otherModels = recentModels.length
    ? filteredModels.filter((model) => !recentModels.includes(model))
    : filteredModels;

  const renderBackdrop = useCallback(
    (props: BottomSheetBackdropProps) => (
      <SheetBackdrop
        {...props}
        appearsOnIndex={0}
        disappearsOnIndex={-1}
        pressBehavior="close"
      />
    ),
    [],
  );

  const pick = (model: PublicModelConfig) => {
    Haptics.selectionAsync().catch(() => {});
    rememberRecentModel(model.id);
    onSelect(model.id);
    setSearch("");
    Keyboard.dismiss();
    // A model with thinking levels is usually chosen together with one, so
    // the sheet stays up and shows them; otherwise the choice is complete.
    const levels = reasoningOptionsForControls(model.capabilities?.reasoningControls);
    if (levels.length > 1) scrollRef.current?.scrollTo({ y: 0, animated: true });
    else modalRef.current?.dismiss();
  };

  const renderRows = (list: PublicModelConfig[]) => (
    <View style={styles.list}>
      {list.map((model) => (
        <ModelRow
          key={model.id}
          model={model}
          selected={model.id === selectedId}
          isDefault={defaultModelId === model.id}
          onPress={() => pick(model)}
        />
      ))}
    </View>
  );

  return (
    <BottomSheetModal
      handleComponent={SheetHandle}
      ref={modalRef}
      enableDynamicSizing
      maxDynamicContentSize={sheetMaxHeight}
      backdropComponent={renderBackdrop}
      onDismiss={() => {
        Keyboard.dismiss();
        setSearch("");
        setSearchExpanded(false);
      }}
      backgroundStyle={{
        backgroundColor: colors.popover,
        borderTopLeftRadius: radii.xxl,
        borderTopRightRadius: radii.xxl,
      }}
      handleIndicatorStyle={{ backgroundColor: colors.mutedForeground }}
    >
      <BottomSheetScrollView
        ref={scrollRef}
        contentContainerStyle={[
          styles.body,
          { paddingBottom: 20 + insets.bottom },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={models.length > SEARCH_THRESHOLD}
      >
        <View style={styles.titleRow}>
          <Text
            accessibilityRole="header"
            style={[
              styles.title,
              {
                color: colors.popoverForeground,
                fontFamily: fonts.serifSemiBold,
              },
            ]}
          >
            {t("app.modelPicker.modelsHeading")}
          </Text>
          {ready && selectedModel ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                defaultModelId === selectedModel.id
                  ? t("app.modelPicker.clearDefault")
                  : t("app.modelPicker.setAsDefault")
              }
              accessibilityHint={
                defaultModelId === selectedModel.id
                  ? t("app.modelPicker.clearDefaultTitle")
                  : t("chat.mobile.modelPicker.setAsDefaultHint", { model: selectedModel.label })
              }
              accessibilityState={{
                disabled: !preferences.data || setDefault.isPending,
              }}
              disabled={!preferences.data || setDefault.isPending}
              onPress={() =>
                setDefault.mutate(
                  {
                    defaultModelId:
                      defaultModelId === selectedModel.id
                        ? null
                        : selectedModel.id,
                  },
                  {
                    onError: (error) =>
                      Alert.alert(t("models.preferences.saveDefaultFailed"), error.message),
                  },
                )
              }
              style={({ pressed }) => [
                styles.defaultButton,
                {
                  borderColor: colors.border,
                  borderRadius: radii.md,
                  backgroundColor: pressed ? colors.accent : "transparent",
                  opacity: !preferences.data || setDefault.isPending ? 0.6 : 1,
                  transform: [{ scale: pressed ? 0.96 : 1 }],
                },
              ]}
            >
              {setDefault.isPending ? (
                <ActivityIndicator size="small" color={colors.mutedForeground} />
              ) : (
                <Ionicons
                  name={defaultModelId === selectedModel.id ? "star" : "star-outline"}
                  size={15}
                  color={
                    defaultModelId === selectedModel.id
                      ? colors.highlight
                      : colors.popoverForeground
                  }
                />
              )}
              <Text
                style={{
                  color: colors.popoverForeground,
                  fontFamily: fonts.sansMedium,
                  fontSize: 13,
                }}
              >
                {defaultModelId === selectedModel.id
                  ? t("app.modelPicker.clearDefault")
                  : t("app.modelPicker.setAsDefault")}
              </Text>
            </Pressable>
          ) : null}
          {ready && models.length > 0 && models.length <= SEARCH_THRESHOLD ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                searchExpanded ? t("app.modelPicker.closeModelSearch") : t("app.modelPicker.searchModels")
              }
              accessibilityState={{ expanded: searchExpanded }}
              onPress={() => {
                if (searchExpanded) Keyboard.dismiss();
                setSearch("");
                setSearchExpanded(!searchExpanded);
              }}
              style={({ pressed }) => [
                styles.iconButton,
                { opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <Ionicons
                name={searchExpanded ? "close" : "search-outline"}
                size={21}
                color={colors.mutedForeground}
              />
            </Pressable>
          ) : null}
        </View>

        {showSearch ? (
          <View
            style={[
              styles.searchBox,
              { backgroundColor: colors.muted, borderColor: colors.border },
            ]}
          >
            <Ionicons
              name="search-outline"
              size={17}
              color={colors.mutedForeground}
            />
            <BottomSheetTextInput
              value={search}
              onChangeText={setSearch}
              placeholder={t("app.modelPicker.searchPlaceholder")}
              accessibilityLabel={t("app.modelPicker.searchInputLabel")}
              autoFocus={searchExpanded}
              placeholderTextColor={colors.mutedForeground}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              style={[
                styles.searchInput,
                { color: colors.foreground, fontFamily: fonts.sansRegular },
              ]}
            />
            {search.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("chat.mobile.modelPicker.clearSearch")}
                onPress={() => setSearch("")}
                style={({ pressed }) => [
                  styles.searchClearButton,
                  { opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <Ionicons
                  name="close-circle"
                  size={18}
                  color={colors.mutedForeground}
                />
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {showThinking && effectiveReasoningLevel ? (
          <ReasoningPicker
            options={reasoningOptions}
            selected={effectiveReasoningLevel}
            defaultLevel={reasoningControls?.defaultLevel}
            modelLabel={selectedModel?.label}
            onSelect={(level) => {
              Haptics.selectionAsync().catch(() => {});
              onSelectReasoningLevel(level);
            }}
          />
        ) : null}

        {loading ? (
          <StatusState
            title={t("chat.mobile.modelPicker.loading")}
            icon={<ActivityIndicator color={colors.mutedForeground} />}
          />
        ) : error ? (
          <StatusState
            title={t("chat.mobile.loadModelsFailed")}
            message={error.message}
            tone="error"
          />
        ) : models.length === 0 ? (
          <StatusState
            title={t("app.modelPicker.noModels")}
            message={t("chat.mobile.modelPicker.noModelsHint")}
          />
        ) : filteredModels.length === 0 ? (
          <StatusState
            title={t("chat.mobile.modelPicker.noMatches", { query: searchTerm })}
            message={t("chat.mobile.modelPicker.noMatchesHint")}
          />
        ) : recentModels.length ? (
          <>
            <SectionLabel>{t("chat.mobile.modelPicker.recentHeading")}</SectionLabel>
            {renderRows(recentModels)}
            <SectionLabel>{t("chat.mobile.modelPicker.allModelsHeading")}</SectionLabel>
            {renderRows(otherModels)}
          </>
        ) : (
          renderRows(filteredModels)
        )}
      </BottomSheetScrollView>
    </BottomSheetModal>
  );
});

/** The selected model's thinking levels, all visible so one tap sets one. */
function ReasoningPicker({
  options,
  selected,
  defaultLevel,
  modelLabel,
  onSelect,
}: {
  options: ModelReasoningLevel[];
  selected: ModelReasoningLevel;
  defaultLevel?: ModelReasoningLevel;
  modelLabel?: string;
  onSelect: (level: ModelReasoningLevel) => void;
}) {
  const { colors, fonts } = useTheme();
  const { t } = useTranslation();
  return (
    <View style={[styles.reasoning, { backgroundColor: colors.muted }]}>
      <View style={styles.reasoningHeader}>
        <Ionicons name="bulb-outline" size={16} color={colors.popoverForeground} />
        <Text
          style={{
            color: colors.popoverForeground,
            fontFamily: fonts.sansMedium,
            fontSize: 14,
          }}
        >
          {t("app.modelPicker.thinking")}
        </Text>
        {modelLabel ? (
          <Text
            numberOfLines={1}
            style={[
              styles.reasoningModel,
              { color: colors.mutedForeground, fontFamily: fonts.sansRegular },
            ]}
          >
            {modelLabel}
          </Text>
        ) : null}
      </View>
      <View accessibilityRole="radiogroup" style={styles.reasoningOptions}>
        {options.map((option) => {
          const on = option === selected;
          return (
            <Pressable
              key={option}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={
                option === defaultLevel
                  ? t("app.modelPicker.reasoningOptionDefault", {
                      level: reasoningLabel(option, t),
                    })
                  : reasoningLabel(option, t)
              }
              onPress={() => onSelect(option)}
              style={({ pressed }) => [
                styles.reasoningOption,
                {
                  backgroundColor: on
                    ? colors.highlight
                    : pressed
                      ? colors.accent
                      : colors.popover,
                  transform: [{ scale: pressed ? 0.95 : 1 }],
                },
              ]}
            >
              <Text
                numberOfLines={1}
                style={{
                  color: on ? "#ffffff" : colors.popoverForeground,
                  fontFamily: on ? fonts.sansSemiBold : fonts.sansMedium,
                  fontSize: 13,
                }}
              >
                {reasoningLabel(option, t)}
              </Text>
              {option === defaultLevel ? (
                <Text
                  numberOfLines={1}
                  style={{
                    color: on ? "#ffffffcc" : colors.mutedForeground,
                    fontFamily: fonts.sansRegular,
                    fontSize: 10.5,
                  }}
                >
                  {t("app.modelPicker.defaultBadge")}
                </Text>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function reasoningOptionsForControls(
  controls: ModelReasoningControls | undefined,
): ModelReasoningLevel[] {
  if (!controls) return [];
  const options: ModelReasoningLevel[] = [];
  if (controls.efforts?.length) {
    if (controls.toggle) options.push("off");
    if (controls.defaultLevel === "on") options.push("on");
    options.push(...controls.efforts);
  } else if (controls.toggle) {
    options.push("on", "off");
  }
  return [...new Set(options)];
}

const REASONING_LABEL_KEYS = {
  default: "chat.mobile.modelPicker.reasoningDefault",
  off: "models.thinking.levels.off",
  on: "models.thinking.levels.on",
  minimal: "models.thinking.levels.minimal",
  low: "models.thinking.levels.low",
  medium: "models.thinking.levels.medium",
  high: "models.thinking.levels.high",
  xhigh: "models.thinking.levels.xhigh",
  max: "models.thinking.levels.max",
} as const;

export function reasoningLabel(
  level: ChatReasoningLevel,
  t: TFunction,
): string {
  return t(REASONING_LABEL_KEYS[level]);
}

const CAPABILITY_ICONS = {
  tools: "construct-outline",
  images: "image-outline",
  files: "document-outline",
} as const;

const CAPABILITY_LABEL_KEYS = {
  tools: "chat.mobile.modelPicker.capabilityTools",
  images: "chat.mobile.modelPicker.capabilityImages",
  files: "chat.mobile.modelPicker.capabilityFiles",
} as const;

function ModelRow({
  model,
  selected,
  isDefault,
  onPress,
}: {
  model: PublicModelConfig;
  selected: boolean;
  isDefault: boolean;
  onPress: () => void;
}) {
  const { colors, radii, fonts } = useTheme();
  const { t } = useTranslation();
  const context = model.contextWindow ?? model.capabilities?.maxInputTokens;
  const capabilities = modelCapabilities(model);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={model.label}
      accessibilityHint={isDefault ? t("app.modelPicker.defaultModelDescription") : undefined}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        {
          borderRadius: radii.xl,
          backgroundColor: selected
            ? colors.highlightTint
            : pressed
              ? colors.accent
              : "transparent",
          transform: [{ scale: pressed ? 0.985 : 1 }],
        },
      ]}
    >
      <View
        style={[
          styles.rowIcon,
          { backgroundColor: selected ? colors.highlight : colors.muted },
        ]}
      >
        <ModelBrandIcon
          iconId={model.modelIconId ?? model.providerIconId}
          color={selected ? "#ffffff" : colors.mutedForeground}
          size={18}
        />
      </View>
      <View style={styles.rowText}>
        <View style={styles.rowTitle}>
          <Text
            numberOfLines={1}
            ellipsizeMode="tail"
            style={[
              styles.label,
              { color: colors.popoverForeground, fontFamily: fonts.sansSemiBold },
            ]}
          >
            {model.label}
          </Text>
          {isDefault ? (
            <Text
              style={[
                styles.defaultBadge,
                {
                  color: colors.mutedForeground,
                  backgroundColor: selected ? colors.popover : colors.muted,
                  fontFamily: fonts.sansMedium,
                },
              ]}
            >
              {t("app.modelPicker.defaultBadge")}
            </Text>
          ) : null}
        </View>
        {context || capabilities.length ? (
          <View style={styles.meta}>
            {context ? (
              <Text
                style={[
                  styles.metaText,
                  { color: colors.mutedForeground, fontFamily: fonts.sansRegular },
                ]}
              >
                {t("chat.mobile.modelPicker.contextSize", { size: compactCount(context) })}
              </Text>
            ) : null}
            {capabilities.map((capability) => (
              <View
                key={capability}
                style={[styles.capability, { borderColor: colors.border }]}
              >
                <Ionicons
                  name={CAPABILITY_ICONS[capability]}
                  size={11}
                  color={colors.mutedForeground}
                />
                <Text
                  style={[
                    styles.capabilityText,
                    { color: colors.mutedForeground, fontFamily: fonts.sansRegular },
                  ]}
                >
                  {t(CAPABILITY_LABEL_KEYS[capability])}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
      <View
        style={[
          styles.check,
          { backgroundColor: selected ? colors.highlight : "transparent" },
        ]}
      >
        {selected ? <Ionicons name="checkmark" size={15} color="#ffffff" /> : null}
      </View>
    </Pressable>
  );
}

function SectionLabel({ children }: { children: string }) {
  const { colors, fonts } = useTheme();
  return (
    <Text
      accessibilityRole="header"
      style={[
        styles.sectionLabel,
        { color: colors.mutedForeground, fontFamily: fonts.sansSemiBold },
      ]}
    >
      {children}
    </Text>
  );
}

function StatusState({
  title,
  message,
  icon,
  tone = "muted",
}: {
  title: string;
  message?: string;
  icon?: React.ReactNode;
  tone?: "muted" | "error";
}) {
  const { colors, fonts } = useTheme();
  const textColor =
    tone === "error" ? colors.destructive : colors.mutedForeground;
  return (
    <View style={styles.status}>
      {icon}
      <Text
        style={[
          styles.statusTitle,
          { color: textColor, fontFamily: fonts.sansSemiBold },
        ]}
      >
        {title}
      </Text>
      {message ? (
        <Text
          style={[
            styles.statusMessage,
            { color: textColor, fontFamily: fonts.sansRegular },
          ]}
        >
          {message}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 12, paddingTop: 4, gap: 8 },
  titleRow: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 4,
  },
  title: { flex: 1, fontSize: 20 },
  defaultButton: {
    minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 12,
  },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  searchBox: {
    minHeight: 48,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    marginHorizontal: 4,
  },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: 8 },
  searchClearButton: {
    width: 48,
    height: 48,
    marginRight: -12,
    alignItems: "center",
    justifyContent: "center",
  },
  reasoning: {
    borderRadius: 16,
    padding: 12,
    gap: 10,
    marginHorizontal: 4,
  },
  reasoningHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  reasoningModel: { flex: 1, minWidth: 0, fontSize: 12.5, textAlign: "right" },
  reasoningOptions: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  reasoningOption: {
    flexGrow: 1,
    minWidth: 64,
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionLabel: { fontSize: 13, paddingHorizontal: 8, paddingTop: 8 },
  list: { gap: 2 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 60,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  rowIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  rowText: { flex: 1, minWidth: 0, gap: 4 },
  rowTitle: { flexDirection: "row", alignItems: "center", gap: 6 },
  label: { flexShrink: 1, fontSize: 15 },
  defaultBadge: {
    fontSize: 11,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: "hidden",
  },
  meta: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 },
  metaText: { fontSize: 12.5 },
  capability: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  capabilityText: { fontSize: 11.5 },
  check: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  status: {
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 28,
  },
  statusTitle: { fontSize: 14, textAlign: "center" },
  statusMessage: { fontSize: 13, lineHeight: 19, textAlign: "center" },
});
