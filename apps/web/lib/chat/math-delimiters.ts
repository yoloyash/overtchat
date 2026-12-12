import type {
  CompileContext,
  Extension as FromMarkdownExtension,
  Token,
} from "mdast-util-from-markdown";
import { asciiDigit, markdownLineEnding, markdownSpace } from "micromark-util-character";
import { codes, types } from "micromark-util-symbol";
import type {
  Code,
  Construct,
  Effects,
  Extension as MicromarkExtension,
  State,
  TokenizeContext,
} from "micromark-util-types";

/**
 * The math delimiters models write that the math plugin leaves as text:
 * `$...$`, `\(...\)` and `\[...\]`. The plugin itself reads only `$$...$$`.
 *
 * These are parser constructs, not rewrites of the message, so code spans and
 * fences are never touched and a span that fails a rule stays the text it was.
 *
 * A `$...$` span is a formula only under Pandoc's rules, which is what keeps
 * prices as text ("$5 and $10", "$100-$200", "from $2bn to $4bn"):
 * - the opening `$` is followed by a character that is not a space;
 * - the closing `$` follows one that is not a space, and no digit follows it;
 * - the span is on one line, holds no backtick, and its braces balance.
 * A backslash and the character after it count as one, so `\$` is a dollar
 * inside the formula.
 *
 * Two more checks read what is between the dollars, for the spans those rules
 * let through ("I have $5 and you have 10$", "$HOME is set, as is PATH$"):
 * - one that opens on a number and goes on in words is a price;
 * - one that opens on a shell variable's name, or holds plain words and no
 *   math symbol, is not a formula.
 *
 * `\(...\)` is an inline formula and `\[...\]` a display one. Either may run
 * over several lines of a paragraph and must hold more than spaces. A display
 * formula is lifted out of its paragraph into a block of its own, the same
 * block `$$` on its own lines makes. Escaped brackets around numbers alone are
 * a citation ("\[1, 2\]"), not a formula.
 */
declare module "micromark-util-types" {
  interface TokenTypeMap {
    chatInlineMath: "chatInlineMath";
    chatDisplayMath: "chatDisplayMath";
    chatMathMarker: "chatMathMarker";
    chatMathData: "chatMathData";
  }
}

// What may follow a number that opens a formula: "$5 + 2$", "$10 \times 20$".
const ARITHMETIC = /^[\\+\-*/=<>|~≤≥≠≈×÷±∈∉⊂⊃⊆⊇∪∩→←↔⇒⇔·∙⋅]/;

/** A span that opens on a number and goes on in words: "$5 and you have 10$". */
function readsAsPrice(body: string): boolean {
  const afterNumber = /^\d[\d.,]*[ \t]+(.*)$/.exec(body)?.[1];
  return afterNumber !== undefined && !ARITHMETIC.test(afterNumber);
}

const VARIABLE_NAME = /^[A-Z_][A-Z0-9_]+\s+(.*)$/;
// What follows a name that is a formula's after all: "$AB \parallel CD$".
const RELATION = /^[=<>+*/^|≤≥≠≈×∈→\\]/;
const MATH_SYMBOL = /[\\^_=<>+*/{}|~≤≥≠≈×∈→]/;
const TWO_WORDS = /\b[a-z]{3,}\s+[a-z]{3,}\b/;

/** A span of several words that opens on a shell variable's name, or has no math in it. */
function readsAsShellOrProse(body: string): boolean {
  if (!/\s/.test(body)) return false;
  const afterName = VARIABLE_NAME.exec(body)?.[1];
  if (afterName !== undefined && !RELATION.test(afterName)) return true;
  return !MATH_SYMBOL.test(body) && TWO_WORDS.test(body);
}

