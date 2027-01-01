import { generateText } from "ai";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { listProviderModels, createConfiguredLanguageModel } from "./registry";
import {
  applyHeaders,
  connectionHeaders,
  fetchWithHeaders,
} from "./request-headers";

const baseUrl = "https://gateway.example/v1";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Records each outgoing request and fails it, which is all a header check needs. */
function captureRequests() {
  const requests: { url: string; headers: Headers }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push({
        url: input instanceof Request ? input.url : String(input),
        headers: new Headers(
          init?.headers ?? (input instanceof Request ? input.headers : undefined),
        ),
      });
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
  return requests;
}

describe("connectionHeaders", () => {
  it("returns nothing for a connection without headers", () => {
    expect(connectionHeaders({ baseUrl })).toBeUndefined();
    expect(
      connectionHeaders({ baseUrl, headers: null, chatId: "chat" }),
    ).toBeUndefined();
    expect(connectionHeaders({ baseUrl, headers: {} })).toBeUndefined();
  });

  it("fills in the chat's ID wherever the placeholder appears", () => {
    expect(
      connectionHeaders({
        baseUrl,
        headers: {
          "x-session": "{{CHAT_ID}}",
          "x-trace": "chat-{{CHAT_ID}}",
          "X-Static": "fixed",
        },
        chatId: "0f8fad5b-d9cb-469f-a165-70867728950e",
      }),
    ).toEqual({
      "x-session": "0f8fad5b-d9cb-469f-a165-70867728950e",
      "x-trace": "chat-0f8fad5b-d9cb-469f-a165-70867728950e",
      "X-Static": "fixed",
    });
  });

  it.each(["chat\r\nX-Injected: 1", "chat ✓", "chat with spaces", "x".repeat(129)])(
    "sends a stable digest for a chat ID a header cannot carry: %j",
    (chatId) => {
      const headers = { "x-session": "s-{{CHAT_ID}}" };
      const connection = { baseUrl, headers, chatId };
      const value = connectionHeaders(connection)?.["x-session"];
      expect(value).toMatch(/^s-[A-Za-z0-9_-]{43}$/);
      expect(connectionHeaders(connection)?.["x-session"]).toBe(value);
      expect(() => new Headers({ "x-session": value ?? "" })).not.toThrow();
    },
  );

  it("uses one fresh ID per request outside a chat", () => {
    const headers = { "x-session": "{{CHAT_ID}}", "x-trace": "t-{{CHAT_ID}}" };
    const first = connectionHeaders({ baseUrl, headers });
    const second = connectionHeaders({ baseUrl, headers });
    expect(first?.["x-session"]).toMatch(UUID);
    expect(first?.["x-trace"]).toBe(`t-${first?.["x-session"]}`);
    expect(second?.["x-session"]).not.toBe(first?.["x-session"]);
  });

  it("leaves unknown placeholders as written", () => {
    expect(
      connectionHeaders({ baseUrl, headers: { "X-User": "{{USER_ID}}" } }),
    ).toEqual({ "X-User": "{{USER_ID}}" });
  });
});

describe("OpenRouter attribution", () => {
  const openRouter = "https://openrouter.ai/api/v1";
  const attribution = {
    "HTTP-Referer": "https://overtchat.com",
    "X-OpenRouter-Title": "OvertChat",
    "X-OpenRouter-Categories": "general-chat",
  };

  it("names the app on requests to OpenRouter", () => {
    expect(connectionHeaders({ baseUrl: openRouter })).toEqual(attribution);
    expect(
      connectionHeaders({ baseUrl: "https://eu.openrouter.ai/api/v1" }),
    ).toEqual(attribution);
  });

  it.each([
    "https://gateway.example/openrouter.ai/v1",
    "https://openrouter.ai.example/v1",
    "https://notopenrouter.ai/v1",
    "http://localhost:8000/v1",
    "not a url",
  ])("sends nothing to another server: %s", (url) => {
    expect(connectionHeaders({ baseUrl: url })).toBeUndefined();
  });

  it("keeps the administrator's unrelated headers beside it", () => {
    expect(
      connectionHeaders({
        baseUrl: openRouter,
        headers: { "x-session": "{{CHAT_ID}}" },
        chatId: "chat-one",
      }),
    ).toEqual({ ...attribution, "x-session": "chat-one" });
  });

  it.each(["http-referer", "X-Title", "x-openrouter-title"])(
    "stands aside when the administrator sets %s",
    (name) => {
      const headers = { [name]: "https://chat.example" };
      expect(connectionHeaders({ baseUrl: openRouter, headers })).toEqual(
        headers,
      );
    },
  );

  it.each([
    ["openrouter", "auto"],
    ["custom", "openai-chat"],
  ] as const)(
    "reaches OpenRouter on chat and discovery for %s",
    async (providerId, apiFormat) => {
      const requests = captureRequests();
      const connection = {
        providerId,
        apiFormat,
        baseUrl: openRouter,
        apiKey: "saved-key",
        headers: { "x-openrouter-categories": "research" },
      };
      const { model } = createConfiguredLanguageModel({
        ...connection,
        model: "vendor/model",
        providerOptions: null,
      });
      await generateText({ model, prompt: "hi", maxRetries: 0 }).catch(
        () => undefined,
      );
      await listProviderModels(connection);

      expect(requests.length).toBeGreaterThan(1);
      for (const { headers } of requests) {
        expect(headers.get("authorization")).toBe("Bearer saved-key");
        expect(headers.get("http-referer")).toBe("https://overtchat.com");
        expect(headers.get("x-openrouter-title")).toBe("OvertChat");
        expect(headers.get("x-openrouter-categories")).toBe("research");
      }
    },
  );
});

