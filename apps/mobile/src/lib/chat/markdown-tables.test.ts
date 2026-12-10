import { describe, expect, it } from "vitest";
import { stackWideTables } from "./markdown-tables";

const wide = [
  "| Kriterium | Ultraschall | Tabs |",
  "| --- | --- | --- |",
  "| Wirkung | löst Belag | chemisch |",
  "| Kosten | einmalig | laufend |",
].join("\n");

describe("stackWideTables", () => {
  it("writes a table of three columns as one block per row", () => {
    expect(stackWideTables(wide)).toBe(
      [
        "**Wirkung**",
        "",
        "- **Ultraschall:** löst Belag",
        "- **Tabs:** chemisch",
        "",
        "**Kosten**",
        "",
        "- **Ultraschall:** einmalig",
        "- **Tabs:** laufend",
      ].join("\n"),
    );
  });

  it("keeps tables of one or two columns", () => {
    const narrow = "| Name | Wert |\n| --- | --- |\n| a | 1 |";
    expect(stackWideTables(narrow)).toBe(narrow);
    expect(stackWideTables("a | b\n-|-\n1 | 2")).toBe("a | b\n-|-\n1 | 2");
  });

  it("separates the blocks from the text around the table", () => {
    const result = stackWideTables(`Vergleich:\n${wide}\nDanach geht es weiter.`);
    expect(result.startsWith("Vergleich:\n\n**Wirkung**")).toBe(true);
    expect(result.endsWith("- **Tabs:** laufend\n\nDanach geht es weiter.")).toBe(true);
  });

  it("leaves tables inside code fences alone", () => {
    const fenced = `\`\`\`md\n${wide}\n\`\`\`\n\n~~~\n${wide}\n~~~`;
    expect(stackWideTables(fenced)).toBe(fenced);
  });

  it("handles rows without outer pipes, short rows and empty cells", () => {
    const loose = "A | B | C\n:-- | :-: | --:\nx | | z\ny |";
    expect(stackWideTables(loose)).toBe(
      ["**x**", "", "- **C:** z", "", "**y**"].join("\n"),
    );
  });

  it("keeps an escaped pipe inside a cell", () => {
    const piped = "| A | B | C |\n|---|---|---|\n| x \\| y | 1 | 2 |";
    expect(stackWideTables(piped)).toBe(
      ["**x \\| y**", "", "- **B:** 1", "- **C:** 2"].join("\n"),
    );
  });

  it("waits for the delimiter row while a reply is being written", () => {
    const partial = "| A | B | C |";
    expect(stackWideTables(partial)).toBe(partial);
    const headerOnly = "| A | B | C |\n| --- | --- | --- |";
    expect(stackWideTables(headerOnly)).toBe(headerOnly);
  });

  it("changes nothing without a table", () => {
    const plain = "Eine | Pipe im Text\n\n- Liste\n- Punkte";
    expect(stackWideTables(plain)).toBe(plain);
  });

  it("keeps links and citation marks in the cells", () => {
    const cited = "| A | B | C |\n|---|---|---|\n| [x](https://a.b) | y | z |";
    expect(stackWideTables(cited)).toContain("**[x](https://a.b)**");
  });
});
