import { splitTextMatch, type TextMatchRange } from "@overtchat/shared/text-match";

/**
 * Text with the words a search found in it marked, so a result shows why it is
 * listed. `ranges` come from `textMatchRanges` for the same text.
 */
export function HighlightedText({
  text,
  ranges,
}: {
  text: string;
  ranges: readonly TextMatchRange[];
}) {
  if (ranges.length === 0) return text;
  return splitTextMatch(text, ranges).map((segment, index) =>
    segment.marked ? (
      <mark key={index} className="search-match">
        {segment.text}
      </mark>
    ) : (
      segment.text
    ),
  );
}