function tokenizeDollarMath(
  this: TokenizeContext,
  effects: Effects,
  ok: State,
  nok: State,
): State {
  let last: Code = null;
  let depth = 0;
  let body = "";

  // A tab arrives as a negative code; the checks only need to know it is a space.
  const read = (code: Code) => {
    if (code !== null) body += code < 0 ? " " : String.fromCodePoint(code);
  };

  return start;

  function start(code: Code): State | undefined {
    effects.enter("chatInlineMath");
    effects.enter("chatMathMarker");
    effects.consume(code);
    effects.exit("chatMathMarker");
    return first;
  }

  function first(code: Code): State | undefined {
    if (
      code === codes.eof ||
      code === codes.dollarSign ||
      code === codes.graveAccent ||
      markdownSpace(code) ||
      markdownLineEnding(code)
    ) {
      return nok(code);
    }
    effects.enter("chatMathData");
    return inside(code);
  }

  function inside(code: Code): State | undefined {
    if (code === codes.eof || code === codes.graveAccent || markdownLineEnding(code)) {
      return nok(code);
    }
    if (code === codes.dollarSign) {
      if (markdownSpace(last) || depth !== 0) return nok(code);
      if (readsAsPrice(body) || readsAsShellOrProse(body)) return nok(code);
      effects.exit("chatMathData");
      effects.enter("chatMathMarker");
      effects.consume(code);
      effects.exit("chatMathMarker");
      return after;
    }
    if (code === codes.backslash) {
      read(code);
      effects.consume(code);
      return escaped;
    }
    if (code === codes.leftCurlyBrace) depth += 1;
    if (code === codes.rightCurlyBrace) {
      if (depth === 0) return nok(code);
      depth -= 1;
    }
    last = code;
    read(code);
    effects.consume(code);
    return inside;
  }

  function escaped(code: Code): State | undefined {
    if (code === codes.eof || markdownLineEnding(code)) return nok(code);
    last = code;
    read(code);
    effects.consume(code);
    return inside;
  }

  function after(code: Code): State | undefined {
    if (code === codes.dollarSign || asciiDigit(code)) return nok(code);
    effects.exit("chatInlineMath");
    return ok(code);
  }
}

/** A `$` opens a span unless it directly follows another, unescaped, `$`. */
function previousIsNotDollar(this: TokenizeContext, code: Code): boolean {
  return (
    code !== codes.dollarSign ||
    this.events[this.events.length - 1]?.[1].type === types.characterEscape
  );
}

function bracketMath(
  open: Code,
  close: Code,
  token: "chatInlineMath" | "chatDisplayMath",
) {
  return function tokenizeBracketMath(
    this: TokenizeContext,
    effects: Effects,
    ok: State,
    nok: State,
  ): State {
    let filled = false;
    // Numbers and their separators alone: "\[1, 2\]" is a citation.
    let numbersOnly = token === "chatDisplayMath";

    return start;

    function start(code: Code): State | undefined {
      effects.enter(token);
      effects.enter("chatMathMarker");
      effects.consume(code);
      return opener;
    }

    function opener(code: Code): State | undefined {
      if (code !== open) return nok(code);
      effects.consume(code);
      effects.exit("chatMathMarker");
      return line;
    }

    // The start of the span's text, or of one of its later lines.
    function line(code: Code): State | undefined {
      if (code === codes.eof) return nok(code);
      if (markdownLineEnding(code)) {
        effects.enter(types.lineEnding);
        effects.consume(code);
        effects.exit(types.lineEnding);
        return line;
      }
      if (code === codes.backslash) {
        effects.enter("chatMathMarker");
        effects.consume(code);
        return closer;
      }
      effects.enter("chatMathData");
      return inside(code);
    }

    function inside(code: Code): State | undefined {
      if (code === codes.eof) return nok(code);
      if (markdownLineEnding(code)) {
        effects.exit("chatMathData");
        return line(code);
      }
      if (code === codes.backslash) {
        effects.exit("chatMathData");
        effects.enter("chatMathMarker");
        effects.consume(code);
        return closer;
      }
      if (!markdownSpace(code)) {
        filled = true;
        if (!asciiDigit(code) && code !== codes.comma && code !== codes.dot && code !== codes.dash) {
          numbersOnly = false;
        }
      }
      effects.consume(code);
      return inside;
    }

    // After a backslash: the closing bracket ends the span, anything else is
    // a command or an escape that belongs to the formula.
    function closer(code: Code): State | undefined {
      if (code === close) {
        if (!filled || numbersOnly) return nok(code);
        effects.consume(code);
        effects.exit("chatMathMarker");
        effects.exit(token);
        return ok;
      }
      if (code === codes.eof) return nok(code);
      effects.exit("chatMathMarker").type = "chatMathData";
      filled = true;
      numbersOnly = false;
      if (markdownLineEnding(code)) return line(code);
      effects.enter("chatMathData");
      effects.consume(code);
      return inside;
    }
  };
}

