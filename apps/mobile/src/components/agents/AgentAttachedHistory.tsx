import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/lib/theme";

/** Attached history as the agent is given it, in a box that scrolls. */
export function AgentHistoryText({ text }: { text: string }) {
  const { colors, fonts, radii } = useTheme();
  return (
    <ScrollView
      nestedScrollEnabled
      style={[
        styles.box,
        { borderColor: colors.border, borderRadius: radii.xl },
      ]}
      contentContainerStyle={styles.boxContent}
    >
      <Text
        selectable
        style={{
          color: colors.mutedForeground,
          fontFamily: fonts.sansRegular,
          fontSize: 13,
          lineHeight: 19,
        }}
      >
        {text}
      </Text>
    </ScrollView>
  );
}

/**
 * The history sent ahead of a prompt, folded to one line above the prompt's
 * bubble. It opens to show exactly what the agent was given.
 */
export function AgentAttachedHistory({ text }: { text: string }) {
  const { t } = useTranslation();
  const { colors, fonts, radii } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.attached}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((current) => !current)}
        hitSlop={6}
        style={({ pressed }) => [
          styles.pill,
          {
            backgroundColor: colors.muted,
            borderRadius: radii.xl,
            opacity: pressed ? 0.7 : 1,
          },
        ]}
      >
        <Ionicons
          name={open ? "chevron-down" : "chevron-forward"}
          size={14}
          color={colors.mutedForeground}
        />
        <Text
          style={{
            color: colors.mutedForeground,
            fontFamily: fonts.sansRegular,
            fontSize: 13,
          }}
        >
          {t("agents.newSession.chatHistoryAttached")}
        </Text>
      </Pressable>
      {open && <AgentHistoryText text={text} />}
    </View>
  );
}

const styles = StyleSheet.create({
  attached: { maxWidth: "85%", alignItems: "flex-end", gap: 6 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  box: {
    alignSelf: "stretch",
    maxHeight: 240,
    borderWidth: StyleSheet.hairlineWidth,
  },
  boxContent: { paddingHorizontal: 12, paddingVertical: 10 },
});
