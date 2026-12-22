import type { BottomSheetScrollViewMethods } from "@gorhom/bottom-sheet";
import { ErrorNotice } from "@/components/ErrorNotice";
import { ModelOptionRow, ThinkingChips } from "@/components/ModelPickerParts";
import type { ModelCapability } from "@/lib/modelCapabilities";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Keyboard, View } from "react-native";
import type {
  AgentProviderId,
  AgentMode,
  AgentModel,
  AgentSelectOption,
} from "@overtchat/agent-bridge";
import { i18n } from "@overtchat/shared/i18n";
import {
  AgentButton,
  AgentInput,
  AgentSheet,
  AgentText,
} from "./AgentPrimitives";

import { AgentProviderIcon } from "./AgentProviderIcon";

export type AgentSettingsPanel = "settings" | "models" | "thinking" | "permissions";

/** Past this many models the list gets a search field, as in the chat picker. */
const SEARCH_THRESHOLD = 7;

/** What an agent model accepts besides text, for its row. */
function agentModelCapabilities(model: AgentModel): ModelCapability[] {
  return model.input?.includes("image") ? ["images"] : [];
}

export function chooseAgentMode(mode: AgentMode, apply: () => void) {
  if (!mode.dangerous) {
    apply();
    return;
  }
  Alert.alert(
    i18n.t("agents.composer.enableModeTitle", { mode: mode.label }),
    mode.description || i18n.t("agents.mobile.controls.enableModeFallback"),
    [
      { text: i18n.t("common.actions.cancel"), style: "cancel" },
      {
        text: i18n.t("agents.mobile.controls.enable"),
        style: "destructive",
        onPress: apply,
      },
    ],
  );
}

