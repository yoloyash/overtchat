import { describe, expect, it } from "vitest";
import { isNumericColumn, readTable, shownText, tableBlocks, type ParsedTable } from "./markdown-tables";

const prices = [
  "| Shop | Artikel | Versand | Gesamt |",
  "| --- | --- | --: | --: |",
  "| baby-garage.de (Vorkasse) | 49,99 € | 4,99 € | **52,48 €** |",
  "| baby-online-kaufhaus.de | 46,99 € | 10,00 € | 56,99 € |",
].join("\n");

/** The table inside the first `table-wrap` fence of a rewritten text. */
function tableIn(markdown: string): ParsedTable {
  const match = /^(`+)table-wrap\n(.*)\n\1$/m.exec(markdown);
  const table = match && readTable("table-wrap", match[2]);
  if (!table) throw new Error(`no table block in ${markdown}`);
  return table;
}

describe("tableBlocks", () => {
  it("rewrites a table as a fenced block that holds the parsed table", () => {
    const result = tableBlocks(prices);
    expect(result.startsWith("```table-wrap\n")).toBe(true);
    expect(result.endsWith("\n```")).toBe(true);
    expect(tableIn(result)).toEqual({
      header: ["Shop", "Artikel", "Versand", "Gesamt"],
      align: [null, null, "right", "right"],
      rows: [
        ["baby-garage.de (Vorkasse)", "49,99 €", "4,99 €", "**52,48 €**"],
        ["baby-online-kaufhaus.de", "46,99 €", "10,00 €", "56,99 €"],
      ],
    });
  });

  it("reads all three alignments from the delimiter row", () => {
    const table = tableIn(tableBlocks("| a | b | c |\n| :-- | :-: | --: |\n| 1 | 2 | 3 |"));
    expect(table.align).toEqual(["left", "center", "right"]);
  });

  it("separates the block from the text around the table", () => {
    const result = tableBlocks(`Vergleich:\n${prices}\nDanach geht es weiter.`);
    expect(result.startsWith("Vergleich:\n\n```table-wrap\n")).toBe(true);
    expect(result.endsWith("\n```\n\nDanach geht es weiter.")).toBe(true);
  });

  it("rewrites every table of a reply", () => {
    const result = tableBlocks(`${prices}\n\nText\n\n| a | b |\n|---|---|\n| 1 | 2 |`);
    expect(result.match(/table-wrap/g)).toHaveLength(2);
  });

  it("fills short rows and empty cells to the header's width", () => {
    const table = tableIn(tableBlocks("Name | Wert | Einheit\n:-- | --: | --\nx | |\ny |"));
    expect(table.rows).toEqual([
      ["x", "", ""],
      ["y", "", ""],
    ]);
  });

  it("keeps an escaped pipe inside a cell", () => {
    const table = tableIn(tableBlocks("| a | b |\n|---|---|\n| x \\| y | 1 |"));
    expect(table.rows[0]).toEqual(["x | y", "1"]);
  });

  it("uses a longer fence when a cell holds backticks", () => {
    const result = tableBlocks("| a | b |\n|---|---|\n| ```x``` | 1 |");
    expect(result.startsWith("````table-wrap\n")).toBe(true);
    expect(tableIn(result).rows[0][0]).toBe("```x```");
  });

  it("leaves tables inside code fences alone", () => {
    const fenced = `\`\`\`md\n${prices}\n\`\`\`\n\n~~~\n${prices}\n~~~`;
    expect(tableBlocks(fenced)).toBe(fenced);
  });

  it("does not end a long fence at a shorter example fence", () => {
    const fenced = `\`\`\`\`md\n\`\`\`\n${prices}\n\`\`\`\n\`\`\`\``;
    expect(tableBlocks(fenced)).toBe(fenced);
    expect(tableIn(tableBlocks(`${fenced}\n\n${prices}`)).header[0]).toBe("Shop");
  });

  it("leaves a mismatched header and an indented code example alone", () => {
    for (const source of ["a | b | c\n---|---\n1 | 2", "    a | b\n    ---|---\n    1 | 2"]) {
      expect(tableBlocks(source)).toBe(source);
    }
  });

  it("waits for the delimiter row and for a first row while a reply is being written", () => {
    for (const partial of ["| A | B |", "| A | B |\n| --- | --- |"]) {
      expect(tableBlocks(partial)).toBe(partial);
    }
  });

  it("leaves one column, a pipe in a sentence and a text without a table alone", () => {
    for (const text of ["| a |\n|---|\n| 1 |", "Eine | Pipe im Text\n\n- Liste", "Nur Text"]) {
      expect(tableBlocks(text)).toBe(text);
    }
  });
});

describe("readTable", () => {
  it("reads only a table-wrap fence", () => {
    const json = JSON.stringify({ header: ["a"], align: [null], rows: [["1"]] });
    expect(readTable("table-wrap", json)?.rows).toEqual([["1"]]);
    expect(readTable(" Table-Wrap ", json)).not.toBeNull();
    expect(readTable("json", json)).toBeNull();
  });

  it("refuses damaged content", () => {
    for (const item of [
      { header: ["Shop"], align: ["invalid"], rows: [["A"]] },
      { header: ["Shop"], align: [], rows: [["A"]] },
      { header: ["Shop"], align: [null], rows: [["A", "B"]] },
    ]) {
      expect(readTable("table-wrap", JSON.stringify(item))).toBeNull();
    }
    for (const code of ["", "not json", "[]", "{}", '{"header":[1],"align":[],"rows":[]}', '{"header":["a"],"align":[],"rows":[1]}']) {
      expect(readTable("table-wrap", code)).toBeNull();
    }
  });
});

describe("columns", () => {
  const table: ParsedTable = {
    header: ["Shop", "Preis", "Hinweis"],
    align: [null, null, null],
    rows: [
      ["BabyOne", "44,99 €", "frei ab 50 €"],
      ["reer.de", "49,99 €", "[AGB](https://a.b)"],
    ],
  };

  it("finds the columns that hold numbers", () => {
    expect(isNumericColumn(table, 0)).toBe(false);
    expect(isNumericColumn(table, 1)).toBe(true);
    expect(isNumericColumn(table, 2)).toBe(false);
  });

  it("counts a link by its label and drops emphasis marks", () => {
    expect(shownText("[AGB](https://example.org/a/long/path)")).toBe("AGB");
    expect(shownText("**52,48 €**")).toBe("52,48 €");
  });
});
