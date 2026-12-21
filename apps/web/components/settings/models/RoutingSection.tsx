"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  DEFAULT_ROUTER_CONDITION,
  DEFAULT_ROUTER_SCORING_TEMPERATURE,
  DEFAULT_ROUTING_SETTINGS,
  routingMissingParts,
  type RoutingSettings,
} from "@overtchat/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { ModelBrandIcon } from "@/components/ModelBrandIcon";
import { findProvider, modelIconForModel } from "@/lib/providers/catalog";
import type { AdminModelConfig } from "@/lib/model-config/schema";
import { getErrorMessage } from "@/lib/errors";
import {
  useRoutingSettings,
  useSetRoutingSettings,
  useTestRouting,
  type RoutingTestResult,
} from "@/lib/queries/routing";
import { SettingsRow, SettingsSection } from "../SettingsRows";

const UNSET = "__unset__";

function modelIcon(model: AdminModelConfig | undefined) {
  if (!model) return undefined;
  return (
    modelIconForModel(model.model) ?? findProvider(model.providerId)?.iconId
  );
}

function clampTemperature(value: number): number {
  return Math.min(2, Math.max(0, value));
}

/**
 * The routing panel exposes only the simple controls. Threshold, scoring
 * engine, timeout, truncation, prompt, patterns, and the fixed condition rule
 * stay frozen at their defaults; the advanced switch chooses whether complex
 * queries use a selected advanced model or the default model.
 */
function frozenSettings(
  settings: RoutingSettings,
  advancedEnabled: boolean,
  advancedModelId: string | null,
): RoutingSettings {
  const modelId = advancedModelId || null;
  const advancedActive = advancedEnabled && modelId !== null;
  return {
    ...settings,
    tiers: { ...DEFAULT_ROUTING_SETTINGS.tiers },
    threshold: DEFAULT_ROUTING_SETTINGS.threshold,
    patterns: [],
    promptTemplate: DEFAULT_ROUTING_SETTINGS.promptTemplate,
    truncation: { ...DEFAULT_ROUTING_SETTINGS.truncation },
    scoringEngine: DEFAULT_ROUTING_SETTINGS.scoringEngine,
    scoringSeed: DEFAULT_ROUTING_SETTINGS.scoringSeed,
    scoringTemperature: clampTemperature(
      settings.scoringTemperature ?? DEFAULT_ROUTER_SCORING_TEMPERATURE,
    ),
    decisionTimeoutMs: DEFAULT_ROUTING_SETTINGS.decisionTimeoutMs,
    advancedModelEnabled: advancedActive,
    advancedModelConfigId: modelId,
    conditions: advancedActive
      ? [
          {
            ...DEFAULT_ROUTER_CONDITION,
            targetModelConfigId: modelId,
          },
        ]
      : [],
  };
}

/**
 * Settings → Models → Routing.
 *
 * Every control writes the whole settings object, because the row is stored as
 * one thing and a partial write could leave a rule pointing at a model the
 * scoring model no longer shares a provider with. Auto is off until a scoring
 * model and at least a default model are chosen.
 */
