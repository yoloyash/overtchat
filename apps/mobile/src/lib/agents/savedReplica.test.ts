import { expect, it } from "vitest";
import { savedAgentReplica } from "./savedReplica";

const snapshot = { sessionId: "s1", status: "idle", state: {}, messages: [] };

it("takes this session's replica, with or without a cursor", () => {
  const withCursor = { snapshot, cursor: { epoch: "e1", sequence: 4 } };
  expect(savedAgentReplica(withCursor, "s1")).toBe(withCursor);
  const whole = { snapshot, cursor: null };
  expect(savedAgentReplica(whole, "s1")).toBe(whole);
});

it("ignores another session's replica and anything that is not one", () => {
  expect(savedAgentReplica({ snapshot, cursor: null }, "s2")).toBeUndefined();
  expect(savedAgentReplica(undefined, "s1")).toBeUndefined();
  expect(savedAgentReplica("text", "s1")).toBeUndefined();
  expect(savedAgentReplica({ snapshot }, "s1")).toBeUndefined();
  expect(
    savedAgentReplica({ snapshot, cursor: { epoch: "", sequence: 1 } }, "s1"),
  ).toBeUndefined();
  expect(
    savedAgentReplica({ snapshot: { sessionId: "s1" }, cursor: null }, "s1"),
  ).toBeUndefined();
});
