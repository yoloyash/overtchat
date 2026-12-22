"use client";

import type { CSSProperties } from "react";
import {
  ACCENT_OPTIONS,
  PROJECT_ICON_PATHS,
  type ProjectColorId,
  type ProjectIconId,
  projectGlyph,
  resolveProjectAppearance,
} from "@overtchat/shared";
import { cn } from "@/lib/utils";

/** The CSS color a project is drawn in. */
export function projectSwatch(color: ProjectColorId): string {
  return ACCENT_OPTIONS.find((option) => option.id === color)!.swatch;
}

/** Sets the color that `projectTint` draws with, for an element and its children. */
export function projectColorStyle(color: ProjectColorId): CSSProperties {
  return { "--project-color": projectSwatch(color) } as CSSProperties;
}

/**
 * The soft look of a project: its color faintly behind, and in full on the
 * symbol, lightened in the dark theme so it stands out.
 */
export const projectTint =
  "bg-[color-mix(in_oklab,var(--project-color)_18%,transparent)] text-[color:var(--project-color)] dark:bg-[color-mix(in_oklab,var(--project-color)_28%,transparent)] dark:text-[color-mix(in_oklab,var(--project-color)_65%,white)]";

/** One of the filled project symbols, in the current text color. */
export function ProjectSymbol({
  id,
  className,
}: {
  id: ProjectIconId;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <path d={PROJECT_ICON_PATHS[id]} fill="currentColor" />
    </svg>
  );
}

const SIZES = {
  // A sidebar row or menu item.
  sm: { tile: "size-5 rounded-md", symbol: "size-3.5", emoji: "text-[0.8rem]" },
  // A list row.
  md: { tile: "size-7 rounded-lg", symbol: "size-[18px]", emoji: "text-[1.1rem]" },
  // A page header or a preview.
  lg: { tile: "size-10 rounded-xl", symbol: "size-6", emoji: "text-2xl" },
} as const;

/**
 * A project's symbol or emoji on its color. Decorative: the project's name
 * always stands beside it.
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
  const glyph = projectGlyph(icon);
  return (
    <span
      aria-hidden="true"
      data-project-icon={icon}
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden",
        projectTint,
        SIZES[size].tile,
        className,
      )}
      style={projectColorStyle(color)}
    >
      {glyph.kind === "symbol" ? (
        <ProjectSymbol id={glyph.id} className={SIZES[size].symbol} />
      ) : (
        <span className={cn("leading-none", SIZES[size].emoji)}>{glyph.emoji}</span>
      )}
    </span>
  );
}
