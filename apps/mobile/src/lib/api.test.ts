import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  server: "https://chat.example",
  cookie: vi.fn<() => Promise<string>>(),
  fetch: vi.fn<typeof fetch>(async () =>
    Response.json({ url: "/api/uploads/image.png", mediaType: "image/png" }),
  ),
}));
vi.mock("@/lib/auth/client", () => {
  const client = { getCookie: mocks.cookie };
  return { getAuthClient: () => client };
});
vi.mock("@/lib/server-url", () => ({ getServerUrl: () => mocks.server }));
vi.mock("expo/fetch", () => ({ fetch: mocks.fetch }));
vi.mock("expo-constants", () => ({
  default: { expoConfig: { version: "1.2.3" } },
}));
// Like the real class, this is not a Blob: it only offers the same methods.
vi.mock("expo-file-system", () => ({
  File: class {
    constructor(readonly uri: string) {}
    get name() {
      return this.uri.slice(this.uri.lastIndexOf("/") + 1);
    }
    get type() {
      return this.name.endsWith(".pdf") ? "application/pdf" : "";
    }
    async bytes() {
      return new TextEncoder().encode(this.uri);
    }
  },
}));
import { authFetch, uploadFile } from "./api";

type Part = { name: string; type: string; bytes(): Promise<Uint8Array> };

/** React Native's FormData keeps each value as given until the request is built. */
class NativeFormData {
  parts: [string, unknown][] = [];
  append(name: string, value: unknown) {
    this.parts.push([name, value]);
  }
}

function uploadedPart(): Part {
  const form = mocks.fetch.mock.calls[0][1]!.body as unknown as NativeFormData;
  expect(form.parts.map(([name]) => name)).toEqual(["file"]);
  return form.parts[0][1] as Part;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("FormData", NativeFormData);
  mocks.server = "https://chat.example";
  mocks.cookie.mockResolvedValue("session=test-cookie");
});

it("waits for SecureStore before sending an authenticated request", async () => {
  let resolve!: (cookie: string) => void;
  mocks.cookie.mockImplementation(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const pending = authFetch("https://chat.example/api/chats", {
    headers: { Accept: "application/json" },
  });
  expect(mocks.fetch).not.toHaveBeenCalled();
  resolve("session=test-cookie");
  await pending;
  const init = mocks.fetch.mock.calls[0][1]!;
  expect(init.credentials).toBe("omit");
  expect((init.headers as Headers).get("Cookie")).toBe("session=test-cookie");
  expect((init.headers as Headers).get("Accept")).toBe("application/json");
});

it("identifies the app so newer servers can send values it does not know", async () => {
  mocks.cookie.mockResolvedValue("session=test-cookie");
  await authFetch("https://chat.example/api/model-configs?admin=1");
  const headers = mocks.fetch.mock.calls[0][1]!.headers as Headers;
  expect(headers.get("X-OvertChat-Client")).toBe("mobile/1.2.3");
});

it("keeps an explicitly scoped notification cookie without reading another login", async () => {
  await authFetch("https://previous.example/api/push-devices", {
    headers: { Cookie: "previous-session" },
  });
  expect(mocks.cookie).not.toHaveBeenCalled();
  expect((mocks.fetch.mock.calls[0][1]!.headers as Headers).get("Cookie")).toBe(
    "previous-session",
  );
});

it("does not send a request when secure storage fails", async () => {
  mocks.cookie.mockRejectedValue(new Error("storage unavailable"));
  await expect(authFetch("https://chat.example/api/chats")).rejects.toThrow(
    "storage unavailable",
  );
  expect(mocks.fetch).not.toHaveBeenCalled();
});

it("does not send a delayed cookie to the previous server after switching", async () => {
  let finish!: (cookie: string) => void;
  mocks.cookie.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const request = authFetch("https://chat.example/api/chats");
  mocks.server = "https://other.example";
  finish("other-server-cookie");
  await expect(request).rejects.toThrow("Server changed");
  expect(mocks.fetch).not.toHaveBeenCalled();
});

it("awaits the cookie for multipart uploads and keeps native cookie handling disabled", async () => {
  mocks.cookie.mockResolvedValue("session=upload-cookie");
  await uploadFile({
    uri: "file:///image.png",
    name: "image.png",
    type: "image/png",
  });
  expect(mocks.fetch).toHaveBeenCalledWith(
    "https://chat.example/api/uploads",
    expect.objectContaining({
      method: "POST",
      credentials: "omit",
      headers: {
        Cookie: "session=upload-cookie",
        "X-OvertChat-Client": "mobile/1.2.3",
      },
    }),
  );
});

it("uploads a picked file under its own name, not the name of its cache copy", async () => {
  const uri = "file:///cache/DocumentPicker/b5d6d668-643a.pdf";
  await uploadFile({ uri, name: "Annual Report (1).pdf", type: "application/pdf" });
  const part = uploadedPart();
  expect(part.name).toBe("Annual Report (1).pdf");
  expect(part.type).toBe("application/pdf");
  expect(new TextDecoder().decode(await part.bytes())).toBe(uri);
});

it("reads the type from the file when the picker did not know it", async () => {
  await uploadFile({
    uri: "file:///cache/DocumentPicker/b5d6d668-643a.pdf",
    name: "report.pdf",
    type: "application/octet-stream",
  });
  expect(uploadedPart().type).toBe("application/pdf");

  mocks.fetch.mockClear();
  await uploadFile({
    uri: "file:///cache/DocumentPicker/0c1f.bin",
    name: "notes",
    type: "application/octet-stream",
  });
  expect(uploadedPart().type).toBe("application/octet-stream");
});
