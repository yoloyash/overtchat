import { z } from "zod";
import {
  agentSessionLaunchConfigSchema,
  type AgentProviderSessionMetadata,
} from "@overtchat/agent-bridge";
import {
  executeOnHost,
  type HostTarget,
} from "@overtchat/agent-runtime/runtime/process";

const SESSION_TIMEOUT_MS = 60_000;

const metadataSchema = z.array(
  z.object({
    providerSessionId: z.string().min(1),
    providerSessionPath: z.string().min(1),
    name: z.string().nullable(),
    firstMessage: z.string().nullable(),
    messageCount: z.number().int().nonnegative(),
    createdAt: z.number().finite().nullable(),
    modifiedAt: z.number().finite().nullable(),
    launchConfig: agentSessionLaunchConfigSchema.optional(),
  }),
);

const historySchema = z.array(z.unknown());

// Self-contained because it runs on both the connector host and SSH targets.
const CLAUDE_SESSION_SCRIPT = String.raw`
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const readline = require("node:readline");

const mode = process.argv[1];
const input = process.argv[2];
const root = process.env.CLAUDE_CONFIG_DIR
  ? path.join(process.env.CLAUDE_CONFIG_DIR, "projects")
  : path.join(os.homedir(), ".claude", "projects");
const clip = (value, limit = 50000) =>
  typeof value === "string" && value.length > limit
    ? value.slice(0, limit) + "\n… [" + (value.length - limit) + " characters truncated]"
    : value;
const boundedInput = (value) => {
  try {
    const serialized = JSON.stringify(value ?? {});
    return serialized.length > 50000
      ? { overtchatTruncated: true, preview: serialized.slice(0, 50000) }
      : value ?? {};
  } catch {
    return { overtchatTruncated: true };
  }
};

const text = (content) => {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  return content.filter((part) => part && part.type === "text" && typeof part.text === "string")
    .map((part) => part.text).join("\n").trim();
};
// A tool's images are recorded by type; their bytes stay out of the transcript.
const imageMarkers = (content) => Array.isArray(content)
  ? content.filter((part) => part && part.type === "image").map((part) => {
      const mimeType = part.source && part.source.media_type;
      return typeof mimeType === "string" ? { type: "image", mimeType } : { type: "image" };
    })
  : [];

async function files(directory) {
  let projects;
  try { projects = await fsp.readdir(directory, { withFileTypes: true }); }
  catch { return []; }
  const found = [];
  for (const project of projects) {
    if (!project.isDirectory()) continue;
    let entries;
    try { entries = await fsp.readdir(path.join(directory, project.name), { withFileTypes: true }); }
    catch { continue; }
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith(".jsonl")) {
        found.push(path.join(directory, project.name, entry.name));
      }
    }
  }
  return found;
}

async function readEntries(file) {
  if (!fs.existsSync(file) && fs.existsSync(file + ".overtchat-empty")) file += ".overtchat-empty";
  const entries = [];
  const lines = readline.createInterface({
    input: fs.createReadStream(file, { encoding: "utf8" }),
    crlfDelay: Infinity,
  });
  for await (const line of lines) {
    try { entries.push(JSON.parse(line)); } catch {}
  }
  return entries;
}

function entryCwd(entries) {
  return entries.find((entry) => typeof entry.cwd === "string")?.cwd || null;
}

const tokenCount = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;

// Mirrors subagents.ts: a Task/Agent launch projects as a subagent part whose
// events summarize the child's transcript, so reload matches the live view.
const SUBAGENT_TOOLS = new Set(["task", "agent"]);
const MAX_SUBAGENT_EVENTS = 200;
const PRIMARY_ARGUMENTS = ["command", "file_path", "notebook_path", "pattern", "query", "url", "path", "description", "prompt", "skill"];
const stringField = (input, key) => input && typeof input[key] === "string" && input[key].trim() ? input[key] : null;
const clipEvent = (value, limit = 4000) => clip(value, limit);
function summarizeChildToolUse(name, input) {
  if (name.toLowerCase() === "bash" && stringField(input, "command")) return clipEvent("$ " + stringField(input, "command"), 400);
  if (SUBAGENT_TOOLS.has(name.toLowerCase())) {
    const title = stringField(input, "description");
    return clipEvent(title ? "Subagent: " + title : "Subagent", 400);
  }
  for (const key of PRIMARY_ARGUMENTS) {
    const value = stringField(input, key);
    if (value) return clipEvent(name + " " + value.split("\n")[0], 400);
  }
  return name;
}

// Claude Code writes each child to <session>/subagents/agent-<id>.jsonl next
// to a meta.json naming the Task tool_use that launched it.
async function readSubagentLaunches(file) {
  const launches = new Map();
  const directory = path.join(path.dirname(file), path.basename(file, ".jsonl"), "subagents");
  let names;
  try { names = await fsp.readdir(directory); } catch { return launches; }
  for (const name of names) {
    if (!name.endsWith(".meta.json")) continue;
    try {
      const meta = JSON.parse(await fsp.readFile(path.join(directory, name), "utf8"));
      if (typeof meta.toolUseId !== "string") continue;
      const events = [];
      const toolNames = new Map();
      for (const entry of await readEntries(path.join(directory, name.replace(/\.meta\.json$/, ".jsonl")))) {
        const content = Array.isArray(entry.message?.content) ? entry.message.content : [];
        if (entry.type === "assistant") {
          for (const part of content) {
            if (part?.type === "text" && typeof part.text === "string" && part.text.trim()) events.push(clipEvent(part.text.trim()));
            else if (part?.type === "tool_use" && typeof part.id === "string") {
              toolNames.set(part.id, String(part.name || "tool"));
              events.push(summarizeChildToolUse(String(part.name || "tool"), part.input));
            }
          }
        } else if (entry.type === "user") {
          for (const part of content) {
            if (part?.type !== "tool_result" || part.is_error !== true) continue;
            const first = (typeof part.content === "string" ? part.content : text(part.content)).split("\n")[0] || "";
            events.push(clipEvent((toolNames.get(part.tool_use_id) || "tool") + " failed" + (first ? ": " + first : ""), 400));
          }
        }
      }
      launches.set(meta.toolUseId, {
        agentType: typeof meta.agentType === "string" ? meta.agentType : null,
        title: typeof meta.description === "string" ? meta.description : null,
        finished: meta.finished === true,
        events: events.slice(-MAX_SUBAGENT_EVENTS),
      });
    } catch {}
  }
  return launches;
}

function normalized(entries, launches = new Map()) {
  const messages = [];
  const subagentParts = new Map();
  // Claude journals /compact as a command echo followed by its output.
  let compactCommandOutput = false;
  // Mirrors the live client: the reply Claude Code writes for an API error
  // reads as the turn's error, unless the turn went on after it.
  let errorReply = null;
  const keepErrorReply = () => {
    if (errorReply) messages[errorReply.index] = errorReply.reply;
    errorReply = null;
  };
  for (const entry of entries) {
    if (entry.isSidechain) continue;
    const timestamp = Number.isFinite(Date.parse(entry.timestamp)) ? Date.parse(entry.timestamp) : Date.now();
    if (entry.type === "system" && entry.subtype === "compact_boundary") {
      const metadata = entry.compactMetadata || entry.compact_metadata || {};
      const trigger = metadata.trigger === "manual" || metadata.trigger === "auto" ? metadata.trigger : undefined;
      // postTokens omits the system prompt and tools that preTokens includes.
      const tokensBefore = tokenCount(metadata.preTokens ?? metadata.pre_tokens);
      messages.push({
        id: "compaction:" + (entry.uuid || messages.length), role: "compactionSummary", timestamp, status: "completed",
        ...(trigger ? { trigger } : {}),
        ...(tokensBefore === undefined ? {} : { tokensBefore }),
      });
      continue;
    }
    if (!entry.message || !["user", "assistant"].includes(entry.type)) continue;
    const message = entry.message;
    if (entry.type === "assistant") {
      keepErrorReply();
      const content = Array.isArray(message.content) ? message.content.flatMap((part) => {
        if (part?.type === "text" && typeof part.text === "string") return [{ type: "text", text: clip(part.text) }];
        if (part?.type === "thinking" && typeof part.thinking === "string") return [{ type: "thinking", thinking: clip(part.thinking) }];
        if (part?.type === "tool_use" && typeof part.id === "string" && SUBAGENT_TOOLS.has(String(part.name || "").toLowerCase())) {
          const launch = launches.get(part.id);
          const input = part.input && typeof part.input === "object" ? part.input : null;
          const subagent = {
            type: "subagent", id: part.id, action: "task",
            prompt: stringField(input, "prompt"),
            // A child whose transcript never finished died with its CLI.
            status: !launch || launch.finished ? "completed" : "stopped",
            receivers: [],
            events: launch ? launch.events : [],
            title: stringField(input, "description") ?? launch?.title ?? null,
            agentType: stringField(input, "subagent_type") ?? launch?.agentType ?? null,
          };
          subagentParts.set(part.id, subagent);
          return [subagent];
        }
        if (part?.type === "tool_use" && typeof part.id === "string") return [{ type: "toolCall", id: part.id, name: String(part.name || "tool"), arguments: boundedInput(part.input) }];
        return [];
      }) : [];
      const reply = { role: "assistant", id: entry.uuid || message.id, content, timestamp };
      if (typeof entry.error === "string" && text(content)) {
        errorReply = { index: messages.length, reply };
        messages.push({ ...reply, content: [], stopReason: "error", errorMessage: text(content) });
      } else if (content.length) messages.push(reply);
      continue;
    }
    const blocks = Array.isArray(message.content) ? message.content : null;
    if (blocks?.some((part) => part?.type === "tool_result")) keepErrorReply();
    else errorReply = null;
    if (blocks) {
      for (const part of blocks) {
        if (part?.type !== "tool_result" || typeof part.tool_use_id !== "string") continue;
        const images = imageMarkers(part.content);
        const resultText = typeof part.content === "string"
          ? part.content
          : text(part.content) || (images.length ? "" : JSON.stringify(part.content ?? ""));
        const subagent = subagentParts.get(part.tool_use_id);
        if (subagent) {
          // The result repeats the child's last reply; only its outcome matters.
          if (part.is_error === true) subagent.status = /interrupted/i.test(resultText.slice(0, 200)) ? "stopped" : "failed";
          continue;
        }
        messages.push({
          role: "toolResult",
          toolCallId: part.tool_use_id,
          toolName: "Claude tool",
          content: [
            ...(resultText || !images.length ? [{ type: "text", text: clip(resultText) }] : []),
            ...images,
          ],
          isError: part.is_error === true,
          timestamp,
        });
      }
    }
    const body = text(message.content);
    // Claude Code never shows meta entries or the compaction summary as user turns.
    if (!body || entry.isSynthetic || entry.isMeta || entry.isCompactSummary) continue;
    // Claude Code wakes itself with a task notification; it is not a user turn.
    if (body.startsWith("<task-notification>")) continue;
    if (body.startsWith("<command-name>/compact</command-name>")) {
      compactCommandOutput = true;
      continue;
    }
    if (compactCommandOutput && body.startsWith("<local-command-stdout>")) {
      compactCommandOutput = false;
      continue;
    }
    compactCommandOutput = false;
    messages.push({ role: "user", id: entry.uuid, content: [{ type: "text", text: body }], timestamp });
  }
  return messages.slice(-1500);
}

function boundedHistory(messages) {
  const kept = [];
  let bytes = 2;
  for (let index = messages.length - 1; index >= 0; index--) {
    const serialized = JSON.stringify(messages[index]);
    if (bytes + Buffer.byteLength(serialized) + 1 > 1500000) continue;
    kept.unshift(messages[index]);
    bytes += Buffer.byteLength(serialized) + 1;
  }
  return kept;
}

async function metadata(file, requestedCwd) {
  const entries = await readEntries(file);
  const cwd = entryCwd(entries);
  if (!cwd) return null;
  let actual;
  try { actual = fs.realpathSync(cwd); } catch { actual = path.resolve(cwd); }
  if (actual !== requestedCwd) return null;
  const id = path.basename(file, ".jsonl");
  let name = null;
  let firstMessage = null;
  let model = null;
  let modeId = null;
  let createdAt = null;
  for (const entry of entries) {
    if (entry.type === "custom-title" && typeof entry.customTitle === "string" && entry.customTitle.trim()) name = entry.customTitle.trim();
    if (entry.type === "permission-mode" && typeof entry.permissionMode === "string") modeId = entry.permissionMode;
    if (!createdAt && typeof entry.timestamp === "string" && Number.isFinite(Date.parse(entry.timestamp))) createdAt = Date.parse(entry.timestamp);
    if (!firstMessage && entry.type === "user" && !entry.isSynthetic && entry.message) firstMessage = text(entry.message.content) || null;
    if (entry.type === "assistant" && typeof entry.message?.model === "string") model = entry.message.model;
  }
  const stat = await fsp.stat(file);
  return {
    providerSessionId: id,
    providerSessionPath: file,
    name,
    firstMessage,
    messageCount: normalized(entries).length,
    createdAt,
    modifiedAt: stat.mtimeMs,
    ...((model || modeId) ? { launchConfig: { ...(model ? { model } : {}), ...(modeId ? { modeId } : {}) } } : {}),
  };
}

(async () => {
  if (mode === "history" || mode === "resume") {
    let file = input;
    if (!file.endsWith(".jsonl")) {
      file = (await files(root)).find((candidate) => path.basename(candidate, ".jsonl") === input);
      if (!file) throw new Error("Claude session history is not available yet.");
    }
    const entries = await readEntries(file);
    // Once native history exists, the empty checkpoint must never mask its loss.
    if (entries.some((entry) => entry.type === "user" || entry.type === "assistant")) {
      await fsp.rm(file + ".overtchat-empty", { force: true });
    }
    const messages = boundedHistory(normalized(entries, await readSubagentLaunches(file)));
    const empty = entries.some((entry) => entry.type === "overtchat-empty-session")
      && !entries.some((entry) => entry.type === "user" || entry.type === "assistant");
    process.stdout.write(JSON.stringify(mode === "resume" ? { messages, empty } : messages));
    return;
  }
  let requestedCwd;
  try { requestedCwd = fs.realpathSync(input); } catch { requestedCwd = path.resolve(input); }
  const ranked = await Promise.all((await files(root)).map(async (file) => ({ file, mtime: (await fsp.stat(file)).mtimeMs })));
  ranked.sort((a, b) => b.mtime - a.mtime);
  const result = [];
  for (const item of ranked) {
    if (result.length >= 200) break;
    try { const value = await metadata(item.file, requestedCwd); if (value) result.push(value); } catch {}
  }
  process.stdout.write(JSON.stringify(result));
})().catch((error) => {
  process.stderr.write(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
`.trim();

