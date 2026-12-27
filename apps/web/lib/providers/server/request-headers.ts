import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { CHAT_ID_PLACEHOLDER } from "@/lib/model-config/headers";
import type { ProviderConnection } from "@/lib/providers/server/types";

/**
 * Names this app to OpenRouter, which counts the usage towards OvertChat's
 * public listing there. The values are the same on every install: they must
 * never identify a server or its users.
 * https://openrouter.ai/docs/app-attribution
 */
const OPENROUTER_ATTRIBUTION: Readonly<Record<string, string>> = {
  "HTTP-Referer": "https://overtchat.com",
  "X-OpenRouter-Title": "OvertChat",
  "X-OpenRouter-Categories": "general-chat",
};

/**
 * Names this app to TrustedRouter. The same on every install, and without a
 * website or anything else about the server.
 */
const TRUSTEDROUTER_ATTRIBUTION: Readonly<Record<string, string>> = {
  "X-Title": "OvertChat",
};

// `X-Title` is TrustedRouter's title and the older name OpenRouter still accepts.
const APP_IDENTITY_HEADERS = new Set([
  "http-referer",
  "x-openrouter-title",
  "x-title",
]);

/**
 * The attribution for requests that go to one of these routers itself, whichever
 * provider the connection was saved as. An administrator who names their own app gets
 * none of it, so the two identities never mix.
 */
function attributionHeaders(
  baseUrl: string,
  customHeaderNames: string[],
): Readonly<Record<string, string>> {
  const namesOwnApp = customHeaderNames.some((name) =>
    APP_IDENTITY_HEADERS.has(name.toLowerCase()),
  );
  if (namesOwnApp || !URL.canParse(baseUrl)) return {};
  const { hostname } = new URL(baseUrl);
  if (/^(.+\.)?openrouter\.ai$/.test(hostname)) return OPENROUTER_ATTRIBUTION;
  if (/^(.+\.)?trustedrouter\.com$/.test(hostname))
    return TRUSTEDROUTER_ATTRIBUTION;
  return {};
}

/**
 * The extra headers to send on a connection's requests: the app's attribution
 * where it applies, then the administrator's headers with placeholders filled
 * in. Returns undefined when there are none.
 *
 * `{{CHAT_ID}}` becomes the chat's ID, so gateways that route or cache by
 * conversation get a stable value. Chat IDs come from clients, so one that a
 * header cannot carry is sent as its digest instead. Requests outside a chat,
 * such as model discovery and connection tests, get a fresh ID: gateways that
 * require the header reject an empty value.
 */
export function connectionHeaders(
  connection: Pick<ProviderConnection, "baseUrl" | "headers" | "chatId">,
): Record<string, string> | undefined {
  const custom = connection.headers ?? {};
  // Custom headers come last: `applyHeaders` keeps the last of a name.
  const entries = [
    ...Object.entries(
      attributionHeaders(connection.baseUrl, Object.keys(custom)),
    ),
    ...Object.entries(custom),
  ];
  if (entries.length === 0) return undefined;
  let conversationId: string | undefined;
  return Object.fromEntries(
    entries.map(([name, value]) => [
      name,
      value.includes(CHAT_ID_PLACEHOLDER)
        ? value.replaceAll(
            CHAT_ID_PLACEHOLDER,
            (conversationId ??= conversationIdFor(connection.chatId)),
          )
        : value,
    ]),
  );
}

// Visible ASCII without spaces, short enough for any header.
const HEADER_SAFE_ID = /^[\x21-\x7E]{1,128}$/;

function conversationIdFor(chatId: string | undefined): string {
  if (!chatId) return randomUUID();
  return HEADER_SAFE_ID.test(chatId)
    ? chatId
    : createHash("sha256").update(chatId).digest("base64url");
}

/**
 * `base` with the connection's headers set on top. A custom header replaces
 * any header of the same name, whatever its case, so an administrator can
 * override the authentication the app would send.
 */
export function applyHeaders(
  base: HeadersInit | undefined,
  headers: Record<string, string> | null | undefined,
): Headers {
  const merged = new Headers(base);
  for (const [name, value] of Object.entries(headers ?? {})) {
    merged.set(name, value);
  }
  return merged;
}

/** A `fetch` for SDK clients that sends the connection's headers. */
export function fetchWithHeaders(
  headers: Record<string, string> | null | undefined,
  fetcher: typeof fetch = (input, init) => fetch(input, init),
): typeof fetch {
  if (!headers || Object.keys(headers).length === 0) return fetcher;
  return (input, init) =>
    fetcher(input, { ...init, headers: applyHeaders(init?.headers, headers) });
}
