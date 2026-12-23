import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ResolvedSharePayload, SharePayload } from "expo-sharing";

const mocks = vi.hoisted(() => ({
  os: "android",
  segments: ["(authed)", "(drawer)", "chat"] as string[],
  payloads: [] as SharePayload[],
  resolved: [] as ResolvedSharePayload[],
  resolveError: null as Error | null,
  resolve: vi.fn(),
  clear: vi.fn(),
  navigate: vi.fn(),
  dismissTo: vi.fn(),
  toastError: vi.fn(),
  // What happened to files and to the share, in order.
  steps: [] as string[],
  missing: new Set<string>(),
  folders: new Set<string>(),
}));
vi.mock("react-native", () => ({
  Platform: {
    get OS() {
      return mocks.os;
    },
  },
}));
vi.mock("expo-router", () => ({
  router: { navigate: mocks.navigate, dismissTo: mocks.dismissTo },
  useSegments: () => mocks.segments,
}));
vi.mock("expo-sharing", () => ({
  getSharedPayloads: () => mocks.payloads,
  getResolvedSharedPayloadsAsync: async () => {
    mocks.resolve();
    if (mocks.resolveError) throw mocks.resolveError;
    return mocks.resolved;
  },
  clearSharedPayloads: () => {
    mocks.clear();
    mocks.steps.push("clear");
    mocks.payloads = [];
  },
}));
vi.mock("expo-file-system", () => {
  const join = (parts: (string | { uri: string })[]) =>
    parts
      .map((part) => (typeof part === "string" ? part : part.uri))
      .map((part) => part.replace(/\/+$/, ""))
      .join("/");
  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(parts);
    }
    get exists() {
      return mocks.folders.has(this.uri);
    }
    create() {
      mocks.folders.add(this.uri);
    }
    delete() {
      mocks.folders.delete(this.uri);
      mocks.steps.push(`delete ${this.uri}`);
    }
  }
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(parts);
    }
    get name() {
      return this.uri.slice(this.uri.lastIndexOf("/") + 1);
    }
    get exists() {
      return !mocks.missing.has(this.uri);
    }
    moveSync(to: File) {
      mocks.steps.push(`move ${this.uri} to ${to.uri}`);
    }
  }
  return { Directory, File, Paths: { cache: new Directory("file:///cache") } };
});
vi.mock("@/lib/toast", () => ({ toastError: mocks.toastError }));

import { announceShare, takeShareAnnouncement } from "./sharedContent";
import { useSharedContent } from "./useSharedContent";

const startSharedChat = vi.fn();
let root: Root;

function Probe() {
  useSharedContent(startSharedChat);
  return null;
}

const photo: SharePayload = {
  value: "content://media/external/images/1",
  shareType: "image",
  mimeType: "image/jpeg",
};
const resolvedPhoto: ResolvedSharePayload = {
  ...photo,
  contentUri: "file:///cache/expo-sharing/a1/IMG_1.jpg",
  contentType: "image",
  contentMimeType: "image/jpeg",
  contentSize: 1234,
  originalName: "IMG_1.jpg",
};

