import { useState } from "react";
import { Modal, Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { isQuestionDate } from "@overtchat/shared";
import { useTheme } from "@/lib/theme";

export function QuestionDatePicker({ label, value, disabled, onChange }: {
  label: string;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const { colors, fonts } = useTheme();
  const locale = i18n.resolvedLanguage;
  const [month, setMonth] = useState<Date | null>(null);
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
  const monthFormat = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" });
  const display = isQuestionDate(value) ? dateFormat.format(new Date(value)) : t("chat.questions.chooseDate");

  function show() {
    const now = new Date();
    const base = isQuestionDate(value) ? value : dateString(now.getFullYear(), now.getMonth(), now.getDate());
    setMonth(new Date(`${base.slice(0, 7)}-01T00:00:00Z`));
  }

  function select(date: string) {
    setMonth(null);
    onChange(date);
  }

  return (
    <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
      <Text style={{ color: colors.foreground, fontFamily: fonts.sansMedium, fontSize: 13 }}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${display}`} disabled={disabled}
        onPress={show} style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 8,
          borderWidth: 1, borderColor: colors.border, borderRadius: 9 }}>
        <Text style={{ flex: 1, color: value ? colors.foreground : colors.mutedForeground, fontSize: 13 }}>{display}</Text>
        <Ionicons name="calendar-outline" size={16} color={colors.mutedForeground} />
      </Pressable>
      {month && <Modal transparent animationType="fade" onRequestClose={() => setMonth(null)}>
        <View style={{ flex: 1, justifyContent: "center", alignItems: "center", padding: 18, backgroundColor: "#0008" }}>
          <View accessibilityViewIsModal style={{ backgroundColor: colors.card, width: "100%", maxWidth: 350,
            borderRadius: 14, padding: 14, gap: 6 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <MonthButton direction={-1} month={month} onChange={setMonth} />
              <Text accessibilityRole="header" style={{ fontFamily: fonts.sansSemiBold, color: colors.foreground }}>
                {monthFormat.format(month)}
              </Text>
              <MonthButton direction={1} month={month} onChange={setMonth} />
            </View>
            <CalendarDays month={month} locale={locale} selected={value} onPick={select} />
            <View style={{ flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap" }}>
              <Pressable accessibilityRole="button" onPress={() => {
                const now = new Date();
                select(dateString(now.getFullYear(), now.getMonth(), now.getDate()));
              }} style={{ padding: 10 }}>
                <Text style={{ color: colors.foreground }}>{t("chat.questions.today")}</Text>
              </Pressable>
              {value !== "" && <Pressable accessibilityRole="button" onPress={() => select("")} style={{ padding: 10 }}>
                <Text style={{ color: colors.foreground }}>{t("chat.questions.clearDate")}</Text>
              </Pressable>}
              <Pressable accessibilityRole="button" onPress={() => setMonth(null)} style={{ padding: 10 }}>
                <Text style={{ color: colors.foreground }}>{t("chat.questions.closeCalendar")}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>}
    </View>
  );
}

function MonthButton({ direction, month, onChange }: { direction: -1 | 1; month: Date; onChange: (date: Date) => void }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const target = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + direction, 1));
  const valid = target.getUTCFullYear() >= 1000 && target.getUTCFullYear() <= 9999;
  return (
    <Pressable accessibilityRole="button" disabled={!valid}
      accessibilityLabel={t(direction < 0 ? "chat.questions.previousMonth" : "chat.questions.nextMonth")}
      onPress={() => onChange(target)} style={{ padding: 10, opacity: valid ? 1 : 0.4 }}>
      <Ionicons name={direction < 0 ? "chevron-back" : "chevron-forward"} size={20} color={colors.foreground} />
    </Pressable>
  );
}

function CalendarDays({ month, locale, selected, onPick }: {
  month: Date;
  locale?: string;
  selected: string;
  onPick: (date: string) => void;
}) {
  const { colors } = useTheme();
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "narrow", timeZone: "UTC" });
  const label = new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone: "UTC" });
  const offset = (month.getUTCDay() + 6) % 7;
  const length = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
      {Array.from({ length: 7 }, (_, index) => (
        <Text key={`weekday-${index}`} style={{ width: "14.28%", textAlign: "center", color: colors.mutedForeground, marginBottom: 4 }}>
          {weekday.format(new Date(Date.UTC(2024, 0, index + 1)))}
        </Text>
      ))}
      {Array.from({ length: offset + length }, (_, index) => {
        const day = index - offset + 1;
        if (day < 1) return <View key={`empty-${index}`} style={{ width: "14.28%" }} />;
        const date = dateString(month.getUTCFullYear(), month.getUTCMonth(), day);
        const active = date === selected;
        return (
          <Pressable key={date} accessibilityRole="button" accessibilityState={{ selected: active }}
            accessibilityLabel={label.format(new Date(date))}
            onPress={() => onPick(date)} style={{ width: "14.28%", height: 40, alignItems: "center",
              justifyContent: "center", borderRadius: 8, backgroundColor: active ? colors.primary : "transparent" }}>
            <Text style={{ color: active ? colors.primaryForeground : colors.foreground }}>{day}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function dateString(year: number, month: number, day: number): string {
  return new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
}
