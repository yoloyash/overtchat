import { Feather, Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useTheme } from "@/lib/theme";
import { MarkdownBody } from "./MarkdownBody";

/**
 * The line a compaction leaves in a transcript, shared by chats and agent
 * sessions. With a summary, the label opens the text that now stands in for
 * the older messages.
 */
export function CompactionDivider({
  label,
  detail,
  active = false,
  failed = false,
  summary,
  testID,
}: {
  label: string;
  detail?: string | null;
  active?: boolean;
  failed?: boolean;
  summary?: string;
  testID?: string;
}) {
  const { colors, fonts } = useTheme();
  const [open, setOpen] = useState(false);
  const text = {
    color: colors.mutedForeground,
    fontFamily: fonts.sansRegular,
    fontSize: 14,
    lineHeight: 21,
  };
  const rule = <View style={[styles.rule, { backgroundColor: colors.border }]} />;
  const content = (
    <>
      {active ? (
        <ActivityIndicator size="small" color={colors.mutedForeground} />
      ) : (
        <Ionicons name="contract-outline" size={14} color={colors.mutedForeground} />
      )}
      <View style={styles.text}>
        <Text style={[text, styles.centered, failed && { color: colors.destructive }]}>
          {label}
        </Text>
        {detail && <Text style={[text, styles.centered]}>{detail}</Text>}
      </View>
    </>
  );

  return (
    <View testID={testID} style={styles.root}>
      <View style={styles.line}>
        {rule}
        {summary ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            hitSlop={6}
            onPress={() => setOpen(!open)}
            style={({ pressed }) => [styles.label, { opacity: pressed ? 0.7 : 1 }]}
          >
            {content}
            <Feather
              name={open ? "chevron-up" : "chevron-down"}
              size={14}
              color={colors.mutedForeground}
            />
          </Pressable>
        ) : (
          <View accessible accessibilityLabel={label} style={styles.label}>
            {content}
          </View>
        )}
        {rule}
      </View>
      {summary && open && (
        <View style={styles.summary}>
          <MarkdownBody math={false} text={summary} variant="thinking" selectable />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { paddingVertical: 4 },
  line: { flexDirection: "row", alignItems: "center", gap: 12 },
  rule: { height: StyleSheet.hairlineWidth, flex: 1 },
  label: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 },
  text: { flexShrink: 1, alignItems: "center" },
  centered: { textAlign: "center" },
  summary: { marginTop: 10 },
});
