import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// Base UI's `Menu.GroupLabel` reads its group's context and throws "error #31"
// outside one. The menu opens on a click, so no render test sees this: the
// whole page fell over to the error screen. The label must sit inside a
// `Menu.Group` or `Menu.RadioGroup`, as in SidebarClient.
const GROUPS = new Set(["Menu.Group", "Menu.RadioGroup", "Menu.CheckboxGroup"]);

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === "node_modules") return [];
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : [];
  });
}

function tagName(node: ts.Node): string | null {
  if (ts.isJsxElement(node)) return node.openingElement.tagName.getText();
  if (ts.isJsxSelfClosingElement(node)) return node.tagName.getText();
  return null;
}

/** Menu group labels with no group around them, as "file:line". */
function strayLabels(path: string): string[] {
  const text = readFileSync(path, "utf8");
  if (!text.includes("Menu.GroupLabel")) return [];
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const stray: string[] = [];
  const visit = (node: ts.Node, inGroup: boolean) => {
    const name = tagName(node);
    if (name === "Menu.GroupLabel" && !inGroup) {
      const { line } = file.getLineAndCharacterOfPosition(node.getStart());
      stray.push(`${path}:${line + 1}`);
    }
    const next = inGroup || (name !== null && GROUPS.has(name));
    ts.forEachChild(node, (child) => visit(child, next));
  };
  visit(file, false);
  return stray;
}

describe("menu group labels", () => {
  it("always sit inside a menu group", () => {
    const root = join(__dirname, "..");
    const found = ["components", "app", "spa"].flatMap((dir) => {
      try {
        return sources(join(root, dir)).flatMap(strayLabels);
      } catch {
        return [];
      }
    });
    expect(found.map((entry) => entry.replace(root + "/", ""))).toEqual([]);
  });

  it("notices a label outside a group", () => {
    const sample = "export const A = () => <Menu.Popup><Menu.GroupLabel>x</Menu.GroupLabel><Menu.RadioGroup><Menu.GroupLabel>y</Menu.GroupLabel></Menu.RadioGroup></Menu.Popup>;";
    const file = ts.createSourceFile("a.tsx", sample, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const labels: boolean[] = [];
    const visit = (node: ts.Node, inGroup: boolean) => {
      const name = tagName(node);
      if (name === "Menu.GroupLabel") labels.push(inGroup);
      const next = inGroup || (name !== null && GROUPS.has(name));
      ts.forEachChild(node, (child) => visit(child, next));
    };
    visit(file, false);
    expect(labels).toEqual([false, true]);
  });
});
