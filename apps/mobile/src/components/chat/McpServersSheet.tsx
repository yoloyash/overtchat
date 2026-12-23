import {
  type BottomSheetBackdropProps,
  BottomSheetModal,
  BottomSheetScrollView,
} from "@gorhom/bottom-sheet";
import type { ChatMcpServer } from "@overtchat/shared";
import { forwardRef, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, Text } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SheetBackdrop, SheetHandle } from "@/components/ui/SheetChrome";
import { SheetRowGroup, SheetToggleRow } from "@/components/ui/SheetRows";
import { useTheme } from "@/lib/theme";

export type McpServersSheetRef = BottomSheetModal;

/** The MCP servers the open chat may use, each a row that switches it. */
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
        borderTopLeftRadius: radii.xxl,
        borderTopRightRadius: radii.xxl,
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
        <SheetRowGroup>
          {servers.map((server) => (
            <SheetToggleRow
              key={server.id}
              icon="server-outline"
              label={server.name}
              value={server.active}
              onValueChange={() => onToggle(server.id)}
            />
          ))}
        </SheetRowGroup>
      </BottomSheetScrollView>
    </BottomSheetModal>
  );
});

const styles = StyleSheet.create({
  body: { paddingHorizontal: 12, paddingTop: 4, gap: 12 },
  title: { fontSize: 20, paddingHorizontal: 4 },
});
