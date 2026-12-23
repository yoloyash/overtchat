import { Ionicons } from "@expo/vector-icons";
import { BottomSheetTextInput } from "@gorhom/bottom-sheet";
import {
  autoProjectColor,
  DEFAULT_PROJECT_ICON,
  isProjectEmoji,
  lastProjectEmoji,
  PROJECT_COLOR_IDS,
  PROJECT_EMOJI_CHOICES,
  projectColorSwatch,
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
import { ProjectSymbol, projectTileColors } from "./ProjectIcon";

/** A symbol's name and search terms in the reader's language. */
export function projectIconTerms(t: TFunction): ProjectIconTerms {
  return (id) => ({
    label: t(`projects.appearance.icons.${id}.label`),
    keywords: t(`projects.appearance.icons.${id}.keywords`),
  });
}

/**
 * What a project being created or edited will look like. Until the person
 * picks, the symbol and color follow the name; a pick (a symbol or an emoji)
 * holds until they ask for the automatic choice again.
 */
export function useProjectAppearanceDraft(name: string) {
  const { t } = useTranslation();
  const [pickedIcon, setPickedIcon] = useState<string | null>(null);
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
    reset(icon: string | null = null, color: ProjectColorId | null = null) {
      setPickedIcon(icon);
      setPickedColor(color);
    },
  };
}

export type ProjectAppearanceDraft = ReturnType<typeof useProjectAppearanceDraft>;

const TABS = ["symbols", "emoji"] as const;

/** Swatches per row: the eighteen colors in two rows. */
const SWATCHES_PER_ROW = 9;
/** Inner padding of the swatch panel, which the rows share. */
const PANEL_PADDING = 12;

/**
 * The size of a swatch with its selection ring, from the panel's width, so
 * nine fit on a narrow phone and stay a comfortable size on a wide one.
 */
function swatchRingSize(panelWidth: number): number {
  if (panelWidth <= 0) return 34;
  const room = Math.floor((panelWidth - PANEL_PADDING * 2) / SWATCHES_PER_ROW);
  return Math.max(28, Math.min(40, room));
}
type Tab = (typeof TABS)[number];

