import { i18n } from "@overtchat/shared/i18n";
import { CLIENT_HEADER } from "@overtchat/shared";
import Constants from "expo-constants";
import { File as FsFile } from "expo-file-system";
import { fetch as expoFetch } from "expo/fetch";
import { getAuthClient } from "@/lib/auth/client";
import { getServerUrl } from "@/lib/server-url";

const CLIENT = `mobile/${Constants.expoConfig?.version ?? "unknown"}`;

export function getApiBase(): string {
  const url = getServerUrl();
  if (!url) throw new Error("Server URL not set");
  return url;
}

export async function getAuthCookie(): Promise<string> {
  const server = getServerUrl();
  const client = getAuthClient();
  const cookie = await client.getCookie();
  // A SecureStore read can finish after the user selects another server.
  // Never attach that result to an in-flight request for the previous server.
  if (server !== getServerUrl() || client !== getAuthClient()) {
    throw new Error("Server changed while reading authentication.");
  }
  return cookie;
}

export async function authFetch(
  input: Parameters<typeof expoFetch>[0],
  init: Parameters<typeof expoFetch>[1] = {},
) {
  const headers = new Headers(init.headers as HeadersInit | undefined);
  headers.set(CLIENT_HEADER, CLIENT);
  if (!headers.has("Cookie")) {
    const cookie = await getAuthCookie();
    if (cookie) headers.set("Cookie", cookie);
  }
  // Better Auth owns the cookie in SecureStore. Letting NSURLSession also add
  // cookies from its shared jar can send duplicate (and stale) session tokens.
  return expoFetch(input, { ...init, credentials: "omit", headers });
}

export type UploadCategory = "image" | "document" | "text" | "spreadsheet";

export interface UploadResponse {
  url: string;
  mediaType: string;
  filename: string;
  category: UploadCategory;
  size: number;
  pageCount: number | null;
  truncated: boolean;
}

/**
 * Expo's FormData reads a part's filename and type from the value itself and
 * ignores a filename argument unless the value is a real Blob. A file-system
 * `File` is not one, so passing it directly uploads the file under the name of
 * the picker's cache copy.
 */
function filePart(file: { uri: string; name: string; type: string }): Blob {
  const source = new FsFile(file.uri);
  const known = file.type && file.type !== "application/octet-stream";
  return {
    name: file.name,
    type: known ? file.type : source.type || file.type,
    bytes: () => source.bytes(),
  } as unknown as Blob;
}

export async function uploadFile(file: {
  uri: string;
  name: string;
  type: string;
}): Promise<UploadResponse> {
  const form = new FormData();
  form.append("file", filePart(file));

  const res = await expoFetch(`${getApiBase()}/api/uploads`, {
    method: "POST",
    body: form,
    credentials: "omit",
    headers: { Cookie: await getAuthCookie(), [CLIENT_HEADER]: CLIENT },
  });

  const json = (await res.json().catch(() => ({}))) as Partial<UploadResponse> & {
    error?: string;
  };
  if (!res.ok || !json.url || !json.mediaType) {
    throw new Error(
      json.error ??
        i18n.t("chat.composer.uploadFailedStatus", { status: res.status }),
    );
  }
  return json as UploadResponse;
}
