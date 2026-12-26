import { useTranslation } from "react-i18next";
import {
  type BottomSheetBackdropProps,
  BottomSheetModal,
  BottomSheetScrollView,
  BottomSheetTextInput,
} from "@gorhom/bottom-sheet";
import { Ionicons } from "@expo/vector-icons";
import type { ProjectColorId } from "@overtchat/shared";
import { SheetBackdrop, SheetHandle } from "@/components/ui/SheetChrome";
import { forwardRef, useCallback, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ProjectAppearancePicker,
  useProjectAppearanceDraft,
} from "@/components/projects/ProjectAppearancePicker";
import { ProjectIcon } from "@/components/projects/ProjectIcon";
import type { ProjectListItem } from "@/lib/queries/projects";
import { useTheme } from "@/lib/theme";

export type CreateProjectSheetRef = BottomSheetModal;

export type ProjectDetails = {
  name: string;
  /** A symbol's id or one emoji; null keeps the default folder. */
  icon: string | null;
  /** Null keeps the default gray. */
  color: ProjectColorId | null;
};

/**
 * Names a new project; the icon beside the name opens the choice of icon and
 * color. Given a project, it changes that project's icon and color instead.
 */
export const CreateProjectSheet = forwardRef<
  CreateProjectSheetRef,
  {
    project?: ProjectListItem;
    submitting: boolean;
    onSubmit: (details: ProjectDetails) => void;
  }
>(function CreateProjectSheet({ project, submitting, onSubmit }, ref) {
  const { colors, radii, fonts } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const keyboardHeight = useKeyboardState((s) => (s.isVisible ? s.height : 0));
  const [name, setName] = useState("");
  // Each opening draws the picker afresh, on the tab that fits the icon.
  const [opening, setOpening] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const draft = useProjectAppearanceDraft();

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

  const trimmed = project ? project.name : name.trim();
  const canSubmit = trimmed.length > 0 && !submitting;
  const submitLabel = project ? t("common.actions.save") : t("common.actions.create");
  const showPicker = project !== undefined || pickerOpen;

  function submit() {
    if (!canSubmit) return;
    onSubmit({ name: trimmed, icon: draft.icon, color: draft.color });
  }

  // The sheet itself rises above the keyboard. The picker is taller than the
  // room that leaves, so its last rows need the keyboard's height to scroll
  // clear of it.
  const bottomPadding =
    keyboardHeight > 0
      ? 16 + (showPicker ? keyboardHeight : 0)
      : 16 + insets.bottom;

  return (
    <BottomSheetModal
      handleComponent={SheetHandle}
      ref={ref}
      enableDynamicSizing
      topInset={insets.top}
      maxDynamicContentSize={Math.round(height * 0.9)}
      keyboardBehavior="interactive"
      keyboardBlurBehavior="restore"
      backdropComponent={renderBackdrop}
      onAnimate={(from, to) => {
        // Opening starts from the project as saved, or from a blank name.
        if (from !== -1 || to < 0) return;
        setOpening((count) => count + 1);
        if (project) draft.reset(project.icon ?? null, project.color ?? null);
      }}
      onDismiss={() => {
        setName("");
        setPickerOpen(false);
        draft.reset();
      }}
      backgroundStyle={{
        backgroundColor: colors.popover,
        borderTopLeftRadius: radii.xl,
        borderTopRightRadius: radii.xl,
      }}
      handleIndicatorStyle={{ backgroundColor: colors.mutedForeground }}
    >
      <BottomSheetScrollView
        contentContainerStyle={[styles.body, { paddingBottom: bottomPadding }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <Text
            accessibilityRole="header"
            style={[
              styles.title,
              { color: colors.popoverForeground, fontFamily: fonts.serifSemiBold },
            ]}
          >
            {project
              ? t("projects.appearance.editAppearance")
              : t("sidebar.sections.newProject")}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={submitLabel}
            accessibilityState={{ disabled: !canSubmit }}
            disabled={!canSubmit}
            onPress={submit}
            style={({ pressed }) => [
              styles.button,
              {
                backgroundColor: colors.primary,
                borderRadius: radii.md,
                opacity: !canSubmit ? 0.4 : pressed ? 0.85 : 1,
                transform: [{ scale: pressed ? 0.96 : 1 }],
              },
            ]}
          >
            {submitting ? (
              <ActivityIndicator color={colors.primaryForeground} size="small" />
            ) : (
              <Text
                style={[
                  styles.buttonText,
                  { color: colors.primaryForeground, fontFamily: fonts.sansSemiBold },
                ]}
              >
                {submitLabel}
              </Text>
            )}
          </Pressable>
        </View>
        {project ? null : (
          <Text
            style={[
              styles.subtitle,
              { color: colors.mutedForeground, fontFamily: fonts.sansRegular },
            ]}
          >
            {t("sidebar.projects.createDialog.description")}
          </Text>
        )}

        <View style={[styles.preview, { backgroundColor: colors.muted }]}>
          {project ? (
            <>
              <ProjectIcon project={draft} size="lg" />
              <Text
                numberOfLines={1}
                style={[
                  styles.name,
                  { color: colors.foreground, fontFamily: fonts.sansMedium },
                ]}
              >
                {project.name}
              </Text>
            </>
          ) : (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("projects.appearance.editAppearance")}
                accessibilityState={{ expanded: pickerOpen }}
                onPress={() => setPickerOpen((open) => !open)}
                style={({ pressed }) => ({
                  transform: [{ scale: pressed ? 0.94 : 1 }],
                })}
              >
                <ProjectIcon project={draft} size="lg" />
                <View
                  style={[
                    styles.edit,
                    { backgroundColor: colors.popover, borderColor: colors.muted },
                  ]}
                >
                  <Ionicons name="pencil" size={10} color={colors.foreground} />
                </View>
              </Pressable>
              <BottomSheetTextInput
                value={name}
                onChangeText={setName}
                placeholder={t("sidebar.projects.createDialog.namePlaceholder")}
                accessibilityLabel={t("sidebar.projects.createDialog.nameLabel")}
                placeholderTextColor={colors.mutedForeground}
                maxLength={120}
                autoFocus
                returnKeyType="done"
                onSubmitEditing={submit}
                style={[
                  styles.input,
                  {
                    color: colors.foreground,
                    backgroundColor: colors.popover,
                    borderRadius: radii.md,
                    fontFamily: fonts.sansRegular,
                  },
                ]}
              />
            </>
          )}
        </View>

        {showPicker ? <ProjectAppearancePicker key={opening} draft={draft} /> : null}
      </BottomSheetScrollView>
    </BottomSheetModal>
  );
});

const styles = StyleSheet.create({
  body: { paddingHorizontal: 12, paddingTop: 4, gap: 8 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 4,
    minHeight: 48,
  },
  title: { flex: 1, fontSize: 20 },
  subtitle: { fontSize: 13, paddingHorizontal: 4, marginTop: -4 },
  preview: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 16,
    padding: 12,
  },
  name: { flex: 1, minWidth: 0, fontSize: 16 },
  edit: {
    position: "absolute",
    right: -4,
    bottom: -4,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  input: {
    flex: 1,
    minWidth: 0,
    fontSize: 16,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  button: {
    minHeight: 40,
    minWidth: 88,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: { fontSize: 14 },
});
