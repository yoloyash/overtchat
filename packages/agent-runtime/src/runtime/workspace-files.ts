import {
  AGENT_WORKSPACE_CHANGES_MAX_FILES,
  AGENT_WORKSPACE_FILE_DIFF_MAX_BYTES,
  AGENT_WORKSPACE_IMAGE_MAX_BYTES,
  AGENT_WORKSPACE_IMAGE_MEDIA_TYPES,
  isAgentWorkspaceChanges,
  type AgentWorkspaceChanges,
  type AgentWorkspaceChangesCompare,
  type AgentWorkspaceDirectoryListing,
  type AgentWorkspaceFileDiff,
  type AgentWorkspaceFilePreview,
} from "@overtchat/agent-bridge";
import {
  executeOnHost,
  type HostTarget,
} from "@overtchat/agent-runtime/runtime/process";
import { AGENT_WORKSPACE_GIT_BASE } from "./git-base";

const INVALID_DIRECTORY_MESSAGE =
  "The remote machine returned an invalid workspace directory.";
const INVALID_FILE_MESSAGE =
  "The remote machine returned an invalid workspace file.";
const INVALID_DIFF_MESSAGE =
  "The remote machine returned an invalid workspace file diff.";
const INVALID_CHANGES_MESSAGE =
  "The remote machine returned an invalid list of workspace changes.";
// Base64 text of the largest image, plus the JSON around it.
const IMAGE_CAPTURE_BYTES =
  Math.ceil(AGENT_WORKSPACE_IMAGE_MAX_BYTES / 3) * 4 + 64 * 1024;

