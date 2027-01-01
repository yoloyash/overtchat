"use client";

import { useState } from "react";
import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Menu } from "@base-ui/react/menu";
import {
  ArrowLeft,
  BrainCircuit,
  Check,
  ChevronDown,
  ChevronRight,
  ListTodo,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  X,
  Zap,
} from "lucide-react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { ModelBrandIcon } from "@/components/ModelBrandIcon";
import { Button } from "@/components/ui/button";
import { ModelSearch } from "@/components/ModelSearch";
import type {
  AgentCollaborationMode,
  AgentMode,
  AgentModel,
  AgentSelectOption,
} from "@overtchat/agent-bridge";
import { motionClasses } from "@/lib/motion";
import { modelIconForModel } from "@/lib/providers/catalog";
import { cn } from "@/lib/utils";

export interface AgentComposerControlsProps {
  providerLabel: string;
  models: AgentModel[];
  currentModel: { provider: string; id: string } | null;
  thinkingLevel: string | null;
  thinkingOptions: AgentSelectOption[];
  collaborationMode: AgentCollaborationMode;
  collaborationModes: AgentCollaborationMode[];
  fastModeEnabled: boolean;
  fastModeAvailable: boolean;
  modeId: string;
  modes: AgentMode[];
  disabled: boolean;
  modelLoading?: boolean;
  onSelectModel: (model: AgentModel) => void;
  onSelectThinking: (level: string) => void;
  onSelectCollaborationMode: (mode: AgentCollaborationMode) => void;
  onToggleFastMode: (enabled: boolean) => void;
  onSelectMode: (modeId: string) => void;
  onMenuOpenChange?: (open: boolean) => void;
}

const controlRowClassName =
  "flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-md px-2.5 outline-none motion-colors data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[popup-open]:bg-accent data-[popup-open]:text-accent-foreground";

const choiceItemClassName =
  "flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 outline-none motion-colors data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground";

export function AgentComposerControls(props: AgentComposerControlsProps) {
  const { t } = useTranslation();
  const hasModelOrEffort =
    props.modelLoading === true ||
    props.models.length > 0 ||
    (props.thinkingOptions.length > 1 && props.thinkingLevel !== null);
  const hasControls =
    hasModelOrEffort ||
    props.modes.length > 0 ||
    props.collaborationMode === "plan" ||
    props.fastModeEnabled;

  if (!hasControls) return null;

  return (
    <div
      data-testid="agent-composer-controls"
      className="flex min-w-0 items-center gap-0.5"
    >
      {hasModelOrEffort && <ModelEffortControl {...props} />}
      {props.modes.length > 0 && <ModeControl {...props} />}
      {props.collaborationMode === "plan" && (
        <PlanModeControl
          disabled={props.disabled}
          onExit={() => props.onSelectCollaborationMode("default")}
          onOpenChange={props.onMenuOpenChange}
        />
      )}
      {props.fastModeEnabled && props.fastModeAvailable && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="h-7 px-2"
          aria-pressed={props.fastModeEnabled}
          aria-label={t("agents.composer.fast")}
          title={t("agents.composer.fastModeTitle")}
          disabled={props.disabled}
          onClick={() => props.onToggleFastMode(false)}
        >
          <Zap className="size-3.5" />
          <span className="hidden @xl:inline">{t("agents.composer.fast")}</span>
        </Button>
      )}
    </div>
  );
}

