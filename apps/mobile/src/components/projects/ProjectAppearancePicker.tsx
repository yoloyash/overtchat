import { Ionicons } from "@expo/vector-icons";
import { BottomSheetTextInput } from "@gorhom/bottom-sheet";
import {
  autoProjectColor,
  DEFAULT_PROJECT_ICON,
  PROJECT_COLOR_IDS,
  type ProjectColorId,
  type ProjectIconId,
  type ProjectIconTerms,
  searchProjectIcons,
  suggestProjectIcons,
} from "@overtchat/shared";
import * as Haptics from "expo-haptics";
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "@/lib/theme";
import { PROJECT_IONICONS, projectColor } from "./ProjectIcon";

/** An icon's name and search terms in the reader's language. */
export function projectIconTerms(t: TFunction): ProjectIconTerms {
  return (id) => ({
    label: t(`projects.appearance.icons.${id}.label`),
    keywords: t(`projects.appearance.icons.${id}.keywords`),
  });
}

/**
 * What a project being created or edited will look like. Until the person
 * picks, the icon and color follow the name; a pick holds until they ask for
 * the automatic choice again.
 */
export function useProjectAppearanceDraft(name: string) {
  const { t } = useTranslation();
  const [pickedIcon, setPickedIcon] = useState<ProjectIconId | null>(null);
  const [pickedColor, setPickedColor] = useState<ProjectColorId | null>(null);
  const autoIcon =
    suggestProjectIcons(name, projectIconTerms(t), 1)[0] ?? DEFAULT_PROJECT_ICON;
  return {
    icon: pickedIcon ?? autoIcon,
    color: pickedColor ?? autoProjectColor(name.trim()),
    picked: pickedIcon !== null || pickedColor !== null,
    pickIcon: setPickedIcon,
    pickColor: setPickedColor,
    /** Starts from a saved project's choices, or from nothing. */
    reset(icon: ProjectIconId | null = null, color: ProjectColorId | null = null) {
      setPickedIcon(icon);
      setPickedColor(color);
    },
  };
}

export type ProjectAppearanceDraft = ReturnType<typeof useProjectAppearanceDraft>;

