import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/providers/server/registry", () => ({
  createConfiguredLanguageModel: vi.fn(),
}));

import { retryOutputTokens } from "./summary-model";

describe("summary retry budget", () => {
  it("raises a small budget to 16k", () => {
    expect(
      retryOutputTokens(
        { providerOptions: undefined, maxOutputTokens: undefined },
        1024,
      ),
    ).toBe(16384);
  });

  it("doubles a larger budget up to 32k", () => {
    expect(
      retryOutputTokens(
        { providerOptions: undefined, maxOutputTokens: undefined },
        12000,
      ),
    ).toBe(24000);
    expect(
      retryOutputTokens(
        { providerOptions: undefined, maxOutputTokens: undefined },
        20000,
      ),
    ).toBe(32768);
  });

  it("never asks for more than the model can produce", () => {
    expect(
      retryOutputTokens(
        { providerOptions: undefined, maxOutputTokens: 8192 },
        4096,
      ),
    ).toBe(8192);
  });

  it("does not retry when nothing larger is allowed", () => {
    expect(
      retryOutputTokens(
        { providerOptions: undefined, maxOutputTokens: 4096 },
        4096,
      ),
    ).toBeUndefined();
    expect(
      retryOutputTokens(
        { providerOptions: undefined, maxOutputTokens: undefined },
        32768,
      ),
    ).toBeUndefined();
  });

  it("respects an output limit the administrator configured", () => {
    expect(
      retryOutputTokens(
        {
          providerOptions: { custom: { max_tokens: 512 } },
          maxOutputTokens: undefined,
        },
        512,
      ),
    ).toBeUndefined();
  });
});
