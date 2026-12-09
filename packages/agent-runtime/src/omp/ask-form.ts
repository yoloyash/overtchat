import { type DefaultTreeAdapterMap, parse } from "parse5";
import type { AgentInteractionValue } from "@overtchat/agent-bridge";

/**
 * Oh My Pi's `ask` tool sends one HTML `<form>` as an `extension_ui_request`
 * with `method: "form"` and answers it with `{ data: { name: value } }`.
 *
 * This reads the form the way Oh My Pi does (`tools/html-form/parse.ts` and
 * `data.ts` in `@oh-my-pi/pi-coding-agent`), because Oh My Pi checks the answer
 * against its own reading and rejects a name or option value it did not find.
 * Each named control becomes one field of the question card; the text around
 * it becomes that field's description. Pictures and diagrams are left out.
 */

type Node = DefaultTreeAdapterMap["node"];
type Element = DefaultTreeAdapterMap["element"];

type Option = { value: string; label: string; checked: boolean; disabled: boolean };

type ChoiceField = {
  kind: "choice";
  name: string;
  /** Checkbox group or `<select multiple>`. */
  multi: boolean;
  select: boolean;
  /** Oh My Pi accepts one typed answer beside the options. */
  other: boolean;
  label: string;
  options: Option[];
  required: boolean;
};

type TextField = {
  kind: "text";
  name: string;
  type: string;
  label: string;
  value: string;
  placeholder: string;
  required: boolean;
};

type Field = ChoiceField | TextField;

type Block =
  | { kind: "text"; text: string }
  /** A list, table or preformatted block: context, never a question. */
  | { kind: "context"; text: string }
  | { kind: "picture"; alt: string }
  | { kind: "field"; field: Field; optionsEnd?: number };

type Section = { title: string; blocks: Block[] };

/** One yes/no card of a `<booldeck>`. */
type Card = { name: string; blocks: Block[]; yes: string; no: string };

type Form = {
  sections: Section[];
  fields: Field[];
  cards: Card[];
};

const SKIPPED = new Set(["button", "head", "iframe", "link", "meta", "noscript", "script", "style", "template", "title"]);
const BLOCK = new Set([
  "address", "article", "aside", "blockquote", "dd", "details", "div", "dl", "dt",
  "figure", "figcaption", "footer", "header", "li", "main", "nav", "p", "section",
]);
const HEADING = new Set(["h1", "h2", "h3", "h4", "h5", "h6", "summary"]);
const CONTROLS = new Set(["input", "select", "textarea"]);
const IGNORED_INPUTS = new Set(["button", "file", "image", "reset", "submit"]);

function isElement(node: Node): node is Element {
  return "tagName" in node;
}

function isText(node: Node): node is DefaultTreeAdapterMap["textNode"] {
  return node.nodeName === "#text";
}

function childrenOf(node: Node): Node[] {
  // A <template> keeps its children in `content`; it is skipped anyway.
  return "childNodes" in node ? node.childNodes : [];
}

function elementsOf(node: Node): Element[] {
  return childrenOf(node).filter(isElement);
}

function attr(element: Element, name: string): string | undefined {
  return element.attrs.find((item) => item.name === name)?.value;
}

function hasAttr(element: Element, name: string): boolean {
  return element.attrs.some((item) => item.name === name);
}

function descendants(node: Node, match: (element: Element) => boolean, found: Element[] = []): Element[] {
  for (const child of elementsOf(node)) {
    if (match(child)) found.push(child);
    descendants(child, match, found);
  }
  return found;
}

function closest(element: Element, tag: string): Element | undefined {
  let current: Node | null = element;
  while (current) {
    if (isElement(current) && current.tagName === tag) return current;
    current = "parentNode" in current ? current.parentNode : null;
  }
  return undefined;
}

function contains(ancestor: Element, element: Element): boolean {
  let current: Node | null = element;
  while (current) {
    if (current === ancestor) return true;
    current = "parentNode" in current ? current.parentNode : null;
  }
  return false;
}

