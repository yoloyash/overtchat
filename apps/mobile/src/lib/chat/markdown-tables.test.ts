import { describe, expect, it } from "vitest";
import { stackWideTables } from "./markdown-tables";

// Long values: a labelled list under each row's title.
const wide = [
  "| Kriterium | Ultraschallgerät | Reinigungstabs |",
  "| --- | --- | --- |",
  "| Wirkung | löst Belag auch in Ritzen und Ecken | chemisch, je nach Tablette unterschiedlich |",
  "| Kosten | einmalige Geräteanschaffung | laufende Kosten pro Anwendung |",
].join("\n");

// Short values, but too many characters for one screen: one line per row.
const prices = [
  "| Shop | Artikel | Versand | Gesamt |",
  "| --- | --- | --- | --- |",
  "| baby-garage.de (Vorkasse) | 49,99 € | 4,99 € | **52,48 €** |",
  "| baby-online-kaufhaus.de | 46,99 € | 10,00 € | 56,99 € |",
].join("\n");

describe("stackWideTables", () => {
  it("writes a table that is too wide as a labelled list per row when the values are long", () => {
    expect(stackWideTables(wide)).toBe(
      [
        "**Wirkung**",
        "",
        "- **Ultraschallgerät:** löst Belag auch in Ritzen und Ecken",
        "- **Reinigungstabs:** chemisch, je nach Tablette unterschiedlich",
        "",
        "**Kosten**",
        "",
        "- **Ultraschallgerät:** einmalige Geräteanschaffung",
        "- **Reinigungstabs:** laufende Kosten pro Anwendung",
      ].join("\n"),
    );
  });

  it("puts short values on one line under the row's title", () => {
    expect(stackWideTables(prices)).toBe(
      [
        "**baby-garage.de (Vorkasse)**",
        "Artikel: 49,99 € · Versand: 4,99 € · Gesamt: **52,48 €**",
        "",
        "**baby-online-kaufhaus.de**",
        "Artikel: 46,99 € · Versand: 10,00 € · Gesamt: 56,99 €",
      ].join("\n"),
    );
  });

  it("keeps a table that fits the screen, however many columns it has", () => {
    const small = "| Plan | Ergo | DeepSeek |\n| --- | --- | --- |\n| Go | 118 | 810 |\n| Big | 1,2 | 8,1 |";
    expect(stackWideTables(small)).toBe(small);
    const narrow = "| Name | Wert |\n| --- | --- |\n| a | 1 |";
    expect(stackWideTables(narrow)).toBe(narrow);
    expect(stackWideTables("a | b\n-|-\n1 | 2")).toBe("a | b\n-|-\n1 | 2");
  });

  it("counts a link by its label and not by its address", () => {
    const linked = [
      "| Quelle | Preis | Stand |",
      "| --- | --- | --- |",
      "| [AGB](https://example.org/a/very/long/path/that/never/shows) | 4,99 € | heute |",
    ].join("\n");
    expect(stackWideTables(linked)).toBe(linked);
  });

  it("separates the blocks from the text around the table", () => {
    const result = stackWideTables(`Vergleich:\n${wide}\nDanach geht es weiter.`);
    expect(result.startsWith("Vergleich:\n\n**Wirkung**")).toBe(true);
    expect(result.endsWith("laufende Kosten pro Anwendung\n\nDanach geht es weiter.")).toBe(true);
  });

  it("leaves tables inside code fences alone", () => {
    const fenced = `\`\`\`md\n${wide}\n\`\`\`\n\n~~~\n${wide}\n~~~`;
    expect(stackWideTables(fenced)).toBe(fenced);
  });

  it("handles rows without outer pipes, short rows and empty cells", () => {
    const loose = [
      "Kriterium | Ultraschallgerät | Reinigungstabs",
      ":-- | :-: | --:",
      "Wirkung | | löst Belag auch in Ritzen und Ecken",
      "Kosten |",
    ].join("\n");
    expect(stackWideTables(loose)).toBe(
      ["**Wirkung**", "", "- **Reinigungstabs:** löst Belag auch in Ritzen und Ecken", "", "**Kosten**"].join("\n"),
    );
  });

  it("keeps an escaped pipe inside a cell", () => {
    const piped = [
      "| Kriterium | Ultraschallgerät | Reinigungstabs |",
      "|---|---|---|",
      "| x \\| y | löst Belag auch in Ritzen | chemisch, je nach Tablette |",
    ].join("\n");
    expect(stackWideTables(piped)).toContain("**x \\| y**");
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

  it("keeps links in the cells it writes out", () => {
    const cited = [
      "| Kriterium | Ultraschallgerät | Reinigungstabs |",
      "|---|---|---|",
      "| [x](https://a.b) | löst Belag auch in Ritzen | chemisch, je nach Tablette |",
    ].join("\n");
    expect(stackWideTables(cited)).toContain("**[x](https://a.b)**");
  });
});
