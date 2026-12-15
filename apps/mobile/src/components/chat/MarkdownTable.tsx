import { type ReactElement } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "@/lib/theme";
import {
  isNumericColumn,
  shownText,
  type ParsedTable,
  type TableAlign,
} from "@/lib/chat/markdown-tables";

/** Narrowest and widest share a column may ask for, in characters. */
const MIN_WEIGHT = 4;
const MAX_WEIGHT = 24;
/** A cell with any of these is Markdown (a link, emphasis, code) and is drawn as such. */
const MARKDOWN = /[*_`[\]\\<>~]/;

/**
 * A reply's table. The columns share the width and wrap their text, so a long
 * name takes two lines instead of pushing the last column off the screen.
 * Columns of numbers line up on the right; the first column is the row's name.
 */
export function MarkdownTable({
  table,
  renderCell,
}: {
  table: ParsedTable;
  /** Draws a cell that holds Markdown. */
  renderCell: (text: string) => ReactElement;
}) {
  const { colors, fonts, radii } = useTheme();
  const columns = table.header.length;
  const weights = table.header.map((header, c) => {
    let longest = Math.max(MIN_WEIGHT, shownText(header).length);
    for (const row of table.rows) {
      if (longest >= MAX_WEIGHT) break;
      longest = Math.max(longest, shownText(row[c] ?? "").length);
    }
    return Math.min(MAX_WEIGHT, longest);
  });
  const aligns: TableAlign[] = Array.from(
    { length: columns },
    (_, c) => table.align[c] ?? (isNumericColumn(table, c) ? "right" : "left"),
  );
  const textAlign = (c: number) => aligns[c];

  return (
    <View
      style={[
        styles.box,
        { backgroundColor: colors.card, borderColor: colors.input, borderRadius: radii.md },
      ]}
    >
      <View style={[styles.row, { borderBottomColor: colors.input }]}>
        {table.header.map((cell, c) => (
          <View key={c} style={[styles.cell, { flexGrow: weights[c] }]}>
            <Text
              accessibilityRole="header"
              style={{
                color: colors.mutedForeground,
                fontFamily: fonts.sansSemiBold,
                fontSize: 12,
                lineHeight: 16,
                textAlign: textAlign(c),
              }}
            >
              {shownText(cell)}
            </Text>
          </View>
        ))}
      </View>
      {table.rows.map((row, r) => (
        <View
          key={r}
          style={[
            styles.row,
            { borderBottomColor: colors.input },
            r === table.rows.length - 1 && styles.last,
          ]}
        >
          {row.map((cell, c) => (
            <View key={c} style={[styles.cell, { flexGrow: weights[c] }]}>
              {MARKDOWN.test(cell) ? (
                renderCell(cell)
              ) : (
                <Text
                  selectable
                  style={{
                    color: colors.foreground,
                    fontFamily: c === 0 ? fonts.sansSemiBold : fonts.sansRegular,
                    fontSize: 14,
                    lineHeight: 20,
                    textAlign: textAlign(c),
                  }}
                >
                  {cell}
                </Text>
              )}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 1, marginVertical: 6, overflow: "hidden" },
  row: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
  },
  last: { borderBottomWidth: 0 },
  // `flexBasis: 0` with a weight as `flexGrow`: the columns split the width by weight.
  cell: { flexBasis: 0, flexShrink: 1, paddingVertical: 9, paddingHorizontal: 5 },
});
