import "server-only";
import {
  DEFAULT_ROUTER_PROMPT_TEMPLATE,
  DEFAULT_ROUTER_THRESHOLD,
  DEFAULT_ROUTER_TRUNCATION,
  DEFAULT_ROUTER_CONDITION_THRESHOLD,
  type ChatMessage,
  type RouterConditionRule,
  type RouterConfigRow,
  type RouterMessageInput,
  type RouterTruncation,
} from "@overtchat/shared";

export function messageContent(message: RouterMessageInput): string {
  if (typeof message === "string") return message;
  return message.content ?? "";
}

export function normalizeBranch(
  branch: readonly RouterMessageInput[] | undefined,
): ChatMessage[] {
  const normalized: ChatMessage[] = [];
  for (const message of branch ?? []) {
    if (typeof message === "string") {
      normalized.push({ role: "user", content: message });
      continue;
    }
    if (!message || message.role === "system") continue;
    normalized.push({
      role: message.role === "assistant" ? "assistant" : "user",
      content: message.content ?? "",
    });
  }
  return normalized;
}

/** Keep the beginning and the end; drop characters from the middle. */
export function middleTruncate(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const marker = "…";
  if (limit <= marker.length) return text.slice(0, limit);
  const available = limit - marker.length;
  const left = Math.ceil(available / 2);
  const right = available - left;
  return `${text.slice(0, left)}${marker}${text.slice(text.length - right)}`;
}

function truncationOf(
  truncation: Partial<RouterTruncation> | undefined,
): RouterTruncation {
  const maxMessages =
    typeof truncation?.maxMessages === "number" &&
    Number.isFinite(truncation.maxMessages)
      ? Math.max(1, Math.floor(truncation.maxMessages))
      : DEFAULT_ROUTER_TRUNCATION.maxMessages;
  const maxChars =
    typeof truncation?.maxChars === "number" &&
    Number.isFinite(truncation.maxChars)
      ? Math.max(1, Math.floor(truncation.maxChars))
      : DEFAULT_ROUTER_TRUNCATION.maxChars;
  return { maxMessages, maxChars };
}

/**
 * The conversation branch the scoring prompt sees: the newest `maxMessages`
 * messages, each middle-truncated to `maxChars`. System prompts are not part
 * of the branch.
 */
export function truncateBranch(
  branch: readonly RouterMessageInput[] | undefined,
  latestUserMessage: RouterMessageInput | null,
  truncation: Partial<RouterTruncation> | undefined,
): ChatMessage[] {
  const limits = truncationOf(truncation);
  const normalized = normalizeBranch(branch);
  const source: ChatMessage[] =
    normalized.length > 0
      ? normalized
      : latestUserMessage != null
        ? [{ role: "user", content: messageContent(latestUserMessage) }]
        : [];
  return source.slice(-limits.maxMessages).map((message) => ({
    role: message.role,
    content: middleTruncate(message.content, limits.maxChars),
  }));
}

function formatHistory(messages: readonly ChatMessage[]): string {
  if (messages.length === 0) return "(empty conversation)";
  return messages
    .map((message) => `${message.role}: ${message.content}`)
    .join("\n");
}

export function effectiveThreshold(
  condition: RouterConditionRule,
  routerConfig: RouterConfigRow,
): number {
  const conditionThreshold = condition.threshold;
  if (
    typeof conditionThreshold === "number" &&
    Number.isFinite(conditionThreshold)
  ) {
    return Math.min(1, Math.max(0, conditionThreshold));
  }
  const fallback =
    typeof routerConfig.threshold === "number" &&
    Number.isFinite(routerConfig.threshold)
      ? routerConfig.threshold
      : DEFAULT_ROUTER_THRESHOLD;
  return Math.min(1, Math.max(0, fallback));
}

/**
 * Builds the one scoring prompt shared by the chat path and the routing tester.
 *
 * The prompt template holds the instructions and a `{{history}}` placeholder
 * for the conversation branch. A custom template without that placeholder
 * sends no history. Conditions are appended separately as the questions to
 * score; the template does not repeat them.
 */
export function buildScoringPrompt({
  routerConfig,
  branch,
  latestUserMessage,
  conditions,
}: {
  routerConfig: RouterConfigRow;
  branch: readonly RouterMessageInput[];
  latestUserMessage: RouterMessageInput | null;
  conditions: readonly RouterConditionRule[];
}): string {
  const template =
    routerConfig.promptTemplate?.trim() || DEFAULT_ROUTER_PROMPT_TEMPLATE;
  const hasHistoryPlaceholder = template.includes("{{history}}");
  const instructions = hasHistoryPlaceholder
    ? template.replaceAll(
        "{{history}}",
        formatHistory(
          truncateBranch(
            branch,
            latestUserMessage,
            routerConfig.truncation,
          ),
        ),
      )
    : template;

  const conditionLines = conditions
    .map((condition) => {
      return `- id: ${condition.id}\n  question: ${condition.text}`;
    })
    .join("\n");

  return `${instructions.trim()}\n\nConditions to score:\n${conditionLines}`;
}

