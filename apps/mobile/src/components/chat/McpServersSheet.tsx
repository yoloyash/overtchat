import {
  type BottomSheetBackdropProps,
  BottomSheetModal,
  BottomSheetScrollView,
} from "@gorhom/bottom-sheet";
import type { ChatMcpServer } from "@overtchat/shared";
import { forwardRef, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, Switch, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SheetBackdrop, SheetHandle } from "@/components/ui/SheetChrome";
import { useTheme } from "@/lib/theme";

export type McpServersSheetRef = BottomSheetModal;

/** The MCP servers the open chat may use, each with a switch. */
export const McpServersSheet = forwardRef<
  McpServersSheetRef,
  {
    servers: readonly ChatMcpServer[];
    onToggle: (id: string) => void;
  }
>(function McpServersSheet({ servers, onToggle }, ref) {
  const { colors, radii, fonts } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();

  const renderBackdrop = useCallback(
    (props: BottomSheetBackdropProps) => (
      <SheetBackdrop
        {...props}
        appearsOnIndex={0}
        disappearsOnIndex={-1}
        pressBehavior="close"
      />
    ),
    [],
  );

  return (
    <BottomSheetModal
      handleComponent={SheetHandle}
      ref={ref}
      enableDynamicSizing
      topInset={insets.top}
      backdropComponent={renderBackdrop}
      backgroundStyle={{
        backgroundColor: colors.popover,
        borderTopLeftRadius: radii.xl,
        borderTopRightRadius: radii.xl,
      }}
      handleIndicatorStyle={{ backgroundColor: colors.mutedForeground }}
    >
      <BottomSheetScrollView
        contentContainerStyle={[
          styles.body,
          { paddingBottom: 16 + insets.bottom },
        ]}
      >
        <Text
          accessibilityRole="header"
          style={[
            styles.title,
            { color: colors.popoverForeground, fontFamily: fonts.serifSemiBold },
          ]}
        >
          {t("chat.composer.mcpServers")}
        </Text>
        {servers.map((server) => (
          <View
            key={server.id}
            style={[
              styles.row,
              { backgroundColor: colors.muted, borderRadius: radii.lg },
            ]}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.label,
                {
                  color: colors.popoverForeground,
                  fontFamily: fonts.sansMedium,
                },
              ]}
            >
              {server.name}
            </Text>
            <Switch
              value={server.active}
              onValueChange={() => onToggle(server.id)}
              accessibilityLabel={server.name}
              trackColor={{ true: colors.primary, false: colors.border }}
              thumbColor={colors.background}
            />
          </View>
        ))}
      </BottomSheetScrollView>
    </BottomSheetModal>
  );
});

const styles = StyleSheet.create({
  body: { paddingHorizontal: 16, paddingTop: 4, gap: 12 },
  title: { fontSize: 18, paddingHorizontal: 4 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 52,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  label: { flex: 1, fontSize: 14 },
});
