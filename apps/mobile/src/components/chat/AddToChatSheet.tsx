import { Ionicons } from "@expo/vector-icons";
import {
  type BottomSheetBackdropProps,
  BottomSheetModal,
  BottomSheetScrollView,
  useBottomSheet,
} from "@gorhom/bottom-sheet";
import type { ChatMcpServer } from "@overtchat/shared";
import * as Haptics from "expo-haptics";
import { forwardRef, useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SheetBackdrop, SheetHandle } from "@/components/ui/SheetChrome";
import {
  SheetActionRow,
  SheetRowGroup,
  SheetToggleRow,
} from "@/components/ui/SheetRows";
import { useTheme } from "@/lib/theme";

export type AddToChatSheetRef = BottomSheetModal;

type ToolKey = "camera" | "photos" | "files";

const TOOLS = [
  { key: "camera" as ToolKey, labelKey: "chat.mobile.addToChat.camera" as const, icon: "camera-outline" as const },
  { key: "photos" as ToolKey, labelKey: "chat.mobile.addToChat.photos" as const, icon: "image-outline" as const },
  { key: "files" as ToolKey, labelKey: "chat.mobile.addToChat.files" as const, icon: "document-outline" as const },
];

const NO_SERVERS: readonly ChatMcpServer[] = [];

export const AddToChatSheet = forwardRef<
  AddToChatSheetRef,
  {
    imageAvailable?: boolean;
    onCreateImage?: () => void;
    searchAvailable: boolean;
    searchUnavailableReason: string;
    searchRequested: boolean;
    onToggleSearchRequested: (next: boolean) => void;
    openuiAvailable?: boolean;
    openuiUnavailableReason?: string;
    openuiRequested?: boolean;
    onToggleOpenUIRequested?: (next: boolean) => void;
    /** The MCP servers the user may use in this chat; the section is hidden when empty. */
    mcpServers?: readonly ChatMcpServer[];
    /** Why this chat cannot switch MCP servers, when it cannot. */
    mcpUnavailableReason?: string;
    onToggleMcpServer?: (id: string) => void;
    /** Switches every server of this chat on or off at once. */
    onSetAllMcpServers?: (active: boolean) => void;
    onPickTool?: (tool: ToolKey) => void;
  }
