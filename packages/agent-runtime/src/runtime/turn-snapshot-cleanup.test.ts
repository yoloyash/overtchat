import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ executeOnHost: vi.fn() }));

vi.mock("@overtchat/agent-runtime/runtime/process", () => ({
  executeOnHost: mocks.executeOnHost,
}));

import {
  AGENT_TURN_SNAPSHOT_CLEANUP_SCRIPT,
  agentTurnSnapshotKey,
  deleteAgentTurnSnapshots,
} from "./turn-snapshot-cleanup";

const KEY = agentTurnSnapshotKey("session-one");
const OTHER_KEY = agentTurnSnapshotKey("session-two");
const LOCAL = { transport: "local" } as const;

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

/** A repository holding the snapshots an earlier connector left for two sessions. */
function createRepository(): string {
  // Resolve symlinked temporary roots (macOS /var) to what Git reports.
  const directory = realpathSync(mkdtempSync(path.join(tmpdir(), "overtchat-turn-")));
  git(directory, "init", "--quiet", "--initial-branch=main");
  git(directory, "config", "user.email", "test@overtchat.local");
  git(directory, "config", "user.name", "OvertChat Test");
  writeFileSync(path.join(directory, "tracked.txt"), "one\ntwo\n");
  git(directory, "add", ".");
  git(directory, "commit", "--quiet", "-m", "initial");
  for (const ref of [`${KEY}/0`, `${KEY}/1`, `${OTHER_KEY}/0`]) {
    git(directory, "update-ref", `refs/overtchat/turns/${ref}`, "HEAD");
  }
  return directory;
}

function run(cwd: string, keys: string): { status: string; deleted?: number } {
  return JSON.parse(
    execFileSync(
      process.execPath,
      ["-e", AGENT_TURN_SNAPSHOT_CLEANUP_SCRIPT, keys, "5000"],
      { cwd, encoding: "utf8" },
    ),
  ) as { status: string; deleted?: number };
}

function snapshots(cwd: string): string[] {
  return git(cwd, "for-each-ref", "--format=%(refname)", "refs/overtchat/")
    .split("\n")
    .filter(Boolean);
}

describe("agent turn snapshot cleanup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.executeOnHost.mockImplementation(
      (
        _target: unknown,
        launch: { command: string; args: string[]; cwd: string },
      ) =>
        new Promise((resolve, reject) => {
          execFile(
            process.execPath,
            launch.args,
            { cwd: launch.cwd, encoding: "utf8" },
            (error, stdout, stderr) => {
              if (error) reject(error);
              else resolve({ stdout, stderr });
            },
          );
        }),
    );
  });

  it("deletes only the named sessions' snapshots and leaves the branch alone", () => {
    const directory = createRepository();
    const head = git(directory, "rev-parse", "HEAD");

    expect(run(directory, KEY)).toEqual({ status: "ready", deleted: 2 });
    expect(snapshots(directory)).toEqual([`refs/overtchat/turns/${OTHER_KEY}/0`]);
    expect(run(directory, `${KEY},${OTHER_KEY}`)).toEqual({
      status: "ready",
      deleted: 1,
    });
    expect(snapshots(directory)).toEqual([]);
    expect(git(directory, "rev-parse", "HEAD")).toBe(head);
    expect(git(directory, "status", "--porcelain")).toBe("");
  });

  it("ignores a key that is not a snapshot digest", () => {
    const directory = createRepository();
    expect(run(directory, "../heads/main,not-a-key")).toEqual({
      status: "ready",
      deleted: 0,
    });
    expect(snapshots(directory)).toHaveLength(3);
    expect(git(directory, "rev-parse", "--verify", "main")).not.toBe("");
  });

  it("reports an error in a folder that is not a repository", () => {
    const directory = realpathSync(mkdtempSync(path.join(tmpdir(), "overtchat-turn-")));
    expect(run(directory, KEY).status).toBe("error");
  });

  it("deletes the snapshots of several sessions in one run", async () => {
    const directory = createRepository();

    await deleteAgentTurnSnapshots(LOCAL, directory, ["session-one", "session-two"]);
    expect(mocks.executeOnHost).toHaveBeenCalledTimes(1);
    expect(mocks.executeOnHost.mock.calls[0]?.[2]).toEqual({ timeoutMs: 7000 });
    expect(snapshots(directory)).toEqual([]);
  });

  it("does not reject when the machine cannot be reached", async () => {
    mocks.executeOnHost.mockRejectedValue(new Error("unreachable"));
    await expect(
      deleteAgentTurnSnapshots(LOCAL, "/nowhere", ["session-one"]),
    ).resolves.toBeUndefined();
  });
});
