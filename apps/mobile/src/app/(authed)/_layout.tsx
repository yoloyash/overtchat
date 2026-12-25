import { useNotifications } from "@/lib/notifications/useNotifications";
import * as Crypto from "expo-crypto";
import { Stack } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { RequiredTwoFactorNotice } from "@/components/RequiredTwoFactorNotice";
import { ChatSessionContext, type ChatSession } from "@/lib/chat/session";
import { holdSharedContent, type SharedContent } from "@/lib/chat/sharedContent";
import { useSharedContent } from "@/lib/chat/useSharedContent";
import { useScheduledRunRefresh } from "@/lib/queries/scheduledTasks";
import { useTwoFactorStatus } from "@/lib/queries/twoFactor";
import { useSignInRequestPrompt } from "@/lib/queries/signInRequests";
import { useTheme } from "@/lib/theme";

export { RouteErrorBoundary as ErrorBoundary } from "@/components/RouteErrorBoundary";

type State = { id: string; isNew: boolean; projectId: string | null };

export default function AuthedLayout() {
  const { colors } = useTheme();
  const [state, setState] = useState<State>(() => ({
    id: Crypto.randomUUID(),
    isNew: true,
    projectId: null,
  }));

  const startNewChat = useCallback((projectId: string | null = null) => {
    setState({ id: Crypto.randomUUID(), isNew: true, projectId });
  }, []);

  const openChat = useCallback((id: string) => {
    setState({ id, isNew: false, projectId: null });
  }, []);

  const startSharedChat = useCallback((content: SharedContent) => {
    const id = Crypto.randomUUID();
    holdSharedContent(id, content);
    setState({ id, isNew: true, projectId: null });
  }, []);

  const session = useMemo<ChatSession>(
    () => ({
      activeChatId: state.id,
      isNewChat: state.isNew,
      activeProjectId: state.projectId,
      startNewChat,
      openChat,
    }),
    [state, startNewChat, openChat],
  );

  useNotifications(session);
  useSharedContent(startSharedChat);
  // Kept here, above every screen, so the task list, a task's runs and the
  // chat list follow a run whichever of them is showing.
  useScheduledRunRefresh();
  const twoFactor = useTwoFactorStatus();
  useSignInRequestPrompt({ enabled: twoFactor.data?.enabled === true });

  if (twoFactor.data?.required && !twoFactor.data.enabled) {
    return <RequiredTwoFactorNotice onCheckAgain={() => void twoFactor.refetch()} />;
  }

  return (
    <ChatSessionContext.Provider value={session}>
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: colors.background },
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.foreground,
          headerShadowVisible: false,
        }}
      >
        <Stack.Screen name="(drawer)" options={{ headerShown: false }} />
        <Stack.Screen name="settings" options={{ headerShown: false }} />
        <Stack.Screen name="personalization" />
        <Stack.Screen name="search" />
        <Stack.Screen name="projects/[id]" />
        <Stack.Screen name="scheduled/index" />
        <Stack.Screen name="scheduled/[id]" />
        <Stack.Screen name="sign-in-request" options={{ presentation: "modal" }} />
      </Stack>
    </ChatSessionContext.Provider>
  );
}
