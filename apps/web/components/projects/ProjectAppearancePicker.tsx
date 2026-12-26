"use client";

import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Radio } from "@base-ui/react/radio";
import { Tabs } from "@base-ui/react/tabs";
import { Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  isProjectColorId,
  isProjectEmoji,
  isProjectIconId,
  lastProjectEmoji,
  PROJECT_COLOR_IDS,
  PROJECT_EMOJI_CHOICES,
  type ProjectColorId,
  type ProjectIconId,
  type ProjectIconTerms,
  projectColorSwatch,
  resolveProjectAppearance,
  searchProjectIcons,
} from "@overtchat/shared";
import { Input } from "@/components/ui/input";
import { RadioGroup } from "@/components/ui/radio-group";
import { cn } from "@/lib/utils";
import { ProjectSymbol, projectColorStyle, projectTint } from "./ProjectIcon";

/**
 * A project's own choices: `icon` is a symbol's id or one emoji. Null leaves
 * the default, a gray folder.
 */
export type ProjectAppearance = {
  icon: string | null;
  color: ProjectColorId | null;
};

export const DEFAULT_PROJECT_APPEARANCE: ProjectAppearance = {
  icon: null,
  color: null,
};

/** The words each symbol is found by, in the reader's language. */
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

// A choice in a grid: faint until chosen, then in the project's soft look.
const choiceClass =
  "flex aspect-square cursor-pointer items-center justify-center rounded-lg outline-none motion-colors focus-visible:ring-2 focus-visible:ring-ring data-checked:ring-1 data-checked:ring-inset data-checked:ring-[color:color-mix(in_oklab,var(--project-color)_50%,transparent)]";

// The radios' hidden inputs are fixed to the top of their containing block;
// the transform makes that the grid, which would otherwise open scrolled to
// its end.
const gridClass =
  "mt-2 grid max-h-52 grid-cols-6 gap-1 overflow-y-auto p-0.5 transform-gpu sm:grid-cols-8";

/**
 * Scrolls a grid just far enough to show its chosen cell, which may lie below
 * the first rows.
 */
function revealChecked(grid: HTMLElement | null) {
  const cell = grid?.querySelector<HTMLElement>('[aria-checked="true"]');
  if (!grid || !cell?.getBoundingClientRect) return;
  const box = grid.getBoundingClientRect();
  const { top, bottom } = cell.getBoundingClientRect();
  if (top < box.top) grid.scrollTop -= box.top - top;
  else if (bottom > box.bottom) grid.scrollTop += bottom - box.bottom;
}

const tabClass =
  "flex-1 rounded-md px-3 py-1 text-xs font-medium outline-none data-[active]:bg-background data-[active]:text-foreground data-[active]:shadow-sm focus-visible:ring-2 focus-visible:ring-ring";

