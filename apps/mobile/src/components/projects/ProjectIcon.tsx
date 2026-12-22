import {
  PROJECT_ICON_PATHS,
  type ProjectColorId,
  type ProjectIconId,
  projectGlyph,
  resolveProjectAppearance,
} from "@overtchat/shared";
import { accentSwatchesRgb } from "@overtchat/shared/theme.rn";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useTheme } from "@/lib/theme";

function mixWithWhite(hex: string, share: number): string {
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16);
    const mixed = Math.round(value * share + 255 * (1 - share));
    return mixed.toString(16).padStart(2, "0");
  };
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

/**
 * A project color as a tile draws it: a soft tint behind, the color itself
 * for the symbol. On dark backgrounds the symbol is lightened to stand out.
 */
export function projectTileColors(
  color: ProjectColorId,
  scheme: "light" | "dark",
): { background: string; glyph: string } {
  const swatch = accentSwatchesRgb[color].slice(0, 7);
  return scheme === "dark"
    ? { background: `${swatch}47`, glyph: mixWithWhite(swatch, 0.65) }
    : { background: `${swatch}2e`, glyph: swatch };
}

/** One of the project symbols, filled with `color`. */
export function ProjectSymbol({
  id,
  size,
  color,
}: {
  id: ProjectIconId;
  size: number;
  color: string;
}) {
  return (
    <Svg accessible={false} width={size} height={size} viewBox="0 0 24 24">
      <Path d={PROJECT_ICON_PATHS[id]} fill={color} />
    </Svg>
  );
}

const SIZES = {
  xs: { box: 20, radius: 6, glyph: 13 },
  sm: { box: 26, radius: 8, glyph: 16 },
  md: { box: 36, radius: 11, glyph: 21 },
  lg: { box: 48, radius: 14, glyph: 28 },
  xl: { box: 64, radius: 18, glyph: 36 },
} as const;

export type ProjectIconSize = keyof typeof SIZES;

/**
 * A project's symbol or emoji on its color. It sits beside the project's
 * name, which says everything, so screen readers skip it.
 */
export function ProjectIcon({
  project,
  size = "sm",
}: {
  project: { id: string; icon?: string | null; color?: string | null };
  size?: ProjectIconSize;
}) {
  const { icon, color } = resolveProjectAppearance(project);
  return <ProjectIconTile icon={icon} color={color} size={size} />;
}

/** The tile for an icon (a symbol's id or an emoji) and color that may not be saved yet. */
export function ProjectIconTile({
  icon,
  color,
  size = "sm",
}: {
  icon: string;
  color: ProjectColorId;
  size?: ProjectIconSize;
}) {
  const { scheme } = useTheme();
  const s = SIZES[size];
  const tile = projectTileColors(color, scheme);
  const glyph = projectGlyph(icon);
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.tile,
        {
          width: s.box,
          height: s.box,
          borderRadius: s.radius,
          backgroundColor: tile.background,
        },
      ]}
    >
      {glyph.kind === "symbol" ? (
        <ProjectSymbol id={glyph.id} size={s.glyph} color={tile.glyph} />
      ) : (
        <Text
          allowFontScaling={false}
          style={[styles.emoji, { fontSize: Math.round(s.glyph * 0.9) }]}
        >
          {glyph.emoji}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { alignItems: "center", justifyContent: "center" },
  emoji: { textAlign: "center", includeFontPadding: false },
});
