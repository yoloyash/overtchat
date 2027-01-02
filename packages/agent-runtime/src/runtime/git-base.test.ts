import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("@overtchat/agent-runtime/runtime/process", () => ({
  executeOnHost: vi.fn(),
  spawnOnHost: vi.fn(),
}));

import { AGENT_WORKSPACE_GIT_PROBE_SCRIPT } from "./git";
import { AGENT_WORKSPACE_BASE_FILE } from "./git-base";
import { AGENT_WORKSPACE_FILES_SCRIPT } from "./workspace-files";

type Changes = {
  compare: string;
  base: { ref: string; name: string } | null;
  files: {
    path: string; originalPath: string | null; change: string;
    additions: number; deletions: number; binary: boolean;
  }[];
  total: { files: number; additions: number; deletions: number };
  truncated: boolean;
};

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

function temporary(name: string): string {
  // Resolve symlinked temporary roots (macOS /var) to what Git reports.
  return realpathSync(mkdtempSync(path.join(tmpdir(), `overtchat-${name}-`)));
}

function configure(directory: string) {
  git(directory, "config", "user.email", "test@overtchat.local");
  git(directory, "config", "user.name", "OvertChat Test");
}

function write(directory: string, file: string, content: string) {
  mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
  writeFileSync(path.join(directory, file), content);
}

function commit(directory: string, message: string) {
  git(directory, "add", "-A");
  git(directory, "commit", "--quiet", "-m", message);
}

/** A repository with one commit on main and no remote. */
function createRepository(): string {
  const directory = temporary("base");
  git(directory, "init", "--quiet", "--initial-branch=main");
  configure(directory);
  write(directory, "tracked.txt", "one\ntwo\n");
  write(directory, "old.txt", "kept\n");
  commit(directory, "initial");
  return directory;
}

/** A clone whose origin has main as its default branch. */
function createClone(): { origin: string; clone: string } {
  const origin = createRepository();
  const clone = temporary("clone");
  git(clone, "clone", "--quiet", origin, ".");
  configure(clone);
  return { origin, clone };
}

function status(cwd: string): Record<string, unknown> {
  return JSON.parse(
    execFileSync(process.execPath, ["-e", AGENT_WORKSPACE_GIT_PROBE_SCRIPT], {
      cwd, encoding: "utf8",
    }),
  ) as Record<string, unknown>;
}

function files(action: string, root: string, file = ".", option?: string): unknown {
  return JSON.parse(
    execFileSync(
      process.execPath,
      ["-e", AGENT_WORKSPACE_FILES_SCRIPT, action, root, file, ...(option ? [option] : [])],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    ),
  );
}

const changes = (root: string, compare: string) => files(`changes:${compare}`, root) as Changes;
const patch = (root: string, file: string, compare?: string, original?: string) =>
  (files(compare ? `diff:${compare}` : "diff", root, file, original) as { patch: string }).patch;
const summary = (result: Changes) =>
  result.files.map((file) => `${file.change} ${file.path} +${file.additions} -${file.deletions}`);

/** A feature branch with three commits, uncommitted work, and a base that moved on. */
function createFeatureBranch() {
  const { origin, clone } = createClone();
  git(clone, "checkout", "--quiet", "-b", "feature/work");
  write(clone, "tracked.txt", "one\ntwo\nthree\nfour\n");
  commit(clone, "extend tracked");
  write(clone, "added.txt", "a\nb\nc\n");
  commit(clone, "add a file");
  renameSync(path.join(clone, "old.txt"), path.join(clone, "renamed.txt"));
  commit(clone, "rename a file");
  // Work the branch has not committed.
  write(clone, "tracked.txt", "one\ntwo\nthree\nfour\nfive\n");
  write(clone, "notes.txt", "draft\nnotes\n");
  // The base gains a commit the branch never saw.
  write(origin, "upstream.txt", "theirs\n");
  commit(origin, "upstream work");
  git(clone, "fetch", "--quiet");
  return clone;
}

