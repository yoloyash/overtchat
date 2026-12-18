/**
 * The native Markdown view draws a table at the width of its content: it cannot
 * wrap a column, so on a phone a table with a long name or text scrolls
 * sideways and cuts its last column off, and it has no hook to replace.
 *
 * A table is therefore rewritten as a fenced block named `table-wrap` that holds
 * the parsed table as JSON. The renderer draws that fence with its own table,
 * whose columns share the width and wrap their text. Tables inside a code fence
 * stay as written.
 */
export const TABLE_LANGUAGE = "table-wrap";

export type TableAlign = "left" | "right" | "center";

export interface ParsedTable {
  header: string[];
  /** Alignment from the delimiter row (`:--`, `--:`, `:-:`); null when it gave none. */
  align: (TableAlign | null)[];
  rows: string[][];
}

const FENCE = /^\s{0,3}(```+|~~~+)/;
const DELIMITER_CELL = /^:?-+:?$/;

/** The cells of one table row, without the outer pipes. `\|` stays a pipe. */
function cellsOf(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === "\\" && line[i + 1] === "|") {
      cell += "|";
      i += 1;
    } else if (char === "|") {
      cells.push(cell);
      cell = "";
    } else {
      cell += char;
    }
  }
  cells.push(cell);
  const trimmed = cells.map((value) => value.trim());
  if (line.trimStart().startsWith("|")) trimmed.shift();
  if (line.trimEnd().endsWith("|") && !line.trimEnd().endsWith("\\|")) trimmed.pop();
  return trimmed;
}

function isDelimiterRow(line: string): boolean {
  if (!line.includes("-")) return false;
  const cells = cellsOf(line);
  return cells.length >= 2 && cells.every((cell) => DELIMITER_CELL.test(cell));
}

function isRow(line: string): boolean {
  return line.trim() !== "" && line.includes("|");
}

function alignOf(cell: string): TableAlign | null {
  const left = cell.startsWith(":");
  const right = cell.endsWith(":");
  if (left && right) return "center";
  if (right) return "right";
  if (left) return "left";
  return null;
}

/** A fence longer than any run of backticks in the body, so the body cannot end it. */
function fenceFor(body: string): string {
  let longest = 2;
  for (const run of body.matchAll(/`+/g)) longest = Math.max(longest, run[0].length);
  return "`".repeat(longest + 1);
}

/**
 * Rewrites every table outside code fences. A header still waiting for its
 * delimiter row, as in a reply being written, is left alone until it arrives.
 */
export function tableBlocks(markdown: string): string {
  if (!markdown.includes("|")) return markdown;
  const lines = markdown.split("\n");
  const out: string[] = [];
  let fence: string | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const mark = FENCE.exec(line);
    if (mark) {
      if (fence === null) fence = mark[1];
      else if (mark[1].startsWith(fence) && !line.slice(mark[0].length).trim()) fence = null;
      out.push(line);
      continue;
    }
    if (fence !== null || /^(?: {4}|\t)/.test(line) || !isRow(line) || !isDelimiterRow(lines[i + 1] ?? "")) {
      out.push(line);
      continue;
    }

    const header = cellsOf(line);
    const delimiter = cellsOf(lines[i + 1]);
    if (header.length !== delimiter.length) {
      out.push(line);
      continue;
    }
    let end = i + 2;
    const rows: string[][] = [];
    while (end < lines.length && isRow(lines[end]) && !FENCE.test(lines[end])) {
      rows.push(cellsOf(lines[end]));
      end += 1;
    }
    const columns = header.length;
    if (rows.length === 0) {
      out.push(...lines.slice(i, end));
    } else {
      const table: ParsedTable = {
        header,
        align: delimiter.map(alignOf),
        rows: rows.map((row) => Array.from({ length: columns }, (_, c) => row[c] ?? "")),
      };
      const body = JSON.stringify(table);
      const mark = fenceFor(body);
      // A blank line first, so the block never joins the paragraph above.
      if (out.length > 0 && out[out.length - 1].trim() !== "") out.push("");
      out.push(`${mark}${TABLE_LANGUAGE}`, body, mark);
      if (end < lines.length && lines[end].trim() !== "") out.push("");
    }
    i = end - 1;
  }
  return out.join("\n");
}

/** The table a `table-wrap` fence holds, or null for any other fence or a damaged one. */
export function readTable(language: string, code: string): ParsedTable | null {
  if (language.trim().toLowerCase() !== TABLE_LANGUAGE) return null;
  try {
    const value: unknown = JSON.parse(code);
    if (!value || typeof value !== "object") return null;
    const { header, align, rows } = value as Partial<ParsedTable>;
    const strings = (list: unknown): list is string[] =>
      Array.isArray(list) && list.every((cell) => typeof cell === "string");
    if (!strings(header) || !header.length || !Array.isArray(rows) || !rows.length) return null;
    if (!rows.every((row) => strings(row) && row.length === header.length)) return null;
    if (!Array.isArray(align) || align.length !== header.length ||
        !align.every((a) => a === null || a === "left" || a === "center" || a === "right")) return null;
    return { header, align, rows };
  } catch {
    return null;
  }
}

/** What a cell shows: a link is its label, emphasis marks take no room. */
export function shownText(cell: string): string {
  return cell.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`]/g, "");
}

const NUMBER = /^[\s€$£¥%+\-–−.,:/\d()]+$/;

/** Whether a column holds numbers, so its values line up on the right. */
export function isNumericColumn(table: ParsedTable, column: number): boolean {
  const cells = table.rows.map((row) => shownText(row[column] ?? "").trim()).filter(Boolean);
  return cells.length > 0 && cells.every((cell) => NUMBER.test(cell) && /\d/.test(cell));
}
