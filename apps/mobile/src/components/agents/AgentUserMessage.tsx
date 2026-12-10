import { useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useFormatLocale } from "@/components/I18nProvider";
import { Pressable, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import {
  splitAgentPromptHistory,
  type AgentRewindMode,
} from "@overtchat/agent-bridge";
import type { AgentRewindCapabilities } from "@overtchat/shared/agent-presentation";
import { useMeasuredPopoverAnchor } from "@/components/ui/useMeasuredPopoverAnchor";
import { record, text } from "@/lib/agents/model";
import { formatMessageTime } from "@/lib/messageTime";
import { useTheme } from "@/lib/theme";
import { AgentAttachedHistory } from "./AgentAttachedHistory";
import { AgentImage } from "./AgentImage";
import { AgentMenu } from "./AgentMenu";
import { AgentCopyButton, useCopied } from "./AgentMessageActions";
import { AgentRewindMenu, agentRewindMenuItems } from "./AgentRewindMenu";

export function agentUserMessageParts(
  message: unknown,
  t: TFunction,
) {
  const value = record(message);
  const parts = Array.isArray(value.content) ? value.content.map(record) : [];
  return {
    body:
      typeof value.content === "string"
        ? value.content
        : parts
            .filter((part) => part.type === "text")
            .map((part) => text(part.text))
            .join("\n"),
    images: parts
      .filter((part) => part.type === "image")
      .map((part) => ({
        label: text(part.filename) || t("agents.messages.attachedImage"),
        url:
          text(part.url) ||
          (part.data ? `data:${text(part.mimeType)};base64,${text(part.data)}` : ""),
      })),
  };
}

export function AgentUserMessage({
  message,
  timestamp,
  capabilities,
  disabled,
  onRewind,
}: {
  message: unknown;
  timestamp?: number;
  capabilities: AgentRewindCapabilities;
  disabled: boolean;
  onRewind?: (messageId: string, mode: AgentRewindMode) => Promise<void>;
}) {
  const { t } = useTranslation();
  const locale = useFormatLocale();
  const { colors, radii, fonts } = useTheme();
  const menu = useMeasuredPopoverAnchor();
  const { copy } = useCopied();
  const [rewinding, setRewinding] = useState(false);
  const value = record(message);
  const parts = agentUserMessageParts(message, t);
  const { images } = parts;
  // History sent ahead of the prompt folds away; the bubble holds what was typed.
  const { history, message: body } = splitAgentPromptHistory(parts.body);
  const id = typeof value.id === "string" ? value.id : null;
  const sending = !!id?.startsWith("submission:");
  const rewindable =
    !!onRewind && !!id && !sending && value.overtchatRewindable !== false;
  const rewind = (mode: AgentRewindMode) => {
    if (!id || !onRewind) return;
    setRewinding(true);
    void onRewind(id, mode).finally(() => setRewinding(false));
  };
  const menuSections = [
    {
      items: body
        ? [
            {
              key: "copy",
              label: t("common.actions.copy"),
              icon: "copy-outline" as const,
              onSelect: () =>
                copy(body, t("agents.mobile.messages.copyMessageFailed")),
            },
          ]
        : [],
    },
    {
      note: t("agents.rewind.cannotBeUndone"),
      items:
        rewindable && !disabled && !rewinding
          ? agentRewindMenuItems(capabilities, rewind, t)
          : [],
    },
  ];
  const hasMenu = menuSections.some((section) => section.items.length > 0);
  const single = images.length === 1;
  return (
    <View style={styles.row}>
      {images.length > 0 && (
        <View style={styles.images}>
          {images.map((image, index) => (
            <AgentImage
              key={index}
              url={image.url}
              label={image.label}
              width={single ? 220 : 104}
              height={single ? 165 : 104}
            />
          ))}
        </View>
      )}
      {history !== null && <AgentAttachedHistory text={history} />}
      {!!body && (
        <Pressable
          ref={menu.anchorRef}
          collapsable={false}
          accessibilityHint={
            hasMenu ? t("agents.mobile.messages.longPressActions") : undefined
          }
          onLongPress={() => {
            if (!hasMenu) return;
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
            menu.open();
          }}
          delayLongPress={300}
          style={({ pressed }) => [
            styles.bubble,
            {
              backgroundColor: colors.secondary,
              borderRadius: radii.xxl,
              opacity: pressed ? 0.9 : 1,
            },
          ]}
        >
          <Text
            style={{
              color: colors.secondaryForeground,
              fontFamily: fonts.sansRegular,
              fontSize: 15,
              lineHeight: 22,
            }}
          >
            {body}
          </Text>
        </Pressable>
      )}
      <View style={styles.meta}>
        {(sending || timestamp !== undefined) && (
          <Text
            style={{
              color: colors.mutedForeground,
              fontFamily: fonts.sansRegular,
              fontSize: 12,
              fontVariant: ["tabular-nums"],
              paddingHorizontal: 4,
            }}
          >
            {sending
              ? t("common.states.sending")
              : formatMessageTime(timestamp!, locale)}
          </Text>
        )}
        {rewindable && (
          <AgentRewindMenu
            capabilities={capabilities}
            disabled={disabled}
            pending={rewinding}
            onRewind={rewind}
          />
        )}
        {!!body && (
          <AgentCopyButton
            text={body}
            label={t("agents.messages.copyMessage")}
            copiedLabel={t("agents.messages.copiedMessage")}
            failureLabel={t("agents.mobile.messages.copyMessageFailed")}
          />
        )}
      </View>
      <AgentMenu
        from={menu.anchorRect}
        visible={menu.visible}
        sections={menuSections}
        onClose={menu.close}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: "flex-end", gap: 6 },
  images: {
    maxWidth: "85%",
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    gap: 6,
  },
  bubble: { maxWidth: "85%", paddingHorizontal: 16, paddingVertical: 11 },
  meta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 2,
    marginRight: -6,
    minHeight: 32,
  },
});
