"use client";

import {
  Banknote,
  Bike,
  BookOpen,
  Briefcase,
  BriefcaseMedical,
  Brush,
  Calendar,
  Camera,
  Car,
  ChartColumn,
  ChartLine,
  Cloud,
  CodeXml,
  Coffee,
  Cpu,
  Dumbbell,
  FileText,
  Film,
  FlaskConical,
  Folder,
  Gamepad2,
  Gift,
  Globe,
  GraduationCap,
  Hammer,
  Heart,
  HeartPulse,
  House,
  KeyRound,
  Leaf,
  Library,
  Lightbulb,
  type LucideIcon,
  Mail,
  // Not to shadow the global Map.
  Map as MapGlyph,
  MessagesSquare,
  Music,
  Newspaper,
  Orbit,
  Palette,
  PawPrint,
  Plane,
  Rocket,
  Server,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  SquareTerminal,
  Thermometer,
  Trophy,
  User,
  Users,
  Utensils,
  Wallet,
  Wrench,
  Zap,
} from "lucide-react";
import {
  ACCENT_OPTIONS,
  type ProjectColorId,
  type ProjectIconId,
  resolveProjectAppearance,
} from "@overtchat/shared";
import { cn } from "@/lib/utils";

/** The Lucide glyph for each project icon id. */
export const PROJECT_ICONS: Record<ProjectIconId, LucideIcon> = {
  folder: Folder,
  briefcase: Briefcase,
  home: House,
  code: CodeXml,
  terminal: SquareTerminal,
  server: Server,
  chip: Cpu,
  book: BookOpen,
  school: GraduationCap,
  library: Library,
  flask: FlaskConical,
  idea: Lightbulb,
  rocket: Rocket,
  sparkles: Sparkles,
  chat: MessagesSquare,
  mail: Mail,
  calendar: Calendar,
  cart: ShoppingCart,
  money: Banknote,
  wallet: Wallet,
  heart: Heart,
  health: HeartPulse,
  fitness: Dumbbell,
  food: Utensils,
  coffee: Coffee,
  travel: Plane,
  car: Car,
  bike: Bike,
  map: MapGlyph,
  nature: Leaf,
  pet: PawPrint,
  music: Music,
  camera: Camera,
  film: Film,
  game: Gamepad2,
  palette: Palette,
  brush: Brush,
  tools: Wrench,
  build: Hammer,
  globe: Globe,
  team: Users,
  person: User,
  document: FileText,
  news: Newspaper,
  analytics: ChartLine,
  chart: ChartColumn,
  trophy: Trophy,
  gift: Gift,
  security: ShieldCheck,
  key: KeyRound,
  cloud: Cloud,
  energy: Zap,
  space: Orbit,
  medical: BriefcaseMedical,
  climate: Thermometer,
};

/** The CSS color a project's tile is filled with. */
export function projectSwatch(color: ProjectColorId): string {
  return ACCENT_OPTIONS.find((option) => option.id === color)!.swatch;
}

const SIZES = {
  // A sidebar row or menu item.
  sm: { tile: "size-5 rounded-md", glyph: "size-3" },
  // A list row.
  md: { tile: "size-7 rounded-lg", glyph: "size-4" },
  // A page header or a preview.
  lg: { tile: "size-10 rounded-xl", glyph: "size-5" },
} as const;

/**
 * A project's symbol on its color. Decorative: the project's name always
 * stands beside it.
 */
export function ProjectIcon({
  project,
  size = "sm",
  className,
}: {
  project: { id: string; icon?: string | null; color?: string | null };
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const { icon, color } = resolveProjectAppearance(project);
  const Glyph = PROJECT_ICONS[icon];
  return (
    <span
      aria-hidden="true"
      data-project-icon={icon}
      className={cn(
        "flex shrink-0 items-center justify-center text-white",
        SIZES[size].tile,
        className,
      )}
      style={{ backgroundColor: projectSwatch(color) }}
    >
      <Glyph className={SIZES[size].glyph} strokeWidth={2} />
    </span>
  );
}
