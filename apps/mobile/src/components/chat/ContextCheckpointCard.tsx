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

/** Round icon well shared by the finished and the running card. */
function IconBadge({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.iconBadge,
        { backgroundColor: colors.accent, borderColor: colors.border },
      ]}
    >
      {children}
    </View>
  );
}

/**
 * The divider a compaction leaves in the transcript. It sits where the
 * checkpoint's boundary is, so the messages above it are exactly the ones the
 * summary covers. When the boundary is older than the loaded messages, the
 * card stays above the reply that owns the checkpoint instead of vanishing.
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
  /** Messages above the card, or null when the boundary is not loaded. */
  messageCount: number | null;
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
  const kind = manual
    ? t("chat.messages.contextStatus.manualBadge")
    : t("chat.messages.contextStatus.autoBadge");
  const muted = { color: colors.mutedForeground, fontFamily: fonts.sansRegular };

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
        accessibilityLabel={`${t("chat.messages.contextStatus.title")} · ${kind}`}
        onPress={() => setExpanded((current) => !current)}
        style={({ pressed }) => [styles.header, pressed && styles.pressed]}
      >
        <IconBadge>
          <Ionicons name="contract-outline" size={16} color={colors.primary} />
        </IconBadge>
        <View style={styles.copy}>
          <View style={styles.titleRow}>
            <Text
              numberOfLines={1}
              style={[
                styles.title,
                { color: colors.foreground, fontFamily: fonts.sansSemiBold },
              ]}
            >
              {t("chat.messages.contextStatus.title")}
            </Text>
            {sentAt !== null && (
              <Text style={[styles.time, muted]}>
                {formatUpdatedAt(sentAt, t, locale)}
              </Text>
            )}
          </View>
          {messageCount !== null && (
            <Text style={[styles.stats, muted]}>
              {t("chat.messages.contextStatus.messages", {
                count: messageCount,
              })}
            </Text>
          )}
          {after !== null && (
            <View style={styles.statsRow}>
              {before !== undefined && (
                <>
                  <Text style={[styles.stats, muted]}>
                    {formatInteger(before, locale)}
                  </Text>
                  <Ionicons
                    name="arrow-forward"
                    size={11}
                    color={colors.mutedForeground}
                  />
                </>
              )}
              <Text
                style={[
                  styles.stats,
                  {
                    color: colors.foreground,
                    fontFamily: fonts.sansSemiBold,
                  },
                ]}
              >
                {formatInteger(after, locale)}
              </Text>
              <Text style={[styles.stats, muted]}>
                {t("chat.messages.contextStatus.tokensUnit")}
              </Text>
              {reduction !== null && (
                <View
                  style={[
                    styles.reduction,
                    {
                      backgroundColor: colors.accent,
                      borderRadius: radii.pill,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.reductionText,
                      { color: colors.primary, fontFamily: fonts.sansSemiBold },
                    ]}
                  >
                    {t("chat.messages.contextStatus.reduction", {
                      percent: reduction,
                    })}
                  </Text>
                </View>
              )}
            </View>
          )}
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
              style={({ pressed }) => [
                styles.copyBtn,
                { borderColor: colors.border, borderRadius: radii.pill },
                pressed && styles.pressed,
              ]}
            >
              <Ionicons
                name={copied ? "checkmark" : "copy-outline"}
                size={12}
                color={colors.mutedForeground}
              />
              <Text style={[styles.copyText, muted]}>
                {copied
                  ? t("chat.messages.contextStatus.copied")
                  : t("chat.messages.contextStatus.copy")}
              </Text>
            </Pressable>
          </View>
          <View style={[styles.quote, { borderLeftColor: colors.ring }]}>
            <Text
              selectable
              numberOfLines={longSummary && !showFull ? 6 : undefined}
              style={[
                styles.summary,
                { color: colors.cardForeground, fontFamily: fonts.sansRegular },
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
                <Text style={[styles.more, muted]}>
                  {showFull
                    ? t("chat.messages.contextStatus.showLess")
                    : t("chat.messages.contextStatus.showMore")}
                </Text>
              </Pressable>
            )}
          </View>
          {budget !== undefined && after !== null && (
            <Text style={[styles.budget, muted]}>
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
        styles.header,
        {
          backgroundColor: colors.muted,
          borderColor: colors.border,
          borderRadius: radii.xl,
        },
      ]}
    >
      <IconBadge>
        <ActivityIndicator size="small" color={colors.primary} />
      </IconBadge>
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
            { color: colors.mutedForeground, fontFamily: fonts.sansRegular },
          ]}
        >
          {t("chat.messages.contextStatus.runningDescription")}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  pressed: { opacity: 0.8 },
  iconBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  copy: { flex: 1, minWidth: 0 },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    columnGap: 8,
  },
  title: { fontSize: 13.5, flexShrink: 1 },
  time: { marginLeft: "auto", fontSize: 10.5 },
  statsRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    columnGap: 5,
    rowGap: 3,
    marginTop: 2,
  },
  stats: { fontSize: 11.5, marginTop: 2 },
  reduction: { paddingHorizontal: 6, paddingVertical: 1, marginLeft: 3 },
  reductionText: { fontSize: 10.5 },
  detail: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 12,
  },
  detailHead: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 8,
  },
  detailLabel: {
    fontSize: 9.5,
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  copyBtn: {
    marginLeft: "auto",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  copyText: { fontSize: 11 },
  quote: { borderLeftWidth: 2, paddingLeft: 10 },
  summary: { fontSize: 12.5, lineHeight: 19 },
  more: { fontSize: 11, marginTop: 6 },
  budget: { fontSize: 10.5, marginTop: 10 },
});