/** Color swatches, then a symbol or an emoji for the project. */
export function ProjectAppearancePicker({
  name,
  draft,
}: {
  name: string;
  draft: ProjectAppearanceDraft;
}) {
  const { colors, fonts } = useTheme();
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>(() =>
    isProjectEmoji(draft.icon) ? "emoji" : "symbols",
  );
  const [panelWidth, setPanelWidth] = useState(0);
  // Fixed sizes keep every swatch a circle: Android squares off a radius
  // larger than half the view.
  const ring = swatchRingSize(panelWidth);
  const dot = ring - 8;

  return (
    <View style={styles.root}>
      <SectionLabel>{t("projects.appearance.colorHeading")}</SectionLabel>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t("projects.appearance.colorHeading")}
        onLayout={(event) => setPanelWidth(event.nativeEvent.layout.width)}
        style={[styles.panel, styles.swatches, { backgroundColor: colors.muted }]}
      >
        {PROJECT_COLOR_IDS.map((id) => {
          const on = id === draft.color;
          const swatch = projectColorSwatch(id);
          return (
            <Pressable
              key={id}
              accessibilityRole="radio"
              accessibilityLabel={t(`projects.appearance.colors.${id}`)}
              accessibilityState={{ checked: on }}
              hitSlop={4}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                draft.pickColor(id);
              }}
              style={({ pressed }) => [
                styles.swatchRing,
                {
                  width: ring,
                  height: ring,
                  borderRadius: ring / 2,
                  borderColor: on ? swatch : "transparent",
                  transform: [{ scale: pressed ? 0.88 : 1 }],
                },
              ]}
            >
              <View
                style={[
                  styles.swatch,
                  { width: dot, height: dot, borderRadius: dot / 2, backgroundColor: swatch },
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
            onPress={() => {
              draft.reset();
              setTab("symbols");
            }}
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
        <View
          accessibilityRole="tablist"
          style={[styles.tabs, { backgroundColor: colors.popover }]}
        >
          {TABS.map((id) => {
            const on = tab === id;
            return (
              <Pressable
                key={id}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onPress={() => setTab(id)}
                style={[styles.tab, on && { backgroundColor: colors.accent }]}
              >
                <Text
                  style={{
                    color: on ? colors.popoverForeground : colors.mutedForeground,
                    fontFamily: on ? fonts.sansSemiBold : fonts.sansMedium,
                    fontSize: 13.5,
                  }}
                >
                  {id === "symbols"
                    ? t("projects.appearance.tabSymbols")
                    : t("projects.appearance.tabEmoji")}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {tab === "symbols" ? (
          <SymbolChoices name={name} draft={draft} />
        ) : (
          <EmojiChoices draft={draft} />
        )}
      </View>
    </View>
  );
}

function SymbolChoices({
  name,
  draft,
}: {
  name: string;
  draft: ProjectAppearanceDraft;
}) {
  const { colors, fonts, scheme } = useTheme();
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const terms = projectIconTerms(t);
  const suggestions = suggestProjectIcons(name, terms).filter(
    (id) => id !== draft.icon,
  );
  const icons = searchProjectIcons(query, terms);
  const tile = projectTileColors(draft.color, scheme);

  const pick = (id: ProjectIconId) => {
    Haptics.selectionAsync().catch(() => {});
    draft.pickIcon(id);
  };

  return (
    <>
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
              onPress={() => pick(id)}
              style={({ pressed }) => [
                styles.suggestion,
                {
                  backgroundColor: tile.background,
                  transform: [{ scale: pressed ? 0.9 : 1 }],
                },
              ]}
            >
              <ProjectSymbol id={id} size={22} color={tile.glyph} />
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
          {icons.map((id) => {
            const on = id === draft.icon;
            return (
              <Choice
                key={id}
                label={terms(id).label}
                selected={on}
                tint={tile}
                onPress={() => pick(id)}
              >
                <ProjectSymbol
                  id={id}
                  size={24}
                  color={on ? tile.glyph : colors.mutedForeground}
                />
              </Choice>
            );
          })}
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
    </>
  );
}

function EmojiChoices({ draft }: { draft: ProjectAppearanceDraft }) {
  const { colors, fonts, scheme } = useTheme();
  const { t } = useTranslation();
  const tile = projectTileColors(draft.color, scheme);
  const own =
    isProjectEmoji(draft.icon) &&
    !(PROJECT_EMOJI_CHOICES as readonly string[]).includes(draft.icon)
      ? draft.icon
      : null;

  const pick = (emoji: string) => {
    Haptics.selectionAsync().catch(() => {});
    draft.pickIcon(emoji);
  };

  return (
    <>
      <View style={[styles.search, { backgroundColor: colors.popover }]}>
        <Text style={styles.ownEmoji}>{own ?? "🙂"}</Text>
        <BottomSheetTextInput
          // Whatever is typed becomes the icon when it holds an emoji, so the
          // field itself always starts empty again.
          value=""
          onChangeText={(text) => {
            const emoji = lastProjectEmoji(text);
            if (emoji) pick(emoji);
          }}
          placeholder={t("projects.appearance.emojiInputPlaceholder")}
          accessibilityLabel={t("projects.appearance.emojiInputLabel")}
          placeholderTextColor={colors.mutedForeground}
          autoCorrect={false}
          style={[
            styles.searchInput,
            { color: colors.foreground, fontFamily: fonts.sansRegular },
          ]}
        />
      </View>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t("projects.appearance.tabEmoji")}
        style={styles.grid}
      >
        {PROJECT_EMOJI_CHOICES.map((emoji) => (
          <Choice
            key={emoji}
            label={emoji}
            selected={emoji === draft.icon}
            tint={tile}
            onPress={() => pick(emoji)}
          >
            <Text allowFontScaling={false} style={styles.emoji}>
              {emoji}
            </Text>
          </Choice>
        ))}
      </View>
    </>
  );
}

function Choice({
  label,
  selected,
  tint,
  onPress,
  children,
}: {
  label: string;
  selected: boolean;
  tint: { background: string; glyph: string };
  onPress: () => void;
  children: React.ReactNode;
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
              ? tint.background
              : pressed
                ? colors.accent
                : "transparent",
            borderColor: selected ? tint.glyph : "transparent",
            transform: [{ scale: pressed ? 0.9 : 1 }],
          },
        ]}
      >
        {children}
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
  swatches: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 8,
  },
  swatchRing: {
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  swatch: {
    alignItems: "center",
    justifyContent: "center",
  },
  iconHeader: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
  },
  automatic: { minHeight: 32, justifyContent: "flex-end", paddingHorizontal: 6 },
  tabs: {
    flexDirection: "row",
    borderRadius: 12,
    padding: 3,
    gap: 3,
    marginBottom: 10,
  },
  tab: {
    flex: 1,
    minHeight: 38,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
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
  ownEmoji: { fontSize: 18 },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  cell: { width: `${100 / 6}%`, padding: 3 },
  option: {
    aspectRatio: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  emoji: { fontSize: 24, textAlign: "center", includeFontPadding: false },
  empty: { fontSize: 13, textAlign: "center", paddingVertical: 18 },
});