export function RoutingSection({ models }: { models: AdminModelConfig[] }) {
  const { t } = useTranslation();
  const routing = useRoutingSettings(true);
  const save = useSetRoutingSettings();
  const test = useTestRouting();
  const server = routing.data?.settings ?? null;
  const [draft, setDraft] = useState<RoutingSettings | null>(server);
  const [testText, setTestText] = useState("");
  const [testResult, setTestResult] = useState<RoutingTestResult | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const rawSettings = draft ?? server ?? DEFAULT_ROUTING_SETTINGS;
  // The router row itself is never a routing target, scoring model, or default.
  const chatModels = models.filter(
    (model) =>
      model.modelType !== "image" &&
      !model.isRouter &&
      (model.credentialScope ?? "shared") === "shared" &&
      model.enabled,
  );
  const keyedModels = chatModels.filter((model) => model.apiKey !== null);
  const firstTargetId = rawSettings.defaultModelConfigId ?? chatModels[0]?.id ?? "";

  // Old stored condition/pattern targets carry the advanced model into the new
  // switch. Once saved, advancedModelConfigId keeps the chosen model even while
  // the switch is off.
  const legacyAdvancedModelId =
    rawSettings.conditions.find((condition) => condition.targetModelConfigId)
      ?.targetModelConfigId ??
    rawSettings.patterns.find((pattern) => pattern.targetModelConfigId)
      ?.targetModelConfigId ??
    null;
  const advancedModelId =
    rawSettings.advancedModelConfigId ?? legacyAdvancedModelId;
  const advancedEnabled =
    (rawSettings.advancedModelEnabled && Boolean(advancedModelId)) ||
    legacyAdvancedModelId !== null;
  const settings = frozenSettings(
    rawSettings,
    advancedEnabled,
    advancedModelId,
  );

  function write(next: RoutingSettings) {
    setDraft(next);
    save.mutate(next, {
      onError: (error) =>
        toast.error({
          title: t("models.routing.saveFailed"),
          description: getErrorMessage(error, t("models.routing.saveFailed")),
        }),
    });
  }

  function writeFrozen(
    overrides: Partial<RoutingSettings>,
    nextEnabled = advancedEnabled,
    nextAdvancedModelId = advancedModelId,
  ) {
    write(
      frozenSettings(
        { ...settings, ...overrides },
        nextEnabled,
        nextAdvancedModelId,
      ),
    );
  }

  function fallbackAdvancedModelId(): string | null {
    return (
      chatModels.find(
        (model) => model.id !== settings.defaultModelConfigId,
      )?.id ??
      chatModels[0]?.id ??
      firstTargetId ??
      null
    );
  }

  function toggleAdvanced(enabled: boolean) {
    const modelId = enabled ? advancedModelId ?? fallbackAdvancedModelId() : advancedModelId;
    writeFrozen({}, enabled && modelId !== null, modelId);
  }

  const missing = routing.data?.missingParts ?? routingMissingParts(settings);

  return (
    <SettingsSection
      title={t("models.routing.title")}
      description={t("models.routing.description")}
    >
      <SettingsRow
        title={t("models.routing.enableTitle")}
        description={t("models.routing.enableDescription")}
        align="center"
        controlAlign="end"
      >
        <Switch
          checked={settings.enabled}
          aria-label={t("models.routing.enableTitle")}
          disabled={save.isPending}
          onCheckedChange={(enabled) => writeFrozen({ enabled })}
        />
      </SettingsRow>

      {!settings.enabled && missing.length > 0 ? (
        <p className="px-1 text-xs text-muted-foreground">
          {t("models.routing.notReady", { parts: missing.join(", ") })}
        </p>
      ) : null}

      <SettingsRow
        title={t("models.routing.decisionTitle")}
        description={t("models.routing.decisionDescription")}
        align="center"
        controlAlign="end"
      >
        <Select
          value={settings.decisionModelConfigId ?? UNSET}
          onValueChange={(value) =>
            writeFrozen({
              decisionModelConfigId: value === UNSET ? null : value,
            })
          }
          disabled={save.isPending}
        >
          <SelectTrigger
            aria-label={t("models.routing.decisionTitle")}
            className="w-full"
          >
            <SelectValue>
              {models.find((m) => m.id === settings.decisionModelConfigId)
                ?.label ?? t("models.routing.notSet")}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={UNSET}>{t("models.routing.notSet")}</SelectItem>
            <SelectSeparator />
            {keyedModels.map((model) => (
              <SelectItem key={model.id} value={model.id}>
                <ModelBrandIcon iconId={modelIcon(model)} className="size-4" />
                <span>{model.label}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsRow>

      <SettingsRow
        title={t("models.routing.defaultTitle")}
        description={t("models.routing.defaultDescription")}
        align="center"
        controlAlign="end"
      >
        <Select
          value={settings.defaultModelConfigId ?? UNSET}
          onValueChange={(value) =>
            writeFrozen({
              defaultModelConfigId: value === UNSET ? null : value,
            })
          }
          disabled={save.isPending}
        >
          <SelectTrigger
            aria-label={t("models.routing.defaultTitle")}
            className="w-full"
          >
            <SelectValue>
              {models.find((m) => m.id === settings.defaultModelConfigId)
                ?.label ?? t("models.routing.notSet")}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={UNSET}>{t("models.routing.notSet")}</SelectItem>
            <SelectSeparator />
            {chatModels.map((model) => (
              <SelectItem key={model.id} value={model.id}>
                <ModelBrandIcon iconId={modelIcon(model)} className="size-4" />
                <span>{model.label}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsRow>

      <SettingsRow
        title={t("models.routing.advancedModelTitle")}
        description={t("models.routing.advancedModelDescription")}
        align="center"
        controlAlign="end"
      >
        <div className="flex w-full min-w-0 items-center justify-end gap-2">
          <div className="min-w-0 flex-1">
            <Select
              value={advancedModelId ?? UNSET}
              onValueChange={(value) => {
                const selected = value === UNSET ? null : value;
                writeFrozen(
                  {},
                  advancedEnabled && selected !== null,
                  selected,
                );
              }}
              disabled={save.isPending || !advancedEnabled}
            >
              <SelectTrigger
                aria-label={t("models.routing.advancedModelTarget")}
                className="w-full"
              >
                <SelectValue>
                  {models.find((m) => m.id === advancedModelId)?.label ??
                    t("models.routing.notSet")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={UNSET}>{t("models.routing.notSet")}</SelectItem>
                <SelectSeparator />
                {chatModels.map((model) => (
                  <SelectItem key={model.id} value={model.id}>
                    <ModelBrandIcon
                      iconId={modelIcon(model)}
                      className="size-4"
                    />
                    <span>{model.label}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Switch
            checked={advancedEnabled}
            aria-label={t("models.routing.advancedModelToggleLabel")}
            disabled={save.isPending || chatModels.length === 0}
            onCheckedChange={toggleAdvanced}
          />
        </div>
      </SettingsRow>

      <SettingsRow
        title={t("models.routing.temperatureTitle")}
        description={t("models.routing.temperatureDescription")}
        htmlFor="routing-temperature"
        align="center"
        controlAlign="end"
      >
        <Input
          id="routing-temperature"
          type="number"
          min={0}
          max={2}
          step={0.1}
          className="w-24"
          value={settings.scoringTemperature}
          onChange={(event) => {
            const value = Number(event.target.value);
            if (Number.isFinite(value)) {
              setDraft(
                frozenSettings(
                  {
                    ...settings,
                    scoringTemperature: clampTemperature(value),
                  },
                  advancedEnabled,
                  advancedModelId,
                ),
              );
            }
          }}
          onBlur={(event) => {
            const value = Number(event.target.value);
            if (Number.isFinite(value)) {
              writeFrozen({
                scoringTemperature: clampTemperature(value),
              });
            }
          }}
        />
      </SettingsRow>

      <div className="space-y-2 border-t px-1 pt-3">
        <p className="text-xs text-muted-foreground">
          {t("models.routing.testDescription")}
        </p>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!testText.trim()) return;
            setTestResult(null);
            setTestError(null);
            test.mutate(testText.trim(), {
              onSuccess: (result) => {
                if ("error" in result) {
                  setTestError(result.error);
                  return;
                }
                setTestResult(result);
              },
              onError: (error) => setTestError(error.message),
            });
          }}
        >
          <Input
            value={testText}
            onChange={(event) => setTestText(event.target.value)}
            placeholder={t("models.routing.testPlaceholder")}
            aria-label={t("models.routing.testPlaceholder")}
          />
          <Button
            type="submit"
            variant="outline"
            size="sm"
            disabled={test.isPending || !testText.trim()}
          >
            {t("models.routing.testAction")}
          </Button>
        </form>
        {testError ? (
          <p className="text-xs text-destructive">{testError}</p>
        ) : null}
        {testResult ? (
          <div data-routing-test="" className="space-y-1">
            <p className="text-xs text-muted-foreground">
              {t("models.routing.testResult", {
                rule: t(`chat.routing.rule.${testResult.ruleFired}`),
                model:
                  models.find((m) => m.id === testResult.modelConfigId)?.label ??
                  testResult.modelLabel ??
                  t("models.routing.notSet"),
                score:
                  testResult.score === null
                    ? "—"
                    : testResult.score.toFixed(2),
                latency: testResult.latencyMs,
              })}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("models.routing.testReason", { reason: testResult.reason })}
            </p>
          </div>
        ) : null}
      </div>
    </SettingsSection>
  );
}