const dollar: Construct = {
  name: "chatDollarMath",
  tokenize: tokenizeDollarMath,
  previous: previousIsNotDollar,
};
const parens: Construct = {
  name: "chatParenMath",
  tokenize: bracketMath(codes.leftParenthesis, codes.rightParenthesis, "chatInlineMath"),
};
const squares: Construct = {
  name: "chatSquareMath",
  tokenize: bracketMath(codes.leftSquareBracket, codes.rightSquareBracket, "chatDisplayMath"),
};

const syntax: MicromarkExtension = {
  text: {
    [codes.dollarSign]: dollar,
    [codes.backslash]: [parens, squares],
  },
};

function enterMath(display: boolean) {
  return function (this: CompileContext, token: Token) {
    // The node the math plugin makes for inline `$$...$$`, so its renderer
    // draws these too.
    this.enter(
      {
        type: "inlineMath",
        value: "",
        data: {
          hName: "code",
          hProperties: { className: ["language-math", "math-inline"] },
          hChildren: [],
          ...(display ? { display: true } : {}),
        },
      } as never,
      token,
    );
    this.buffer();
  };
}

function exitMath(this: CompileContext, token: Token) {
  const value = this.resume().trim();
  const node = this.stack[this.stack.length - 1] as unknown as {
    value: string;
    data: { hChildren: { type: "text"; value: string }[] };
  };
  this.exit(token);
  node.value = value;
  node.data.hChildren.push({ type: "text", value });
}

function mathData(this: CompileContext, token: Token) {
  this.config.enter.data.call(this, token);
  this.config.exit.data.call(this, token);
}

const fromMarkdown: FromMarkdownExtension = {
  enter: { chatInlineMath: enterMath(false), chatDisplayMath: enterMath(true) },
  exit: { chatInlineMath: exitMath, chatDisplayMath: exitMath, chatMathData: mathData },
};

type Node = {
  type: string;
  value?: string;
  children?: Node[];
  data?: Record<string, unknown>;
  position?: unknown;
};

const isDisplay = (node: Node) => node.type === "inlineMath" && node.data?.display === true;
const isBlank = (node: Node) =>
  node.type === "break" || (node.type === "text" && (node.value ?? "").trim() === "");

/** The block the math plugin makes for `$$` on its own lines. */
function displayBlock(node: Node): Node {
  const value = node.value ?? "";
  return {
    type: "math",
    value,
    position: node.position,
    data: {
      hName: "pre",
      hChildren: [
        {
          type: "element",
          tagName: "code",
          properties: { className: ["language-math", "math-display"] },
          children: [{ type: "text", value }],
        },
      ],
    },
  };
}

/** A paragraph cut at its display formulas: the text before, the formula, the text after. */
function splitParagraph(paragraph: Node): Node[] {
  const blocks: Node[] = [];
  let run: Node[] = [];
  const flush = () => {
    while (run.length && isBlank(run[0])) run.shift();
    while (run.length && isBlank(run[run.length - 1])) run.pop();
    if (run.length) {
      const first = run[0];
      const last = run[run.length - 1];
      if (first.type === "text") run[0] = { ...first, value: first.value?.trimStart() };
      if (last.type === "text") {
        run[run.length - 1] = { ...run[run.length - 1], value: run[run.length - 1].value?.trimEnd() };
      }
      blocks.push({ ...paragraph, children: run });
    }
    run = [];
  };
  for (const child of paragraph.children ?? []) {
    if (isDisplay(child)) {
      flush();
      blocks.push(displayBlock(child));
    } else {
      run.push(child);
    }
  }
  flush();
  return blocks;
}

