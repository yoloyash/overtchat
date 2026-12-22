import { useTranslation } from "react-i18next";
import {
  type BottomSheetBackdropProps,
  BottomSheetModal,
  BottomSheetScrollView,
  BottomSheetTextInput,
} from "@gorhom/bottom-sheet";
import {
  type ProjectColorId,
  resolveProjectAppearance,
} from "@overtchat/shared";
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
import { ProjectIconTile } from "@/components/projects/ProjectIcon";
import type { ProjectListItem } from "@/lib/queries/projects";
import { useTheme } from "@/lib/theme";

export type CreateProjectSheetRef = BottomSheetModal;

export type ProjectDetails = {
  name: string;
  /** A symbol's id or one emoji. */
  icon: string;
  color: ProjectColorId;
};

/**
 * Names a new project and picks its icon and color. Given a project, it edits
 * that project's name, icon and color instead.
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
  const draft = useProjectAppearanceDraft(name);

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

  const trimmed = name.trim();
  const canSubmit = trimmed.length > 0 && !submitting;
  const submitLabel = project ? t("common.actions.save") : t("common.actions.create");

  function submit() {
    if (!canSubmit) return;
    onSubmit({ name: trimmed, icon: draft.icon, color: draft.color });
  }

  const bottomPadding =
    keyboardHeight > 0 ? keyboardHeight + 16 : 16 + insets.bottom;

  return (
    <BottomSheetModal
      handleComponent={SheetHandle}
      ref={ref}
      enableDynamicSizing
      maxDynamicContentSize={Math.round(height * 0.9)}
      backdropComponent={renderBackdrop}
      onAnimate={(from, to) => {
        // Opening starts from the project as saved, or from a blank name.
        if (from !== -1 || to < 0) return;
        setOpening((count) => count + 1);
        if (project) {
          const saved = resolveProjectAppearance(project);
          setName(project.name);
          draft.reset(saved.icon, saved.color);
        }
      }}
      onDismiss={() => {
        setName("");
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
            {project ? t("projects.appearance.editTitle") : t("sidebar.sections.newProject")}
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
          <ProjectIconTile icon={draft.icon} color={draft.color} size="lg" />
          <BottomSheetTextInput
            value={name}
            onChangeText={setName}
            placeholder={t("sidebar.projects.createDialog.namePlaceholder")}
            accessibilityLabel={t("sidebar.projects.createDialog.nameLabel")}
            placeholderTextColor={colors.mutedForeground}
            maxLength={120}
            autoFocus={!project}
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
        </View>

        <ProjectAppearancePicker key={opening} name={name} draft={draft} />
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
