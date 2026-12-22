"use client";

import { useCallback, useId, useMemo, useState } from "react";
import { Radio } from "@base-ui/react/radio";
import { Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  autoProjectColor,
  DEFAULT_PROJECT_ICON,
  isProjectColorId,
  isProjectIconId,
  PROJECT_COLOR_IDS,
  type ProjectColorId,
  type ProjectIconId,
  type ProjectIconTerms,
  searchProjectIcons,
  suggestProjectIcons,
} from "@overtchat/shared";
import { Input } from "@/components/ui/input";
import { RadioGroup } from "@/components/ui/radio-group";
import { cn } from "@/lib/utils";
import { PROJECT_ICONS, projectSwatch } from "./ProjectIcon";

export type ProjectAppearance = { icon: ProjectIconId; color: ProjectColorId };

/** The words each icon is found by, in the reader's language. */
function useProjectIconTerms(): ProjectIconTerms {
  const { t } = useTranslation();
  return useCallback(
    (id: ProjectIconId) => ({
      label: t(`projects.appearance.icons.${id}.label`),
      keywords: t(`projects.appearance.icons.${id}.keywords`),
    }),
    [t],
  );
}

/**
 * The look a project is given until someone picks one: the icon that fits its
 * name best, and a color derived from the name.
 */
export function useProjectAppearanceDraft(
  name: string,
  initial?: ProjectAppearance,
) {
  const terms = useProjectIconTerms();
  const [picked, setPicked] = useState<ProjectAppearance | null>(initial ?? null);
  const automatic = useMemo<ProjectAppearance>(() => {
    const trimmed = name.trim();
    return {
      icon: suggestProjectIcons(trimmed, terms, 1)[0] ?? DEFAULT_PROJECT_ICON,
      color: autoProjectColor(trimmed),
    };
  }, [name, terms]);
  return {
    value: picked ?? automatic,
    /** Whether the look was picked by hand rather than following the name. */
    custom: picked !== null,
    pick: setPicked,
    reset: useCallback(() => setPicked(null), []),
  };
}

/**
 * Chooses a project's color and icon. `onAutomatic`, when given, offers a way
 * back to the look that follows the name.
 */
export function ProjectAppearancePicker({
  name,
  value,
  onChange,
  onAutomatic,
}: {
  /** The project's name, which icons are suggested for. */
  name: string;
  value: ProjectAppearance;
  onChange: (value: ProjectAppearance) => void;
  onAutomatic?: () => void;
}) {
  const { t } = useTranslation();
  const terms = useProjectIconTerms();
  const [query, setQuery] = useState("");
  const colorHeadingId = useId();
  const iconHeadingId = useId();
  const suggestionsId = useId();
  const suggestions = useMemo(
    () => suggestProjectIcons(name.trim(), terms),
    [name, terms],
  );
  const icons = useMemo(() => searchProjectIcons(query, terms), [query, terms]);
  const swatch = projectSwatch(value.color);
  const showSuggestions = suggestions.some((id) => id !== value.icon);

  return (
    <div className="space-y-4">
      <div>
        <h3
          id={colorHeadingId}
          className="text-xs font-medium text-muted-foreground"
        >
          {t("projects.appearance.colorHeading")}
        </h3>
        <RadioGroup
          aria-labelledby={colorHeadingId}
          value={value.color}
          onValueChange={(next) => {
            if (isProjectColorId(next)) onChange({ ...value, color: next });
          }}
          className="mt-2 flex flex-wrap gap-2.5 p-0.5"
        >
          {PROJECT_COLOR_IDS.map((id) => (
            <Radio.Root
              key={id}
              value={id}
              aria-label={t(`accent.${id}`)}
              title={t(`accent.${id}`)}
              className="flex size-7 cursor-pointer items-center justify-center rounded-full text-white outline-none ring-offset-2 ring-offset-card motion-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring data-checked:ring-2 data-checked:ring-foreground/60 forced-colors:focus-visible:outline-[Highlight]"
              style={{ backgroundColor: projectSwatch(id) }}
            >
              <Radio.Indicator aria-hidden="true">
                <Check className="size-4" strokeWidth={3} />
              </Radio.Indicator>
            </Radio.Root>
          ))}
        </RadioGroup>
      </div>

      <div>
        <div className="flex min-h-6 items-center justify-between gap-2">
          <h3
            id={iconHeadingId}
            className="text-xs font-medium text-muted-foreground"
          >
            {t("projects.appearance.iconHeading")}
          </h3>
          {onAutomatic && (
            <button
              type="button"
              onClick={onAutomatic}
              className="rounded-md px-1.5 py-0.5 text-xs font-medium text-primary outline-none motion-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t("projects.appearance.automatic")}
            </button>
          )}
        </div>
        {showSuggestions && (
          <div className="mt-2 flex items-center gap-2">
            <span id={suggestionsId} className="text-xs text-muted-foreground">
              {t("projects.appearance.suggestionsLabel")}
            </span>
            <div
              role="group"
              aria-labelledby={suggestionsId}
              className="flex gap-1"
            >
              {suggestions.map((id) => {
                const Glyph = PROJECT_ICONS[id];
                const label = t(`projects.appearance.icons.${id}.label`);
                const selected = id === value.icon;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-label={label}
                    aria-pressed={selected}
                    title={label}
                    onClick={() => onChange({ ...value, icon: id })}
                    className={cn(
                      "flex size-8 items-center justify-center rounded-lg border outline-none motion-colors focus-visible:ring-2 focus-visible:ring-ring",
                      selected
                        ? "border-transparent text-white"
                        : "text-muted-foreground hover:bg-accent hover:text-foreground",
                    )}
                    style={selected ? { backgroundColor: swatch } : undefined}
                  >
                    <Glyph aria-hidden="true" className="size-4" />
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          // Enter searches; it must not submit the form around the picker.
          onKeyDown={(e) => {
            if (e.key === "Enter") e.preventDefault();
          }}
          aria-label={t("projects.appearance.searchPlaceholder")}
          placeholder={t("projects.appearance.searchPlaceholder")}
          className="mt-2"
        />
        {icons.length === 0 ? (
          <p className="mt-2 py-6 text-center text-sm text-muted-foreground">
            {t("projects.appearance.noIcons")}
          </p>
        ) : (
          // The radios' hidden inputs are fixed to the top of their containing
          // block; the transform makes that the grid, which would otherwise
          // open scrolled to its end.
          <RadioGroup
            aria-labelledby={iconHeadingId}
            value={value.icon}
            onValueChange={(next) => {
              if (isProjectIconId(next)) onChange({ ...value, icon: next });
            }}
            className="mt-2 grid max-h-52 grid-cols-6 gap-1 overflow-y-auto p-0.5 transform-gpu sm:grid-cols-8"
          >
            {icons.map((id) => {
              const Glyph = PROJECT_ICONS[id];
              const label = t(`projects.appearance.icons.${id}.label`);
              return (
                <Radio.Root
                  key={id}
                  value={id}
                  aria-label={label}
                  title={label}
                  className="flex aspect-square cursor-pointer items-center justify-center rounded-lg text-muted-foreground outline-none motion-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-checked:text-white data-checked:hover:text-white"
                  style={id === value.icon ? { backgroundColor: swatch } : undefined}
                >
                  <Glyph aria-hidden="true" className="size-5" />
                </Radio.Root>
              );
            })}
          </RadioGroup>
        )}
      </div>
    </div>
  );
}