export const AGENT_WORKSPACE_FILES_SCRIPT = `
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const MAX_DIRECTORY_ENTRIES = 1000;
const MAX_PREVIEW_BYTES = 512 * 1024;
const MAX_IMAGE_BYTES = ${AGENT_WORKSPACE_IMAGE_MAX_BYTES};
const IMAGE_MEDIA_TYPES = ${JSON.stringify(AGENT_WORKSPACE_IMAGE_MEDIA_TYPES)};
const MAX_DIFF_BYTES = ${AGENT_WORKSPACE_FILE_DIFF_MAX_BYTES};
const MAX_GIT_OUTPUT_BYTES = 1024 * 1024;
const MAX_CHANGED_FILES = ${AGENT_WORKSPACE_CHANGES_MAX_FILES};
const MAX_CHANGE_LIST_BYTES = 8 * 1024 * 1024;
// Lines of a file Git does not track are counted by reading it.
const MAX_COUNTED_FILE_BYTES = 1024 * 1024;
const MAX_COUNTED_TOTAL_BYTES = 4 * 1024 * 1024;
const READ_FLAGS = process.platform === "win32"
  ? fs.constants.O_RDONLY
  : fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW;
// "list", "read", "diff" or "changes"; the last two may name a comparison,
// as in "diff:all".
const [action, compareArgument = "uncommitted"] = String(process.argv[1] || "").split(":");
const workspaceRoot = process.argv[2];
const requestedPath = process.argv[3] || ".";
// "images" for a read that may return an image; a renamed file's old path for a diff.
const option = process.argv[4] || "";

function fail(message) {
  throw new Error(message);
}

function inside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === "" || (!path.isAbsolute(relative) && !relative.startsWith(".." + path.sep) && relative !== "..");
}

function canonicalRoot() {
  const root = fs.realpathSync(workspaceRoot);
  if (!fs.statSync(root).isDirectory()) fail("Workspace root is not a directory.");
  return root;
}

function resolveTarget(root) {
  const lexical = path.isAbsolute(requestedPath)
    ? path.resolve(requestedPath)
    : path.resolve(root, requestedPath);
  if (!inside(root, lexical)) fail("Path is outside the workspace.");
  const resolved = fs.realpathSync(lexical);
  if (!inside(root, resolved)) fail("Path resolves outside the workspace.");
  return { lexical, resolved };
}

function relativePath(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative ? relative.split(path.sep).join("/") : ".";
}

function ignoredPaths(root, entries) {
  if (entries.length === 0) return new Set();
  const result = spawnSync("git", ["check-ignore", "-z", "--stdin"], {
    cwd: root,
    input: entries.map((entry) => entry.path).join("\\0") + "\\0",
    encoding: "utf8",
    maxBuffer: MAX_GIT_OUTPUT_BYTES,
  });
  if (result.error || (result.status !== 0 && result.status !== 1)) {
    return new Set();
  }
  return new Set(String(result.stdout || "").split("\\0").filter(Boolean));
}

function list(root, target) {
  if (!fs.statSync(target.resolved).isDirectory()) fail("Path is not a directory.");
  const names = fs.readdirSync(target.resolved).filter((name) => name !== ".git");
  const entries = [];
  for (const name of names) {
    const lexical = path.join(target.lexical, name);
    const relative = relativePath(root, lexical);
    try {
      const linkStat = fs.lstatSync(lexical);
      const symlink = linkStat.isSymbolicLink();
      if (!symlink) {
        entries.push({
          name,
          path: relative,
          kind: linkStat.isDirectory() ? "directory" : linkStat.isFile() ? "file" : "symlink",
          symlink: false,
        });
        continue;
      }
      const resolved = fs.realpathSync(lexical);
      if (!inside(root, resolved)) {
        entries.push({ name, path: relative, kind: "symlink", symlink: true });
        continue;
      }
      const stat = fs.statSync(resolved);
      entries.push({
        name,
        path: relative,
        kind: stat.isDirectory() ? "directory" : stat.isFile() ? "file" : "symlink",
        symlink: true,
      });
    } catch {
      entries.push({ name, path: relative, kind: "symlink", symlink: true });
    }
  }
  entries.sort((left, right) => {
    const leftDirectory = left.kind === "directory" ? 0 : 1;
    const rightDirectory = right.kind === "directory" ? 0 : 1;
    return leftDirectory - rightDirectory || left.name.localeCompare(right.name);
  });
  const visibleEntries = entries.slice(0, MAX_DIRECTORY_ENTRIES);
  const ignored = ignoredPaths(root, visibleEntries);
  return {
    path: relativePath(root, target.lexical),
    entries: visibleEntries.map((entry) =>
      ignored.has(entry.path) ? { ...entry, ignored: true } : entry
    ),
    truncated: entries.length > MAX_DIRECTORY_ENTRIES,
  };
}

function read(root, target) {
  let descriptor;
  try {
    descriptor = fs.openSync(target.resolved, READ_FLAGS);
    const before = fs.fstatSync(descriptor);
    if (!before.isFile()) fail("Path is not a regular file.");
    const extension = path.extname(target.lexical).slice(1).toLowerCase();
    const imageType =
      option === "images" &&
      Object.prototype.hasOwnProperty.call(IMAGE_MEDIA_TYPES, extension)
        ? IMAGE_MEDIA_TYPES[extension]
        : null;
    if (imageType && before.size > MAX_IMAGE_BYTES) {
      fail("Image is too large to preview (maximum 5 MB).");
    }
    if (!imageType && before.size > MAX_PREVIEW_BYTES) {
      fail("File is too large to preview (maximum 512 KB).");
    }
    const bytes = fs.readFileSync(descriptor);
    const after = fs.fstatSync(descriptor);
    if (
      bytes.length !== before.size ||
      after.size !== before.size ||
      after.mtimeMs !== before.mtimeMs
    ) {
      fail("File changed while it was being read.");
    }
    if (imageType) {
      return {
        kind: "image",
        encoding: "base64",
        mediaType: imageType,
        path: relativePath(root, target.lexical),
        content: bytes.toString("base64"),
        size: after.size,
        modifiedAt: after.mtimeMs,
      };
    }
    if (bytes.includes(0)) fail("Binary files cannot be previewed.");
    let content;
    try {
      content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      fail("File is not valid UTF-8 text.");
    }
    return {
      kind: "text",
      encoding: "utf-8",
      path: relativePath(root, target.lexical),
      content,
      size: after.size,
      modifiedAt: after.mtimeMs,
    };
  } finally {
    if (descriptor !== undefined) fs.closeSync(descriptor);
  }
}

function workspaceRelative(root, value) {
  const lexical = path.resolve(root, value);
  if (lexical === root || !inside(root, lexical)) fail("Path is outside the workspace.");
  return relativePath(root, lexical);
}

function git(args, cwd, maxBuffer = MAX_DIFF_BYTES) {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer,
    // Reading a diff must not take the index lock from the agent's own Git
    // commands, and a file name is never a pattern.
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_LITERAL_PATHSPECS: "1" },
    windowsHide: true,
  });
  if (result.error && result.error.code === "ENOENT") {
    fail("Git is not installed on the selected machine.");
  }
  return result;
}

function patchText(result, successStatuses) {
  const truncated = Boolean(result.error && result.error.code === "ENOBUFS");
  if (result.error && !truncated) fail(result.error.message);
  if (!truncated && !successStatuses.includes(result.status)) {
    fail(String(result.stderr || "").trim() || "Git exited with code " + String(result.status));
  }
  const output = String(result.stdout || "");
  if (!truncated) return { text: output, truncated };
  // A killed process can hand back slightly more than the limit.
  const text = Buffer.from(output, "utf8").subarray(0, MAX_DIFF_BYTES).toString("utf8");
  return { text: text.slice(0, text.lastIndexOf("\\n") + 1), truncated };
}

${AGENT_WORKSPACE_GIT_BASE}

// What a comparison runs between. "revisions" are the arguments git diff
// takes: one compares the working tree against it, two compare commits. It is
// null before the first commit, when only untracked files can be listed.
async function comparison(root, compare) {
  if (!["all", "uncommitted", "committed"].includes(compare)) {
    fail("Unknown comparison.");
  }
  const head = git(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], root);
  if (head.status !== 0 && /not a git repository/i.test(String(head.stderr || ""))) {
    fail("This workspace is not a Git repository.");
  }
  const hasHead = head.status === 0;
  const resolved = hasHead
    ? await resolveComparisonBase((args) => {
        const result = git(args, root);
        return result.status === 0 ? String(result.stdout || "").trim() : null;
      })
    : null;
  const base = resolved ? { ref: resolved.ref, name: resolved.name } : null;
  if (compare === "uncommitted") {
    return { base, available: true, hasHead, worktree: true, revisions: hasHead ? ["HEAD"] : null };
  }
  if (!resolved) return { base, available: false, hasHead, worktree: false, revisions: null };
  return compare === "committed"
    ? { base, available: true, hasHead, worktree: false, revisions: [resolved.mergeBase, "HEAD"] }
    : { base, available: true, hasHead, worktree: true, revisions: [resolved.mergeBase] };
}

// One file's changes under a comparison, as git diff reports them. A file Git
// does not track yet is all additions.
async function diff(root, compare) {
  const filePath = workspaceRelative(root, requestedPath);
  const originalPath = option ? workspaceRelative(root, option) : null;
  const range = await comparison(root, compare);
  if (!range.available) fail("This workspace has no base branch to compare against.");
  const display = ["--no-color", "--no-ext-diff", "--no-textconv"];
  let patch = { text: "", truncated: false };
  if (range.revisions) {
    patch = patchText(
      git(
        ["diff", ...display, "--relative", "-M", ...range.revisions, "--"]
          .concat(originalPath ? [originalPath] : [], [filePath]),
        root,
      ),
      [0],
    );
  }
  if (range.worktree && !patch.text && !patch.truncated) {
    const tracked =
      range.hasHead &&
      git(["ls-files", "--error-unmatch", "--", filePath], root).status === 0;
    let stat = null;
    try {
      stat = fs.lstatSync(path.resolve(root, filePath));
    } catch {}
    // Only a regular file inside the workspace is read from disk.
    if (!tracked && stat && stat.isFile()) {
      resolveTarget(root);
      patch = patchText(
        git(["diff", ...display, "--no-index", "--", "/dev/null", filePath], root),
        [0, 1],
      );
    }
  }
  const binary = /^Binary files .* differ$/m.test(patch.text);
  return {
    path: filePath,
    patch: binary ? "" : patch.text,
    truncated: patch.truncated,
    binary,
  };
}

function listOutput(args, root) {
  const result = git(args, root, MAX_CHANGE_LIST_BYTES);
  if (result.error) {
    fail(
      result.error.code === "ENOBUFS"
        ? "This comparison changes more files than can be listed."
        : result.error.message,
    );
  }
  if (result.status !== 0) {
    fail(String(result.stderr || "").trim() || "Git exited with code " + String(result.status));
  }
  return String(result.stdout || "").split("\\0");
}

// Lines of files Git does not track, within a budget of bytes read.
function untrackedFiles(root, paths) {
  let bytesRead = 0;
  return paths.map((filePath) => {
    const file = {
      path: filePath, originalPath: null, change: "added",
      additions: 0, deletions: 0, binary: false,
    };
    try {
      const absolute = path.resolve(root, filePath);
      const stat = fs.lstatSync(absolute);
      if (
        !stat.isFile() ||
        stat.size > MAX_COUNTED_FILE_BYTES ||
        bytesRead + stat.size > MAX_COUNTED_TOTAL_BYTES
      ) {
        return file;
      }
      const content = fs.readFileSync(absolute);
      bytesRead += content.length;
      if (content.includes(0)) return { ...file, binary: true };
      let lines = 0;
      for (const byte of content) if (byte === 10) lines += 1;
      if (content.length > 0 && content[content.length - 1] !== 10) lines += 1;
      return { ...file, additions: lines };
    } catch {
      return file;
    }
  });
}

// The files a comparison changed inside the workspace, with each one's lines.
async function changes(root, compare) {
  const range = await comparison(root, compare);
  const files = new Map();
  if (range.revisions) {
    const shared = ["-z", "-M", "--relative", "--no-ext-diff", "--no-textconv", ...range.revisions, "--"];
    const names = listOutput(["diff", "--name-status", ...shared], root);
    for (let index = 0; index < names.length; index += 1) {
      const status = names[index];
      if (!status) continue;
      const renamed = status[0] === "R" || status[0] === "C";
      const originalPath = renamed ? names[index + 1] : null;
      const filePath = names[index + (renamed ? 2 : 1)];
      index += renamed ? 2 : 1;
      if (!filePath) continue;
      files.set(filePath, {
        path: filePath,
        originalPath: status[0] === "R" ? originalPath || null : null,
        change:
          status[0] === "A" || status[0] === "C" ? "added"
          : status[0] === "D" ? "deleted"
          : status[0] === "R" ? "renamed"
          : "modified",
        additions: 0,
        deletions: 0,
        binary: false,
      });
    }
    const counts = listOutput(["diff", "--numstat", ...shared], root);
    for (let index = 0; index < counts.length; index += 1) {
      const fields = counts[index].split("\\t");
      if (fields.length < 3) continue;
      let filePath = fields.slice(2).join("\\t");
      if (filePath === "") {
        // A rename lists its old and new paths as the next two records.
        filePath = counts[index + 2] || "";
        index += 2;
      }
      const file = files.get(filePath);
      if (!file) continue;
      if (fields[0] === "-" || fields[1] === "-") file.binary = true;
      else {
        file.additions = Number.parseInt(fields[0], 10) || 0;
        file.deletions = Number.parseInt(fields[1], 10) || 0;
      }
    }
  }
  if (range.worktree) {
    const untracked = listOutput(
      // Before the first commit nothing is tracked by a commit, so staged
      // files are new as well.
      ["ls-files", "--others", "--exclude-standard", "-z"].concat(range.hasHead ? [] : ["--cached"]),
      root,
    ).filter(Boolean);
    for (const file of untrackedFiles(root, untracked)) {
      if (!files.has(file.path)) files.set(file.path, file);
    }
  }
  const sorted = [...files.values()].sort((left, right) =>
    left.path < right.path ? -1 : left.path > right.path ? 1 : 0,
  );
  return {
    compare,
    base: range.base,
    files: sorted.slice(0, MAX_CHANGED_FILES),
    total: sorted.reduce(
      (total, file) => ({
        files: total.files + 1,
        additions: total.additions + file.additions,
        deletions: total.deletions + file.deletions,
      }),
      { files: 0, additions: 0, deletions: 0 },
    ),
    truncated: sorted.length > MAX_CHANGED_FILES,
  };
}

(async () => {
  const root = canonicalRoot();
  const result = action === "list"
    ? list(root, resolveTarget(root))
    : action === "read"
      ? read(root, resolveTarget(root))
      : action === "diff"
        ? await diff(root, compareArgument)
        : action === "changes"
          ? await changes(root, compareArgument)
          : fail("Unknown workspace file operation.");
  process.stdout.write(JSON.stringify(result));
})().catch((error) => {
  process.stderr.write(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
`.trim();

