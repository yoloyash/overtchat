import { Ionicons } from "@expo/vector-icons";
import { compactCount } from "@overtchat/shared";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { ModelCapability } from "@/lib/modelCapabilities";
import { useTheme } from "@/lib/theme";

/**
 * The pieces the chat and agent model pickers share, so both lists read the
 * same: one row per model and the thinking levels as a row of chips.
 */

/** Text and marks drawn on the highlight colour. */
const ON_HIGHLIGHT = "#ffffff";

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

/** One model: brand tile, name, context size and what it accepts. */
export function ModelOptionRow({
  label,
  icon,
  context,
  capabilities,
  selected,
  isDefault,
  disabled,
  onPress,
}: {
  label: string;
  /** The brand mark, drawn in the colour it is given. */
  icon: (color: string) => ReactNode;
  /** Context window in tokens, when known. */
  context?: number | null;
  capabilities: readonly ModelCapability[];
  selected: boolean;
  isDefault: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { colors, radii, fonts } = useTheme();
  const { t } = useTranslation();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={isDefault ? t("app.modelPicker.defaultModelDescription") : undefined}
      accessibilityState={{ selected, disabled: !!disabled }}
      disabled={disabled}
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
          opacity: disabled ? 0.45 : 1,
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
        {icon(selected ? ON_HIGHLIGHT : colors.mutedForeground)}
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
            {label}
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

export type ThinkingChoice = {
  id: string;
  label: string;
  /** Spoken in place of the label, e.g. to say the level is the default. */
  accessibilityLabel?: string;
  isDefault?: boolean;
};

/** The selected model's thinking levels, all visible so one tap sets one. */
export function ThinkingChips({
  options,
  selected,
  modelLabel,
  disabled,
  onSelect,
}: {
  options: readonly ThinkingChoice[];
  selected: string | undefined;
  modelLabel?: string;
  disabled?: boolean;
  onSelect: (id: string) => void;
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
          const on = option.id === selected;
          return (
            <Pressable
              key={option.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: on, disabled: !!disabled }}
              accessibilityLabel={option.accessibilityLabel ?? option.label}
              disabled={disabled}
              onPress={() => onSelect(option.id)}
              style={({ pressed }) => [
                styles.reasoningOption,
                {
                  backgroundColor: on
                    ? colors.highlight
                    : pressed
                      ? colors.accent
                      : colors.popover,
                  opacity: disabled ? 0.45 : 1,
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
                {option.label}
              </Text>
              {option.isDefault ? (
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

const styles = StyleSheet.create({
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
});
