const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

export type McpToolImage = { mimeType: string; data: string };

export type McpToolResultView = {
  /** Text blocks as written, JSON indented, each part once. */
  text: string;
  images: McpToolImage[];
};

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

function indent(value: unknown): string {
  return JSON.stringify(value, null, 2) ?? String(value);
}

/** Whether a text block says what a structured value already says. */
function repeats(text: string, parsed: unknown, value: unknown): boolean {
  if (parsed !== undefined) return JSON.stringify(parsed) === JSON.stringify(value);
  return text === (typeof value === "string" ? value : JSON.stringify(value));
}

/** A block with no readable form: its fields, with encoded bytes cut short. */
function describeBlock(block: unknown): string {
  return JSON.stringify(
    block,
    (key, value: unknown) =>
      (key === "data" || key === "blob") && typeof value === "string" && value.length > 64
        ? `${value.slice(0, 64)}…`
        : value,
    2,
  ) ?? String(block);
}

/** True when a call failed outright or its server marked the result an error. */
export function mcpToolFailed(part: { state: string; output?: unknown }): boolean {
  return (
    part.state === "output-error" ||
    (part.state === "output-available" && isRecord(part.output) && part.output.isError === true)
  );
}

export function formatMcpToolInput(input: unknown): string {
  if (input === undefined) return "";
  return typeof input === "string" ? input : indent(input);
}

/**
 * A tool result as a person reads it: text as text, JSON indented, images as
 * images. Structured content that a text block repeats is printed once.
 */
export function readMcpToolResult(output: unknown): McpToolResultView {
  if (output === undefined) return { text: "", images: [] };
  if (typeof output === "string") {
    const parsed = parseJson(output);
    return { text: parsed === undefined ? output : indent(parsed), images: [] };
  }
  if (!isRecord(output) || !Array.isArray(output.content)) {
    return { text: indent(output), images: [] };
  }

  // Servers send structured content with the same JSON as text for older
  // clients, and some wrap a plain return value as `{ result }`.
  let structured = output.structuredContent;
  const copies = [structured];
  if (isRecord(structured) && Object.keys(structured).length === 1 && "result" in structured) {
    copies.push(structured.result);
  }
  const parts: string[] = [];
  const images: McpToolImage[] = [];

  for (const block of output.content as unknown[]) {
    if (!isRecord(block)) {
      parts.push(indent(block));
    } else if (block.type === "text" && typeof block.text === "string") {
      const text = block.text;
      const parsed = parseJson(text);
      if (structured !== undefined && copies.some((copy) => repeats(text, parsed, copy))) {
        structured = undefined;
      }
      parts.push(parsed === undefined ? text : indent(parsed));
    } else if (
      block.type === "image" &&
      typeof block.data === "string" &&
      typeof block.mimeType === "string" &&
      IMAGE_TYPES.has(block.mimeType)
    ) {
      images.push({ mimeType: block.mimeType, data: block.data });
    } else if (
      block.type === "resource" &&
      isRecord(block.resource) &&
      typeof block.resource.text === "string"
    ) {
      const { uri, text } = block.resource;
      parts.push(typeof uri === "string" ? `${uri}\n${text}` : text);
    } else {
      parts.push(describeBlock(block));
    }
  }
  if (structured !== undefined) parts.push(indent(structured));
  return { text: parts.join("\n\n"), images };
}