describe("workspace comparison base", () => {
  it("counts a branch's commits and uncommitted work against where it left its base", () => {
    const clone = createFeatureBranch();

    expect(status(clone)).toMatchObject({
      branch: "feature/work",
      // Uncommitted work only, as before.
      changedFiles: 2,
      additions: 3,
      deletions: 0,
      base: {
        ref: "refs/remotes/origin/main",
        name: "main",
        changedFiles: 4,
        additions: 8,
        deletions: 0,
        lineStatsComplete: true,
      },
    });

    const all = changes(clone, "all");
    expect(all.base).toEqual({ ref: "refs/remotes/origin/main", name: "main" });
    expect(summary(all)).toEqual([
      "added added.txt +3 -0",
      "added notes.txt +2 -0",
      "renamed renamed.txt +0 -0",
      "modified tracked.txt +3 -0",
    ]);
    expect(all.files.find((file) => file.path === "renamed.txt")?.originalPath).toBe("old.txt");
    expect(all.total).toEqual({ files: 4, additions: 8, deletions: 0 });
    expect(all.truncated).toBe(false);

    expect(summary(changes(clone, "uncommitted"))).toEqual([
      "added notes.txt +2 -0",
      "modified tracked.txt +1 -0",
    ]);
    expect(summary(changes(clone, "committed"))).toEqual([
      "added added.txt +3 -0",
      "renamed renamed.txt +0 -0",
      "modified tracked.txt +2 -0",
    ]);
  });

  it("diffs one file under each comparison", () => {
    const clone = createFeatureBranch();
    const added = (text: string) =>
      text.split("\n").filter((line) => /^\+[^+]/.test(line)).map((line) => line.slice(1));

    expect(added(patch(clone, "tracked.txt"))).toEqual(["five"]);
    expect(added(patch(clone, "tracked.txt", "all"))).toEqual(["three", "four", "five"]);
    expect(added(patch(clone, "tracked.txt", "committed"))).toEqual(["three", "four"]);
    // A file Git does not track is all additions, and no commit holds it.
    expect(added(patch(clone, "notes.txt", "all"))).toEqual(["draft", "notes"]);
    expect(patch(clone, "notes.txt", "committed")).toBe("");
    expect(patch(clone, "renamed.txt", "all", "old.txt")).toContain("rename from old.txt");
    // The base's own new commit is never part of the branch's work.
    expect(summary(changes(clone, "all")).join()).not.toContain("upstream.txt");
  });

  it("lists only the workspace when it is a folder inside its repository", () => {
    const { clone } = createClone();
    git(clone, "checkout", "--quiet", "-b", "feature/nested");
    write(clone, "app/src/index.ts", "export {};\n");
    write(clone, "docs/readme.md", "outside\n");
    commit(clone, "two folders");
    write(clone, "app/new.ts", "fresh\n");
    const workspace = path.join(clone, "app");

    expect(summary(changes(workspace, "all"))).toEqual([
      "added new.ts +1 -0",
      "added src/index.ts +1 -0",
    ]);
    expect(status(workspace)).toMatchObject({
      base: { name: "main", changedFiles: 2, additions: 2, deletions: 0 },
    });
  });

  it("compares a branch with no remote against the local base, and the base branch against itself", () => {
    const directory = createRepository();
    write(directory, "tracked.txt", "one\ntwo\nlocal\n");

    // On the base itself only uncommitted work differs.
    expect(status(directory)).toMatchObject({
      base: { ref: "refs/heads/main", name: "main", changedFiles: 1, additions: 1, deletions: 0 },
    });
    expect(summary(changes(directory, "all"))).toEqual(["modified tracked.txt +1 -0"]);
    expect(changes(directory, "committed").files).toEqual([]);

    git(directory, "checkout", "--quiet", "-b", "feature/local");
    commit(directory, "local work");
    expect(status(directory)).toMatchObject({
      changedFiles: 0,
      base: { ref: "refs/heads/main", name: "main", changedFiles: 1, additions: 1 },
    });
    expect(summary(changes(directory, "committed"))).toEqual(["modified tracked.txt +1 -0"]);
  });

  it("has no base before the first commit, and still lists what is uncommitted", () => {
    const directory = temporary("unborn");
    git(directory, "init", "--quiet", "--initial-branch=main");
    configure(directory);
    write(directory, "staged.txt", "one\n");
    git(directory, "add", "staged.txt");
    write(directory, "loose.txt", "two\nthree\n");

    expect(status(directory)).toMatchObject({ isGit: true, base: null });
    expect(changes(directory, "all")).toMatchObject({ base: null, files: [] });
    expect(summary(changes(directory, "uncommitted"))).toEqual([
      "added loose.txt +2 -0",
      "added staged.txt +1 -0",
    ]);
    expect(() => patch(directory, "loose.txt", "all")).toThrow(/no base branch/);
    expect(patch(directory, "loose.txt")).toContain("+two");
  });

  it("prefers the ref a worktree was started from, then the remote's default branch", () => {
    const { clone } = createClone();
    git(clone, "branch", "release", "HEAD");
    git(clone, "checkout", "--quiet", "-b", "feature/stacked");
    write(clone, "added.txt", "a\n");
    commit(clone, "stacked work");
    expect(changes(clone, "all").base?.ref).toBe("refs/remotes/origin/main");

    writeFileSync(
      path.join(git(clone, "rev-parse", "--absolute-git-dir"), AGENT_WORKSPACE_BASE_FILE),
      JSON.stringify({ baseRef: "refs/heads/release" }),
    );
    expect(changes(clone, "all").base).toEqual({ ref: "refs/heads/release", name: "release" });

    // A stored ref that is gone falls back to the default.
    git(clone, "branch", "-D", "release");
    expect(changes(clone, "all").base?.ref).toBe("refs/remotes/origin/main");
  });

  it("follows the remote's default branch whatever it is called", () => {
    const origin = temporary("stable");
    git(origin, "init", "--quiet", "--initial-branch=stable");
    configure(origin);
    write(origin, "a.txt", "a\n");
    commit(origin, "initial");
    const clone = temporary("clone");
    git(clone, "clone", "--quiet", origin, ".");
    configure(clone);
    git(clone, "checkout", "--quiet", "-b", "main");
    write(clone, "b.txt", "b\n");
    commit(clone, "work on a branch that happens to be called main");

    expect(changes(clone, "all")).toMatchObject({
      base: { ref: "refs/remotes/origin/stable", name: "stable" },
      total: { files: 1, additions: 1, deletions: 0 },
    });
  });

  it("finds a base without a remote default branch", () => {
    const { clone } = createClone();
    git(clone, "remote", "set-head", "origin", "--delete");
    expect(changes(clone, "all").base?.ref).toBe("refs/remotes/origin/main");

    // A local base that tracks another remote follows that remote.
    git(clone, "remote", "add", "upstream", git(clone, "remote", "get-url", "origin"));
    git(clone, "fetch", "--quiet", "upstream");
    git(clone, "branch", "--quiet", "--set-upstream-to=upstream/main", "main");
    expect(changes(clone, "all").base).toEqual({
      ref: "refs/remotes/upstream/main",
      name: "upstream/main",
    });

    // With no conventional name, a repository's only branch is its base.
    const lone = temporary("lone");
    git(lone, "init", "--quiet", "--initial-branch=work");
    configure(lone);
    write(lone, "a.txt", "a\n");
    commit(lone, "initial");
    expect(changes(lone, "all").base).toEqual({ ref: "refs/heads/work", name: "work" });
    git(lone, "branch", "other");
    expect(changes(lone, "all").base).toBeNull();
  });

  it("marks binary files, which count no lines", () => {
    const { clone } = createClone();
    git(clone, "checkout", "--quiet", "-b", "feature/binary");
    writeFileSync(path.join(clone, "image.bin"), Buffer.from([0, 1, 2, 3]));
    commit(clone, "binary");
    writeFileSync(path.join(clone, "loose.bin"), Buffer.from([0, 9]));

    const all = changes(clone, "all");
    expect(all.files.map((file) => [file.path, file.binary, file.additions])).toEqual([
      ["image.bin", true, 0],
      ["loose.bin", true, 0],
    ]);
    expect(status(clone)).toMatchObject({ base: { changedFiles: 2, lineStatsComplete: false } });
  });
});