>(function AddToChatSheet(
  {
    imageAvailable, onCreateImage,
    searchAvailable,
    searchUnavailableReason,
    searchRequested,
    onToggleSearchRequested,
    openuiAvailable = false,
    openuiUnavailableReason = "",
    openuiRequested = false,
    onToggleOpenUIRequested,
    mcpServers = NO_SERVERS,
    mcpUnavailableReason,
    onToggleMcpServer,
    onSetAllMcpServers,
    onPickTool,
  },
  ref,
) {
  const { colors, radii, fonts } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const mcpActiveCount = mcpServers.filter((server) => server.active).length;
  const mcpLocked = Boolean(mcpUnavailableReason);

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
      maxDynamicContentSize={Math.round(height * 0.86)}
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
        contentContainerStyle={[styles.body, { paddingBottom: 16 + insets.bottom }]}
      >
        <View style={styles.header}>
          <Text
            accessibilityRole="header"
            style={[
              styles.title,
              { color: colors.popoverForeground, fontFamily: fonts.serifSemiBold },
            ]}
          >
            {t("chat.mobile.addToChat.title")}
          </Text>
          <DoneButton />
        </View>

        <View style={styles.tileRow}>
          {TOOLS.map((tool) => (
            <Pressable
              key={tool.key}
              accessibilityRole="button"
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                onPickTool?.(tool.key);
              }}
              style={({ pressed }) => [
                styles.tile,
                {
                  backgroundColor: pressed ? colors.accent : colors.muted,
                  transform: [{ scale: pressed ? 0.96 : 1 }],
                },
              ]}
            >
              <Ionicons
                name={tool.icon}
                size={22}
                color={colors.popoverForeground}
              />
              <Text
                style={[
                  styles.tileLabel,
                  {
                    color: colors.popoverForeground,
                    fontFamily: fonts.sansMedium,
                  },
                ]}
              >
                {t(tool.labelKey)}
              </Text>
            </Pressable>
          ))}
        </View>

        <SectionLabel>{t("chat.mobile.addToChat.forThisMessage")}</SectionLabel>
        <SheetRowGroup>
          <SheetToggleRow
            icon="globe-outline"
            label={t("chat.mobile.addToChat.searchThisMessage")}
            description={searchAvailable ? undefined : searchUnavailableReason}
            value={searchRequested}
            disabled={!searchAvailable}
            onValueChange={onToggleSearchRequested}
            accessibilityLabel={
              searchAvailable
                ? t("chat.commands.items.search.description")
                : searchUnavailableReason
            }
          />
          <SheetToggleRow
            icon="grid-outline"
            label={t("chat.composer.interactiveUI")}
            description={
              !openuiAvailable && openuiUnavailableReason
                ? openuiUnavailableReason
                : undefined
            }
            value={openuiRequested}
            disabled={!openuiAvailable}
            onValueChange={(next) => onToggleOpenUIRequested?.(next)}
            accessibilityLabel={
              openuiAvailable
                ? t("chat.mobile.addToChat.renderInteractiveUI")
                : openuiUnavailableReason
            }
          />
        </SheetRowGroup>

        {mcpServers.length > 0 ? (
          <>
            <View style={styles.sectionRow}>
              <View style={styles.sectionCopy}>
                <SectionLabel>{t("chat.composer.mcpServers")}</SectionLabel>
                <Text
                  style={[
                    styles.sectionHint,
                    { color: colors.mutedForeground, fontFamily: fonts.sansRegular },
                  ]}
                >
                  {mcpUnavailableReason ??
                    t("chat.composer.mcpServersOn", {
                      active: mcpActiveCount,
                      total: mcpServers.length,
                    })}
                </Text>
              </View>
              {!mcpLocked && onSetAllMcpServers ? (
                <Pressable
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    onSetAllMcpServers(mcpActiveCount === 0);
                  }}
                  style={({ pressed }) => [
                    styles.sectionAction,
                    { opacity: pressed ? 0.6 : 1 },
                  ]}
                >
                  <Text
                    style={{
                      color: colors.highlight,
                      fontFamily: fonts.sansMedium,
                      fontSize: 14,
                    }}
                  >
                    {mcpActiveCount === 0
                      ? t("chat.mobile.addToChat.mcpAllOn")
                      : t("chat.mobile.addToChat.mcpAllOff")}
                  </Text>
                </Pressable>
              ) : null}
            </View>
            <SheetRowGroup>
              {mcpServers.map((server) => (
                <SheetToggleRow
                  key={server.id}
                  icon="server-outline"
                  label={server.name}
                  value={server.active}
                  disabled={mcpLocked}
                  onValueChange={() => onToggleMcpServer?.(server.id)}
                />
              ))}
            </SheetRowGroup>
          </>
        ) : null}

        {imageAvailable ? (
          <View style={styles.spaced}>
            <SheetRowGroup>
              <SheetActionRow
                icon="image-outline"
                label={t("chat.composer.createImage")}
                onPress={onCreateImage}
              />
            </SheetRowGroup>
          </View>
        ) : null}
      </BottomSheetScrollView>
    </BottomSheetModal>
  );
});

/** Closes the sheet; switches above stay as they are, so several can be set first. */
function DoneButton() {
  const { colors, fonts } = useTheme();
  const { t } = useTranslation();
  const { close } = useBottomSheet();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => close()}
      style={({ pressed }) => [
        styles.done,
        {
          backgroundColor: pressed ? colors.accent : colors.muted,
          transform: [{ scale: pressed ? 0.95 : 1 }],
        },
      ]}
    >
      <Text
        style={{
          color: colors.popoverForeground,
          fontFamily: fonts.sansSemiBold,
          fontSize: 14,
        }}
      >
        {t("common.actions.done")}
      </Text>
    </Pressable>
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
  body: { paddingHorizontal: 12, paddingTop: 4, gap: 8 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 4,
    paddingBottom: 4,
  },
  title: { flex: 1, fontSize: 20 },
  done: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  tileRow: { flexDirection: "row", gap: 8 },
  tile: {
    flex: 1,
    height: 84,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  tileLabel: { fontSize: 13.5 },
  sectionLabel: {
    fontSize: 13,
    paddingHorizontal: 6,
    paddingTop: 12,
  },
  sectionRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  sectionCopy: { flex: 1, minWidth: 0 },
  sectionHint: { fontSize: 12.5, paddingHorizontal: 6, paddingTop: 2, paddingBottom: 2 },
  sectionAction: {
    minHeight: 36,
    paddingHorizontal: 8,
    justifyContent: "center",
  },
  spaced: { paddingTop: 8 },
});
