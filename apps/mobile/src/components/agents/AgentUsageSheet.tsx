import { useTranslation } from "react-i18next";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import type {
  AgentUsageSnapshot,
  AgentUsageWindow,
} from "@overtchat/agent-bridge";
import {
  agentUsageActivityRows,
  formatAgentPlanType,
  formatAgentUsageReset,
  formatAgentUsageWindowDuration,
} from "@overtchat/shared/agent-usage";
import { useFormatLocale } from "@/components/I18nProvider";
import { ErrorNotice } from "@/components/ErrorNotice";
import { useTheme } from "@/lib/theme";
import { AgentSheet, AgentText } from "./AgentPrimitives";

/** Account plan limits, laid out like the web usage dialog. */
export function AgentUsageSheet({
  visible,
  providerLabel,
  usage,
  pending,
  error,
  onClose,
}: {
  visible: boolean;
  providerLabel: string;
  usage: AgentUsageSnapshot | null;
  pending: boolean;
  error?: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const locale = useFormatLocale();
  const { colors, fonts } = useTheme();
  const activity = agentUsageActivityRows(usage?.activity ?? null, t, locale);
  const divider = {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingTop: 16,
  };
  return (
    <AgentSheet
      title={t("agents.dialogs.usageTitle", { provider: providerLabel })}
      visible={visible}
      onClose={onClose}
      snapPoints={["50%", "85%"]}
    >
      <AgentText muted>
        {usage?.planType
          ? t("agents.dialogs.planName", {
              plan: formatAgentPlanType(usage.planType),
            })
          : t("agents.dialogs.currentAccountLimits")}
      </AgentText>
      {pending ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            paddingVertical: 24,
          }}
        >
          <ActivityIndicator color={colors.mutedForeground} />
          <AgentText muted>{t("agents.dialogs.loadingAccountUsage")}</AgentText>
        </View>
      ) : error ? (
        <ErrorNotice message={error} />
      ) : usage ? (
        <View style={{ gap: 20, paddingTop: 10 }}>
          {usage.windows.length > 0 && (
            <View style={{ gap: 18 }}>
              {usage.windows.map((window) => (
                <UsageWindow key={window.id} window={window} />
              ))}
            </View>
          )}
          {usage.credits && (
            <View
              style={[
                divider,
                {
                  flexDirection: "row",
                  justifyContent: "space-between",
                  gap: 16,
                },
              ]}
            >
              <AgentText muted>{t("agents.dialogs.credits")}</AgentText>
              <Text
                selectable
                style={{
                  color: colors.foreground,
                  fontFamily: fonts.sansMedium,
                  fontSize: 14,
                  fontVariant: ["tabular-nums"],
                }}
              >
                {usage.credits.unlimited
                  ? t("agents.dialogs.unlimited")
                  : (usage.credits.balance ?? t("agents.dialogs.available"))}
              </Text>
            </View>
          )}
          {activity.length > 0 && (
            <View
              style={[divider, { flexDirection: "row", flexWrap: "wrap", rowGap: 14 }]}
            >
              {activity.map((row) => (
                <View key={row.key} style={{ width: "50%", gap: 2 }}>
                  <Text
                    style={{
                      color: colors.mutedForeground,
                      fontFamily: fonts.sansRegular,
                      fontSize: 12,
                    }}
                  >
                    {row.label}
                  </Text>
                  <Text
                    selectable
                    style={{
                      color: colors.foreground,
                      fontFamily: fonts.sansMedium,
                      fontSize: 14,
                      fontVariant: ["tabular-nums"],
                    }}
                  >
                    {row.value}
                  </Text>
                </View>
              ))}
            </View>
          )}
          {usage.windows.length === 0 &&
            !usage.credits &&
            activity.length === 0 &&
            !usage.unavailableReason && (
              <AgentText muted>
                {t("agents.dialogs.noUsageDetails", { provider: providerLabel })}
              </AgentText>
            )}
          {usage.unavailableReason && (
            <AgentText muted>{usage.unavailableReason}</AgentText>
          )}
        </View>
      ) : null}
    </AgentSheet>
  );
}

function UsageWindow({ window }: { window: AgentUsageWindow }) {
  const { t } = useTranslation();
  const locale = useFormatLocale();
  const { colors, fonts } = useTheme();
  const percent = Math.max(0, Math.min(100, window.usedPercent));
  const label = window.windowDurationMins
    ? `${window.label} · ${formatAgentUsageWindowDuration(window.windowDurationMins, t)}`
    : window.label;
  return (
    <View style={{ gap: 6 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <Text
          numberOfLines={1}
          style={{
            flexShrink: 1,
            color: colors.foreground,
            fontFamily: fonts.sansMedium,
            fontSize: 14,
          }}
        >
          {label}
        </Text>
        <Text
          style={{
            color: colors.mutedForeground,
            fontFamily: fonts.sansRegular,
            fontSize: 14,
            fontVariant: ["tabular-nums"],
          }}
        >
          {t("agents.dialogs.usedPercent", {
            percent: Math.round(window.usedPercent),
          })}
        </Text>
      </View>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel={label}
        accessibilityValue={{ min: 0, max: 100, now: Math.round(percent) }}
        style={{
          height: 6,
          borderRadius: 3,
          overflow: "hidden",
          backgroundColor: colors.muted,
        }}
      >
        <View
          style={{
            width: `${percent}%`,
            height: "100%",
            borderRadius: 3,
            backgroundColor: colors.primary,
          }}
        />
      </View>
      {window.resetsAt && (
        <Text
          style={{
            color: colors.mutedForeground,
            fontFamily: fonts.sansRegular,
            fontSize: 12,
          }}
        >
          {formatAgentUsageReset(window.resetsAt, t, locale)}
        </Text>
      )}
    </View>
  );
}