// A display formula anywhere else (a heading, a table cell, inside emphasis)
// stays where it is and renders inline.
function liftDisplayMath(parent: Node): void {
  if (!parent.children) return;
  parent.children = parent.children.flatMap((child) => {
    if (child.type === "paragraph" && child.children?.some(isDisplay)) return splitParagraph(child);
    liftDisplayMath(child);
    return [child];
  });
}

/**
 * Remark plugin that reads `$...$`, `\(...\)` and `\[...\]` as math. It runs
 * beside the math plugin, whose renderer draws the nodes it makes.
 */
export function remarkMathDelimiters(this: { data(): unknown }) {
  const data = this.data() as {
    micromarkExtensions?: MicromarkExtension[];
    fromMarkdownExtensions?: FromMarkdownExtension[];
  };
  (data.micromarkExtensions ??= []).push(syntax);
  (data.fromMarkdownExtensions ??= []).push(fromMarkdown);
  return (tree: unknown) => liftDisplayMath(tree as Node);
}

/**
 * The text of a reply still being written, without a `$` it ends on.
 *
 * What that dollar is depends on what follows it: "$100-$" reads as a formula
 * until the "200" arrives, and would flash as one. It shows with the next
 * piece of text, or when the reply ends.
 */
export function holdTrailingDollar(text: string): string {
  return text.replace(/\$+$/, "");
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
// A line that ends the paragraph before it without a blank line between.
const BLOCK_START = /^ {0,3}(?:[-+*]\s|\d{1,9}[.)]\s|#{1,6}\s|>)/;

/**
 * The text of a reply still being written, with the closing bracket added to
 * a `\[` formula that is still open. The formula then draws as it grows, the
 * way a half-written `$$` block does; left open, it would show as text until
 * its end arrived. An opening bracket with nothing after it yet is left out.
 */
export function closeOpenDisplayMath(text: string): string {
  let open = -1;
  let filled = false;
  let fence: string | null = null;
  let codeTicks = 0;
  let dangling = false;
  let offset = 0;

  const lines = text.split("\n");
  // A line break the text ends on is not yet a blank line.
  if (lines.length > 1 && lines[lines.length - 1].trim() === "") lines.pop();
  for (const line of lines) {
    const start = offset;
    offset += line.length + 1;
    const marker = FENCE.exec(line)?.[1];
    if (fence) {
      if (marker && marker[0] === fence[0] && marker.length >= fence.length) fence = null;
      continue;
    }
    if (marker || line.trim() === "" || BLOCK_START.test(line)) {
      open = -1;
      codeTicks = 0;
      if (marker) {
        fence = marker;
        continue;
      }
      if (line.trim() === "") continue;
    }
    dangling = false;
    for (let i = 0; i < line.length; i += 1) {
      const char = line[i];
      if (codeTicks) {
        if (char !== "`") continue;
        let run = 1;
        while (line[i + run] === "`") run += 1;
        if (run === codeTicks) codeTicks = 0;
        i += run - 1;
      } else if (char === "\\") {
        const next = line[i + 1];
        if (next === undefined) dangling = true;
        else if (open === -1 && next === "[") {
          open = start + i;
          filled = false;
        } else if (open !== -1 && next === "]") open = -1;
        else if (open !== -1) filled = true;
        i += 1;
      } else if (open !== -1) {
        if (char !== " " && char !== "\t") filled = true;
      } else if (char === "`") {
        let run = 1;
        while (line[i + run] === "`") run += 1;
        codeTicks = run;
        i += run - 1;
      }
    }
  }

  if (open === -1 || fence) return text;
  if (!filled) return text.slice(0, open).trimEnd();
  // A backslash the text ends on may be half of the closing bracket.
  return `${dangling ? text.slice(0, -1) : text}\n\\]`;
}

/** The text of a reply still being written, as it is shown until the rest arrives. */
export function streamingMathText(text: string): string {
  return closeOpenDisplayMath(holdTrailingDollar(text));
}
