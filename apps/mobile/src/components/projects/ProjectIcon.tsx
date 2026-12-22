import { Ionicons } from "@expo/vector-icons";
import {
  type ProjectColorId,
  type ProjectIconId,
  resolveProjectAppearance,
} from "@overtchat/shared";
import { accentSwatchesRgb } from "@overtchat/shared/theme.rn";
import { StyleSheet, View } from "react-native";

/** Each project icon id as drawn on mobile. */
export const PROJECT_IONICONS: Record<
  ProjectIconId,
  keyof typeof Ionicons.glyphMap
> = {
  folder: "folder-outline",
  briefcase: "briefcase-outline",
  home: "home-outline",
  code: "code-slash-outline",
  terminal: "terminal-outline",
  server: "server-outline",
  chip: "hardware-chip-outline",
  book: "book-outline",
  school: "school-outline",
  library: "library-outline",
  flask: "flask-outline",
  idea: "bulb-outline",
  rocket: "rocket-outline",
  sparkles: "sparkles-outline",
  chat: "chatbubbles-outline",
  mail: "mail-outline",
  calendar: "calendar-outline",
  cart: "cart-outline",
  money: "cash-outline",
  wallet: "wallet-outline",
  heart: "heart-outline",
  health: "fitness-outline",
  fitness: "barbell-outline",
  food: "restaurant-outline",
  coffee: "cafe-outline",
  travel: "airplane-outline",
  car: "car-outline",
  bike: "bicycle-outline",
  map: "map-outline",
  nature: "leaf-outline",
  pet: "paw-outline",
  music: "musical-notes-outline",
  camera: "camera-outline",
  film: "film-outline",
  game: "game-controller-outline",
  palette: "color-palette-outline",
  brush: "brush-outline",
  tools: "construct-outline",
  build: "hammer-outline",
  globe: "globe-outline",
  team: "people-outline",
  person: "person-outline",
  document: "document-text-outline",
  news: "newspaper-outline",
  analytics: "analytics-outline",
  chart: "bar-chart-outline",
  trophy: "trophy-outline",
  gift: "gift-outline",
  security: "shield-checkmark-outline",
  key: "key-outline",
  cloud: "cloud-outline",
  energy: "flash-outline",
  space: "planet-outline",
  medical: "medkit-outline",
  climate: "thermometer-outline",
};

/** A color id's fill. */
export function projectColor(color: ProjectColorId): string {
  return accentSwatchesRgb[color];
}

const SIZES = {
  xs: { box: 18, radius: 5, glyph: 11 },
  sm: { box: 24, radius: 7, glyph: 14 },
  md: { box: 36, radius: 11, glyph: 19 },
  lg: { box: 48, radius: 14, glyph: 24 },
  xl: { box: 64, radius: 18, glyph: 32 },
} as const;

export type ProjectIconSize = keyof typeof SIZES;

/**
 * A project's symbol on its color. It sits beside the project's name, which
 * says everything, so screen readers skip it.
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

/** The tile for an icon and color that may not be saved yet. */
export function ProjectIconTile({
  icon,
  color,
  size = "sm",
}: {
  icon: ProjectIconId;
  color: ProjectColorId;
  size?: ProjectIconSize;
}) {
  const s = SIZES[size];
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
          backgroundColor: projectColor(color),
        },
      ]}
    >
      <Ionicons name={PROJECT_IONICONS[icon]} size={s.glyph} color="#ffffff" />
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { alignItems: "center", justifyContent: "center" },
});
