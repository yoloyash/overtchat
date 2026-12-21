import { act, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { I18nextProvider } from "react-i18next";
import type { FileUIPart } from "ai";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { i18n } from "@overtchat/shared/i18n";
import { useChatAttachments } from "@/components/chat/useChatAttachments";

let root: Root;
let attachments: ReturnType<typeof useChatAttachments>;

function Probe() {
  const value = useChatAttachments();
  useLayoutEffect(() => {
    attachments = value;
  });
  return null;
}

const part = (name: string): FileUIPart => ({
  type: "file",
  url: `/api/uploads/${name}`,
  mediaType: "image/png",
  filename: name,
});

beforeEach(async () => {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", window.document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
  root = createRoot(window.document.getElementById("root") as unknown as HTMLElement);
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <Probe />
      </I18nextProvider>,
    ),
  );
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

const names = () => attachments.attachments.map((a) => a.filename);

it("puts the draft's attachments aside for an edit and gives them back", async () => {
  await act(async () => attachments.addReadyParts([part("draft.png")]));
  await act(async () => attachments.beginEdit([part("sent.png")]));
  expect(names()).toEqual(["sent.png"]);
  expect(attachments.readyParts.map((p) => p.filename)).toEqual(["sent.png"]);

  await act(async () => attachments.addReadyParts([part("added.png")]));
  expect(names()).toEqual(["sent.png", "added.png"]);

  await act(async () => attachments.endEdit());
  expect(names()).toEqual(["draft.png"]);
});

it("starts a second edit with only its own message's attachments", async () => {
  await act(async () => attachments.beginEdit([part("first.png")]));
  await act(async () => attachments.beginEdit([part("second.png")]));
  expect(names()).toEqual(["second.png"]);
  await act(async () => attachments.endEdit());
  expect(names()).toEqual([]);
});

it("clears only the attachments in view", async () => {
  await act(async () => attachments.addReadyParts([part("draft.png")]));
  await act(async () => attachments.beginEdit([part("sent.png")]));
  await act(async () => attachments.clearAttachments());
  expect(names()).toEqual([]);
  await act(async () => attachments.endEdit());
  expect(names()).toEqual(["draft.png"]);
});

it("keeps a draft upload that finishes while an edit is open", async () => {
  let respond!: (response: Response) => void;
  vi.stubGlobal(
    "fetch",
    vi.fn(() => new Promise<Response>((resolve) => (respond = resolve))),
  );
  await act(async () =>
    attachments.addFiles([new File(["x"], "late.png", { type: "image/png" })]),
  );
  expect(attachments.uploading).toBe(true);

  await act(async () => attachments.beginEdit([part("sent.png")]));
  expect(attachments.uploading).toBe(false);
  await act(async () =>
    respond(
      new Response(
        JSON.stringify({ url: "/api/uploads/late.png", mediaType: "image/png", filename: "late.png" }),
        { status: 200 },
      ),
    ),
  );
  expect(names()).toEqual(["sent.png"]);

  await act(async () => attachments.endEdit());
  expect(attachments.attachments).toEqual([
    expect.objectContaining({ filename: "late.png", status: "ready" }),
  ]);
});
