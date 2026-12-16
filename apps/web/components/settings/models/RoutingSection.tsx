"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  DEFAULT_ROUTING_SETTINGS,
  ROUTING_TIERS,
  routingMissingParts,
  type RoutingSettings,
  type RoutingTier,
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
import { cn } from "@/lib/utils";

const UNSET = "__unset__";

function modelIcon(model: AdminModelConfig | undefined) {
  if (!model) return undefined;
  return (
    modelIconForModel(model.model) ?? findProvider(model.providerId)?.iconId
  );
}

/**
 * Settings → Models → Routing.
 *
 * Every control writes the whole settings object, because the row is stored as
 * one thing and a partial write could leave two tiers pointing at a model the
 * decision model no longer shares a provider with. Auto is off until a
 * decision model and at least the fast tier are chosen.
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
  const chatModels = models.filter((model) => model.modelType !== "image");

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

  function writeTier(tier: RoutingTier, modelConfigId: string | null) {
    write({
      ...settings,
      tiers: {
        ...settings.tiers,
        [tier]:
          modelConfigId === null
            ? null
            : {
                ...(settings.tiers[tier] ?? { fallbackModelConfigIds: [] }),
                modelConfigId,
              },
      },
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
            {chatModels.map((model) => (
              <SelectItem key={model.id} value={model.id}>
                <ModelBrandIcon iconId={modelIcon(model)} className="size-4" />
                <span>{model.label}</span>
                {model.toolCallingEnabled === false ? (
                  <span className="text-xs text-amber-600 dark:text-amber-400">
                    {t("models.routing.needsTools")}
                  </span>
                ) : null}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsRow>

      {ROUTING_TIERS.map((tier) => {
        const entry = settings.tiers[tier];
        const assigned = models.find((m) => m.id === entry?.modelConfigId);
        return (
          <SettingsRow
            key={tier}
            title={t(`models.routing.tiers.${tier}.title`)}
            description={
              <>
                {t(`models.routing.tiers.${tier}.description`)}
                {assigned?.toolCallingEnabled === false ? (
                  <span className="mt-1 block text-amber-600 dark:text-amber-400">
                    {t("models.routing.needsTools")}
                  </span>
                ) : null}
              </>
            }
            align="center"
            controlAlign="end"
          >
            <Select
              value={entry?.modelConfigId ?? UNSET}
              onValueChange={(value) =>
                writeTier(tier, value === UNSET ? null : value)
              }
              disabled={save.isPending}
            >
              <SelectTrigger
                aria-label={t(`models.routing.tiers.${tier}.title`)}
                className="w-full"
              >
                <SelectValue>
                  {assigned?.label ?? t("models.routing.notSet")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={UNSET}>
                  {t("models.routing.notSet")}
                </SelectItem>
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
        );
      })}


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
          <p
            className={cn(
              "text-xs text-muted-foreground",
              testResult.tier === "hard" && "text-foreground",
            )}
            data-routing-test=""
          >
            {t("models.routing.testResult", {
              tier: t(`chat.routing.tier.${testResult.tier}`),
              model:
                models.find((m) => m.id === testResult.modelConfigId)?.label ??
                t("models.routing.notSet"),
              latency: testResult.latencyMs,
              confidence: Math.round(testResult.confidence * 100),
            })}
          </p>
        ) : null}
      </div>
    </SettingsSection>
  );
}
