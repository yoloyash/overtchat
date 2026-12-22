import { useTranslation } from "react-i18next";
import { Dimensions, View } from "react-native";
import {
  LOCALE_NATIVE_NAMES,
  SUPPORTED_LOCALES,
  type AppLanguage,
} from "@overtchat/shared/i18n";
import {
  SettingsPage,
  Section,
  Choice,
} from "@/components/settings/SettingsUI";
import { useThemePref, setThemePref } from "@/lib/appearance";
import {
  CHAT_WIDTHS,
  setChatWidthPref,
  useChatWidthPref,
} from "@/lib/chatWidthPref";
import { useFontPref, setFontPref } from "@/lib/fontPref";
import { FONT_OPTIONS } from "@/lib/fonts";
import { setLanguagePref, useLanguagePref } from "@/lib/languagePref";
import { canNarrowWideColumn, canWidenReadingColumn } from "@/lib/layout";
import { AccentPicker } from "@/components/ui/AccentPicker";

const LANGUAGES: AppLanguage[] = ["system", ...SUPPORTED_LOCALES];

export default function Appearance() {
  const { t } = useTranslation();
  const theme = useThemePref();
  const font = useFontPref();
  const chatWidth = useChatWidthPref();
  const language = useLanguagePref();
  // On a phone the conversation is narrower than the column, so the width
  // would change nothing.
  const screen = Dimensions.get("screen");
  const widthMatters = canWidenReadingColumn(screen);
  // "Wide" only where it is narrower than the full width; a device that
  // saved it elsewhere sees what it gets, the full width.
  const wideMatters = canNarrowWideColumn(screen);
  const shownChatWidth = chatWidth === "wide" && !wideMatters ? "full" : chatWidth;
  return (
    <SettingsPage title={t("settings.appearance.title")}>
      <Section
        title={t("settings.appearance.display.title")}
        description={t("settings.appearance.display.description")}
      >
        <Choice
          title={t("settings.appearance.theme.title")}
          value={theme}
          onChange={setThemePref}
          options={[
            { value: "system", label: t("settings.appearance.theme.system") },
            { value: "light", label: t("settings.appearance.theme.light") },
            { value: "dark", label: t("settings.appearance.theme.dark") },
          ]}
        />
        <Choice
          title={t("settings.appearance.font.title")}
          searchLabel={t("settings.mobile.appearance.searchFont")}
          value={font}
          onChange={setFontPref}
          options={FONT_OPTIONS.map((o) => ({ value: o.id, label: o.label }))}
        />
        {widthMatters && (
          <Choice
            title={t("settings.appearance.chatWidth.title")}
            value={shownChatWidth}
            onChange={setChatWidthPref}
            options={CHAT_WIDTHS.filter(
              (value) => value !== "wide" || wideMatters,
            ).map((value) => ({
              value,
              label: t(`settings.appearance.chatWidth.${value}`),
            }))}
          />
        )}
        <Choice
          title={t("settings.appearance.language.title")}
          searchLabel={t("settings.mobile.appearance.searchLanguage")}
          value={language}
          onChange={setLanguagePref}
          options={LANGUAGES.map((value) => ({
            value,
            label:
              value === "system"
                ? t("settings.appearance.language.system")
                : LOCALE_NATIVE_NAMES[value],
          }))}
        />
      </Section>
      <Section title={t("settings.appearance.accent.title")}>
        <View style={{ padding: 14 }}>
          <AccentPicker />
        </View>
      </Section>
    </SettingsPage>
  );
}
