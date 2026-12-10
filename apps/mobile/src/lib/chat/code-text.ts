/** Use a fence longer than any run of backticks inside the code. */
export function fenceCode(code: string, language: string, streaming = false): string {
  let longest = 2;
  for (const run of code.match(/`+/g) ?? []) longest = Math.max(longest, run.length);
  const fence = "`".repeat(longest + 1);
  const info = language.trim().split(/\s+/, 1)[0] ?? "";
  return `${fence}${info}\n${code}${streaming ? "" : `\n${fence}`}`;
}

const PROSE_LANGUAGES = new Set(["", "text", "txt", "plain", "plaintext"]);
const STRUCTURED_LINE = /^(?:[ \t]|[>|#]|(?:[-*+•]|\d+[.)])[ \t]|(?:--|[-=_]{3,})[ \t]*$)/mu;
// Short lines are often deliberate: headings, salutations, addresses, signatures.
const LIKELY_WRAP_COLUMN = 55;

/** Reflow only for the explicit prose-copy action. Leave the displayed block alone. */
export function proseCopyText(code: string, language: string): string | null {
  if (!PROSE_LANGUAGES.has(language.toLowerCase())) return null;

  const text = code.replace(/\r\n?/g, "\n");
  const reflowed = text.split(/(\n(?:[ \t]*\n)+)/u).map((paragraph, index) => {
    // Keep blank lines and list, quote, and indented blocks as written.
    if (index % 2 !== 0 || STRUCTURED_LINE.test(paragraph)) return paragraph;
    const lines = paragraph.split("\n");
    return lines.map((line, lineIndex) => {
      if (lineIndex === lines.length - 1) return line;
      const trimmed = line.trimEnd();
      const likelyWrap =
        trimmed.length >= LIKELY_WRAP_COLUMN &&
        /\S[ \t]+\S/u.test(trimmed) &&
        !trimmed.endsWith(":") &&
        Boolean(lines[lineIndex + 1]);
      return likelyWrap ? `${trimmed} ` : `${line}\n`;
    }).join("");
  }).join("");
  return reflowed === text ? null : reflowed;
}
