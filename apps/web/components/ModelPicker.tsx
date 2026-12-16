"use client";

import { useMemo, useState } from "react";
import { Menu } from "@base-ui/react/menu";
import { Trans, useTranslation } from "react-i18next";
import type {
  ChatReasoningLevel,
  ModelReasoningControls,
  ModelReasoningLevel,
} from "@overtchat/shared";
import { Brain, Check, ChevronDown, Loader2, Sparkles } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { ModelSearch } from "@/components/ModelSearch";
import { ModelBrandIcon } from "@/components/ModelBrandIcon";
import { cn } from "@/lib/utils";
import type { PublicModelConfig } from "@/lib/model-config/schema";
import { motionClasses } from "@/lib/motion";
import {
  useModelPreferences,
  useSetDefaultModel,
} from "@/lib/queries/modelPreferences";
import { toast } from "@/components/ui/toast";

interface Props {
  models: PublicModelConfig[] | null;
  selectedId: string;
  onSelect: (id: string) => void;
  /** Whether this chat follows the router instead of the model named here. */
  autoSelected?: boolean;
  onSelectAuto?: () => void;
  /** Auto needs the capability and a configured router; both are checked here. */
  autoAvailable?: boolean;
  autoUnavailableReason?: string;
  reasoningControls?: ModelReasoningControls;
  reasoningLevel: ChatReasoningLevel;
  onSelectReasoningLevel: (level: ChatReasoningLevel) => void;
}

function reasoningOptions(controls: ModelReasoningControls | undefined) {
  if (!controls) return [];

  const options: ModelReasoningLevel[] = [];
  if (controls.efforts?.length) {
    if (controls.toggle) options.push("off");
    if (controls.defaultLevel === "on") options.push("on");
    options.push(...controls.efforts);
  } else if (controls.toggle) {
    options.push("on", "off");
  }
  return [...new Set(options)];
}