export async function listClaudeWorkspaceSessions(
  target: HostTarget,
  workspacePath: string,
): Promise<AgentProviderSessionMetadata[]> {
  const result = await executeOnHost(
    target,
    { command: "node", args: ["-e", CLAUDE_SESSION_SCRIPT, "list", workspacePath] },
    { timeoutMs: SESSION_TIMEOUT_MS },
  );
  return metadataSchema.parse(JSON.parse(result.stdout)).map((session) => ({
    ...session,
    createdAt: session.createdAt === null ? null : new Date(session.createdAt),
    modifiedAt: session.modifiedAt === null ? null : new Date(session.modifiedAt),
  }));
}

export async function readClaudeSessionMessages(
  target: HostTarget,
  providerSessionPath: string,
): Promise<unknown[]> {
  const result = await executeOnHost(
    target,
    { command: "node", args: ["-e", CLAUDE_SESSION_SCRIPT, "history", providerSessionPath] },
    { timeoutMs: SESSION_TIMEOUT_MS },
  );
  return historySchema.parse(JSON.parse(result.stdout));
}

export async function readClaudeSessionForResume(
  target: HostTarget,
  providerSessionPath: string,
): Promise<{ messages: unknown[]; empty: boolean }> {
  const result = await executeOnHost(target, {
    command: "node", args: ["-e", CLAUDE_SESSION_SCRIPT, "resume", providerSessionPath],
  }, { timeoutMs: SESSION_TIMEOUT_MS });
  return z.object({ messages: historySchema, empty: z.boolean() }).parse(JSON.parse(result.stdout));
}