function isWorkspaceDirectoryListing(
  value: unknown,
): value is AgentWorkspaceDirectoryListing {
  if (!value || typeof value !== "object") return false;
  const entries = Reflect.get(value, "entries");
  return (
    typeof Reflect.get(value, "path") === "string" &&
    typeof Reflect.get(value, "truncated") === "boolean" &&
    Array.isArray(entries) &&
    entries.every(
      (entry) =>
        entry &&
        typeof entry === "object" &&
        typeof Reflect.get(entry, "name") === "string" &&
        typeof Reflect.get(entry, "path") === "string" &&
        ["file", "directory", "symlink"].includes(
          String(Reflect.get(entry, "kind")),
        ) &&
        typeof Reflect.get(entry, "symlink") === "boolean" &&
        (Reflect.get(entry, "ignored") === undefined ||
          typeof Reflect.get(entry, "ignored") === "boolean"),
    )
  );
}

function isWorkspaceFilePreview(
  value: unknown,
  images: boolean,
): value is AgentWorkspaceFilePreview {
  if (!value || typeof value !== "object") return false;
  const kind = Reflect.get(value, "kind");
  const text = kind === "text" && Reflect.get(value, "encoding") === "utf-8";
  const image =
    images &&
    kind === "image" &&
    Reflect.get(value, "encoding") === "base64" &&
    Object.values<unknown>(AGENT_WORKSPACE_IMAGE_MEDIA_TYPES).includes(
      Reflect.get(value, "mediaType"),
    );
  return Boolean(
    (text || image) &&
      typeof Reflect.get(value, "path") === "string" &&
      typeof Reflect.get(value, "content") === "string" &&
      typeof Reflect.get(value, "size") === "number" &&
      typeof Reflect.get(value, "modifiedAt") === "number",
  );
}

