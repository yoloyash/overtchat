import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import {
  BottomSheetBackdrop,
  type BottomSheetBackdropProps,
  BottomSheetModal,
  BottomSheetScrollView,
} from "@gorhom/bottom-sheet";
import { SheetBackdrop, SheetHandle } from "@/components/ui/SheetChrome";
import { forwardRef, useCallback } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ProjectIcon } from "@/components/projects/ProjectIcon";
import type { ProjectListItem } from "@/lib/queries/projects";
import { useTheme } from "@/lib/theme";

export type MoveToProjectSheetRef = BottomSheetModal;

export const MoveToProjectSheet = forwardRef<
  MoveToProjectSheetRef,
  {
    projects: ProjectListItem[];
    currentProjectId: string | null;
    onSelect: (projectId: string | null) => void;
  }
>(function MoveToProjectSheet({ projects, currentProjectId, onSelect }, ref) {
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

  function pick(projectId: string | null) {
    onSelect(projectId);
    (ref as React.RefObject<BottomSheetModal>)?.current?.dismiss();
  }

  return (
    <BottomSheetModal
      handleComponent={SheetHandle}
      ref={ref}
      enableDynamicSizing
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
          style={[
            styles.title,
            { color: colors.popoverForeground, fontFamily: fonts.serifSemiBold },
          ]}
        >
          {t("sidebar.mobile.chatMenu.moveToProject")}
        </Text>

        <Row
          label={t("sidebar.chat.noProject")}
          icon="remove-circle-outline"
          selected={currentProjectId === null}
          onPress={() => pick(null)}
        />

        {projects.length > 0 && (
          <View
            style={[styles.divider, { backgroundColor: colors.border }]}
          />
        )}

        {projects.length === 0 ? (
          <Text
            style={[
              styles.empty,
              { color: colors.mutedForeground, fontFamily: fonts.sansRegular },
            ]}
          >
            {t("sidebar.mobile.chatMenu.noProjectsYet")}
          </Text>
        ) : (
          projects.map((p) => (
            <Row
              key={p.id}
              label={p.name}
              project={p}
              selected={currentProjectId === p.id}
              onPress={() => pick(p.id)}
            />
          ))
        )}
      </BottomSheetScrollView>
    </BottomSheetModal>
  );
});

/** A destination: no project, drawn with `icon`, or a project with its own. */
function Row({
  label,
  icon,
  project,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
} & (
  | { icon: keyof typeof Ionicons.glyphMap; project?: undefined }
  | { icon?: undefined; project: ProjectListItem }
)) {
  const { colors, radii, fonts } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={selected}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: pressed ? colors.accent : "transparent",
          borderRadius: radii.md,
          opacity: selected ? 0.55 : 1,
        },
      ]}
    >
      {project ? (
        <ProjectIcon project={project} />
      ) : (
        <Ionicons name={icon} size={18} color={colors.mutedForeground} />
      )}
      <Text
        numberOfLines={1}
        style={[
          styles.rowLabel,
          { color: colors.foreground, fontFamily: fonts.sansRegular },
        ]}
      >
        {label}
      </Text>
      {selected && (
        <Ionicons
          name="checkmark"
          size={18}
          color={colors.mutedForeground}
          style={styles.rowCheck}
        />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 12, paddingTop: 4, gap: 4 },
  title: { fontSize: 18, paddingHorizontal: 8, paddingBottom: 8 },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 4 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  rowLabel: { fontSize: 15, flex: 1 },
  rowCheck: { marginLeft: "auto" },
  empty: { fontSize: 13, paddingHorizontal: 12, paddingVertical: 16 },
});
