import {
  formatMcpToolInput,
  mcpToolFailed,
  readMcpToolResult,
} from "@overtchat/shared";
import type { DynamicToolUIPart } from "ai";
import { useTranslation } from "react-i18next";
import { Image } from "react-native";
import { AgentSheet, AgentText } from "@/components/agents/AgentPrimitives";
import { AgentDetailSections } from "@/components/agents/AgentToolDetails";
import type { ToolSection } from "@/lib/agents/tool-details";
import { useTheme } from "@/lib/theme";

/** What an MCP call sent and got back, in the sheet agent tool calls open. */
export function McpToolSheet({
  part,
  title,
  visible,
  onClose,
}: {
  part: DynamicToolUIPart;
  title: string;
  visible: boolean;
  onClose: () => void;
}) {
  return (
    <AgentSheet title={title} visible={visible} onClose={onClose}>
      {/* A payload is only formatted once someone asks to read it. */}
      {visible ? <McpToolDetails part={part} title={title} /> : null}
    </AgentSheet>
  );
}

function McpToolDetails({ part, title }: { part: DynamicToolUIPart; title: string }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const input = formatMcpToolInput(part.input);
  const result = readMcpToolResult(
    part.state === "output-available" ? part.output : undefined,
  );
  const sections: ToolSection[] = [];
  if (input) {
    sections.push({ label: t("agents.activity.input"), value: input, kind: "code" });
  }
  const output = part.state === "output-error" ? part.errorText : result.text;
  if (output) {
    sections.push({
      label: mcpToolFailed(part)
        ? t("agents.toolDetails.errorOutput")
        : t("agents.activity.output"),
      value: output,
      kind: "code",
    });
  }

  return (
    <>
      <AgentDetailSections sections={sections} />
      {result.images.map((image, index) => (
        <Image
          key={index}
          accessibilityLabel={title}
          source={{ uri: `data:${image.mimeType};base64,${image.data}` }}
          resizeMode="contain"
          style={{ height: 220, borderRadius: 12, backgroundColor: colors.muted }}
        />
      ))}
      {!sections.length && !result.images.length ? (
        <AgentText muted>{t("agents.mobile.toolDetails.waitingForOutput")}</AgentText>
      ) : null}
    </>
  );
}
