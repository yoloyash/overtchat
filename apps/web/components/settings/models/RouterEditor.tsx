"use client";

import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowLeft, ArrowUp, Plus, X } from "lucide-react";
import { DEFAULT_MODEL_ROUTER_THRESHOLD } from "@overtchat/shared/admin-settings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { ModelBrandIcon } from "@/components/ModelBrandIcon";
import { getErrorMessage } from "@/lib/errors";
import {
  isValidRouterPattern,
  type ModelRouterInput,
} from "@/lib/model-config/router";
import type { AdminModelConfig } from "@/lib/model-config/schema";
import { findProvider, modelIconForModel } from "@/lib/providers/catalog";
import {
  useAdminModelConfigs,
  useCreateModelRouter,
  useUpdateModelRouter,
} from "@/lib/queries/modelConfigs";
import {
  SettingsActions,
  SettingsNotice,
  SettingsPage,
  SettingsPageHeader,
  SettingsRow,
  SettingsSection,
} from "../SettingsRows";

/** A pattern or a condition while it is edited; `key` keeps its row steady. */
interface RuleDraft {
  key: string;
  text: string;
  modelConfigId: string;
}

interface RouterDraft {
  label: string;
  enabled: boolean;
  patterns: RuleDraft[];
  conditions: RuleDraft[];
  defaultModelConfigId: string;
  scoringModelConfigId: string;
  threshold: string;
}

function ruleDraft(text = "", modelConfigId = ""): RuleDraft {
  return { key: crypto.randomUUID(), text, modelConfigId };
}

function draftFrom(existing: AdminModelConfig | undefined): RouterDraft {
  const router = existing?.router;
  return {
    label: existing?.label ?? "",
    enabled: existing?.enabled ?? true,
    patterns:
      router?.patterns.map((rule) =>
        ruleDraft(rule.pattern, rule.modelConfigId),
      ) ?? [],
    conditions:
      router?.conditions.map((rule) =>
        ruleDraft(rule.condition, rule.modelConfigId),
      ) ?? [],
    defaultModelConfigId: router?.defaultModelConfigId ?? "",
    scoringModelConfigId: router?.scoring?.modelConfigId ?? "",
    threshold: String(
      router?.scoring?.threshold ?? DEFAULT_MODEL_ROUTER_THRESHOLD,
    ),
  };
}

