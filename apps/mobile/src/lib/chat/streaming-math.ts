/**
 * The text of a reply still being written, without a `$` it ends on.
 *
 * What that dollar is depends on what follows it: "$5 and $" reads as a
 * formula until the "10" arrives, and would flash as one. It shows with the
 * next piece of text, or when the reply ends.
 */
export function holdTrailingDollar(text: string): string {
  return text.replace(/\$+$/, "");
}
