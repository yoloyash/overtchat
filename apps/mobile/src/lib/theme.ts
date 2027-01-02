import { useMemo } from "react";
import { useColorScheme } from "react-native";
import { mobileFonts, radii, type ColorTokens } from "@overtchat/shared";
import { accentPalettesRgb, accentSwatchesRgb } from "@overtchat/shared/theme.rn";
import { useAccentPref } from "@/lib/accentPref";
import { useThemePref } from "@/lib/appearance";
import { useFontPref } from "@/lib/fontPref";
import { FONT_SANS } from "@/lib/fonts";

/** The shared palette plus the tints mobile derives from it. */
export type ThemeColors = ColorTokens & {
  /** `destructive` at 10% opacity: the fill of an error box. */
  destructiveTint: string;
  /** The chosen accent's swatch: the fill of a control that is on. */
  highlight: string;
  /** `highlight` at 18% opacity: the fill of a row whose control is on. */
  highlightTint: string;
};

export type Theme = {
  colors: ThemeColors;
  radii: typeof radii;
  // Same semantic keys as mobileFonts, but the sans slots are swapped at runtime
  // by the per-device font picker, so the values widen to plain font-family strings.
  fonts: Record<keyof typeof mobileFonts, string>;
  scheme: "light" | "dark";
};

export function useTheme(): Theme {
  const pref = useThemePref();
  const fontId = useFontPref();
  const accentId = useAccentPref();
  const system = useColorScheme() === "dark" ? "dark" : "light";
  const scheme = pref === "system" ? system : pref;
  const palette = accentPalettesRgb[accentId][scheme];
  // Generated colours are `#rrggbbaa`; `1a` is 10%.
  const colors = useMemo(
    () => ({
      ...palette,
      destructiveTint: `${palette.destructive.slice(0, 7)}1a`,
      highlight: accentSwatchesRgb[accentId],
      highlightTint: `${accentSwatchesRgb[accentId].slice(0, 7)}2e`,
    }),
    [palette, accentId],
  );
  const fonts = useMemo(
    () => ({ ...mobileFonts, ...FONT_SANS[fontId] }),
    [fontId],
  );

  return useMemo(
    () => ({ colors, radii, fonts, scheme }),
    [colors, fonts, scheme],
  );
}