export function RouterEditor({ routerId }: { routerId?: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: list = [] } = useAdminModelConfigs();
  const existing = routerId
    ? list.find((model) => model.id === routerId)
    : undefined;
  // A router sends turns to chat models, never to another router.
  const models = list.filter(
    (model) => model.modelType === "chat" && !model.router,
  );
  const createMut = useCreateModelRouter();
  const updateMut = useUpdateModelRouter();
  const saving = createMut.isPending || updateMut.isPending;

  const [draft, setDraft] = useState<RouterDraft>(() => draftFrom(existing));
  const [saveError, setSaveError] = useState("");

  function setRules(
    kind: "patterns" | "conditions",
    update: (rules: RuleDraft[]) => RuleDraft[],
  ) {
    setDraft((current) => ({ ...current, [kind]: update(current[kind]) }));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaveError("");

    // A row left entirely empty was never a rule.
    const filled = (rule: RuleDraft) => rule.text.trim() || rule.modelConfigId;
    const patterns = draft.patterns.filter(filled);
    const conditions = draft.conditions.filter(filled);
    if (
      [...patterns, ...conditions].some(
        (rule) => !rule.text.trim() || !rule.modelConfigId,
      )
    ) {
      setSaveError(t("models.router.errors.incompleteRule"));
      return;
    }
    const invalid = patterns.find((rule) => !isValidRouterPattern(rule.text));
    if (invalid) {
      setSaveError(
        t("models.router.errors.invalidPattern", { pattern: invalid.text }),
      );
      return;
    }
    if (!draft.defaultModelConfigId) {
      setSaveError(t("models.router.errors.defaultModel"));
      return;
    }
    const threshold = Number(draft.threshold);
    if (conditions.length > 0) {
      if (!draft.scoringModelConfigId) {
        setSaveError(t("models.router.errors.scoringModel"));
        return;
      }
      if (!draft.threshold.trim() || !(threshold >= 0 && threshold <= 1)) {
        setSaveError(t("models.router.errors.threshold"));
        return;
      }
    }

    const input: ModelRouterInput = {
      label: draft.label.trim() || t("models.router.namePlaceholder"),
      enabled: draft.enabled,
      router: {
        patterns: patterns.map((rule) => ({
          pattern: rule.text,
          modelConfigId: rule.modelConfigId,
        })),
        conditions: conditions.map((rule) => ({
          condition: rule.text.trim(),
          modelConfigId: rule.modelConfigId,
        })),
        defaultModelConfigId: draft.defaultModelConfigId,
        scoring:
          conditions.length > 0
            ? { modelConfigId: draft.scoringModelConfigId, threshold }
            : null,
      },
    };
    try {
      if (routerId) {
        await updateMut.mutateAsync({ id: routerId, input });
        toast.success({
          title: t("models.router.saved"),
          description: input.label,
        });
      } else {
        await createMut.mutateAsync(input);
        toast.success({
          title: t("models.router.created"),
          description: input.label,
        });
      }
      void navigate({ to: "/settings/models" });
    } catch (error) {
      setSaveError(getErrorMessage(error, t("models.router.saveFailed")));
    }
  }

  return (
    <SettingsPage>
      <SettingsPageHeader
        title={
          routerId ? t("models.router.editTitle") : t("models.router.addRouter")
        }
        description={t("models.router.description")}
        leading={
          <Button
            render={<Link to="/settings/models" />}
            variant="ghost"
            size="icon-sm"
            aria-label={t("models.editor.backLabel")}
          >
            <ArrowLeft />
          </Button>
        }
      />

      <form onSubmit={submit} className="space-y-8">
        <SettingsSection title={t("models.editor.chatAvailabilityTitle")}>
          <SettingsRow
            title={t("models.editor.displayNameTitle")}
            description={t("models.editor.displayNameChatDescription")}
            htmlFor="router-label"
            controlAlign="end"
          >
            <Input
              id="router-label"
              className="w-full"
              placeholder={t("models.router.namePlaceholder")}
              value={draft.label}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  label: event.target.value,
                }))
              }
            />
          </SettingsRow>
          <SettingsRow
            title={t("models.editor.availableInChatTitle")}
            description={t("models.router.availableInChatDescription")}
            layout="toggle"
          >
            <Switch
              checked={draft.enabled}
              onCheckedChange={(enabled) =>
                setDraft((current) => ({ ...current, enabled }))
              }
              aria-label={t("models.editor.availableInChatTitle")}
            />
          </SettingsRow>
        </SettingsSection>

        <SettingsSection
          title={t("models.router.patternsTitle")}
          description={t("models.router.patternsDescription")}
          contentClassName="border-y-0"
        >
          <RuleList
            rules={draft.patterns}
            models={models}
            ordered
            monospace
            placeholder={t("models.router.patternPlaceholder")}
            ruleLabel={(index) =>
              t("models.router.patternLabel", { number: index + 1 })
            }
            addLabel={t("models.router.addPattern")}
            onChange={(update) => setRules("patterns", update)}
          />
        </SettingsSection>

        <SettingsSection
          title={t("models.router.conditionsTitle")}
          description={t("models.router.conditionsDescription")}
          contentClassName="border-y-0"
        >
          <RuleList
            rules={draft.conditions}
            models={models}
            ordered
            placeholder={t("models.router.conditionPlaceholder")}
            ruleLabel={(index) =>
              t("models.router.conditionLabel", { number: index + 1 })
            }
            addLabel={t("models.router.addCondition")}
            onChange={(update) => setRules("conditions", update)}
          />
        </SettingsSection>

        <SettingsSection
          title={t("models.router.defaultTitle")}
          description={t("models.router.defaultDescription")}
          contentClassName="border-y-0"
        >
          <div className="max-w-sm">
            <RouterModelSelect
              models={models}
              value={draft.defaultModelConfigId}
              label={t("models.router.defaultTitle")}
              onChange={(defaultModelConfigId) =>
                setDraft((current) => ({ ...current, defaultModelConfigId }))
              }
            />
          </div>
        </SettingsSection>

        {draft.conditions.length > 0 && (
          <SettingsSection title={t("models.router.scoringTitle")}>
            <SettingsRow
              title={t("models.router.scoringModelTitle")}
              description={t("models.router.scoringModelDescription")}
            >
              <RouterModelSelect
                models={models}
                value={draft.scoringModelConfigId}
                label={t("models.router.scoringModelTitle")}
                onChange={(scoringModelConfigId) =>
                  setDraft((current) => ({ ...current, scoringModelConfigId }))
                }
              />
            </SettingsRow>
            <SettingsRow
              title={t("models.router.thresholdTitle")}
              description={t("models.router.thresholdDescription")}
              htmlFor="router-threshold"
              controlAlign="end"
            >
              <Input
                id="router-threshold"
                type="number"
                inputMode="decimal"
                min={0}
                max={1}
                step={0.05}
                className="w-28"
                value={draft.threshold}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    threshold: event.target.value,
                  }))
                }
              />
            </SettingsRow>
          </SettingsSection>
        )}

        {saveError && <SettingsNotice tone="error">{saveError}</SettingsNotice>}

        <SettingsActions>
          <Button
            render={<Link to="/settings/models" />}
            variant="ghost"
            disabled={saving}
          >
            {t("common.actions.cancel")}
          </Button>
          <Button type="submit" disabled={saving}>
            {saving
              ? t("common.states.saving")
              : routerId
                ? t("common.actions.saveChanges")
                : t("models.router.addRouter")}
          </Button>
        </SettingsActions>
      </form>
    </SettingsPage>
  );
}