describe("TrustedRouter attribution", () => {
  const trustedRouter = "https://api.trustedrouter.com/v1";

  it("names the app and nothing else", () => {
    expect(connectionHeaders({ baseUrl: trustedRouter })).toEqual({
      "X-Title": "OvertChat",
    });
  });

  it.each([
    "https://api.trustedrouter.com.example/v1",
    "https://nottrustedrouter.com/v1",
    "https://gateway.example/api.trustedrouter.com/v1",
  ])("sends nothing to another server: %s", (url) => {
    expect(connectionHeaders({ baseUrl: url })).toBeUndefined();
  });

  it("stands aside when the administrator names their own app", () => {
    const headers = { "x-title": "Our chat" };
    expect(connectionHeaders({ baseUrl: trustedRouter, headers })).toEqual(
      headers,
    );
  });

  it("goes out with the saved key on chat and discovery", async () => {
    const requests = captureRequests();
    const connection = {
      providerId: "trustedrouter",
      apiFormat: "auto",
      baseUrl: trustedRouter,
      apiKey: "saved-key",
    } as const;
    const { model } = createConfiguredLanguageModel({
      ...connection,
      model: "vendor/model",
      providerOptions: null,
    });
    await generateText({ model, prompt: "hi", maxRetries: 0 }).catch(
      () => undefined,
    );
    await listProviderModels(connection);

    expect(requests.map(({ url }) => url)).toEqual(
      expect.arrayContaining([
        `${trustedRouter}/chat/completions`,
        `${trustedRouter}/models`,
      ]),
    );
    for (const { headers } of requests) {
      expect(headers.get("authorization")).toBe("Bearer saved-key");
      expect(headers.get("x-title")).toBe("OvertChat");
      expect(headers.has("http-referer")).toBe(false);
    }
  });
});

describe("applying headers", () => {
  it("replaces a header of the same name in any case", () => {
    const merged = applyHeaders(
      { Authorization: "Bearer none", Accept: "application/json" },
      { authorization: "Basic abc", "X-Extra": "1" },
    );
    expect(merged.get("authorization")).toBe("Basic abc");
    expect(merged.get("accept")).toBe("application/json");
    expect(merged.get("x-extra")).toBe("1");
  });

  it("keeps the original fetch when there is nothing to add", () => {
    const fetcher = vi.fn() as unknown as typeof fetch;
    expect(fetchWithHeaders(undefined, fetcher)).toBe(fetcher);
    expect(fetchWithHeaders({}, fetcher)).toBe(fetcher);
  });
});

describe("requests to a model's endpoint", () => {
  const headers = {
    "x-opencode-session": "{{CHAT_ID}}",
    authorization: "Basic override",
  };

  it.each([
    ["custom", "openai-chat", "/chat/completions"],
    ["custom", "openai-responses", "/responses"],
    ["custom", "anthropic-messages", "/messages"],
    ["openai", "auto", "/responses"],
    ["anthropic", "auto", "/messages"],
    ["google", "auto", ":generateContent"],
    ["openrouter", "auto", "/chat/completions"],
    ["vllm", "auto", "/chat/completions"],
  ] as const)(
    "carry the headers for %s (%s)",
    async (providerId, apiFormat, path) => {
      const requests = captureRequests();
      const send = async (chatId: string) => {
        const { model } = createConfiguredLanguageModel({
          providerId,
          apiFormat,
          baseUrl: "https://gateway.example/v1",
          apiKey: "saved-key",
          model: "gateway-model",
          providerOptions: null,
          headers,
          chatId,
        });
        // The stub's reply is not a completion; only the request matters.
        await generateText({ model, prompt: "hi", maxRetries: 0 }).catch(
          () => undefined,
        );
      };
      await send("chat-one");
      await send("chat-one");
      await send("chat-two");

      expect(requests).toHaveLength(3);
      for (const request of requests) {
        expect(request.url).toContain(path);
        expect(request.headers.get("authorization")).toBe("Basic override");
      }
      expect(
        requests.map((request) => request.headers.get("x-opencode-session")),
      ).toEqual(["chat-one", "chat-one", "chat-two"]);
    },
  );

  it("sends nothing extra for a model without headers", async () => {
    const requests = captureRequests();
    const { model } = createConfiguredLanguageModel({
      providerId: "custom",
      apiFormat: "openai-chat",
      baseUrl: "https://gateway.example/v1",
      apiKey: "saved-key",
      model: "gateway-model",
      providerOptions: null,
      chatId: "chat-one",
    });
    await generateText({ model, prompt: "hi", maxRetries: 0 }).catch(
      () => undefined,
    );
    expect(requests[0]?.headers.get("authorization")).toBe("Bearer saved-key");
    expect(requests[0]?.headers.has("x-opencode-session")).toBe(false);
  });

  it.each([
    ["custom", "openai-chat"],
    ["custom", "anthropic-messages"],
    ["google", "auto"],
    ["openrouter", "auto"],
    ["llamacpp", "auto"],
  ] as const)(
    "carry the headers on model discovery for %s (%s)",
    async (providerId, apiFormat) => {
      const requests = captureRequests();
      await listProviderModels({
        providerId,
        apiFormat,
        baseUrl: "https://gateway.example/v1",
        apiKey: "saved-key",
        headers: { "x-opencode-session": "{{CHAT_ID}}", "X-Team": "search" },
      });
      expect(requests.length).toBeGreaterThan(0);
      for (const request of requests) {
        expect(request.headers.get("x-opencode-session")).toMatch(UUID);
        expect(request.headers.get("x-team")).toBe("search");
      }
    },
  );
});