/** Color swatches, then icons: suggested for the name, searchable, all in a grid. */
export function ProjectAppearancePicker({
  name,
  draft,
}: {
  name: string;
  draft: ProjectAppearanceDraft;
}) {
  const { colors, fonts } = useTheme();
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const terms = projectIconTerms(t);
  const suggestions = suggestProjectIcons(name, terms).filter(
    (id) => id !== draft.icon,
  );
  const icons = searchProjectIcons(query, terms);
  const tint = projectColor(draft.color);

  const pickIcon = (id: ProjectIconId) => {
    Haptics.selectionAsync().catch(() => {});
    draft.pickIcon(id);
  };

  return (
    <View style={styles.root}>
      <SectionLabel>{t("projects.appearance.colorHeading")}</SectionLabel>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t("projects.appearance.colorHeading")}
        style={[styles.panel, styles.swatches, { backgroundColor: colors.muted }]}
      >
        {PROJECT_COLOR_IDS.map((id) => {
          const on = id === draft.color;
          return (
            <Pressable
              key={id}
              accessibilityRole="radio"
              accessibilityLabel={t(`accent.${id}`)}
              accessibilityState={{ checked: on }}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                draft.pickColor(id);
              }}
              style={({ pressed }) => [
                styles.swatch,
                {
                  backgroundColor: projectColor(id),
                  borderColor: on ? projectColor(id) : "transparent",
                  transform: [{ scale: pressed ? 0.88 : 1 }],
                },
              ]}
            >
              <View
                style={[
                  styles.swatchInner,
                  on && { borderColor: colors.muted, borderWidth: 2 },
                ]}
              >
                {on ? <Ionicons name="checkmark" size={16} color="#ffffff" /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.iconHeader}>
        <SectionLabel>{t("projects.appearance.iconHeading")}</SectionLabel>
        {draft.picked ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => draft.reset()}
            hitSlop={8}
            style={({ pressed }) => [styles.automatic, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Text
              style={{
                color: colors.highlight,
                fontFamily: fonts.sansMedium,
                fontSize: 13,
              }}
            >
              {t("projects.appearance.automatic")}
            </Text>
          </Pressable>
        ) : null}
      </View>
      <View style={[styles.panel, { backgroundColor: colors.muted }]}>
        {suggestions.length ? (
          <View style={styles.suggestions}>
            <Text
              style={[
                styles.suggestionsLabel,
                { color: colors.mutedForeground, fontFamily: fonts.sansRegular },
              ]}
            >
              {t("projects.appearance.suggestionsLabel")}
            </Text>
            {suggestions.map((id) => (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityLabel={terms(id).label}
                onPress={() => pickIcon(id)}
                style={({ pressed }) => [
                  styles.suggestion,
                  {
                    backgroundColor: colors.highlightTint,
                    transform: [{ scale: pressed ? 0.9 : 1 }],
                  },
                ]}
              >
                <Ionicons
                  name={PROJECT_IONICONS[id]}
                  size={21}
                  color={colors.popoverForeground}
                />
              </Pressable>
            ))}
          </View>
        ) : null}
        <View style={[styles.search, { backgroundColor: colors.popover }]}>
          <Ionicons name="search-outline" size={16} color={colors.mutedForeground} />
          <BottomSheetTextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t("projects.appearance.searchPlaceholder")}
            accessibilityLabel={t("projects.appearance.searchPlaceholder")}
            placeholderTextColor={colors.mutedForeground}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            style={[
              styles.searchInput,
              { color: colors.foreground, fontFamily: fonts.sansRegular },
            ]}
          />
        </View>
        {icons.length ? (
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={t("projects.appearance.iconHeading")}
            style={styles.grid}
          >
            {icons.map((id) => (
              <IconOption
                key={id}
                id={id}
                label={terms(id).label}
                selected={id === draft.icon}
                tint={tint}
                onPress={() => pickIcon(id)}
              />
            ))}
          </View>
        ) : (
          <Text
            style={[
              styles.empty,
              { color: colors.mutedForeground, fontFamily: fonts.sansRegular },
            ]}
          >
            {t("projects.appearance.noIcons")}
          </Text>
        )}
      </View>
    </View>
  );
}

function IconOption({
  id,
  label,
  selected,
  tint,
  onPress,
}: {
  id: ProjectIconId;
  label: string;
  selected: boolean;
  tint: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.cell}>
      <Pressable
        accessibilityRole="radio"
        accessibilityLabel={label}
        accessibilityState={{ checked: selected }}
        onPress={onPress}
        style={({ pressed }) => [
          styles.option,
          {
            backgroundColor: selected
              ? tint
              : pressed
                ? colors.accent
                : "transparent",
            transform: [{ scale: pressed ? 0.9 : 1 }],
          },
        ]}
      >
        <Ionicons
          name={PROJECT_IONICONS[id]}
          size={22}
          color={selected ? "#ffffff" : colors.popoverForeground}
        />
      </Pressable>
    </View>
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

const styles = StyleSheet.create({
  root: { gap: 8 },
  sectionLabel: { fontSize: 13, paddingHorizontal: 6, paddingTop: 8 },
  panel: { borderRadius: 16, padding: 12 },
  swatches: { flexDirection: "row", justifyContent: "space-between", gap: 6 },
  swatch: {
    flex: 1,
    maxWidth: 40,
    aspectRatio: 1,
    borderRadius: 999,
    borderWidth: 2,
  },
  swatchInner: {
    flex: 1,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  iconHeader: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
  },
  automatic: { minHeight: 32, justifyContent: "flex-end", paddingHorizontal: 6 },
  suggestions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 10,
  },
  suggestionsLabel: { flexShrink: 1, fontSize: 12.5, marginRight: 4 },
  suggestion: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  search: {
    minHeight: 44,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    marginBottom: 8,
  },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: 8 },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  cell: { width: `${100 / 6}%`, padding: 3 },
  option: {
    aspectRatio: 1,
    minHeight: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  empty: { fontSize: 13, textAlign: "center", paddingVertical: 18 },
});