export function AgentControls({
  visible,
  initialPanel = "settings",
  provider,
  onClose,
  models,
  modelId,
  modes,
  modeId,
  thinking,
  disabled,
  onModel,
  onMode,
  onThinking,
  planMode,
  onPlan,
  error,
  notice,
}: {
  visible: boolean;
  /** The panel shown when the sheet opens. */
  initialPanel?: AgentSettingsPanel;
  provider?: AgentProviderId;
  onClose: () => void;
  models: AgentModel[];
  modelId: string;
  modes: AgentMode[];
  modeId: string;
  thinking?: string;
  disabled?: boolean;
  onModel: (model: AgentModel) => void;
  onMode: (mode: AgentMode) => void;
  onThinking: (option: AgentSelectOption) => void;
  planMode?: boolean;
  onPlan?: () => void;
  error?: string;
  notice?: string;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const [panel, setPanel] = useState<AgentSettingsPanel>("settings");
  useEffect(() => {
    if (visible) {
      setPanel(initialPanel);
      setSearch("");
    }
  }, [visible, initialPanel]);
  const scrollRef = useRef<BottomSheetScrollViewMethods>(null);
  const model = models.find((item) => item.id === modelId);
  const thinkingOptions = model?.thinkingOptions ?? [];
  const query = search.trim().toLowerCase();
  const matches = models.filter((item) =>
    `${item.label} ${item.id}`.toLowerCase().includes(query),
  );
  const pickModel = (item: AgentModel) => {
    Keyboard.dismiss();
    setSearch("");
    onModel(item);
    // A model with thinking levels is usually chosen together with one, so
    // the levels stay in view at the top; otherwise the choice is complete.
    if ((item.thinkingOptions?.length ?? 0) > 1) {
      scrollRef.current?.scrollTo({ y: 0, animated: true });
    } else {
      close();
    }
  };
  const close = () => {
    setPanel("settings");
    setSearch("");
    onClose();
  };
  return (
    <AgentSheet
      title={
        panel === "models"
          ? t("agents.mobile.controls.chooseModel")
          : panel === "thinking"
            ? t("agents.mobile.controls.reasoningEffort")
            : panel === "permissions"
              ? t("agents.composer.permissions")
              : t("agents.mobile.controls.agentSettings")
      }
      visible={visible}
      onClose={close}
      scrollRef={scrollRef}
    >
      {!!error && <ErrorNotice message={error} />}
      {!!notice && <AgentText muted>{notice}</AgentText>}
      {panel !== "settings" && (
        <AgentButton
          label={t("agents.mobile.controls.agentSettings")}
          icon="arrow-back"
          onPress={() => {
            setPanel("settings");
            setSearch("");
          }}
        />
      )}
      {panel === "settings" ? (
        <View style={{ gap: 6 }}>
          <AgentButton
            label={t("agents.composer.model")}
            detail={model?.label ?? (modelId || t("agents.mobile.controls.modelUnavailable"))}
            leading={
              provider ? <AgentProviderIcon provider={provider} /> : undefined
            }
            icon="hardware-chip-outline"
            chevron
            disabled={disabled || !models.length}
            onPress={() => setPanel("models")}
          />
          {!!model?.thinkingOptions?.length && (
            <AgentButton
              label={t("agents.mobile.controls.reasoningEffort")}
              detail={
                model.thinkingOptions.find((option) => option.id === thinking)
                  ?.label ??
                thinking ??
                t("agents.composer.thinking.default")
              }
              icon="sparkles-outline"
              chevron
              disabled={disabled}
              onPress={() => setPanel("thinking")}
            />
          )}
          {!!modes.length && (
            <AgentButton
              label={t("agents.composer.permissions")}
              detail={
                modes.find((mode) => mode.id === modeId)?.label ??
                t("agents.composer.thinking.default")
              }
              icon="shield-checkmark-outline"
              chevron
              disabled={disabled}
              onPress={() => setPanel("permissions")}
            />
          )}
          {onPlan && (
            <AgentButton
              label={t("agents.composer.planMode")}
              detail={
                planMode
                  ? t("agents.mobile.controls.planOn")
                  : t("agents.mobile.controls.planOff")
              }
              icon="list-outline"
              selected={planMode}
              disabled={disabled}
              onPress={onPlan}
            />
          )}
        </View>
      ) : panel === "models" ? (
        <>
          {thinkingOptions.length > 1 && model && (
            <ThinkingChips
              options={thinkingOptions.map((option) => ({
                id: option.id,
                label: option.label,
                isDefault:
                  option.isDefault || option.id === model.defaultThinkingOptionId,
              }))}
              selected={
                thinking ??
                model.defaultThinkingOptionId ??
                thinkingOptions.find((option) => option.isDefault)?.id
              }
              modelLabel={model.label}
              disabled={disabled}
              onSelect={(id) => {
                const option = thinkingOptions.find((item) => item.id === id);
                if (option) onThinking(option);
              }}
            />
          )}
          {models.length > SEARCH_THRESHOLD && (
            <AgentInput
              accessibilityLabel={t("agents.mobile.controls.searchModelsLabel")}
              placeholder={t("agents.mobile.controls.searchModelsPlaceholder")}
              value={search}
              onChangeText={setSearch}
              autoCorrect={false}
            />
          )}
          <View style={{ gap: 2 }}>
            {matches.map((item) => (
              <ModelOptionRow
                key={item.id}
                label={item.label}
                icon={() =>
                  provider ? <AgentProviderIcon provider={provider} size={22} /> : null
                }
                context={item.contextWindow}
                capabilities={agentModelCapabilities(item)}
                selected={modelId === item.id}
                isDefault={item.isDefault === true}
                disabled={disabled}
                onPress={() => pickModel(item)}
              />
            ))}
          </View>
          {!matches.length && (
            <AgentText muted>{t("agents.composer.noMatchingModels")}</AgentText>
          )}
        </>
      ) : panel === "thinking" ? (
        <>
          {model?.thinkingOptions?.map((option) => (
            <AgentButton
              key={option.id}
              label={option.label}
              icon="sparkles-outline"
              detail={option.description}
              selected={thinking === option.id}
              disabled={disabled}
              onPress={() => {
                onThinking(option);
                setPanel("settings");
              }}
            />
          ))}
        </>
      ) : (
        <>
          {modes.map((mode) => (
            <AgentButton
              key={mode.id}
              label={mode.label}
              icon={
                mode.dangerous ? "shield-outline" : "shield-checkmark-outline"
              }
              danger={mode.dangerous}
              detail={mode.description}
              selected={modeId === mode.id}
              disabled={disabled}
              onPress={() =>
                chooseAgentMode(mode, () => {
                  onMode(mode);
                  setPanel("settings");
                })
              }
            />
          ))}
        </>
      )}
    </AgentSheet>
  );
}
