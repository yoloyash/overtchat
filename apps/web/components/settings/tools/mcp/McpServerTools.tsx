"use client";

import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  SettingsNotice,
  SettingsRow,
  SettingsSection,
} from "@/components/settings/SettingsRows";
import { useMcpServerHealth } from "@/lib/queries/mcpServers";

/**
 * A saved server's tools, each with a switch. The list comes from the server
 * itself, so it is read as the editor opens.
 */
export function McpServerTools({
  serverId,
  disabledTools,
  onChange,
}: {
  serverId: string;
  disabledTools: readonly string[];
  onChange: (disabledTools: string[]) => void;
}) {
  const { t } = useTranslation();
  const { data, isFetching, refetch } = useMcpServerHealth(serverId, {
    enabled: true,
  });

  function setEnabled(name: string, enabled: boolean) {
    onChange(
      enabled
        ? disabledTools.filter((tool) => tool !== name)
        : [...disabledTools, name],
    );
  }

  return (
    <SettingsSection
      title={t("tools.mcp.editor.toolsTitle")}
      description={t("tools.mcp.editor.toolsDescription")}
    >
      {!data ? (
        <SettingsNotice className="py-6">
          {t("tools.mcp.editor.toolsLoading")}
        </SettingsNotice>
      ) : !data.ok ? (
        <div className="flex flex-wrap items-center justify-between gap-3 py-4">
          <SettingsNotice tone="error">
            {t("tools.mcp.editor.toolsLoadError", { error: data.error })}
          </SettingsNotice>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isFetching}
            onClick={() => void refetch()}
          >
            {t("tools.mcp.editor.toolsRetry")}
          </Button>
        </div>
      ) : data.tools.length === 0 ? (
        <SettingsNotice className="py-6">
          {t("tools.mcp.editor.toolsEmpty")}
        </SettingsNotice>
      ) : (
        data.tools.map((tool) => (
          <SettingsRow
            key={tool.name}
            title={tool.name}
            description={
              tool.description ? (
                <span className="line-clamp-2" title={tool.description}>
                  {tool.description}
                </span>
              ) : undefined
            }
            layout="toggle"
            className="py-3"
          >
            <Switch
              checked={!disabledTools.includes(tool.name)}
              onCheckedChange={(enabled) => setEnabled(tool.name, enabled)}
              aria-label={t("tools.mcp.editor.toolSwitchLabel", {
                name: tool.name,
              })}
            />
          </SettingsRow>
        ))
      )}
    </SettingsSection>
  );
}
