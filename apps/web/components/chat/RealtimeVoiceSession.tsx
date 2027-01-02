"use client";

import { ErrorNotice } from "@/components/ui/error-notice";
import { getErrorMessage } from "@/lib/errors";
import { apiError, ApiError } from "@overtchat/shared";
import { useTranslation } from "react-i18next";
import { i18n } from "@overtchat/shared/i18n";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { Mic, MicOff, Square } from "lucide-react";
import type {
  ChatReasoningLevel,
  VoiceSessionGrant,
} from "@overtchat/shared";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type {
  OvertChatVoiceClient,
  VoiceClientStatus,
} from "@/lib/voice/client";
import { apiUrl } from "@/lib/api-url";
import type { UIMessage } from "ai";
import { fetchChatMessagesPage } from "@/lib/queries/chats";

export interface RealtimeVoiceSessionHandle {
  /** False keeps the text in the composer until voice can accept it. */
  sendMessage: (text: string) => boolean;
  end: () => Promise<void>;
}

interface Props {
  chatId: string;
  projectId: string | null;
  modelConfigId: string;
  modelLabel: string;
  webSearchEnabled: boolean;
  reasoningLevel: ChatReasoningLevel;
  /** The image model picked for this chat, so spoken turns create with it too. */
  imageModelId?: string;
  onMessages: (messages: UIMessage[]) => void;
  onPersisted: () => void;
}

function friendlyError(error: unknown): string {
  if (error instanceof DOMException && error.name === "NotAllowedError") {
    return i18n.t("chat.voice.permissionDenied");
  }
  if (!window.isSecureContext && window.location.hostname !== "localhost") {
    return i18n.t("chat.voice.httpsRequired");
  }
  return getErrorMessage(error, i18n.t("chat.voice.startFailed"));
}

const VOICE_STATUS_KEYS = {
  connecting: "chat.voice.status.connecting",
  "user-speaking": "chat.voice.status.userSpeaking",
  thinking: "chat.voice.status.thinking",
  "assistant-speaking": "chat.voice.status.assistantSpeaking",
  closed: "chat.voice.status.closed",
  listening: "chat.voice.status.listening",
} as const;

export const RealtimeVoiceSession = forwardRef<
  RealtimeVoiceSessionHandle,
  Props