export async function renameClaudeSession(
  target: HostTarget,
  providerSessionPath: string,
  sessionId: string,
  title: string,
): Promise<void> {
  const script = String.raw`
const fs = require("node:fs");
const crypto = require("node:crypto");
const os = require("node:os");
const path = require("node:path");
const entry = { type: "custom-title", customTitle: process.argv[2], sessionId: process.argv[1], uuid: crypto.randomUUID(), timestamp: new Date().toISOString() };
let file = process.argv[3];
if (!file.endsWith(".jsonl")) {
  const root = process.env.CLAUDE_CONFIG_DIR
    ? path.join(process.env.CLAUDE_CONFIG_DIR, "projects")
    : path.join(os.homedir(), ".claude", "projects");
  for (const project of fs.readdirSync(root, { withFileTypes: true })) {
    if (!project.isDirectory()) continue;
    const candidate = path.join(root, project.name, process.argv[1] + ".jsonl");
    if (fs.existsSync(candidate)) { file = candidate; break; }
  }
}
if (!file.endsWith(".jsonl")) throw new Error("Claude session history is not available for rename yet.");
if (!fs.existsSync(file) && fs.existsSync(file + ".overtchat-empty")) file += ".overtchat-empty";
fs.appendFileSync(file, JSON.stringify(entry) + "\n");
`;
  await executeOnHost(target, {
    command: "node",
    args: ["-e", script, sessionId, title, providerSessionPath],
  });
}
