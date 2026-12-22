import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { AgentSessionStatusIcon } from "@/components/agents/AgentSessionStatus";

/**
 * The mark before a chat's title, as the agents' rows mark a session: a
 * turning ring while a reply is written, a green dot for one not yet read,
 * and nothing once it has been. Unlike a session, a read chat has no faint
 * dot, so the list is not dotted all the way down.
 */
export function ChatRowMark({
  title,
  writing,
  unread,
  scheduled,
}: {
  title: string | null;
  writing: boolean;
  unread: boolean;
  /** The chat holds a scheduled task's results. */
  scheduled: boolean;
}) {
  const { t } = useTranslation();
  if (writing) {
    return (
      <View
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={t("sidebar.chat.generatingFor", {
          title: title?.trim() || t("common.states.untitled"),
        })}
      >
        <AgentSessionStatusIcon state="working" />
      </View>
    );
  }
  if (unread) {
    return (
      <View
        accessible
        accessibilityLabel={
          scheduled ? t("sidebar.chat.newResult") : t("sidebar.chat.newReply")
        }
      >
        <AgentSessionStatusIcon state="unread" />
      </View>
    );
  }
  return null;
}