function RuleList({
  rules,
  models,
  ordered = false,
  monospace = false,
  placeholder,
  ruleLabel,
  addLabel,
  onChange,
}: {
  rules: RuleDraft[];
  models: AdminModelConfig[];
  /** Order decides which rule wins, so the rows can be moved. */
  ordered?: boolean;
  monospace?: boolean;
  placeholder: string;
  ruleLabel: (index: number) => string;
  addLabel: string;
  onChange: (update: (rules: RuleDraft[]) => RuleDraft[]) => void;
}) {
  const { t } = useTranslation();
  const patch = (key: string, change: Partial<RuleDraft>) =>
    onChange((current) =>
      current.map((rule) => (rule.key === key ? { ...rule, ...change } : rule)),
    );
  const move = (index: number, direction: -1 | 1) =>
    onChange((current) => {
      const next = [...current];
      [next[index], next[index + direction]] = [
        next[index + direction],
        next[index],
      ];
      return next;
    });

  return (
    <div className="space-y-3">
      {rules.length > 0 && (
        <div className="divide-y divide-border/70 border-y">
          {rules.map((rule, index) => (
            <div
              key={rule.key}
              className="grid gap-2 py-3 @2xl:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_auto] @2xl:items-center"
            >
              <RouterModelSelect
                models={models}
                value={rule.modelConfigId}
                label={t("models.router.modelLabel", {
                  rule: ruleLabel(index),
                })}
                onChange={(modelConfigId) => patch(rule.key, { modelConfigId })}
              />
              <Input
                aria-label={ruleLabel(index)}
                className={monospace ? "font-mono" : undefined}
                placeholder={placeholder}
                value={rule.text}
                spellCheck={!monospace}
                onChange={(event) =>
                  patch(rule.key, { text: event.target.value })
                }
              />
              <div className="flex items-center justify-end">
                {ordered && (
                  <>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("models.item.moveUpLabel", {
                        label: ruleLabel(index),
                      })}
                      title={t("models.item.moveUpTitle")}
                      disabled={index === 0}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowUp />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("models.item.moveDownLabel", {
                        label: ruleLabel(index),
                      })}
                      title={t("models.item.moveDownTitle")}
                      disabled={index === rules.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowDown />
                    </Button>
                  </>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("models.router.removeLabel", {
                    rule: ruleLabel(index),
                  })}
                  title={t("models.router.removeLabel", {
                    rule: ruleLabel(index),
                  })}
                  className="text-muted-foreground"
                  onClick={() =>
                    onChange((current) =>
                      current.filter((item) => item.key !== rule.key),
                    )
                  }
                >
                  <X />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => onChange((current) => [...current, ruleDraft()])}
      >
        <Plus data-icon="inline-start" />
        {addLabel}
      </Button>
    </div>
  );
}

function RouterModelSelect({
  models,
  value,
  label,
  onChange,
}: {
  models: AdminModelConfig[];
  value: string;
  label: string;
  onChange: (modelConfigId: string) => void;
}) {
  const { t } = useTranslation();
  const selected = models.find((model) => model.id === value);
  return (
    <Select
      value={value || null}
      onValueChange={(next) => {
        if (typeof next === "string") onChange(next);
      }}
    >
      <SelectTrigger aria-label={label} className="w-full">
        <SelectValue>
          {selected ? (
            <ModelOption model={selected} />
          ) : (
            <span className="text-muted-foreground">
              {/* A saved rule can outlive the model it named. */}
              {value
                ? t("models.router.deletedModel")
                : t("models.router.selectModel")}
            </span>
          )}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {models.map((model) => (
          <SelectItem key={model.id} value={model.id}>
            <ModelOption model={model} />
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function ModelOption({ model }: { model: AdminModelConfig }) {
  const { t } = useTranslation();
  return (
    <>
      <ModelBrandIcon
        iconId={
          modelIconForModel(model.model) ??
          findProvider(model.providerId)?.iconId
        }
        className="size-4"
      />
      <span className="min-w-0 truncate">{model.label}</span>
      {!model.enabled && (
        <span className="text-xs text-muted-foreground">
          {t("models.backgroundTasks.notInChat")}
        </span>
      )}
    </>
  );
}
