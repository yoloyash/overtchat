import * as v1 from "@overtchat/agent-runtime/opencode/client";
import { openCodeSessionMetadata as v1Metadata } from "@overtchat/agent-runtime/opencode/protocol";
import {
  openCodeServerPool,
  type OpenCodeServerLease,
} from "@overtchat/agent-runtime/opencode/server";
import * as v2 from "@overtchat/agent-runtime/opencode/v2/client";
import { openCodeSessionMetadata as v2Metadata } from "@overtchat/agent-runtime/opencode/v2/protocol";
import type { HostTarget } from "@overtchat/agent-runtime/runtime/process";

// OpenCode 1 and 2 share the command but not the server API. The pooled
// server reports which one the host runs, and each call takes that lease.

export async function startOpenCodeRuntime(target: HostTarget, launch: v1.OpenCodeLaunch) {
  const lease = await openCodeServerPool.acquire(target, launch.executable);
  const { OpenCodeRuntimeClient } = lease.api === 2 ? v2 : v1;
  return new OpenCodeRuntimeClient(target, launch, lease);
}

export async function fetchOpenCodeCatalog(
  target: HostTarget,
  executable: string,
  cwd?: string,
  lease?: OpenCodeServerLease,
) {
  lease ??= await openCodeServerPool.acquire(target, executable);
  const backend = lease.api === 2 ? v2 : v1;
  return backend.fetchOpenCodeCatalog(target, executable, cwd, lease);
}

export async function listOpenCodeSessions(target: HostTarget, executable: string, cwd: string) {
  const lease = await openCodeServerPool.acquire(target, executable);
  return lease.api === 2
    ? (await v2.listOpenCodeSessions(target, executable, cwd, lease)).map(v2Metadata)
    : (await v1.listOpenCodeSessions(target, executable, cwd, lease)).map(v1Metadata);
}

export async function deleteOpenCodeSession(
  target: HostTarget,
  executable: string,
  cwd: string,
  sessionId: string,
): Promise<void> {
  const lease = await openCodeServerPool.acquire(target, executable);
  const backend = lease.api === 2 ? v2 : v1;
  await backend.deleteOpenCodeSession(target, executable, cwd, sessionId, lease);
}