export function ModelPicker({
  models,
  selectedId,
  onSelect,
  autoSelected = false,
  onSelectAuto,
  autoAvailable = false,
  autoUnavailableReason,
  reasoningControls,
  reasoningLevel,
  onSelectReasoningLevel,
}: Props) {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const [searchExpanded, setSearchExpanded] = useState(false);
  const preferences = useModelPreferences();
  const setDefault = useSetDefaultModel();
  const defaultModelId = preferences.data?.defaultModelId;
  const loading = models === null;
  const selected = models?.find((m) => m.id === selectedId) ?? null;
  const effectiveReasoningLevel = reasoningControls
    ? reasoningLevel === "default"
      ? reasoningControls.defaultLevel
      : reasoningLevel
    : null;
  const thinkingOptions = reasoningOptions(reasoningControls);

  const label = loading
    ? t("common.states.loading")
    : autoSelected
      ? t("app.modelPicker.auto")
      : selected
        ? selected.label
        : models && models.length > 0
          ? t("app.modelPicker.selectModel")
          : t("app.modelPicker.noModels");

  const filteredModels = useMemo(() => {
    const list = models ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter((m) =>
      [m.label, m.model, m.displayProvider].join(" ").toLowerCase().includes(q),
    );
  }, [models, search]);

  return (
    <Menu.Root
      onOpenChange={(open) => {
        if (open) {
          void preferences.refetch();
        } else {
          setSearch("");
          setSearchExpanded(false);
        }
      }}
    >
      <Menu.Trigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={cn(
              "h-8 min-w-0 max-w-[28rem] shrink gap-1.5 overflow-hidden rounded-full px-2.5 text-muted-foreground hover:text-foreground max-md:px-1.5",
              !selected && "text-muted-foreground",
            )}
            disabled={loading || !models || models.length === 0}
            aria-label={
              effectiveReasoningLevel
                ? t("app.modelPicker.triggerWithThinking", {
                    label,
                    level: t(`app.modelPicker.reasoningLevel.${effectiveReasoningLevel}`),
                  })
                : label
            }
          />
        }
      >
        {autoSelected ? (
          <Sparkles className="size-4" />
        ) : (
          <ModelBrandIcon
            iconId={selected?.modelIconId ?? selected?.providerIconId}
            className="size-4"
          />
        )}
        <span className="min-w-0 truncate text-foreground">{label}</span>
        {effectiveReasoningLevel && (
          <>
            <span aria-hidden="true" className="text-border">
              ·
            </span>
            <span className="shrink-0 capitalize">
              {t(`app.modelPicker.reasoningLevel.${effectiveReasoningLevel}`)}
            </span>
          </>
        )}
        <ChevronDown className="size-3.5 shrink-0" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="top" align="start" sideOffset={8}>
          <Menu.Popup
            className={cn(
              "z-50 max-h-[min(32rem,70vh)] w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border bg-popover text-sm text-popover-foreground shadow-md outline-none",
              motionClasses.popup,
              "p-1.5",
            )}
          >
            {thinkingOptions.length > 0 && !autoSelected && (
              <div className="mb-1 border-b px-1 pb-1.5">
                <div className="flex items-center gap-1.5 px-1.5 py-1 text-xs font-medium text-muted-foreground">
                  <Brain className="size-3.5" />
                  {t("app.modelPicker.thinking")}
                </div>
                <div className="flex flex-wrap gap-1 px-1">
                  {thinkingOptions.map((option) => (
                    <Menu.Item
                      key={option}
                      onClick={() => onSelectReasoningLevel(option)}
                      className={cn(
                        "cursor-pointer rounded-md px-2.5 py-1.5 text-xs capitalize outline-none motion-colors data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground",
                        option === effectiveReasoningLevel &&
                          "bg-accent text-accent-foreground",
                      )}
                    >
                      {option === reasoningControls?.defaultLevel
                        ? t("app.modelPicker.reasoningOptionDefault", {
                            level: t(`app.modelPicker.reasoningLevel.${option}`),
                          })
                        : t(`app.modelPicker.reasoningLevel.${option}`)}
                    </Menu.Item>
                  ))}
                </div>
              </div>
            )}
            <ModelSearch
              count={models?.length ?? 0}
              search={search}
              onSearch={setSearch}
              expanded={searchExpanded}
              onExpanded={setSearchExpanded}
              actions={
                selected ? (
                  <Menu.Item
                    closeOnClick={false}
                    disabled={!preferences.data || setDefault.isPending}
                    aria-label={
                      defaultModelId === selected.id
                        ? t("app.modelPicker.clearDefault")
                        : t("app.modelPicker.setAsDefault")
                    }
                    title={
                      defaultModelId === selected.id
                        ? t("app.modelPicker.clearDefaultTitle")
                        : t("app.modelPicker.setAsDefaultTitle", { model: selected.label })
                    }
                    onClick={() =>
                      setDefault.mutate(
                        {
                          defaultModelId:
                            defaultModelId === selected.id ? null : selected.id,
                        },
                        {
                          onError: (error) =>
                            toast.error({ title: error.message }),
                        },
                      )
                    }
                    className={cn(
                      buttonVariants({
                        variant: "outline",
                        size: "sm",
                      }),
                      "h-8 cursor-pointer text-xs text-foreground data-[highlighted]:bg-muted data-[disabled]:cursor-wait data-[disabled]:opacity-50 max-md:h-11",
                      "bg-transparent dark:bg-transparent",
                    )}
                  >
                    {setDefault.isPending && (
                      <Loader2
                        className={cn("size-3", motionClasses.spinner)}
                      />
                    )}
                    {defaultModelId === selected.id
                      ? t("app.modelPicker.clearDefault")
                      : t("app.modelPicker.setAsDefault")}
                  </Menu.Item>
                ) : null
              }
            />

            {onSelectAuto ? (
              <div className="mb-1 border-b pb-1">
                <Menu.Item
                  disabled={!autoAvailable}
                  aria-label={t("app.modelPicker.auto")}
                  aria-description={
                    autoUnavailableReason ?? t("app.modelPicker.autoDescription")
                  }
                  onClick={onSelectAuto}
                  className={cn(
                    "flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:cursor-not-allowed data-[disabled]:opacity-60",
                    autoSelected && "bg-accent text-accent-foreground",
                  )}
                >
                  <Sparkles className="size-4 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">
                      {t("app.modelPicker.auto")}
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {autoUnavailableReason ?? t("app.modelPicker.autoDescription")}
                    </span>
                  </span>
                  <span className="flex size-4 shrink-0 items-center justify-center">
                    {autoSelected && <Check className="size-3.5" />}
                  </span>
                </Menu.Item>
              </div>
            ) : null}
            <div>
              {filteredModels.length === 0 ? (
                <div className="px-2 py-6 text-center text-xs text-muted-foreground">
                  <Trans
                    i18nKey="app.modelPicker.noMatches"
                    values={{ query: search.trim() }}
                    components={{
                      query: <span className="text-foreground" />,
                    }}
                  />
                </div>
              ) : (
                filteredModels.map((m) => (
                  <Menu.Item
                    key={m.id}
                    aria-label={m.label}
                    aria-description={
                      defaultModelId === m.id
                        ? t("app.modelPicker.defaultModelDescription")
                        : undefined
                    }
                    onClick={() => onSelect(m.id)}
                    className={cn(
                      "flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground",
                      m.id === selectedId && "bg-accent text-accent-foreground",
                    )}
                  >
                    <ModelBrandIcon
                      iconId={m.modelIconId ?? m.providerIconId}
                    />
                    <span className="min-w-0 flex-1 truncate">{m.label}</span>
                    {defaultModelId === m.id && (
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        {t("app.modelPicker.defaultBadge")}
                      </span>
                    )}
                    <span className="flex size-4 shrink-0 items-center justify-center">
                      {m.id === selectedId && (
                        <Check className="size-3.5 text-muted-foreground" />
                      )}
                    </span>
                  </Menu.Item>
                ))
              )}
            </div>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