/** Chooses a project's color and its symbol or emoji. */
export function ProjectAppearancePicker({
  value,
  onChange,
}: {
  value: ProjectAppearance;
  onChange: (value: ProjectAppearance) => void;
}) {
  const { t } = useTranslation();
  const terms = useProjectIconTerms();
  const [tab, setTab] = useState<"symbols" | "emoji">(
    isProjectEmoji(value.icon) ? "emoji" : "symbols",
  );
  // What is drawn as chosen: the project's own choices or the defaults.
  const shown = resolveProjectAppearance(value);
  const [query, setQuery] = useState("");
  const [emojiText, setEmojiText] = useState("");
  const colorHeadingId = useId();
  const iconHeadingId = useId();
  const icons = useMemo(() => searchProjectIcons(query, terms), [query, terms]);
  const symbolGridRef = useRef<HTMLDivElement>(null);
  const emojiGridRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    revealChecked(symbolGridRef.current);
    revealChecked(emojiGridRef.current);
  }, [shown.icon, tab, icons]);

  return (
    <div className="space-y-4" style={projectColorStyle(shown.color)}>
      <div>
        <h3
          id={colorHeadingId}
          className="text-xs font-medium text-muted-foreground"
        >
          {t("projects.appearance.colorHeading")}
        </h3>
        <RadioGroup
          aria-labelledby={colorHeadingId}
          value={shown.color}
          onValueChange={(next) => {
            if (isProjectColorId(next)) onChange({ ...value, color: next });
          }}
          className="mt-2 grid grid-cols-9 justify-items-center gap-y-2.5 p-0.5"
        >
          {PROJECT_COLOR_IDS.map((id) => (
            <Radio.Root
              key={id}
              value={id}
              aria-label={t(`projects.appearance.colors.${id}`)}
              title={t(`projects.appearance.colors.${id}`)}
              className="flex size-7 cursor-pointer items-center justify-center rounded-full text-white outline-none ring-offset-2 ring-offset-card motion-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring data-checked:ring-2 data-checked:ring-foreground/60 forced-colors:focus-visible:outline-[Highlight]"
              style={{ backgroundColor: projectColorSwatch(id) }}
            >
              <Radio.Indicator aria-hidden="true">
                <Check className="size-4" strokeWidth={3} />
              </Radio.Indicator>
            </Radio.Root>
          ))}
        </RadioGroup>
      </div>

      <div>
        <h3
          id={iconHeadingId}
          className="text-xs font-medium text-muted-foreground"
        >
          {t("projects.appearance.iconHeading")}
        </h3>
        <Tabs.Root
          value={tab}
          onValueChange={(next) => setTab(next === "emoji" ? "emoji" : "symbols")}
          className="mt-2"
        >
          <Tabs.List
            aria-labelledby={iconHeadingId}
            className="flex rounded-lg bg-muted p-1 text-muted-foreground"
          >
            <Tabs.Tab value="symbols" className={tabClass}>
              {t("projects.appearance.tabSymbols")}
            </Tabs.Tab>
            <Tabs.Tab value="emoji" className={tabClass}>
              {t("projects.appearance.tabEmoji")}
            </Tabs.Tab>
          </Tabs.List>

          <Tabs.Panel value="symbols" className="outline-none">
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
              <RadioGroup
                aria-labelledby={iconHeadingId}
                value={isProjectIconId(shown.icon) ? shown.icon : null}
                onValueChange={(next) => {
                  if (isProjectIconId(next)) onChange({ ...value, icon: next });
                }}
                ref={symbolGridRef}
                className={gridClass}
              >
                {icons.map((id) => {
                  const label = t(`projects.appearance.icons.${id}.label`);
                  return (
                    <Radio.Root
                      key={id}
                      value={id}
                      aria-label={label}
                      title={label}
                      className={cn(
                        choiceClass,
                        id === shown.icon
                          ? projectTint
                          : "text-muted-foreground hover:bg-accent hover:text-foreground",
                      )}
                    >
                      <ProjectSymbol id={id} className="size-5" />
                    </Radio.Root>
                  );
                })}
              </RadioGroup>
            )}
          </Tabs.Panel>

          <Tabs.Panel value="emoji" className="outline-none">
            <Input
              type="text"
              value={emojiText}
              onChange={(e) => {
                const emoji = lastProjectEmoji(e.target.value);
                // Text without an emoji stays in the field but changes nothing.
                setEmojiText(emoji ?? e.target.value);
                if (emoji) onChange({ ...value, icon: emoji });
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.preventDefault();
              }}
              aria-label={t("projects.appearance.emojiInputLabel")}
              placeholder={t("projects.appearance.emojiInputPlaceholder")}
              className="mt-2"
            />
            <RadioGroup
              aria-labelledby={iconHeadingId}
              value={isProjectEmoji(value.icon) ? value.icon : null}
              onValueChange={(next) => {
                if (isProjectEmoji(next)) onChange({ ...value, icon: next });
              }}
              ref={emojiGridRef}
              className={gridClass}
            >
              {PROJECT_EMOJI_CHOICES.map((emoji) => (
                <Radio.Root
                  key={emoji}
                  value={emoji}
                  aria-label={emoji}
                  className={cn(
                    choiceClass,
                    "text-xl leading-none",
                    emoji === value.icon ? projectTint : "hover:bg-accent",
                  )}
                >
                  {emoji}
                </Radio.Root>
              ))}
            </RadioGroup>
          </Tabs.Panel>
        </Tabs.Root>
      </div>
    </div>
  );
}