beforeEach(() => {
  vi.clearAllMocks();
  takeShareAnnouncement();
  mocks.os = "android";
  mocks.segments = ["(authed)", "(drawer)", "chat"];
  mocks.payloads = [];
  mocks.resolved = [];
  mocks.resolveError = null;
  mocks.steps = [];
  mocks.missing.clear();
  mocks.folders.clear();
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  for (const [key, value] of Object.entries({
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  }))
    vi.stubGlobal(key, value);
  root = createRoot(window.document.getElementById("root") as unknown as HTMLElement);
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

async function render() {
  await act(async () => root.render(<Probe />));
}

async function share() {
  await act(async () => announceShare());
}

it("opens a new chat with the files a share started the app with", async () => {
  mocks.payloads = [photo];
  mocks.resolved = [resolvedPhoto];
  await render();
  expect(startSharedChat).toHaveBeenCalledExactlyOnceWith({
    files: [
      { uri: "file:///cache/incoming-share/0/IMG_1.jpg", name: "IMG_1.jpg", type: "image/jpeg" },
    ],
    text: "",
    refused: 0,
  });
  expect(mocks.clear).toHaveBeenCalled();
  expect(mocks.navigate).toHaveBeenCalledWith("/chat");
});

it("keeps the shared files before it clears the share, which deletes the copies", async () => {
  mocks.folders.add("file:///cache/incoming-share");
  await render();
  mocks.payloads = [photo, { ...photo, value: "content://media/external/images/2" }];
  mocks.resolved = [
    resolvedPhoto,
    {
      ...resolvedPhoto,
      value: "content://media/external/images/2",
      contentUri: "file:///cache/expo-sharing/b2/IMG_1.jpg",
    },
  ];
  await share();
  expect(mocks.steps).toEqual([
    "delete file:///cache/incoming-share",
    "move file:///cache/expo-sharing/a1/IMG_1.jpg to file:///cache/incoming-share/0/IMG_1.jpg",
    "move file:///cache/expo-sharing/b2/IMG_1.jpg to file:///cache/incoming-share/1/IMG_1.jpg",
    "clear",
  ]);
  expect(startSharedChat).toHaveBeenCalledWith(
    expect.objectContaining({
      files: [
        expect.objectContaining({ uri: "file:///cache/incoming-share/0/IMG_1.jpg" }),
        expect.objectContaining({ uri: "file:///cache/incoming-share/1/IMG_1.jpg" }),
      ],
    }),
  );
});

it("keeps a file under a name its upload can go by", async () => {
  await render();
  mocks.payloads = [photo];
  mocks.resolved = [
    {
      ...resolvedPhoto,
      contentUri: "file:///cache/expo-sharing/a1/Holiday%20photo%20%C3%A9.jpg",
      originalName: "Holiday photo é.jpg",
    },
  ];
  await share();
  expect(startSharedChat).toHaveBeenCalledWith(
    expect.objectContaining({
      files: [
        {
          uri: "file:///cache/incoming-share/0/Holiday_photo.jpg",
          name: "Holiday_photo.jpg",
          type: "image/jpeg",
        },
      ],
    }),
  );
});

it("leaves out a file whose copy could not be made", async () => {
  await render();
  mocks.payloads = [photo];
  mocks.resolved = [resolvedPhoto];
  mocks.missing.add("file:///cache/expo-sharing/a1/IMG_1.jpg");
  await share();
  expect(mocks.toastError).toHaveBeenCalledWith("1 shared file can't be added to a chat");
  expect(startSharedChat).not.toHaveBeenCalled();
});

it("does nothing at an ordinary start", async () => {
  await render();
  expect(startSharedChat).not.toHaveBeenCalled();
  expect(mocks.toastError).not.toHaveBeenCalled();
  expect(mocks.navigate).not.toHaveBeenCalled();
});

it("takes shared text without resolving it, which would fetch a link", async () => {
  await render();
  mocks.payloads = [
    { value: "https://example.com/article", shareType: "url", mimeType: "text/plain" },
  ];
  await share();
  expect(mocks.resolve).not.toHaveBeenCalled();
  expect(startSharedChat).toHaveBeenCalledExactlyOnceWith({
    files: [],
    text: "https://example.com/article",
    refused: 0,
  });
});

it("opens a share that arrives over a stacked screen in the drawer under it", async () => {
  mocks.segments = ["(authed)", "settings"];
  await render();
  mocks.payloads = [photo];
  mocks.resolved = [resolvedPhoto];
  await share();
  expect(mocks.dismissTo).toHaveBeenCalledWith("/chat");
  expect(mocks.navigate).not.toHaveBeenCalled();
});

it("takes one share once even when it is announced twice", async () => {
  await render();
  mocks.payloads = [photo];
  mocks.resolved = [resolvedPhoto];
  await act(async () => {
    announceShare();
    announceShare();
  });
  expect(startSharedChat).toHaveBeenCalledTimes(1);
});

it("says so when a share carries nothing a chat can take", async () => {
  await render();
  await share();
  expect(mocks.toastError).toHaveBeenCalledWith("Nothing shared can be added to a chat");
  expect(startSharedChat).not.toHaveBeenCalled();
});

it("says how many shared files were left out", async () => {
  await render();
  mocks.payloads = [photo, { ...photo, value: "content://media/external/video/2" }];
  mocks.resolved = [
    resolvedPhoto,
    {
      ...resolvedPhoto,
      value: "content://media/external/video/2",
      contentUri: "file:///cache/expo-sharing/c3/clip.mp4",
      contentMimeType: "video/mp4",
      originalName: "clip.mp4",
    },
  ];
  await share();
  expect(mocks.toastError).toHaveBeenCalledWith(
    "1 shared file can't be added to a chat",
  );
  expect(startSharedChat).toHaveBeenCalledWith(
    expect.objectContaining({ refused: 1, files: [expect.objectContaining({ name: "IMG_1.jpg" })] }),
  );
});

it("drops a share it cannot read and says so", async () => {
  await render();
  mocks.payloads = [photo];
  mocks.resolveError = new Error("gone");
  await share();
  expect(mocks.clear).toHaveBeenCalled();
  expect(mocks.toastError).toHaveBeenCalledWith("Couldn't read what was shared", mocks.resolveError);
  expect(startSharedChat).not.toHaveBeenCalled();
});

it("does not read shares on iOS, which has no share extension", async () => {
  mocks.os = "ios";
  mocks.payloads = [photo];
  await render();
  await share();
  expect(mocks.resolve).not.toHaveBeenCalled();
  expect(startSharedChat).not.toHaveBeenCalled();
});
