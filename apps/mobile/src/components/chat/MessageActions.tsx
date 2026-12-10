import { Feather } from "@expo/vector-icons";
import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import type { SpeechStatus } from "@/lib/useSpeech";
import { useTheme } from "@/lib/theme";

export function MessageActions({
  onCopy,
  onMore,
  moreAnchorRef,
  onRegenerate,
  onContinue,
  onFork,
  onHandOff,
  onSpeak,
  copied,
  speechStatus = "idle",
}: {
  onCopy: () => void;
  onMore?: () => void;
  moreAnchorRef?: Ref<View>;
  onRegenerate?: () => void;
  onContinue?: () => void;
  /** Starts a chat from the conversation up to this reply. */
  onFork?: () => void;
  /** Hands the conversation up to this reply to a new agent session. */
  onHandOff?: () => void;
  onSpeak?: () => void;
  copied: boolean;
  speechStatus?: SpeechStatus;
}) {
  const { colors } = useTheme();
  const { t } = useTranslation();

  return (
    <View style={styles.row}>
      <IconButton
        icon={copied ? "check" : "copy"}
        onPress={onCopy}
        color={colors.mutedForeground}
        accessibilityLabel={copied ? t("common.states.copied") : t("chat.mobile.messages.copyMessage")}
      />
      {onRegenerate ? (
        <IconButton
          icon="rotate-ccw"
          onPress={onRegenerate}
          color={colors.mutedForeground}
          accessibilityLabel={t("chat.mobile.messages.regenerateResponse")}
        />
      ) : null}
      {onSpeak ? (
        <IconButton
          icon={
            speechStatus === "playing" || speechStatus === "paused"
              ? "square"
              : speechStatus === "loading"
                ? "loader"
                : "volume-2"
          }
          onPress={onSpeak}
          color={colors.mutedForeground}
          accessibilityLabel={
            speechStatus === "playing" || speechStatus === "paused"
              ? t("chat.mobile.messages.stopReading")
              : speechStatus === "loading"
                ? t("chat.mobile.messages.loadingSpeech")
                : t("chat.mobile.messages.readAloud")
          }
        />
      ) : null}
      {onContinue ? (
        <IconButton
          icon="play"
          onPress={onContinue}
          color={colors.mutedForeground}
          accessibilityLabel={t("chat.messages.continueResponse")}
        />
      ) : null}
      {onFork ? (
        <IconButton
          icon="git-branch"
          onPress={onFork}
          color={colors.mutedForeground}
          accessibilityLabel={t("chat.messages.forkFromResponse")}
        />
      ) : null}
      {onHandOff ? (
        <IconButton
          icon="terminal"
          onPress={onHandOff}
          color={colors.mutedForeground}
          accessibilityLabel={t("chat.messages.handOffToAgent")}
        />
      ) : null}
      {onMore ? (
        <IconButton
          buttonRef={moreAnchorRef}
          icon="more-horizontal"
          onPress={onMore}
          color={colors.mutedForeground}
          accessibilityLabel={t("chat.mobile.messages.moreMessageActions")}
        />
      ) : null}
    </View>
  );
}

function IconButton({
  buttonRef,
  icon,
  onPress,
  color,
  accessibilityLabel,
}: {
  buttonRef?: Ref<View>;
  icon: React.ComponentProps<typeof Feather>["name"];
  onPress: () => void;
  color: string;
  accessibilityLabel: string;
}) {
  return (
    <Pressable
      ref={buttonRef}
      onPress={onPress}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [styles.btn, { opacity: pressed ? 0.5 : 1 }]}
    >
      <Feather name={icon} size={16} color={color} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 4, marginTop: 6 },
  btn: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
});
