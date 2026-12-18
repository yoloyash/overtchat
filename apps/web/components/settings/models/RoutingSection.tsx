"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Trash2 } from "lucide-react";
import {
  DEFAULT_ROUTING_SETTINGS,
  DEFAULT_ROUTER_PROMPT_TEMPLATE,
  routingMissingParts,
  type RouterConditionRule,
  type RouterPatternRule,
  type RouterRuleScope,
  type RouterScoringEngine,
  type RoutingSettings,
} from "@overtchat/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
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

function newRuleId(prefix: string): string {
  const suffix =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 8)
      : String(Date.now() % 1_000_000);
  return `${prefix}-${suffix}`;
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

  useEffect(() => {
    if (server) setDraft(server);
  }, [server]);

  const settings = draft ?? server ?? DEFAULT_ROUTING_SETTINGS;
  // The router row itself is never a routing target, scoring model, or default.
  const chatModels = models.filter(
    (model) =>
      model.modelType !== "image" &&
      !model.isRouter &&
      (model.credentialScope ?? "shared") === "shared" &&
      model.enabled,
  );
  const keyedModels = chatModels.filter((model) => model.apiKey !== null);
  const firstTargetId = settings.defaultModelConfigId ?? chatModels[0]?.id ?? "";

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

  function commitText(next: RoutingSettings) {
    setDraft(next);
    save.mutate(next, {
      onError: (error) =>
        toast.error({
          title: t("models.routing.saveFailed"),
          description: getErrorMessage(error, t("models.routing.saveFailed")),
        }),
    });
  }

  function updatePattern(index: number, patch: Partial<RouterPatternRule>) {
    setDraft({
      ...settings,
      patterns: settings.patterns.map((rule, at) =>
        at === index ? { ...rule, ...patch } : rule,
      ),
    });
  }

  function updateCondition(index: number, patch: Partial<RouterConditionRule>) {
    setDraft({
      ...settings,
      conditions: settings.conditions.map((rule, at) =>
        at === index ? { ...rule, ...patch } : rule,
      ),
    });
  }

  function addPattern() {
    if (!firstTargetId) return;
    write({
      ...settings,
      patterns: [
        ...settings.patterns,
        {
          id: newRuleId("pattern"),
          pattern: "",
          scope: "latest_user_message",
          targetModelConfigId: firstTargetId,
        },
      ],
    });
  }

  function removePattern(index: number) {
    write({
      ...settings,
      patterns: settings.patterns.filter((_, at) => at !== index),
    });
  }

  function addCondition() {
    write({
      ...settings,
      conditions: [
        ...settings.conditions,
        {
          id: newRuleId("condition"),
          text: "",
          targetModelConfigId: null,
        },
      ],
    });
  }

  function removeCondition(index: number) {
    write({
      ...settings,
      conditions: settings.conditions.filter((_, at) => at !== index),
    });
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
          onCheckedChange={(enabled) => write({ ...settings, enabled })}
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
            write({
              ...settings,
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
            write({
              ...settings,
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
        title={t("models.routing.thresholdTitle")}
        description={t("models.routing.thresholdDescription")}
        align="center"
        controlAlign="end"
      >
        <Input
          type="number"
          min={0}
          max={1}
          step={0.05}
          className="w-24"
          aria-label={t("models.routing.thresholdTitle")}
          value={settings.threshold}
          onChange={(event) => {
            const value = Number(event.target.value);
            if (Number.isFinite(value)) {
              setDraft({
                ...settings,
                threshold: Math.min(1, Math.max(0, value)),
              });
            }
          }}
          onBlur={(event) => {
            const value = Number(event.target.value);
            if (Number.isFinite(value)) {
              commitText({
                ...settings,
                threshold: Math.min(1, Math.max(0, value)),
              });
            }
          }}
        />
      </SettingsRow>

      <SettingsRow
        title={t("models.routing.engineTitle")}
        description={t("models.routing.engineDescription")}
        align="center"
        controlAlign="end"
      >
        <Select
          value={settings.scoringEngine}
          onValueChange={(value) =>
            write({
              ...settings,
              scoringEngine: value as RouterScoringEngine,
            })
          }
          disabled={save.isPending}
        >
          <SelectTrigger
            aria-label={t("models.routing.engineTitle")}
            className="w-full"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="structured_outputs">
              {t("models.routing.engine.structured_outputs")}
            </SelectItem>
            <SelectItem value="decisions_api">
              {t("models.routing.engine.decisions_api")}
            </SelectItem>
          </SelectContent>
        </Select>
      </SettingsRow>

      <SettingsRow
        title={t("models.routing.timeoutTitle")}
        description={t("models.routing.timeoutDescription")}
        align="center"
        controlAlign="end"
      >
        <Input
          type="number"
          min={500}
          max={15000}
          step={100}
          className="w-24"
          aria-label={t("models.routing.timeoutTitle")}
          value={settings.decisionTimeoutMs}
          onChange={(event) => {
            const value = Number(event.target.value);
            if (Number.isFinite(value)) {
              setDraft({
                ...settings,
                decisionTimeoutMs: Math.min(15000, Math.max(500, Math.round(value))),
              });
            }
          }}
          onBlur={(event) => {
            const value = Number(event.target.value);
            if (Number.isFinite(value)) {
              commitText({
                ...settings,
                decisionTimeoutMs: Math.min(15000, Math.max(500, Math.round(value))),
              });
            }
          }}
        />
      </SettingsRow>

      <SettingsRow
        title={t("models.routing.truncationTitle")}
        description={t("models.routing.truncationDescription")}
        align="center"
        controlAlign="end"
      >
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Input
            type="number"
            min={1}
            max={50}
            step={1}
            className="w-20"
            aria-label={t("models.routing.maxMessages")}
            value={settings.truncation.maxMessages}
            onChange={(event) => {
              const value = Number(event.target.value);
              if (Number.isFinite(value)) {
                setDraft({
                  ...settings,
                  truncation: {
                    ...settings.truncation,
                    maxMessages: Math.min(50, Math.max(1, Math.round(value))),
                  },
                });
              }
            }}
            onBlur={(event) => {
              const value = Number(event.target.value);
              if (Number.isFinite(value)) {
                commitText({
                  ...settings,
                  truncation: {
                    ...settings.truncation,
                    maxMessages: Math.min(50, Math.max(1, Math.round(value))),
                  },
                });
              }
            }}
          />
          <Input
            type="number"
            min={200}
            max={20000}
            step={100}
            className="w-24"
            aria-label={t("models.routing.maxChars")}
            value={settings.truncation.maxChars}
            onChange={(event) => {
              const value = Number(event.target.value);
              if (Number.isFinite(value)) {
                setDraft({
                  ...settings,
                  truncation: {
                    ...settings.truncation,
                    maxChars: Math.min(20000, Math.max(200, Math.round(value))),
                  },
                });
              }
            }}
            onBlur={(event) => {
              const value = Number(event.target.value);
              if (Number.isFinite(value)) {
                commitText({
                  ...settings,
                  truncation: {
                    ...settings.truncation,
                    maxChars: Math.min(20000, Math.max(200, Math.round(value))),
                  },
                });
              }
            }}
          />
        </div>
      </SettingsRow>

      <div className="space-y-2 border-t px-1 pt-3">
        <p className="text-xs font-medium text-foreground">
          {t("models.routing.promptTitle")}
        </p>
        <p className="text-xs text-muted-foreground">
          {t("models.routing.promptDescription")}
        </p>
        <Textarea
          value={settings.promptTemplate}
          aria-label={t("models.routing.promptTitle")}
          rows={6}
          placeholder={DEFAULT_ROUTER_PROMPT_TEMPLATE}
          onChange={(event) =>
            setDraft({ ...settings, promptTemplate: event.target.value })
          }
          onBlur={(event) =>
            commitText({ ...settings, promptTemplate: event.target.value })
          }
        />
      </div>

      <div className="space-y-2 border-t px-1 pt-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-medium text-foreground">
              {t("models.routing.patternsTitle")}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("models.routing.patternsDescription")}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={save.isPending || !firstTargetId}
            onClick={addPattern}
          >
            <Plus data-icon="inline-start" />
            {t("models.routing.addPattern")}
          </Button>
        </div>
        {settings.patterns.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {t("models.routing.noPatterns")}
          </p>
        ) : (
          <div className="space-y-2">
            {settings.patterns.map((rule, index) => (
              <div
                key={`pattern-${index}`}
                className="rounded-lg border p-2"
                data-routing-pattern=""
              >
                <div className="grid gap-2 @2xl:grid-cols-[10rem_1fr_12rem_14rem_auto]">
                  <Input
                    value={rule.id}
                    aria-label={t("models.routing.patternId")}
                    placeholder={t("models.routing.patternId")}
                    onChange={(event) =>
                      updatePattern(index, { id: event.target.value })
                    }
                    onBlur={(event) =>
                      commitText({
                        ...settings,
                        patterns: settings.patterns.map((item, at) =>
                          at === index
                            ? { ...item, id: event.target.value }
                            : item,
                        ),
                      })
                    }
                  />
                  <Input
                    value={rule.pattern}
                    aria-label={t("models.routing.patternRegex")}
                    placeholder={t("models.routing.patternRegexPlaceholder")}
                    className="font-mono"
                    onChange={(event) =>
                      updatePattern(index, { pattern: event.target.value })
                    }
                    onBlur={(event) =>
                      commitText({
                        ...settings,
                        patterns: settings.patterns.map((item, at) =>
                          at === index
                            ? { ...item, pattern: event.target.value }
                            : item,
                        ),
                      })
                    }
                  />
                  <Select
                    value={rule.scope ?? "latest_user_message"}
                    onValueChange={(value) =>
                      write({
                        ...settings,
                        patterns: settings.patterns.map((item, at) =>
                          at === index
                            ? {
                                ...item,
                                scope: value as RouterRuleScope,
                              }
                            : item,
                        ),
                      })
                    }
                    disabled={save.isPending}
                  >
                    <SelectTrigger
                      aria-label={t("models.routing.patternScope")}
                      className="w-full"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="latest_user_message">
                        {t("models.routing.scope.latest")}
                      </SelectItem>
                      <SelectItem value="conversation_branch">
                        {t("models.routing.scope.branch")}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  <Select
                    value={rule.targetModelConfigId}
                    onValueChange={(value) => {
                      if (!value) return;
                      write({
                        ...settings,
                        patterns: settings.patterns.map((item, at) =>
                          at === index
                            ? { ...item, targetModelConfigId: value }
                            : item,
                        ),
                      });
                    }}
                    disabled={save.isPending}
                  >
                    <SelectTrigger
                      aria-label={t("models.routing.targetModel")}
                      className="w-full"
                    >
                      <SelectValue>
                        {models.find((m) => m.id === rule.targetModelConfigId)
                          ?.label ?? t("models.routing.notSet")}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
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
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("models.routing.removePattern")}
                    title={t("models.routing.removePattern")}
                    onClick={() => removePattern(index)}
                    disabled={save.isPending}
                  >
                    <Trash2 />
                  </Button>
                </div>
                {rule.id !== rule.id.trim() ||
                rule.id.trim() === "" ||
                rule.pattern.trim() === "" ? (
                  <p className="mt-1 text-xs text-destructive">
                    {t("models.routing.patternRequired")}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-2 border-t px-1 pt-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-medium text-foreground">
              {t("models.routing.conditionsTitle")}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("models.routing.conditionsDescription")}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={save.isPending}
            onClick={addCondition}
          >
            <Plus data-icon="inline-start" />
            {t("models.routing.addCondition")}
          </Button>
        </div>
        {settings.conditions.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {t("models.routing.noConditions")}
          </p>
        ) : (
          <div className="space-y-2">
            {settings.conditions.map((condition, index) => (
              <div
                key={`condition-${index}`}
                className="rounded-lg border p-2"
                data-routing-condition=""
              >
                <div className="grid gap-2 @2xl:grid-cols-[10rem_1fr_6rem_14rem_auto]">
                  <Input
                    value={condition.id}
                    aria-label={t("models.routing.conditionId")}
                    placeholder={t("models.routing.conditionId")}
                    onChange={(event) =>
                      updateCondition(index, { id: event.target.value })
                    }
                    onBlur={(event) =>
                      commitText({
                        ...settings,
                        conditions: settings.conditions.map((item, at) =>
                          at === index
                            ? { ...item, id: event.target.value }
                            : item,
                        ),
                      })
                    }
                  />
                  <Textarea
                    value={condition.text}
                    aria-label={t("models.routing.conditionText")}
                    placeholder={t("models.routing.conditionTextPlaceholder")}
                    rows={2}
                    onChange={(event) =>
                      updateCondition(index, { text: event.target.value })
                    }
                    onBlur={(event) =>
                      commitText({
                        ...settings,
                        conditions: settings.conditions.map((item, at) =>
                          at === index
                            ? { ...item, text: event.target.value }
                            : item,
                        ),
                      })
                    }
                  />
                  <Input
                    type="number"
                    min={0}
                    max={1}
                    step={0.05}
                    aria-label={t("models.routing.conditionThreshold")}
                    value={condition.threshold ?? settings.threshold}
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      if (Number.isFinite(value)) {
                        updateCondition(index, {
                          threshold: Math.min(1, Math.max(0, value)),
                        });
                      }
                    }}
                    onBlur={(event) => {
                      const value = Number(event.target.value);
                      if (Number.isFinite(value)) {
                        commitText({
                          ...settings,
                          conditions: settings.conditions.map((item, at) =>
                            at === index
                              ? {
                                  ...item,
                                  threshold: Math.min(1, Math.max(0, value)),
                                }
                              : item,
                          ),
                        });
                      }
                    }}
                  />
                  <Select
                    value={condition.targetModelConfigId ?? UNSET}
                    onValueChange={(value) =>
                      write({
                        ...settings,
                        conditions: settings.conditions.map((item, at) =>
                          at === index
                            ? {
                                ...item,
                                targetModelConfigId:
                                  value === UNSET ? null : value,
                              }
                            : item,
                        ),
                      })
                    }
                    disabled={save.isPending}
                  >
                    <SelectTrigger
                      aria-label={t("models.routing.targetModel")}
                      className="w-full"
                    >
                      <SelectValue>
                        {condition.targetModelConfigId
                          ? (models.find(
                              (m) => m.id === condition.targetModelConfigId,
                            )?.label ?? t("models.routing.notSet"))
                          : t("models.routing.useDefaultModel")}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={UNSET}>
                        {t("models.routing.useDefaultModel")}
                      </SelectItem>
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
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("models.routing.removeCondition")}
                    title={t("models.routing.removeCondition")}
                    onClick={() => removeCondition(index)}
                    disabled={save.isPending}
                  >
                    <Trash2 />
                  </Button>
                </div>
                {condition.id.trim() === "" || condition.text.trim() === "" ? (
                  <p className="mt-1 text-xs text-destructive">
                    {t("models.routing.conditionRequired")}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>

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
