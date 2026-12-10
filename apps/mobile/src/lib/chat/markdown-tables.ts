/**
 * A phone is too narrow for a table of three or more columns: the native
 * table cannot wrap or fit its columns, so it scrolls sideways and cuts the
 * last column off. Such a table is written out as one small block per row
 * instead: the first column is the block's title, and each other column is a
 * labelled line beneath it. Tables of one or two columns fit, so they stay.
 */
export const STACKED_TABLE_MIN_COLUMNS = 3;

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

/** A pipe inside a cell would end it, so a stacked line writes it escaped. */
function text(value: string): string {
  return value.replace(/\|/g, "\\|");
}

function stack(header: string[], rows: string[][]): string {
  const blocks = rows.map((row) => {
    const title = row[0]?.trim() ? `**${text(row[0])}**` : "";
    const lines = header.slice(1).flatMap((label, index) => {
      const value = row[index + 1]?.trim();
      if (!value) return [];
      return [label.trim() ? `- **${text(label)}:** ${text(value)}` : `- ${text(value)}`];
    });
    return [title, ...(title && lines.length ? [""] : []), ...lines].join("\n");
  });
  return blocks.filter(Boolean).join("\n\n");
}

/**
 * Rewrites every table with three or more columns outside code fences. A
 * header line still waiting for its delimiter row, as in a reply being
 * written, is left alone until the delimiter arrives.
 */
export function stackWideTables(markdown: string): string {
  if (!markdown.includes("|")) return markdown;
  const lines = markdown.split("\n");
  const out: string[] = [];
  let fence: string | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fenceMark = FENCE.exec(line)?.[1];
    if (fenceMark) {
      if (fence === null) fence = fenceMark[0];
      else if (fenceMark[0] === fence) fence = null;
      out.push(line);
      continue;
    }
    if (fence !== null || !isRow(line) || !isDelimiterRow(lines[i + 1] ?? "")) {
      out.push(line);
      continue;
    }

    const header = cellsOf(line);
    const delimiterColumns = cellsOf(lines[i + 1]).length;
    let end = i + 2;
    const rows: string[][] = [];
    while (end < lines.length && isRow(lines[end]) && !FENCE.test(lines[end])) {
      rows.push(cellsOf(lines[end]));
      end += 1;
    }
    const columns = Math.max(header.length, delimiterColumns);
    if (columns < STACKED_TABLE_MIN_COLUMNS || rows.length === 0) {
      out.push(...lines.slice(i, end));
    } else {
      // A blank line first, so the blocks never join the paragraph above.
      if (out.length > 0 && out[out.length - 1].trim() !== "") out.push("");
      out.push(stack(header, rows));
      if (end < lines.length && lines[end].trim() !== "") out.push("");
    }
    i = end - 1;
  }
  return out.join("\n");
}