function textContent(node: Node): string {
  return childrenOf(node).map((child) => (isText(child) ? child.value : textContent(child))).join("");
}

/** Whitespace as HTML lays it out: runs are one space, and only `<br>` breaks a line. */
function normalize(text: string): string {
  return text.replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").trim();
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function pictureAlt(svg: Element): string {
  const label = attr(svg, "aria-label");
  if (label) return label.trim();
  const title = elementsOf(svg).find((child) => child.tagName === "title");
  return title ? oneLine(textContent(title)) : "";
}

function isMermaid(pre: Element): boolean {
  const children = elementsOf(pre);
  const code = children.length === 1 && children[0]!.tagName === "code" ? children[0] : undefined;
  const classes = `${attr(pre, "class") ?? ""} ${code ? (attr(code, "class") ?? "") : ""}`;
  return /(?:^|\s)(?:language-)?mermaid(?:\s|$)/i.test(classes);
}

function sideLabel(element: Element, name: "yes" | "no"): string | undefined {
  return oneLine(attr(element, name) ?? "") || undefined;
}

/** Visible text of `element`, skipping controls: their label is the text around them. */
function textOf(element: Element): string {
  let text = "";
  const visit = (node: Node): void => {
    if (isText(node)) {
      text += node.value;
      return;
    }
    if (!isElement(node)) return;
    const tag = node.tagName;
    if (SKIPPED.has(tag) || CONTROLS.has(tag) || tag === "svg") return;
    if (tag === "br") {
      text += "\n";
      return;
    }
    if (tag === "img") {
      text += attr(node, "alt") ?? "";
      return;
    }
    if (BLOCK.has(tag) || HEADING.has(tag)) text += " ";
    for (const child of childrenOf(node)) visit(child);
  };
  for (const child of childrenOf(element)) visit(child);
  return normalize(text);
}

class FormReader {
  private readonly sections: Section[] = [];
  private readonly fields: Field[] = [];
  private readonly cards: Card[] = [];
  /** Inside a `<card>`: content only, no controls and no sections. */
  private inCard = false;
  /** Radio and checkbox groups by type and name, with where their first option sits. */
  private readonly groups = new Map<
    string,
    { field: ChoiceField; section: Section; block: Extract<Block, { kind: "field" }> }
  >();
  private readonly labelFor = new Map<string, Element>();
  private section: Section = { title: "", blocks: [] };
  private inline = "";
  private fieldsetDepth = 0;

  constructor(private readonly root: Node) {
    this.sections.push(this.section);
  }

  read(): Form {
    const ids = new Set<string>();
    for (const control of descendants(this.root, (element) => CONTROLS.has(element.tagName))) {
      const id = attr(control, "id");
      if (id) ids.add(id);
    }
    for (const label of descendants(this.root, (element) => element.tagName === "label")) {
      const target = attr(label, "for");
      if (target && ids.has(target) && !this.labelFor.has(target)) this.labelFor.set(target, label);
    }
    this.walkChildren(this.root);
    this.flush();
    for (const field of this.fields) {
      if (field.kind !== "choice" || field.select || field.options.length < 2) continue;
      field.other = !field.options.some((option) => /^\s*other\b/i.test(option.label));
    }
    return {
      sections: this.sections.filter((section) => section.blocks.length > 0 || section.title),
      fields: this.fields,
      cards: this.cards,
    };
  }

  private walkChildren(node: Node): void {
    for (const child of childrenOf(node)) this.walk(child);
  }

  private walk(node: Node): void {
    if (isText(node)) {
      this.inline += node.value;
      return;
    }
    if (!isElement(node)) return;
    const tag = node.tagName;
    if (SKIPPED.has(tag)) return;
    switch (tag) {
      case "br":
        this.inline += "\n";
        return;
      case "hr":
        this.flush();
        return;
      case "input":
      case "select":
      case "textarea":
        this.control(node, "");
        return;
      case "label":
        this.label(node);
        return;
      case "fieldset":
        // A card has no sections: its fieldset is a plain block.
        if (this.inCard) break;
        this.fieldset(node);
        return;
      case "booldeck":
        if (!this.inCard) this.deck(node);
        return;
      case "card":
        // A card inside a card is a card of its deck on its own.
        if (this.inCard) return;
        break;
      case "ul":
      case "ol":
        this.list(node, tag === "ol");
        return;
      case "pre": {
        this.flush();
        const text = textContent(node);
        this.section.blocks.push({
          kind: "context",
          text: isMermaid(node) ? text.trim() : text.replace(/^\n/, "").trimEnd(),
        });
        return;
      }
      case "table":
        this.table(node);
        return;
      case "img":
        if (!attr(node, "src")?.trim()) return;
        this.flush();
        this.section.blocks.push({ kind: "picture", alt: (attr(node, "alt") ?? "").trim() });
        return;
      case "svg":
        this.flush();
        this.section.blocks.push({ kind: "picture", alt: pictureAlt(node) });
        return;
    }
    if (BLOCK.has(tag) || HEADING.has(tag) || tag === "legend" || tag === "fieldset") {
      this.flush();
      this.walkChildren(node);
      this.flush();
      return;
    }
    this.walkChildren(node);
  }

  private deck(deck: Element): void {
    this.flush();
    const yes = sideLabel(deck, "yes") ?? "Yes";
    const no = sideLabel(deck, "no") ?? "No";
    const outer = this.section;
    this.inCard = true;
    for (const card of descendants(deck, (element) => element.tagName === "card")) {
      this.section = { title: "", blocks: [] };
      this.walkChildren(card);
      this.flush();
      this.cards.push({
        name: attr(card, "name") ?? "",
        blocks: this.section.blocks,
        yes: sideLabel(card, "yes") ?? yes,
        no: sideLabel(card, "no") ?? no,
      });
    }
    this.inCard = false;
    this.section = outer;
  }

  /** Emit buffered inline content as a text block. */
  private flush(): void {
    const text = normalize(this.inline);
    this.inline = "";
    if (text) this.section.blocks.push({ kind: "text", text });
  }

  private label(label: Element): void {
    const controls = descendants(label, (element) => CONTROLS.has(element.tagName));
    if (controls.length === 0) {
      const target = attr(label, "for");
      if (target && this.labelFor.get(target) === label) return;
      this.walkChildren(label);
      return;
    }
    this.flush();
    const text = textOf(label);
    for (const control of controls) this.control(control, text);
  }

  private fieldset(fieldset: Element): void {
    this.flush();
    const legend = elementsOf(fieldset).find((child) => child.tagName === "legend");
    if (this.fieldsetDepth > 0) {
      // Nested fieldsets stay in the outer section; their legend becomes a heading.
      if (legend) this.walk(legend);
    } else {
      this.startSection(legend ? textOf(legend) : "");
    }
    this.fieldsetDepth += 1;
    for (const child of childrenOf(fieldset)) {
      if (child !== legend) this.walk(child);
    }
    this.flush();
    this.fieldsetDepth -= 1;
    if (this.fieldsetDepth === 0) this.startSection("");
  }

  private startSection(title: string): void {
    if (this.section.blocks.length === 0 && !this.section.title) {
      this.section.title = title;
      return;
    }
    this.section = { title, blocks: [] };
    this.sections.push(this.section);
  }

  private list(list: Element, ordered: boolean): void {
    this.flush();
    if (descendants(list, (element) => CONTROLS.has(element.tagName)).length > 0) {
      // A list of controls is layout, not content.
      this.walkChildren(list);
      this.flush();
      return;
    }
    const items = elementsOf(list)
      .filter((child) => child.tagName === "li")
      .map(textOf)
      .filter(Boolean);
    if (items.length === 0) return;
    this.section.blocks.push({
      kind: "context",
      text: items.map((item, index) => `${ordered ? `${index + 1}.` : "-"} ${item}`).join("\n"),
    });
  }

  private table(table: Element): void {
    this.flush();
    const rows = descendants(table, (element) => element.tagName === "tr").filter(
      (row) => closest(row, "table") === table,
    );
    const cellsOf = (row: Element) =>
      elementsOf(row).filter((cell) => cell.tagName === "td" || cell.tagName === "th");
    const hasControl = (element: Element) =>
      descendants(element, (child) => CONTROLS.has(child.tagName)).length > 0;
    if (!hasControl(table)) {
      const cells = rows.map((row) => cellsOf(row).map(textOf));
      if (cells.some((row) => row.length > 0)) {
        this.section.blocks.push({ kind: "context", text: cells.map((row) => row.join(" | ")).join("\n") });
      }
      return;
    }
    // A table of controls: each row's text becomes a line and each unlabeled
    // control borrows its column header as its label.
    let header: string[] = [];
    for (const row of rows) {
      const cells = cellsOf(row);
      if (cells.every((cell) => cell.tagName === "th") && !hasControl(row)) {
        header = cells.map(textOf);
        continue;
      }
      const text = cells
        .filter((cell) => !hasControl(cell))
        .map(textOf)
        .filter(Boolean)
        .join(" · ");
      if (text) this.section.blocks.push({ kind: "text", text });
      cells.forEach((cell, column) => {
        for (const control of descendants(cell, (element) => CONTROLS.has(element.tagName))) {
          const own = closest(control, "label");
          const label = own && contains(cell, own) ? textOf(own) : textOf(cell);
          this.control(control, label || (header[column] ?? ""));
        }
      });
    }
  }

  /** Label of a control outside any wrapping `<label>`: `<label for>`, then `aria-label`, `title`. */
  private detachedLabel(control: Element): string {
    const id = attr(control, "id");
    const label = id ? this.labelFor.get(id) : undefined;
    if (label) return textOf(label);
    return normalize(attr(control, "aria-label") ?? attr(control, "title") ?? "");
  }

  private control(control: Element, wrapping: string): void {
    this.flush();
    if (this.inCard) return;
    const label = wrapping || this.detachedLabel(control);
    const name = attr(control, "name") ?? "";
    const required = hasAttr(control, "required");
    const tag = control.tagName;
    if (tag === "select") {
      const multi = hasAttr(control, "multiple");
      const options = descendants(control, (element) => element.tagName === "option").map((option) => {
        // The text Oh My Pi takes an option's value from when `value` is absent.
        const text = oneLine(textContent(option));
        return {
          value: attr(option, "value") ?? text,
          label: text,
          checked: hasAttr(option, "selected"),
          disabled: hasAttr(option, "disabled"),
        };
      });
      // A single select always has a selection: the first enabled option unless one is marked.
      if (!multi && !options.some((option) => option.checked)) {
        const first = options.find((option) => !option.disabled);
        if (first) first.checked = true;
      }
      this.addField({ kind: "choice", name, multi, select: true, other: false, label, options, required });
      return;
    }
    const nameLabel = name.replace(/[_-]+/g, " ");
    if (tag === "textarea") {
      this.addField({
        kind: "text",
        name,
        type: "textarea",
        label: label || nameLabel,
        value: textContent(control).replace(/^\r?\n/, ""),
        placeholder: oneLine(attr(control, "placeholder") ?? ""),
        required,
      });
      return;
    }
    const type = (attr(control, "type") ?? "text").toLowerCase();
    // Oh My Pi submits hidden inputs itself.
    if (IGNORED_INPUTS.has(type) || type === "hidden") return;
    const value = attr(control, "value");
    if (type === "radio" || type === "checkbox") {
      const option = {
        value: value ?? "on",
        label: label || (value ?? name),
        checked: hasAttr(control, "checked"),
        disabled: hasAttr(control, "disabled"),
      };
      const key = `${type}\0${name}`;
      const group = this.groups.get(key);
      if (group) {
        group.field.options.push(option);
        group.field.required ||= required;
        if (group.section === this.section && this.section.blocks.at(-1) !== group.block) {
          group.block.optionsEnd = this.section.blocks.length;
        }
        return;
      }
      const field: ChoiceField = {
        kind: "choice",
        name,
        multi: type === "checkbox",
        select: false,
        other: false,
        label: "",
        options: [option],
        required,
      };
      this.groups.set(key, { field, section: this.section, block: this.addField(field) });
      return;
    }
    this.addField({
      kind: "text",
      name,
      type,
      label: label || nameLabel,
      value: value ?? "",
      placeholder: oneLine(attr(control, "placeholder") ?? ""),
      required,
    });
  }

  private addField(field: Field): Extract<Block, { kind: "field" }> {
    const block: Extract<Block, { kind: "field" }> = { kind: "field", field };
    this.fields.push(field);
    this.section.blocks.push(block);
    return block;
  }
}

/** Content outside the first `<form>` is ignored when the HTML has one. */
function readForm(html: string): Form {
  const document = parse(html);
  const form = descendants(document, (element) => element.tagName === "form")[0];
  return new FormReader(form ?? document).read();
}

function blockText(block: Block): string {
  return block.kind === "text" || block.kind === "context" ? block.text : "";
}

/**
 * The question each field answers: its own label, else the text right before
 * it, else its section title, else a lone option's label, else its name.
 */
function fieldQuestions(form: Form): Map<Field, string> {
  const questions = new Map<Field, string>();
  for (const section of form.sections) {
    let caption = "";
    for (const block of section.blocks) {
      if (block.kind !== "field") {
        caption = block.kind === "text" ? block.text : "";
        continue;
      }
      const field = block.field;
      const lone = field.kind === "choice" && field.options.length === 1 ? field.options[0]!.label : "";
      questions.set(field, oneLine(field.label || caption || section.title || lone || field.name));
      caption = "";
    }
  }
  return questions;
}

/**
 * The form text each named field carries when the form is asked one field at
 * a time: what comes since the previous named field and text between the
 * field's own options. Text that already is the field's question is left out.
 * `after` is the text that follows the last named field.
 */
function fieldContexts(form: Form, questions: Map<Field, string>): { contexts: Map<Field, string>; after: string } {
  const parts = new Map<Field, string[]>();
  let pending: string[] = [];
  for (const section of form.sections) {
    if (section.title) pending.push(section.title);
    let owner: string[] | undefined;
    let ownerEnd = 0;
    for (const [index, block] of section.blocks.entries()) {
      if (block.kind === "field") {
        if (!block.field.name) continue;
        const question = questions.get(block.field);
        const own = pending.filter((part) => oneLine(part) !== question);
        parts.set(block.field, own);
        pending = [];
        owner = own;
        const end = block.optionsEnd ?? 0;
        const intervening = section.blocks.some(
          (later, at) => at > index && at < end && later.kind === "field" && later.field.name,
        );
        ownerEnd = intervening ? 0 : end;
        continue;
      }
      const text = blockText(block);
      if (!text.trim()) continue;
      if (owner && index < ownerEnd) owner.push(text);
      else pending.push(text);
    }
  }
  const contexts = new Map<Field, string>();
  for (const [field, own] of parts) contexts.set(field, own.join("\n\n"));
  return { contexts, after: parts.size > 0 ? pending.join("\n\n") : "" };
}

/** Whether Oh My Pi takes an array for the field (checkbox group, multi-select) instead of one value. */
function takesArray(field: ChoiceField): boolean {
  return field.multi && field.options.length > 1;
}

type CardField = {
  id: string;
  label: string;
  description?: string;
  type: "text" | "number" | "boolean" | "select" | "multiselect";
  required: boolean;
  secret: boolean;
  allowOther: boolean;
  placeholder?: string;
  options: Array<{ value: string; label: string }>;
  defaultValue?: AgentInteractionValue;
};

type FormValue = string | number | boolean | string[];

/** One question of the card and how its answer becomes the form's value. */
type Question = {
  field: CardField;
  /** The form control's name; absent for a question that submits nothing. */
  name?: string;
  value(answer: AgentInteractionValue | undefined): FormValue | undefined;
};

function tabLabel(name: string): string {
  const text = name.replace(/[_-]+/g, " ").trim();
  return text ? text[0]!.toUpperCase() + text.slice(1) : name;
}

/** Parts in order, blank-line separated, each shown once. */
function joined(...parts: string[]): string {
  return parts.filter((part, index) => part && parts.indexOf(part) === index).join("\n\n");
}

function choiceQuestion(field: ChoiceField, question: string, context: string): Question | null {
  const seen = new Set<string>();
  // An option with no value answers nothing, and a repeated value is one answer.
  const options = field.options.filter((option) => {
    if (option.disabled || option.value === "" || seen.has(option.value)) return false;
    seen.add(option.value);
    return true;
  });
  if (options.length === 0) return null;
  const base = {
    id: field.name,
    label: tabLabel(field.name),
    required: field.required,
    secret: false,
    allowOther: field.other,
  };
  const only = field.options.length === 1 && !field.select ? options[0] : undefined;
  if (only) {
    // A lone checkbox is a yes/no question: checked gives its value, unchecked nothing.
    return {
      name: field.name,
      field: {
        ...base,
        description: joined(context, question, only.label),
        type: "boolean",
        allowOther: false,
        options: [],
        defaultValue: only.checked,
      },
      value: (answer) => (answer === true ? only.value : undefined),
    };
  }
  const cardOptions = options.map((option) => ({ value: option.value, label: oneLine(option.label) || option.value }));
  const checked = options.filter((option) => option.checked).map((option) => option.value);
  const description = joined(context, question);
  if (takesArray(field)) {
    return {
      name: field.name,
      field: {
        ...base,
        description,
        type: "multiselect",
        options: cardOptions,
        ...(checked.length ? { defaultValue: checked } : {}),
      },
      value(answer) {
        if (!Array.isArray(answer)) return undefined;
        // Oh My Pi takes each option once and at most one typed answer.
        const values = [...new Set(answer)].filter((value) => seen.has(value));
        const typed = field.other ? answer.find((value) => !seen.has(value) && value.trim()) : undefined;
        return typed ? [...values, typed] : values;
      },
    };
  }
  return {
    name: field.name,
    field: {
      ...base,
      description,
      type: "select",
      options: cardOptions,
      ...(checked[0] !== undefined ? { defaultValue: checked[0] } : {}),
    },
    value(answer) {
      if (typeof answer !== "string" || !answer.trim()) return undefined;
      return seen.has(answer) || field.other ? answer : undefined;
    },
  };
}

function textQuestion(field: TextField, question: string, context: string): Question {
  const numeric = field.type === "number" || field.type === "range";
  const preset = numeric && field.value.trim() !== "" ? Number(field.value) : undefined;
  return {
    name: field.name,
    field: {
      id: field.name,
      label: tabLabel(field.name),
      description: joined(context, question),
      type: numeric ? "number" : "text",
      required: field.required,
      secret: field.type === "password",
      allowOther: false,
      ...(field.placeholder ? { placeholder: field.placeholder } : {}),
      options: [],
      ...(numeric
        ? preset !== undefined && Number.isFinite(preset)
          ? { defaultValue: preset }
          : {}
        : field.value
          ? { defaultValue: field.value }
          : {}),
    },
    value(answer) {
      if (typeof answer === "string") return answer;
      return numeric && typeof answer === "number" && Number.isFinite(answer) ? answer : undefined;
    },
  };
}

function cardQuestion(card: Card, intro: string): Question {
  const title = card.blocks.findIndex((block) => block.kind === "text");
  const picture = card.blocks.find((block) => block.kind === "picture" && block.alt);
  const question =
    title >= 0
      ? oneLine(blockText(card.blocks[title]!))
      : picture?.kind === "picture"
        ? oneLine(picture.alt)
        : card.name;
  const context = card.blocks
    .filter((_, index) => index !== title)
    .map(blockText)
    .filter((text) => text.trim());
  return {
    name: card.name,
    field: {
      id: card.name,
      label: tabLabel(card.name),
      description: joined(intro, ...context, question),
      type: "select",
      // A card may be skipped: Oh My Pi leaves a skipped card out of the answer.
      required: false,
      secret: false,
      allowOther: false,
      options: [
        { value: "true", label: card.yes },
        { value: "false", label: card.no },
      ],
    },
    value: (answer) => (answer === "true" ? true : answer === "false" ? false : undefined),
  };
}

const CONTINUE = "continue";

export type OmpAskForm = {
  /** Fields of the `interaction_request` the question card draws. */
  fields: CardField[];
  /** A short name for the request and, for one question, the question itself. */
  title: string;
  message: string;
  /** The `data` Oh My Pi expects for the card's answers. */
  data(values: Record<string, AgentInteractionValue>): Record<string, FormValue>;
};

/** Reads the HTML of an Oh My Pi `form` request as question-card fields. */
export function parseOmpAskForm(html: string): OmpAskForm {
  const form = readForm(html);
  const questions = fieldQuestions(form);
  const { contexts, after } = fieldContexts(form, questions);
  const asked: Question[] = [];
  const names = new Set<string>();
  // One answer serves every control of a name, so the first one asks for it.
  for (const field of form.fields) {
    if (!field.name || names.has(field.name)) continue;
    const question = questions.get(field) ?? field.name;
    const context = contexts.get(field) ?? "";
    const next = field.kind === "choice" ? choiceQuestion(field, question, context) : textQuestion(field, question, context);
    if (!next) continue;
    names.add(field.name);
    asked.push(next);
  }
  const lastField = asked.at(-1)?.field;
  if (lastField && after) lastField.description = joined(lastField.description ?? "", after);
  // Text outside the cards of a deck is shown with its first card.
  let intro = form.sections
    .flatMap((section) => [section.title, ...section.blocks.map(blockText)])
    .filter((text) => text.trim())
    .join("\n\n");
  const fieldCount = asked.length;
  for (const card of form.cards) {
    if (!card.name || names.has(card.name)) continue;
    names.add(card.name);
    asked.push(cardQuestion(card, fieldCount === 0 ? intro : ""));
    intro = "";
  }
  if (asked.length === 0) {
    // A form with nothing to answer still needs a reply: Continue submits it empty.
    asked.push({
      field: {
        id: CONTINUE,
        label: "Continue",
        ...(intro ? { description: intro } : {}),
        type: "select",
        required: true,
        secret: false,
        allowOther: false,
        options: [{ value: CONTINUE, label: "Continue" }],
      },
      value: () => undefined,
    });
  }
  const first = asked[0]!.field;
  return {
    fields: asked.map((question) => question.field),
    title: asked.length === 1 ? first.label : "Oh My Pi needs your input",
    message:
      asked.length === 1
        ? (first.description ?? first.label)
        : "Answer the following questions to continue.",
    data(values) {
      const entries = asked.flatMap((question): Array<[string, FormValue]> => {
        if (!question.name) return [];
        const answer = Object.hasOwn(values, question.field.id) ? values[question.field.id] : undefined;
        const value = question.value(answer);
        return value === undefined ? [] : [[question.name, value]];
      });
      // fromEntries defines own keys, so a control named `__proto__` stays a field.
      return Object.fromEntries(entries);
    },
  };
}
