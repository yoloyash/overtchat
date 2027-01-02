import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { redirectSystemPath } from "@/app/+native-intent";
import {
  canAttachSharedType,
  heldSharedContent,
  holdSharedContent,
  isSharePath,
  releaseSharedContent,
  sharedContent,
  sharedFileName,
  takeShareAnnouncement,
} from "./sharedContent";

function file(
  name: string,
  mimeType: string,
  contentUri: string | null = `file:///cache/${name}`,
) {
  return {
    value: `content://media/${name}`,
    shareType: "file" as const,
    mimeType,
    contentUri,
    contentMimeType: mimeType,
    originalName: name,
  };
}

describe("shared content", () => {
  it("turns shared images and documents into files to upload", () => {
    expect(
      sharedContent([
        file("photo.jpg", "image/jpeg"),
        file("report.pdf", "application/pdf"),
        file("notes.md", "text/markdown"),
      ]),
    ).toEqual({
      files: [
        { uri: "file:///cache/photo.jpg", name: "photo.jpg", type: "image/jpeg" },
        { uri: "file:///cache/report.pdf", name: "report.pdf", type: "application/pdf" },
        { uri: "file:///cache/notes.md", name: "notes.md", type: "text/markdown" },
      ],
      text: "",
      refused: 0,
    });
  });

  it("puts shared text and links in the message box", () => {
    expect(
      sharedContent([
        { value: "  Look at this  ", shareType: "text", mimeType: "text/plain" },
        { value: "https://example.com/a", shareType: "url", mimeType: "text/plain" },
      ]),
    ).toEqual({ files: [], text: "Look at this\n\nhttps://example.com/a", refused: 0 });
  });

  it("counts files the server does not read instead of uploading them", () => {
    expect(
      sharedContent([
        file("photo.heic", "image/heic"),
        file("clip.mp4", "video/mp4"),
        file("photo.png", "image/png"),
      ]),
    ).toEqual({
      files: [{ uri: "file:///cache/photo.png", name: "photo.png", type: "image/png" }],
      text: "",
      refused: 2,
    });
  });

  it("refuses a file that was not resolved to a readable copy", () => {
    expect(sharedContent([file("photo.jpg", "image/jpeg", null)])).toEqual({
      files: [],
      text: "",
      refused: 1,
    });
  });

  it("offers in the share sheet only what a chat takes", () => {
    const { expo } = createRequire(import.meta.url)("../../../app.json") as {
      expo: { plugins: (string | [string, unknown])[] };
    };
    const plugin = expo.plugins.find(
      (entry) => Array.isArray(entry) && entry[0] === "expo-sharing",
    ) as
      | [string, { android: { enabled: boolean; singleShareMimeTypes: string[]; multipleShareMimeTypes: string[] } }]
      | undefined;
    const android = plugin![1].android;
    expect(android.enabled).toBe(true);
    for (const type of [
      ...android.singleShareMimeTypes,
      ...android.multipleShareMimeTypes,
    ]) {
      // A wildcard stands for the commonest type it covers.
      const example = type.replace(/^image\/\*$/, "image/jpeg").replace(/\/\*$/, "/plain");
      expect(canAttachSharedType(example), type).toBe(true);
    }
  });
});

describe("the name a shared file is kept under", () => {
  it("leaves a plain name alone", () => {
    expect(sharedFileName("IMG_2041.jpg", "image/jpeg")).toBe("IMG_2041.jpg");
    expect(sharedFileName("report-v2.final.pdf", "application/pdf")).toBe(
      "report-v2.final.pdf",
    );
  });

  it("cuts out what Android reads no type from", () => {
    expect(sharedFileName("Annual Report (1).pdf", "application/pdf")).toBe(
      "Annual_Report_1.pdf",
    );
    expect(sharedFileName("my photo é 100%.jpg", "image/jpeg")).toBe("my_photo_100.jpg");
    expect(sharedFileName("../files/secret.png", "image/png")).toBe("files_secret.png");
  });

  it("names a file in another script by its type", () => {
    expect(sharedFileName("报告.pdf", "application/pdf")).toBe("file.pdf");
    expect(sharedFileName("写真.JPG", "image/jpeg")).toBe("file.JPG");
  });

  it("adds the extension a name lacks", () => {
    expect(sharedFileName("35", "image/jpeg")).toBe("35.jpg");
    expect(sharedFileName("unknown", "text/markdown")).toBe("unknown.txt");
    expect(sharedFileName(null, "application/pdf")).toBe("file.pdf");
    expect(
      sharedFileName(
        "Quarterly review",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      ),
    ).toBe("Quarterly_review.pptx");
    expect(sharedFileName(".hidden", "image/png")).toBe("hidden.png");
  });
});

describe("the share link", () => {
  it("is recognised only as the share host", () => {
    expect(isSharePath("overtchat://expo-sharing")).toBe(true);
    expect(isSharePath("overtchat://expo-sharing/")).toBe(true);
    expect(isSharePath("overtchat://expo-sharing-extension")).toBe(false);
    expect(isSharePath("overtchat://login?code=abc")).toBe(false);
    expect(isSharePath("/chat")).toBe(false);
    expect(isSharePath(null)).toBe(false);
  });

  it("opens the chat when a share starts the app", () => {
    takeShareAnnouncement();
    expect(redirectSystemPath({ path: "overtchat://expo-sharing", initial: true })).toBe(
      "/chat",
    );
    expect(takeShareAnnouncement()).toBe(true);
  });

  it("leaves navigation to the app when a share arrives while it runs", () => {
    takeShareAnnouncement();
    expect(
      redirectSystemPath({ path: "overtchat://expo-sharing", initial: false }),
    ).toBeNull();
    expect(takeShareAnnouncement()).toBe(true);
  });

  it("passes every other link through unchanged", () => {
    takeShareAnnouncement();
    expect(
      redirectSystemPath({ path: "overtchat://login?code=abc", initial: false }),
    ).toBe("overtchat://login?code=abc");
    expect(takeShareAnnouncement()).toBe(false);
  });
});

describe("held shared content", () => {
  it("is handed to its chat once", () => {
    const content = { files: [], text: "hello", refused: 0 };
    holdSharedContent("chat-1", content);
    expect(heldSharedContent("chat-1")).toBe(content);
    expect(heldSharedContent("chat-2")).toBeUndefined();
    expect(releaseSharedContent("chat-1")).toBe(content);
    expect(releaseSharedContent("chat-1")).toBeUndefined();
  });
});
