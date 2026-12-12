import { describe, expect, it } from "vitest";
import type { UIMessage } from "ai";
import { CREATE_DOCUMENT_TOOL_NAME, OPENUI_PRESENT_TOOL_NAME, VIEW_SKILL_TOOL_NAME } from "@overtchat/shared";
import {
  CHAT_RESPONSE_PROFILES,
  VOICE_RESPONSE_STYLE_V1,
  withResponseStyle,
  withTurnResponseStyle,
} from "./response-style";

const user = (id: string): UIMessage => ({
  id,
  role: "user",
  parts: [{ type: "text", text: id }],
});

describe("per-turn response presentation", () => {
  it.each(CHAT_RESPONSE_PROFILES)("versions and reconstructs the %s profile on its original turn", (profile) => {
    const styled = withTurnResponseStyle(user(profile), "text", profile);
    expect(styled.metadata).toEqual({ responseProfile: `${profile}-v1` });
    expect(styled.parts).toEqual(user(profile).parts);

    const reconstructed = withResponseStyle([styled]);
    expect(reconstructed[0]?.parts).toHaveLength(2);
    expect(reconstructed[0]?.parts[1]).toMatchObject({ type: "text" });
    expect((reconstructed[0]?.parts[1] as { text: string }).text).toContain("For this response only:");
    expect(withResponseStyle([user("plain")])[0]).toEqual(user("plain"));
  });

  it("leaves requests from clients without a profile unchanged", () => {
    expect(withTurnResponseStyle(user("legacy"), "text")).toEqual(user("legacy"));
  });

  it("keeps the previous voice model prefix byte-for-byte stable", () => {
    const first = user("text");
    const spoken = withTurnResponseStyle(user("voice"), "voice", "visual");
    const prefix = withResponseStyle([first, spoken]);
    const next = withResponseStyle([
      first,
      JSON.parse(JSON.stringify(spoken)),
      withTurnResponseStyle(user("brief"), "text", "brief"),
    ]);

    expect(next.slice(0, 2)).toEqual(prefix);
    expect(JSON.stringify(prefix[1])).toContain(VOICE_RESPONSE_STYLE_V1);
    expect(spoken.metadata).toEqual({ responseStyle: "voice-v1" });
    expect(spoken.parts).toEqual(user("voice").parts);
  });

  it("keeps earlier profile versions stable when later turns change profile", () => {
    const earlier = withTurnResponseStyle(user("auto"), "text", "auto");
    const styled = withTurnResponseStyle(user("technical"), "text", "technical");
    const prefix = withResponseStyle([earlier, styled]);
    const next = withResponseStyle([
      JSON.parse(JSON.stringify(earlier)),
      JSON.parse(JSON.stringify(styled)),
      withTurnResponseStyle(user("visual"), "text", "visual"),
    ]);

    expect(next.slice(0, 2)).toEqual(prefix);
  });

  it("replaces client-supplied historical versions and preserves unrelated metadata", () => {
    const styled = withTurnResponseStyle(
      {
        ...user("text"),
        metadata: {
          responseStyle: "voice-v1",
          responseProfile: "brief-v1",
          requestId: "client-id",
        },
      },
      "text",
      "technical",
    );

    expect(styled.metadata).toEqual({
      responseProfile: "technical-v1",
      requestId: "client-id",
    });
  });

  it("ignores unknown historical versions instead of injecting prompt text", () => {
    const historical = {
      ...user("old"),
      metadata: { responseStyle: "voice-v0", responseProfile: "unknown-v1" },
    };
    expect(withResponseStyle([historical])[0]).toBe(historical);
  });
});

describe("content routing in the profiles", () => {
  const text = (profile: (typeof CHAT_RESPONSE_PROFILES)[number]) =>
    (withResponseStyle([withTurnResponseStyle(user(profile), "text", profile)])[0]?.parts.at(-1) as { text: string }).text;

  it("names the real tools and only offers them conditionally", () => {
    for (const profile of ["auto", "visual"] as const) {
      expect(text(profile)).toContain(OPENUI_PRESENT_TOOL_NAME);
      expect(text(profile)).toContain(CREATE_DOCUMENT_TOOL_NAME);
      expect(text(profile)).toContain("only if that tool is offered");
      expect(text(profile)).toContain("What the user explicitly asks for always wins");
    }
  });

  it("tells the model to load the Interactive UI skill before using it", () => {
    for (const profile of ["auto", "visual"] as const) {
      expect(text(profile)).toContain(`call ${VIEW_SKILL_TOOL_NAME} with its id first`);
    }
  });

  it("keeps plain comparisons in Markdown tables", () => {
    expect(text("auto")).toContain("a compact Markdown table");
  });

  it("lets Interactive UI, when the message carries it, outrank every profile", () => {
    // A profile that said "a Markdown table, even when present_openui is
    // offered" was read as overriding the user's own choice.
    for (const profile of CHAT_RESPONSE_PROFILES) {
      expect(text(profile)).toContain("The instructions of Interactive UI");
      expect(text(profile)).toContain("decide the format of the main content");
      expect(text(profile)).not.toContain("even when present_openui is offered");
    }
  });

  it("keeps brief and technical away from interactive UI unless asked", () => {
    expect(text("brief")).toContain(`do not call ${OPENUI_PRESENT_TOOL_NAME}`);
    expect(text("technical")).toContain(`do not call ${OPENUI_PRESENT_TOOL_NAME}`);
  });
});
