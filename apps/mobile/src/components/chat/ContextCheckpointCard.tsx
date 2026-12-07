import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import {
  formatUpdatedAt,
  type ContextCheckpointSummary,
} from "@overtchat/shared";
import { useFormatLocale } from "@/components/I18nProvider";
import { useTheme } from "@/lib/theme";

const SUMMARY_PREVIEW_LENGTH = 320;

function formatInteger(value: number, locale: string): string {
  return Math.round(value).toLocaleString(locale);
}

/**
 * The divider a compaction leaves in the transcript. It sits where the
 * checkpoint's boundary is, so the messages above it are exactly the ones the
 * summary covers. The summary is already saved with the reply; opening the
 * card only reads it.
 */
export function ContextCheckpointCard({
  checkpoint,
  manual,
  messageCount,
  sentAt,
  afterTokens,
}: {
  checkpoint: ContextCheckpointSummary;
  manual: boolean;
  /** Messages above the card, which the checkpoint covers. */
  messageCount: number;
  sentAt: number | null;
  /** Fallback for checkpoints saved before version 2 recorded stats. */
  afterTokens: number | null;
}) {
  const { t } = useTranslation();
  const locale = useFormatLocale();
  const { colors, fonts, radii } = useTheme();
  const [expanded, setExpanded] = useState(false);
  const [showFull, setShowFull] = useState(false);
  const [copied, setCopied] = useState(false);
  const stats = checkpoint.stats;
  const before = stats?.beforeTokens;
  const after = stats?.afterTokens ?? afterTokens;
  const budget = stats?.budgetTokens;
  const reduction =
    before !== undefined && after !== null && before > after
      ? Math.round((1 - after / before) * 100)
      : null;
  const longSummary = checkpoint.summary.length > SUMMARY_PREVIEW_LENGTH;

  const copySummary = async () => {
    await Clipboard.setStringAsync(checkpoint.summary);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.muted,
          borderColor: colors.border,
          borderRadius: radii.xl,
        },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={t("chat.messages.contextStatus.title")}
        onPress={() => setExpanded((current) => !current)}
        style={({ pressed }) => [styles.header, pressed && styles.pressed]}
      >
        <View
          style={[
            styles.icon,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: radii.lg,
            },
          ]}
        >
          <Ionicons
            name="archive-outline"
            size={16}
            color={colors.mutedForeground}
          />
        </View>
        <View style={styles.copy}>
          <View style={styles.titleRow}>
            <Text
              style={[
                styles.title,
                { color: colors.foreground, fontFamily: fonts.sansSemiBold },
              ]}
            >
              {t("chat.messages.contextStatus.title")}
            </Text>
            <View
              style={[
                styles.badge,
                { borderColor: colors.border, borderRadius: radii.pill },
              ]}
            >
              <Text
                style={[
                  styles.badgeText,
                  {
                    color: colors.mutedForeground,
                    fontFamily: fonts.sansRegular,
                  },
                ]}
              >
                {manual
                  ? t("chat.messages.contextStatus.manualBadge")
                  : t("chat.messages.contextStatus.autoBadge")}
              </Text>
            </View>
            {sentAt !== null && (
              <Text
                style={[
                  styles.time,
                  {
                    color: colors.mutedForeground,
                    fontFamily: fonts.sansRegular,
                  },
                ]}
              >
                {formatUpdatedAt(sentAt, t, locale)}
              </Text>
            )}
          </View>
          <View style={styles.statsRow}>
            <Text
              style={[
                styles.stats,
                {
                  color: colors.mutedForeground,
                  fontFamily: fonts.sansRegular,
                },
              ]}
            >
              {t("chat.messages.contextStatus.messages", {
                count: messageCount,
              })}
            </Text>
            {before !== undefined && after !== null ? (
              <Text
                style={[
                  styles.stats,
                  {
                    color: colors.mutedForeground,
                    fontFamily: fonts.sansRegular,
                  },
                ]}
              >
                {t("chat.messages.contextStatus.tokensBeforeAfter", {
                  before: formatInteger(before, locale),
                  after: formatInteger(after, locale),
                })}
              </Text>
            ) : after !== null ? (
              <Text
                style={[
                  styles.stats,
                  {
                    color: colors.mutedForeground,
                    fontFamily: fonts.sansRegular,
                  },
                ]}
              >
                {t("chat.messages.contextStatus.tokensAfter", {
                  after: formatInteger(after, locale),
                })}
              </Text>
            ) : null}
            {reduction !== null && (
              <View
                style={[
                  styles.reduction,
                  {
                    borderColor: colors.ring,
                    backgroundColor: colors.accent,
                    borderRadius: radii.pill,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.reductionText,
                    { color: colors.accentForeground, fontFamily: fonts.sansSemiBold },
                  ]}
                >
                  {t("chat.messages.contextStatus.reduction", {
                    percent: reduction,
                  })}
                </Text>
              </View>
            )}
          </View>
        </View>
        <Ionicons
          name={expanded ? "chevron-up" : "chevron-down"}
          size={16}
          color={colors.mutedForeground}
        />
      </Pressable>

      {expanded && (
        <View style={[styles.detail, { borderTopColor: colors.border }]}>
          <View style={styles.detailHead}>
            <Text
              style={[
                styles.detailLabel,
                {
                  color: colors.mutedForeground,
                  fontFamily: fonts.sansSemiBold,
                },
              ]}
            >
              {t("chat.messages.contextStatus.summary")}
            </Text>
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={copySummary}
              style={({ pressed }) => [styles.copyBtn, pressed && styles.pressed]}
            >
              <Ionicons
                name={copied ? "checkmark" : "copy-outline"}
                size={13}
                color={colors.mutedForeground}
              />
              <Text
                style={[
                  styles.copyText,
                  {
                    color: colors.mutedForeground,
                    fontFamily: fonts.sansRegular,
                  },
                ]}
              >
                {copied
                  ? t("chat.messages.contextStatus.copied")
                  : t("chat.messages.contextStatus.copy")}
              </Text>
            </Pressable>
          </View>
          <Text
            selectable
            numberOfLines={longSummary && !showFull ? 6 : undefined}
            style={[
              styles.summary,
              {
                color: colors.cardForeground,
                fontFamily: fonts.sansRegular,
              },
            ]}
          >
            {checkpoint.summary}
          </Text>
          {longSummary && (
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => setShowFull((current) => !current)}
            >
              <Text
                style={[
                  styles.more,
                  {
                    color: colors.mutedForeground,
                    fontFamily: fonts.sansRegular,
                  },
                ]}
              >
                {showFull
                  ? t("chat.messages.contextStatus.showLess")
                  : t("chat.messages.contextStatus.showMore")}
              </Text>
            </Pressable>
          )}
          {budget !== undefined && after !== null && (
            <Text
              style={[
                styles.budget,
                {
                  color: colors.mutedForeground,
                  fontFamily: fonts.sansRegular,
                },
              ]}
            >
              {t("chat.messages.contextStatus.contextBudget", {
                used: formatInteger(after, locale),
                budget: formatInteger(budget, locale),
              })}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

/** The card shown while the server summarizes history, before a checkpoint exists. */
export function ContextCompactionCard() {
  const { t } = useTranslation();
  const { colors, fonts, radii } = useTheme();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.card,
        {
          backgroundColor: colors.muted,
          borderColor: colors.border,
          borderRadius: radii.xl,
        },
      ]}
    >
      <View style={styles.header}>
        <View
          style={[
            styles.icon,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: radii.lg,
            },
          ]}
        >
          <ActivityIndicator size="small" color={colors.mutedForeground} />
        </View>
        <View style={styles.copy}>
          <Text
            style={[
              styles.title,
              { color: colors.foreground, fontFamily: fonts.sansSemiBold },
            ]}
          >
            {t("chat.messages.contextStatus.running")}
          </Text>
          <Text
            style={[
              styles.stats,
              {
                color: colors.mutedForeground,
                fontFamily: fonts.sansRegular,
              },
            ]}
          >
            {t("chat.messages.contextStatus.runningDescription")}
          </Text>
        </View>
      </View>
      <View style={[styles.progressTrack, { backgroundColor: colors.border }]}>
        <View
          style={[styles.progressBar, { backgroundColor: colors.primary }]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginBottom: 8,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 11,
    paddingVertical: 10,
  },
  pressed: { opacity: 0.8 },
  icon: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
  },
  copy: { flex: 1, minWidth: 0 },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    columnGap: 6,
    rowGap: 2,
  },
  title: { fontSize: 12.5 },
  badge: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  badgeText: { fontSize: 9.5 },
  time: { marginLeft: "auto", fontSize: 10.5 },
  statsRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    columnGap: 5,
    rowGap: 3,
    marginTop: 2,
  },
  stats: { fontSize: 11 },
  reduction: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  reductionText: { fontSize: 10 },
  detail: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 11,
    paddingTop: 9,
    paddingBottom: 11,
  },
  detailHead: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 4,
  },
  detailLabel: {
    fontSize: 9.5,
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  copyBtn: {
    marginLeft: "auto",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 4,
    paddingVertical: 3,
  },
  copyText: { fontSize: 11 },
  summary: { fontSize: 12, lineHeight: 19 },
  more: { fontSize: 11, marginTop: 4 },
  budget: { fontSize: 10.5, marginTop: 7 },
  progressTrack: { height: 2 },
  progressBar: { width: "38%", height: "100%", opacity: 0.7 },
});