function ModeControl(props: AgentComposerControlsProps) {
  const { t } = useTranslation();
  const [pendingMode, setPendingMode] = useState<AgentMode | null>(null);
  const selected =
    props.modes.find((mode) => mode.id === props.modeId) ?? props.modes[0];
  if (!selected) return null;
  const dangerous = selected.dangerous === true;

  function select(mode: AgentMode) {
    if (mode.id === props.modeId) return;
    if (mode.dangerous) {
      setPendingMode(mode);
      return;
    }
    props.onSelectMode(mode.id);
  }

  return (
    <>
      <Menu.Root onOpenChange={props.onMenuOpenChange}>
        <Menu.Trigger
          render={
            <Button
              type="button"
              variant={dangerous ? "destructive" : "ghost"}
              size="sm"
              className="h-7 min-w-0 max-w-40 gap-1.5 px-2"
              aria-label={t("agents.composer.permissionsSelected", {
                mode: selected.label,
              })}
              data-testid="agent-access-mode-trigger"
              disabled={props.disabled}
            />
          }
        >
          {dangerous ? (
            <ShieldAlert className="size-3.5" />
          ) : (
            <ShieldCheck className="size-3.5" />
          )}
          <span className="hidden truncate @xl:inline">{selected.label}</span>
          <ChevronDown className="hidden @xl:block" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner side="top" align="start" sideOffset={6}>
            <Menu.Popup
              aria-label={t("agents.composer.permissions")}
              className={cn(
                "z-50 w-80 max-w-[calc(100vw-1rem)] rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-md outline-none",
                motionClasses.popup,
              )}
            >
              {props.modes.map((mode) => {
                const isDangerous = mode.dangerous === true;
                return (
                  <Menu.Item
                    key={mode.id}
                    onClick={() => select(mode)}
                    className={cn(
                      choiceItemClassName,
                      isDangerous &&
                        "text-destructive data-[highlighted]:text-destructive",
                    )}
                  >
                    {isDangerous ? (
                      <ShieldAlert className="size-4 shrink-0" />
                    ) : (
                      <ShieldCheck className="size-4 shrink-0 text-muted-foreground" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{mode.label}</span>
                      <span className="block text-xs text-muted-foreground">
                        {mode.description}
                      </span>
                    </span>
                    <span className="flex size-4 shrink-0 items-center justify-center">
                      {mode.id === props.modeId && (
                        <Check className="size-3.5" />
                      )}
                    </span>
                  </Menu.Item>
                );
              })}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>

      <AlertDialog.Root
        open={pendingMode !== null}
        onOpenChange={(open) => {
          if (!open) setPendingMode(null);
        }}
      >
        <AlertDialog.Portal>
          <AlertDialog.Backdrop
            className={cn(
              "fixed inset-0 z-50 bg-black/40",
              motionClasses.overlay,
            )}
          />
          <AlertDialog.Popup
            className={cn(
              "fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-card p-5 text-card-foreground shadow-lg outline-none",
              motionClasses.dialog,
            )}
          >
            <AlertDialog.Title className="text-base font-semibold tracking-tight">
              {t("agents.composer.enableModeTitle", {
                mode: pendingMode?.label ?? "",
              })}
            </AlertDialog.Title>
            <AlertDialog.Description className="mt-2 text-sm text-muted-foreground">
              {pendingMode?.description ||
                t("agents.composer.enableModeFallback", {
                  provider: props.providerLabel,
                })}
            </AlertDialog.Description>
            <div className="mt-5 flex justify-end gap-2">
              <AlertDialog.Close render={<Button variant="ghost" size="sm" />}>
                {t("common.actions.cancel")}
              </AlertDialog.Close>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => {
                  if (pendingMode) props.onSelectMode(pendingMode.id);
                  setPendingMode(null);
                }}
              >
                {t("agents.composer.enableModeConfirm", {
                  mode: pendingMode?.label ?? "",
                })}
              </Button>
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </>
  );
}

function ModelEffortControl(props: AgentComposerControlsProps) {
  const { t } = useTranslation();
  const [panel, setPanel] = useState<"root" | "model" | "effort">("root");
  const [search, setSearch] = useState("");
  const [searchExpanded, setSearchExpanded] = useState(false);
  const filteredModels = props.models.filter((model) =>
    [model.label, model.id, model.provider]
      .join(" ")
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const selectedModel = props.models.find(
    (model) =>
      model.provider === props.currentModel?.provider &&
      model.id === props.currentModel.id,
  );
  const modelLabel =
    selectedModel?.label ?? props.currentModel?.id ?? props.providerLabel;
  const effortLabel = props.thinkingLevel
    ? (props.thinkingOptions.find((option) => option.id === props.thinkingLevel)
        ?.label ?? thinkingLabel(props.thinkingLevel, t))
    : null;
  const accessibleLabel = effortLabel
    ? t("agents.composer.modelAndEffortSelected", {
        model: modelLabel,
        effort: effortLabel,
      })
    : t("agents.composer.modelSelected", { model: modelLabel });
  const showEffort =
    props.thinkingOptions.length > 1 && props.thinkingLevel !== null;

  if (props.modelLoading && props.models.length === 0) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="min-w-0 max-w-48 gap-1.5 px-2"
        disabled
        aria-label={t("agents.composer.modelDefaultsLoading")}
        data-testid="agent-model-effort-trigger"
      >
        <Loader2
          className={cn("size-4 text-muted-foreground", motionClasses.spinner)}
        />
        <span className="truncate">{t("agents.composer.loadingModel")}</span>
      </Button>
    );
  }

  return (
    <Menu.Root
      onOpenChange={(open) => {
        if (!open) {
          setPanel("root");
          setSearch("");
          setSearchExpanded(false);
        }
        props.onMenuOpenChange?.(open);
      }}
    >
      <Menu.Trigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className="min-w-0 shrink max-w-32 gap-1.5 px-2 @lg:max-w-48 @2xl:max-w-56"
            disabled={props.disabled}
            aria-label={accessibleLabel}
            data-testid="agent-model-effort-trigger"
          />
        }
      >
        <ModelBrandIcon
          iconId={iconForModel(selectedModel)}
          className="size-4 shrink-0"
        />
        <span className="min-w-0 truncate">{modelLabel}</span>
        {showEffort && effortLabel && (
          <span
            className="shrink-0 text-muted-foreground"
            data-testid="agent-effort-label"
          >
            · {effortLabel}
          </span>
        )}
        <ChevronDown className="shrink-0 text-muted-foreground" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="top" align="start" sideOffset={6}>
          <Menu.Popup
            aria-label={t("agents.composer.modelAndEffort")}
            className={cn(
              "z-50 max-h-[min(28rem,var(--available-height))] max-w-[calc(100vw-1rem)] overflow-y-auto rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-md outline-none",
              panel === "model" ? "w-80" : panel === "effort" ? "w-56" : "w-72",
              motionClasses.popup,
            )}
          >
            {panel === "root" && (
              <>
                {props.models.length > 0 && (
                  <Menu.Item
                    closeOnClick={false}
                    onClick={() => setPanel("model")}
                    className={controlRowClassName}
                  >
                    <ModelBrandIcon
                      iconId={iconForModel(selectedModel)}
                      className="size-4"
                    />
                    <span className="font-medium">
                      {t("agents.composer.model")}
                    </span>
                    <span className="ml-auto min-w-0 truncate text-muted-foreground">
                      {modelLabel}
                    </span>
                    <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                  </Menu.Item>
                )}
                {showEffort && (
                  <Menu.Item
                    closeOnClick={false}
                    onClick={() => setPanel("effort")}
                    className={controlRowClassName}
                  >
                    <BrainCircuit className="size-4 text-muted-foreground" />
                    <span className="font-medium">
                      {t("agents.composer.effort")}
                    </span>
                    <span className="ml-auto text-muted-foreground">
                      {effortLabel}
                    </span>
                    <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                  </Menu.Item>
                )}
              </>
            )}
            {panel === "model" && (
              <>
                <ModelSearch
                  count={props.models.length}
                  search={search}
                  onSearch={setSearch}
                  expanded={searchExpanded}
                  onExpanded={setSearchExpanded}
                  heading={
                    <BackItem
                      label={t("agents.composer.model")}
                      onClick={() => {
                        setPanel("root");
                        setSearch("");
                        setSearchExpanded(false);
                      }}
                    />
                  }
                />
                {filteredModels.length === 0 && (
                  <div className="px-2 py-6 text-center text-xs text-muted-foreground">
                    {t("agents.composer.noMatchingModels")}
                  </div>
                )}
                {filteredModels.map((model) => {
                  const selected =
                    model.provider === props.currentModel?.provider &&
                    model.id === props.currentModel.id;
                  return (
                    <Menu.Item
                      key={`${model.provider}/${model.id}`}
                      onClick={() => props.onSelectModel(model)}
                      className={cn(
                        choiceItemClassName,
                        selected && "bg-accent text-accent-foreground",
                      )}
                    >
                      <ModelBrandIcon
                        iconId={iconForModel(model)}
                        className="size-4"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{model.label}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {model.description ?? model.id}
                        </span>
                      </span>
                      <span className="flex size-4 shrink-0 items-center justify-center">
                        {selected && <Check className="size-3.5" />}
                      </span>
                    </Menu.Item>
                  );
                })}
              </>
            )}
            {panel === "effort" && (
              <>
                <BackItem
                  label={t("agents.composer.effort")}
                  onClick={() => setPanel("root")}
                />
                <Menu.Separator className="mx-1 my-1 h-px bg-border" />
                {props.thinkingOptions.map((option) => (
                  <Menu.Item
                    key={option.id}
                    onClick={() => props.onSelectThinking(option.id)}
                    className={choiceItemClassName}
                  >
                    <BrainCircuit className="size-4 text-muted-foreground" />
                    <span className="flex-1">{option.label}</span>
                    <span className="flex size-4 shrink-0 items-center justify-center">
                      {option.id === props.thinkingLevel && (
                        <Check className="size-3.5" />
                      )}
                    </span>
                  </Menu.Item>
                ))}
              </>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

function BackItem({ label, onClick }: { label: string; onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <Menu.Item
      closeOnClick={false}
      onClick={onClick}
      aria-label={t("agents.composer.backToModelAndEffort")}
      className={controlRowClassName}
    >
      <ArrowLeft className="size-4 text-muted-foreground" />
      <span className="font-medium">{label}</span>
    </Menu.Item>
  );
}

function PlanModeControl({
  disabled,
  onExit,
  onOpenChange,
}: {
  disabled: boolean;
  onExit: () => void;
  onOpenChange?: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <Menu.Root onOpenChange={onOpenChange}>
      <Menu.Trigger
        render={
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-7 px-2"
            aria-label={t("agents.composer.planMode")}
            aria-pressed="true"
            disabled={disabled}
          />
        }
      >
        <ListTodo className="size-3.5" />
        {t("agents.composer.plan")}
        <ChevronDown className="text-muted-foreground" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="top" align="start" sideOffset={6}>
          <Menu.Popup
            aria-label={t("agents.composer.planMode")}
            className={cn(
              "z-50 w-44 rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-md outline-none",
              motionClasses.popup,
            )}
          >
            <Menu.Item
              onClick={onExit}
              className="flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2.5 outline-none motion-colors data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground"
            >
              <X className="size-3.5 text-muted-foreground" />
              {t("agents.composer.exitPlanMode")}
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

function iconForModel(model: AgentModel | undefined) {
  if (!model) return null;
  return (
    modelIconForModel(`${model.provider}/${model.id}`) ??
    modelIconForModel(model.id) ??
    modelIconForModel(model.provider)
  );
}

const THINKING_LEVEL_KEYS = {
  off: "agents.composer.thinking.off",
  minimal: "agents.composer.thinking.minimal",
  low: "agents.composer.thinking.low",
  medium: "agents.composer.thinking.medium",
  high: "agents.composer.thinking.high",
  xhigh: "agents.composer.thinking.xhigh",
  max: "agents.composer.thinking.max",
  default: "agents.composer.thinking.default",
} as const;

function thinkingLabel(level: string, t: TFunction): string {
  if (Object.hasOwn(THINKING_LEVEL_KEYS, level)) {
    return t(THINKING_LEVEL_KEYS[level as keyof typeof THINKING_LEVEL_KEYS]);
  }
  return level
    .replace(/[-_]+/gu, " ")
    .replace(/\b\w/gu, (letter) => letter.toUpperCase());
}