/** Used by callers that only need the default condition threshold label. */
export function conditionThresholdLabel(
  condition: RouterConditionRule,
  routerConfig: RouterConfigRow,
): string {
  const threshold = effectiveThreshold(condition, routerConfig);
  return condition.threshold === undefined &&
    threshold === DEFAULT_ROUTER_CONDITION_THRESHOLD
    ? `default (${threshold})`
    : String(threshold);
}

export interface ParsedConditionScores {
  scores: Record<string, number>;
  reasons?: Record<string, string>;
}

function clampScore(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/**
 * Turns a structured-output object or a parsed JSON value into condition
 * scores. Accepts `{ scores: [{ conditionId, score, reason }] }`,
 * `{ scores: { [id]: number | { score, reason } } }`, and a bare id → score
 * map. Unknown condition ids are ignored; scores outside 0–1 are clamped.
 */
export function conditionScoresFromObject(
  value: unknown,
  conditions: readonly RouterConditionRule[],
): ParsedConditionScores | null {
  if (!value || typeof value !== "object") return null;
  const scores: Record<string, number> = {};
  const reasons: Record<string, string> = {};
  const allowed = new Set(conditions.map((condition) => condition.id));

  const addScore = (
    id: unknown,
    rawScore: unknown,
    rawReason: unknown,
  ): void => {
    if (typeof id !== "string" || !allowed.has(id)) return;
    let score: number | null = null;
    if (typeof rawScore === "number" && Number.isFinite(rawScore)) {
      score = clampScore(rawScore);
    } else if (typeof rawScore === "string") {
      const parsed = Number(rawScore);
      if (Number.isFinite(parsed)) score = clampScore(parsed);
    }
    if (score === null) return;
    scores[id] = score;
    if (typeof rawReason === "string" && rawReason.trim()) {
      reasons[id] = rawReason.trim().slice(0, 200);
    }
  };

  const record = value as Record<string, unknown>;
  const inner = record.scores;

  if (Array.isArray(inner)) {
    for (const entry of inner) {
      if (!entry || typeof entry !== "object") continue;
      const item = entry as Record<string, unknown>;
      addScore(
        item.conditionId ?? item.id,
        item.score,
        item.reason,
      );
    }
  } else if (inner && typeof inner === "object") {
    for (const [id, entry] of Object.entries(
      inner as Record<string, unknown>,
    )) {
      if (typeof entry === "number" || typeof entry === "string") {
        addScore(id, entry, null);
      } else if (entry && typeof entry === "object") {
        const item = entry as Record<string, unknown>;
        addScore(id, item.score ?? item.value, item.reason);
      }
    }
  } else if (
    !("conditionId" in record) &&
    !("score" in record) &&
    !("conditionScores" in record)
  ) {
    for (const [id, entry] of Object.entries(record)) {
      if (!allowed.has(id)) continue;
      if (typeof entry === "number" || typeof entry === "string") {
        addScore(id, entry, null);
      } else if (entry && typeof entry === "object") {
        const item = entry as Record<string, unknown>;
        addScore(id, item.score ?? item.value, item.reason);
      }
    }
  } else if (Array.isArray(record.conditionScores)) {
    for (const entry of record.conditionScores) {
      if (!entry || typeof entry !== "object") continue;
      const item = entry as Record<string, unknown>;
      addScore(item.conditionId ?? item.id, item.score, item.reason);
    }
  }

  if (Object.keys(scores).length === 0) return null;
  return Object.keys(reasons).length > 0
    ? { scores, reasons }
    : { scores };
}

/**
 * Extracts every balanced JSON object in a text reply, ignoring braces inside
 * quoted strings so prose or fenced JSON cannot cut the object short.
 */
function balancedJsonObjects(text: string): string[] {
  const objects: string[] = [];
  for (let start = 0; start < text.length; start += 1) {
    if (text[start] !== "{") continue;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let index = start; index < text.length; index += 1) {
      const character = text[index];
      if (inString) {
        if (escaped) escaped = false;
        else if (character === "\\") escaped = true;
        else if (character === '"') inString = false;
        continue;
      }
      if (character === '"') {
        inString = true;
      } else if (character === "{") {
        depth += 1;
      } else if (character === "}") {
        depth -= 1;
        if (depth === 0) {
          objects.push(text.slice(start, index + 1));
          start = index;
          break;
        }
      }
    }
  }
  return objects;
}

/**
 * Finds and parses usable condition scores from a text reply. It accepts a
 * bare JSON object, or the first balanced object embedded in fenced JSON or
 * prose; a malformed object before a valid one is skipped.
 */
export function parseConditionScores(
  raw: string,
  conditions: readonly RouterConditionRule[],
): ParsedConditionScores | null {
  const text = raw.trim();
  if (!text) return null;
  const candidates: unknown[] = [];
  try {
    candidates.push(JSON.parse(text));
  } catch {
    // Fall through to balanced object extraction.
  }
  for (const objectText of balancedJsonObjects(text)) {
    try {
      candidates.push(JSON.parse(objectText));
    } catch {
      // Try the next balanced object.
    }
  }
  for (const candidate of candidates) {
    const parsed = conditionScoresFromObject(candidate, conditions);
    if (parsed) return parsed;
  }
  return null;
}
