import { Text } from "react-native";
import { splitTextMatch, type TextMatchRange } from "@overtchat/shared/text-match";
import { useTheme } from "@/lib/theme";

/**
 * Text with the words a search found in it marked, so a result shows why it is
 * listed. It renders inside a `Text`, whose style the unmarked runs keep.
 * `ranges` come from `textMatchRanges` for the same text.
 */
export function HighlightedText({
  text,
  ranges,
}: {
  text: string;
  ranges: readonly TextMatchRange[];
}) {
  const { colors, fonts } = useTheme();
  if (ranges.length === 0) return text;
  return splitTextMatch(text, ranges).map((segment, index) =>
    segment.marked ? (
      <Text
        key={index}
        style={{
          color: colors.foreground,
          fontFamily: fonts.sansSemiBold,
          backgroundColor: colors.accent,
        }}
      >
        {segment.text}
      </Text>
    ) : (
      <Text key={index}>{segment.text}</Text>
    ),
  );
}