function isWorkspaceFileDiff(value: unknown): value is AgentWorkspaceFileDiff {
  return Boolean(
    value &&
      typeof value === "object" &&
      typeof Reflect.get(value, "path") === "string" &&
      typeof Reflect.get(value, "patch") === "string" &&
      typeof Reflect.get(value, "truncated") === "boolean" &&
      typeof Reflect.get(value, "binary") === "boolean",
  );
}

async function executeWorkspaceFilesRequest(
  target: HostTarget,
  action: "list" | "read" | "diff" | `${"diff" | "changes"}:${AgentWorkspaceChangesCompare}`,
  workspaceRoot: string,
  requestedPath: string,
  option?: string,
): Promise<unknown> {
  const launch = {
    command: "node",
    args: [
      "-e",
      AGENT_WORKSPACE_FILES_SCRIPT,
      action,
      workspaceRoot,
      requestedPath,
      ...(option ? [option] : []),
    ],
  };
  const result =
    option === "images"
      ? await executeOnHost(target, launch, {
          maxCaptureBytes: IMAGE_CAPTURE_BYTES,
        })
      : await executeOnHost(target, launch);
  return JSON.parse(result.stdout) as unknown;
}

export interface WorkspaceFilesService {
  listDirectory(
    target: HostTarget,
    workspaceRoot: string,
    directoryPath: string,
  ): Promise<AgentWorkspaceDirectoryListing>;
  readFile(
    target: HostTarget,
    workspaceRoot: string,
    filePath: string,
    /** `images` also reads image files; without it they fail as binary. */
    options?: { images?: boolean },
  ): Promise<AgentWorkspaceFilePreview>;
  readFileDiff(
    target: HostTarget,
    workspaceRoot: string,
    filePath: string,
    originalPath?: string,
    /** Defaults to the file's uncommitted changes. */
    compare?: AgentWorkspaceChangesCompare,
  ): Promise<AgentWorkspaceFileDiff>;
  /** The files the workspace changed under one comparison. */
  listChanges(
    target: HostTarget,
    workspaceRoot: string,
    compare: AgentWorkspaceChangesCompare,
  ): Promise<AgentWorkspaceChanges>;
}