>(function RealtimeVoiceSession(
  {
    chatId,
    projectId,
    modelConfigId,
    modelLabel,
    webSearchEnabled,
    reasoningLevel,
    imageModelId,
    onMessages,
    onPersisted,
  },
  ref,
) {
  const { t } = useTranslation();
  const clientRef = useRef<OvertChatVoiceClient | null>(null);
  const cleanupRef = useRef<Promise<void>>(Promise.resolve());
  const callbacksRef = useRef({ onMessages, onPersisted });
  useEffect(() => { callbacksRef.current = { onMessages, onPersisted }; }, [onMessages, onPersisted]);
  const endRef = useRef<() => Promise<void>>(async () => {});
  const [status, setStatus] = useState<VoiceClientStatus>("connecting");
  const [inputLevel, setInputLevel] = useState(0);
  const [outputLevel, setOutputLevel] = useState(0);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [turnWarning, setTurnWarning] = useState<string | null>(null);
  const [submissions, setSubmissions] = useState<{ id: string; text: string; failed: boolean }[]>([]);

  useImperativeHandle(ref, () => ({
    end: () => endRef.current(),
    sendMessage(text) {
      const client = clientRef.current;
      if (!client || status === "connecting" || status === "closed" || error || !text.trim()) return false;
      const id = crypto.randomUUID();
      setSubmissions(current => [...current, { id, text: text.trim(), failed: false }]);
      void client.sendMessage(text).then(() => {
        setSubmissions(current => current.filter(item => item.id !== id));
      }).catch(() => {
        setSubmissions(current => current.map(item => item.id === id ? { ...item, failed: true } : item));
      });
      return true;
    },
  }));

  // Freeze model/search/reasoning for this connection. The parent ends voice
  // before changing them, so the UI and signed ticket cannot silently diverge.
  useEffect(() => {
    let mounted = true;
    let stopping = false;
    let client: OvertChatVoiceClient | null = null;
    const previousCleanup = cleanupRef.current;
    const active = () => mounted && !stopping;
    let releasePromise: Promise<void> | null = null;
    let grant: VoiceSessionGrant | null = null;
    const events = new AbortController();
    const release = (): Promise<void> => {
      if (!grant) return Promise.resolve();
      // End, startup failure, and effect cleanup may all release this lease.
      // Coalesce them without preventing a retry after a failed request.
      return releasePromise ??= fetch(apiUrl("/api/voice/session"), {
        method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: grant.sessionId }), keepalive: true,
      }).then(response => {
        if (!response.ok) throw new ApiError(i18n.t("chat.voice.endFailed"), response.status);
      }).catch(error => { releasePromise = null; throw error; });
    };
    const close = async () => {
      // An obsolete effect must never close a newer effect's client.
      await client?.close();
      if (clientRef.current === client) clientRef.current = null;
    };
    const refresh = async () => {
      const page = await fetchChatMessagesPage(chatId);
      if (page && mounted) {
        callbacksRef.current.onMessages(page.messages);
        callbacksRef.current.onPersisted();
      }
    };
    endRef.current = async () => {
      stopping = true;
      events.abort();
      await close();
      await starting;
      await release();
      // Ending voice must settle the shared generation before text can submit.
      const deadline = Date.now() + 15_000;
      while (true) {
        const response = await fetch(apiUrl(`/api/chat/${encodeURIComponent(chatId)}/stream/status`));
        if (response.status === 404) break;
        if (!response.ok) throw new Error(i18n.t("chat.voice.finishFailed"));
        if (!(await response.json()).active) break;
        if (Date.now() >= deadline) throw new Error(i18n.t("chat.voice.stillStopping"));
        await new Promise(resolve => setTimeout(resolve, 150));
      }
      await refresh();
      events.abort();
    };
    async function start() {
      try {
        // Strict Mode replays effects; config changes can also replace an
        // in-flight grant. Finish the old cleanup before acquiring a new lease.
        await previousCleanup;
        if (!active()) return;
        // Only a voice session needs the realtime SDK, so it downloads here,
        // alongside the session's grant, instead of with every chat.
        const loading = import("@/lib/voice/client").catch(() => null);
        setStatus("connecting");
        setError(null);
        setTurnWarning(null);
        const response = await fetch(apiUrl("/api/voice/session"), {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chatId, projectId, modelConfigId, webSearchEnabled, reasoningLevel,
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            ...(imageModelId ? { imageModelId } : {}) }),
        });
        const body = await response.json();
        if (!response.ok || !body.token) throw apiError(response.status, body, i18n.t("chat.voice.startRequestFailed"));
        grant = body as VoiceSessionGrant;
        if (!active()) return;
        const voice = await loading;
        if (!voice) throw new Error(i18n.t("chat.voice.startFailed"));
        if (!active()) return;
        // Subscribe before opening the microphone: no initial turn can race the
        // canonical message stream. The realtime transcript is audio-only.
        const eventResponse = await fetch(apiUrl("/api/voice/events"), {
          headers: { "X-OvertChat-Voice-Ticket": grant.token }, signal: events.signal,
        });
        if (!active()) return;
        if (!eventResponse.ok || !eventResponse.body) throw new ApiError(i18n.t("chat.voice.historyConnectFailed"), eventResponse.status);
        const reader = eventResponse.body.pipeThrough(new TextDecoderStream()).getReader();
        void (async () => {
          let pending = "";
          try {
            while (active()) {
              const { value, done } = await reader.read();
              if (!active()) break;
              if (done) throw new ApiError(i18n.t("chat.voice.connectionEnded"), 503);
              pending += value;
              let boundary: number;
              while ((boundary = pending.indexOf("\n\n")) !== -1) {
                const frame = pending.slice(0, boundary);
                pending = pending.slice(boundary + 2);
                if (!frame.startsWith("data: ")) continue;
                const event = JSON.parse(frame.slice(6));
                if (event.type === "message") {
                  callbacksRef.current.onMessages([event.message]);
                  if (event.message.role === "user") {
                    client?.setActiveTurn(event.message.id);
                    callbacksRef.current.onPersisted();
                  }
                } else if (event.type === "settled") {
                  client?.setActiveTurn(null);
                  await refresh();
                }
                else if (event.type === "error") setTurnWarning(event.message);
              }
            }
          } catch (reason) {
            if (!events.signal.aborted && active()) {
              setError(friendlyError(reason));
              await close();
              await release().catch(() => {});
              await refresh().catch(() => {});
            }
          } finally { reader.releaseLock(); }
        })();
        client = new voice.OvertChatVoiceClient(grant, {
          onStatus: (next) => active() && setStatus(next),
          onInputLevel: (level) => active() && setInputLevel(level),
          onOutputLevel: (level) => active() && setOutputLevel(level),
          onError: (nextError) => {
            if (active()) setError(friendlyError(nextError));
            void release().catch(() => {});
          },
          onWarning: (message) => active() && setTurnWarning(message),
        });
        clientRef.current = client;
        await client.connect();
      } catch (reason) {
        await close();
        await release().catch(() => {});
        events.abort();
        if (active()) setError(friendlyError(reason));
      } finally {
        if (!active()) {
          await close();
          await release().catch(() => {});
        }
      }
    }
    const starting = start();
    return () => {
      mounted = false;
      events.abort();
      void close();
      // The POST cannot just be aborted: the server may already have granted
      // the lease. Await its response and release it before the next setup.
      cleanupRef.current = starting.then(async () => {
        await close();
        await release();
      }).catch(() => {});
    };
  }, [chatId, modelConfigId, projectId, webSearchEnabled, reasoningLevel, imageModelId]);

  const connected = status !== "connecting" && status !== "closed" && !error;
  const label = t(VOICE_STATUS_KEYS[status] ?? "chat.voice.status.listening");

  return (
    <div className="mb-3 overflow-hidden rounded-3xl border bg-background/95 shadow-sm">
      {submissions.map(item => (
        <div key={item.id} className="border-b px-4 py-2 text-sm" role="status">
          <p className="whitespace-pre-wrap">{item.text}</p>
          <p className="text-xs text-muted-foreground">
            {item.failed ? t("chat.voice.notConfirmedSent") : t("common.states.sending")}
          </p>
        </div>
      ))}
      <div className="flex min-h-28 items-center gap-3 px-3 py-2.5 sm:px-4">
        <VoiceOrb
          status={status}
          inputLevel={inputLevel}
          outputLevel={outputLevel}
          muted={muted}
          error={Boolean(error)}
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{error ?? label}</p>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {error
              ? t("chat.voice.endAndRetry")
              : muted
                ? t("chat.voice.subtitleMuted", { model: modelLabel })
                : t("chat.voice.subtitleActive", { model: modelLabel })}
          </p>
          {turnWarning && (
            <ErrorNotice className="mt-1" message={turnWarning} onDismiss={() => setTurnWarning(null)} />
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="rounded-full"
            disabled={!connected}
            onClick={() => {
              const next = !muted;
              setMuted(next);
              clientRef.current?.setMuted(next);
            }}
            aria-label={
              muted
                ? t("chat.voice.unmuteMicrophone")
                : t("chat.voice.muteMicrophone")
            }
          >
            {muted ? <MicOff /> : <Mic />}
          </Button>
          {connected && (status === "assistant-speaking" || status === "thinking") && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="rounded-full"
              onClick={() => clientRef.current?.interrupt()}
              aria-label={t("chat.voice.stopAssistant")}
            >
              <Square className="size-3 fill-current" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
});

function VoiceOrb({
  status,
  inputLevel,
  outputLevel,
  muted,
  error,
}: {
  status: VoiceClientStatus;
  inputLevel: number;
  outputLevel: number;
  muted: boolean;
  error: boolean;
}) {
  const measuredLevel =
    status === "assistant-speaking"
      ? outputLevel
      : muted
        ? 0
        : Math.min(1, inputLevel * 7);
  const level = Math.max(
    measuredLevel,
    status === "user-speaking" || status === "assistant-speaking" ? 0.06 : 0,
  );
  const color = error
    ? "var(--destructive)"
    : status === "thinking"
      ? "var(--context-warning)"
      : "var(--primary)";
  const style = {
    "--voice-level": level.toFixed(3),
    "--voice-color": color,
  } as CSSProperties;
  const bars = [0.48, 0.76, 1, 0.82, 0.58, 0.88, 0.52];

  return (
    <div
      className={cn("voice-orb", "voice-orb--composer")}
      data-status={error ? "error" : status}
      data-muted={muted || undefined}
      style={style}
      aria-hidden="true"
    >
      <span className="voice-orb__ambient" />
      <span className="voice-orb__arc" />
      <span className="voice-orb__ring voice-orb__ring--outer" />
      <span className="voice-orb__ring voice-orb__ring--inner" />
      <span className="voice-orb__satellite" />
      <span className="voice-orb__core">
        <span className="voice-orb__surface" />
        <span className="voice-orb__spectrum">
          {bars.map((weight, index) => (
            <span
              key={index}
              style={{
                height: `${3 + Math.max(0.08, level) * weight * 18}px`,
                animationDelay: `${index * 70}ms`,
              }}
            />
          ))}
        </span>
      </span>
    </div>
  );
}
