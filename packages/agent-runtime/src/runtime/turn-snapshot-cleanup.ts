import { createHash } from "node:crypto";
import {
  executeOnHost,
  type HostTarget,
} from "@overtchat/agent-runtime/runtime/process";

// Earlier connectors recorded what each turn changed as snapshot commits under
// refs/overtchat/turns/<session>/<n> in the workspace's repository. Nothing
// writes them any more; this removes the ones a deleted session left behind.
//
// Runs under the host's own Node so local, SSH, and Windows targets execute
// identical code. Arguments: comma-separated session keys, budget in
// milliseconds. Prints one JSON result.
export const AGENT_TURN_SNAPSHOT_CLEANUP_SCRIPT = `
const { spawn } = require("node:child_process");

const sessionKeys = (process.argv[1] || "")
  .split(",")
  .filter((key) => /^[0-9a-f]{32}$/.test(key));
const budgetMs = Number(process.argv[2]) || 5000;

const children = new Set();
let expired = false;
const deadline = setTimeout(() => {
  expired = true;
  for (const child of children) child.kill("SIGKILL");
}, budgetMs);

function runGit(args, stdin) {
  return new Promise((resolve, reject) => {
    if (expired) {
      reject(new Error("timeout"));
      return;
    }
    let child;
    try {
      child = spawn("git", args, {
        stdio: [stdin === undefined ? "ignore" : "pipe", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (error) {
      reject(error);
      return;
    }
    children.add(child);
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += String(chunk); });
    child.stderr.on("data", (chunk) => {
      if (stderr.length < 65536) stderr += String(chunk);
    });
    child.on("error", (error) => {
      children.delete(child);
      reject(error);
    });
    child.on("close", (code) => {
      children.delete(child);
      if (expired) reject(new Error("timeout"));
      else if (code !== 0) {
        reject(new Error(stderr.trim() || "Git exited with code " + String(code)));
      } else resolve(stdout);
    });
    if (stdin !== undefined) {
      child.stdin.on("error", () => {});
      child.stdin.end(stdin);
    }
  });
}

async function main() {
  const refs = [];
  for (const key of sessionKeys) {
    const output = await runGit([
      "for-each-ref",
      "--format=%(refname)",
      "refs/overtchat/turns/" + key + "/",
    ]);
    for (const ref of output.split("\\n")) {
      if (ref.trim()) refs.push(ref.trim());
    }
  }
  if (refs.length > 0) {
    await runGit(
      ["update-ref", "--stdin"],
      refs.map((ref) => "delete " + ref + "\\n").join(""),
    );
  }
  return { status: "ready", deleted: refs.length };
}

main()
  .catch((error) => ({
    status: "error",
    reason: expired ? "timeout" : String((error && error.message) || error),
  }))
  .then((result) => {
    clearTimeout(deadline);
    process.stdout.write(JSON.stringify(result), () => process.exit(0));
  });
`.trim();

const DELETE_BUDGET_MS = 5_000;
const DELETE_TIMEOUT_MS = 7_000;
const DELETE_BATCH = 200;

/** Snapshot refs are keyed by a digest, so a session ID never shapes a ref name. */
export function agentTurnSnapshotKey(sessionId: string): string {
  return createHash("sha256").update(sessionId).digest("hex").slice(0, 32);
}

/**
 * Removes the snapshots of deleted sessions from a workspace's repository.
 * Never rejects: the machine or the folder may already be gone.
 */
export async function deleteAgentTurnSnapshots(
  target: HostTarget,
  cwd: string,
  sessionIds: readonly string[],
): Promise<void> {
  const keys = sessionIds.map(agentTurnSnapshotKey);
  for (let start = 0; start < keys.length; start += DELETE_BATCH) {
    try {
      await executeOnHost(
        target,
        {
          command: "node",
          args: [
            "-e",
            AGENT_TURN_SNAPSHOT_CLEANUP_SCRIPT,
            keys.slice(start, start + DELETE_BATCH).join(","),
            String(DELETE_BUDGET_MS),
          ],
          cwd,
        },
        { timeoutMs: DELETE_TIMEOUT_MS },
      );
    } catch {
      // Best effort.
    }
  }
}