class HostWorkspaceFilesService implements WorkspaceFilesService {
  async listDirectory(
    target: HostTarget,
    workspaceRoot: string,
    directoryPath: string,
  ): Promise<AgentWorkspaceDirectoryListing> {
    const parsed = await executeWorkspaceFilesRequest(
      target,
      "list",
      workspaceRoot,
      directoryPath,
    );
    if (!isWorkspaceDirectoryListing(parsed)) {
      throw new Error(INVALID_DIRECTORY_MESSAGE);
    }
    return parsed;
  }

  async readFile(
    target: HostTarget,
    workspaceRoot: string,
    filePath: string,
    options: { images?: boolean } = {},
  ): Promise<AgentWorkspaceFilePreview> {
    const images = options.images === true;
    const parsed = await executeWorkspaceFilesRequest(
      target,
      "read",
      workspaceRoot,
      filePath,
      images ? "images" : undefined,
    );
    if (!isWorkspaceFilePreview(parsed, images)) {
      throw new Error(INVALID_FILE_MESSAGE);
    }
    return parsed;
  }

  async readFileDiff(
    target: HostTarget,
    workspaceRoot: string,
    filePath: string,
    originalPath?: string,
    compare: AgentWorkspaceChangesCompare = "uncommitted",
  ): Promise<AgentWorkspaceFileDiff> {
    const parsed = await executeWorkspaceFilesRequest(
      target,
      // The plain action keeps older host scripts' argument order.
      compare === "uncommitted" ? "diff" : `diff:${compare}`,
      workspaceRoot,
      filePath,
      originalPath,
    );
    if (!isWorkspaceFileDiff(parsed)) {
      throw new Error(INVALID_DIFF_MESSAGE);
    }
    return parsed;
  }

  async listChanges(
    target: HostTarget,
    workspaceRoot: string,
    compare: AgentWorkspaceChangesCompare,
  ): Promise<AgentWorkspaceChanges> {
    const parsed = await executeWorkspaceFilesRequest(
      target,
      `changes:${compare}`,
      workspaceRoot,
      ".",
    );
    if (!isAgentWorkspaceChanges(parsed) || parsed.compare !== compare) {
      throw new Error(INVALID_CHANGES_MESSAGE);
    }
    return parsed;
  }
}

export const workspaceFilesService: WorkspaceFilesService =
  new HostWorkspaceFilesService();
