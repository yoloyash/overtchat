import { beforeEach, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({ disk: "" }));
vi.mock("expo-file-system", () => ({
  Paths: { document: "/documents" },
  File: class {
    get exists() {
      return !!native.disk;
    }
    textSync() {
      return native.disk;
    }
    writeSync(value: string) {
      native.disk = value;
    }
    delete() {
      native.disk = "";
    }
  },
}));

type Picks = typeof import("./imageModelPicks");
/** The module as a newly started app loads it, reading what is on disk. */
async function started(): Promise<Picks> {
  vi.resetModules();
  return import("./imageModelPicks");
}
const saved = (): Record<string, string> =>
  native.disk ? JSON.parse(native.disk) : {};

beforeEach(() => {
  native.disk = "";
});

it("keeps a chat's pick across a restart and replaces it with a later one", async () => {
  let picks = await started();
  picks.setChatImageModelPick("chat-1", "image-a");
  picks.setChatImageModelPick("chat-2", "image-b");
  picks.setChatImageModelPick("chat-1", "image-b");
  expect(saved()).toEqual({ "chat-2": "image-b", "chat-1": "image-b" });
  // A restart reads them back: a new pick is added to the ones on disk.
  picks = await started();
  picks.setChatImageModelPick("chat-3", "image-a");
  expect(saved()).toEqual({
    "chat-2": "image-b",
    "chat-1": "image-b",
    "chat-3": "image-a",
  });
});

it("forgets the chats picked in longest ago beyond two hundred", async () => {
  const picks = await started();
  for (let chat = 0; chat < 201; chat++)
    picks.setChatImageModelPick(`chat-${chat}`, "image-a");
  expect(Object.keys(saved())).toHaveLength(200);
  expect(saved()["chat-0"]).toBeUndefined();
  expect(saved()["chat-200"]).toBe("image-a");
});

it("ignores a file it cannot read, and leaves nothing behind on sign-out", async () => {
  native.disk = "not json";
  const picks = await started();
  picks.setChatImageModelPick("chat-1", "image-a");
  expect(saved()).toEqual({ "chat-1": "image-a" });
  picks.clearChatImageModelPicks();
  expect(native.disk).toBe("");
  picks.setChatImageModelPick("chat-2", "image-b");
  expect(saved()).toEqual({ "chat-2": "image-b" });
});
