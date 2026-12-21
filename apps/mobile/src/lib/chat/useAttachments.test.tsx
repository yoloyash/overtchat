import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import type { FileUIPart } from "ai";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  respond: undefined as undefined | ((value: unknown) => void),
}));
vi.mock("@/lib/api", () => ({
  uploadFile: () => new Promise((resolve) => (mocks.respond = resolve)),
}));

import { useAttachments } from "./useAttachments";

let root: Root;
let hook: ReturnType<typeof useAttachments>;

function Probe() {
  hook = useAttachments();
  return null;
}

const part = (name: string): FileUIPart => ({
  type: "file",
  url: `/api/uploads/${name}`,
  mediaType: "image/png",
  filename: name,
});
const names = () => hook.attachments.map((file) => file.filename);

beforeEach(async () => {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", window.document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(window.document.getElementById("root") as unknown as HTMLElement);
  await act(async () => root.render(<Probe />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

it("puts the draft's attachments aside for an edit and gives them back", async () => {
  await act(async () => hook.addReference(part("draft.png")));
  await act(async () => hook.beginEdit([part("sent.png")]));
  expect(names()).toEqual(["sent.png"]);
  await act(async () => hook.remove(0));
  await act(async () => hook.addReference(part("added.png")));
  expect(names()).toEqual(["added.png"]);
  await act(async () => hook.endEdit());
  expect(names()).toEqual(["draft.png"]);
});

it("keeps a draft upload that finishes while an edit is open", async () => {
  let upload!: Promise<void>;
  await act(async () => {
    upload = hook.addFiles([{ uri: "file:///late.png", name: "late.png", type: "image/png" }]);
  });
  expect(hook.uploading).toBe(true);
  await act(async () => hook.beginEdit([part("sent.png")]));
  expect(hook.uploading).toBe(false);

  await act(async () => {
    mocks.respond!({ url: "/api/uploads/late.png", mediaType: "image/png", filename: "late.png" });
    await upload;
  });
  expect(names()).toEqual(["sent.png"]);
  await act(async () => hook.endEdit());
  expect(names()).toEqual(["late.png"]);
  expect(hook.uploading).toBe(false);
});
