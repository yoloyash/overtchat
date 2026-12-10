const PREVIEW_LIMIT = 160;
const PREVIEW_JSON_LIMIT = 32_000;
export const MCP_DETAIL_CHUNK_SIZE = 20_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseJson(text: string): unknown {
  if (!/^\s*[{[]/u.test(text)) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function compact(value: string, limit: number): string {
  const sample = value.slice(0, limit + 1).replace(/\s+/gu, " ").trim();
  return value.length > limit ? `${sample.slice(0, limit).trimEnd()}…` : sample;
}

function summarize(value: unknown): string {
  if (typeof value === "string") return compact(value, PREVIEW_LIMIT);
  if (Array.isArray(value)) return `[${value.length}]`;
  if (!isRecord(value)) return String(value);

  const fields: string[] = [];
  for (const key in value) {
    if (!Object.hasOwn(value, key)) continue;
    const child = value[key];
    const preview = Array.isArray(child)
      ? `[${child.length}]`
      : isRecord(child)
        ? "{…}"
        : typeof child === "string"
          ? JSON.stringify(compact(child, 48))
          : String(child);
    fields.push(`${compact(key, 32)}: ${preview}`);
    if (fields.length === 4) break;
  }
  return compact(fields.join(" · ") || "{}", PREVIEW_LIMIT);
}

/** Describe the payload without serializing it. Large legacy text blocks stay text here. */
export function mcpToolValueSummary(value: unknown, output: boolean): string {
  if (output && isRecord(value)) {
    if (value.structuredContent !== undefined) return summarize(value.structuredContent);
    if (Array.isArray(value.content)) {
      const first: unknown = value.content[0];
      if (value.content.length === 1 && isRecord(first) && first.type === "text" && typeof first.text === "string") {
        const parsed = first.text.length <= PREVIEW_JSON_LIMIT ? parseJson(first.text) : undefined;
        return summarize(parsed ?? first.text);
      }
      return `[${value.content.length}]`;
    }
  }
  return summarize(value);
}

/** Make legacy JSON readable and omit only text blocks that duplicate structured content. */
export function formatMcpToolValue(value: unknown, output: boolean): string {
  if (typeof value === "string") return value;
  if (!output || !isRecord(value) || !Array.isArray(value.content)) {
    return JSON.stringify(value, null, 2) ?? String(value);
  }

  const { content, ...result } = value;
  const structured = JSON.stringify(result.structuredContent);
  const blocks = content.flatMap((block: unknown) => {
    if (!isRecord(block) || block.type !== "text" || typeof block.text !== "string") {
      return [block];
    }
    const parsed = parseJson(block.text);
    if (parsed === undefined) return [block];
    if (structured !== undefined && Object.keys(block).length === 2 && JSON.stringify(parsed) === structured) {
      return [];
    }
    return [{ ...block, text: parsed }];
  });
  if (blocks.length || content.length === 0) result.content = blocks;
  return JSON.stringify(result, null, 2);
}
