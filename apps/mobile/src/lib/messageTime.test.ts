import { describe, expect, it } from "vitest";
import { formatMessageTime } from "./messageTime";

describe("formatMessageTime", () => {
  const sent = new Date(2026, 11, 6, 21, 7).getTime();

  it("shows only the time for a message sent today", () => {
    const now = new Date(2026, 11, 6, 23, 30).getTime();
    expect(formatMessageTime(sent, "en-US", now)).toMatch(/^9:07\sPM$/u);
  });

  it("adds the day for an older message", () => {
    const now = new Date(2026, 11, 7, 8, 0).getTime();
    expect(formatMessageTime(sent, "en-US", now)).toMatch(/^Dec 6, 9:07\sPM$/u);
  });

  it("follows the locale", () => {
    const now = new Date(2026, 11, 7, 8, 0).getTime();
    expect(formatMessageTime(sent, "fr", now)).toMatch(/^6 déc\.?, 21:07$/u);
  });
});
