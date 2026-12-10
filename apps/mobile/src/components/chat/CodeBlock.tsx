import { memo, useMemo } from "react";
import { fenceCode } from "@/lib/chat/code-text";
import { MarkdownBody } from "./MarkdownBody";

/** Code outside a reply (a document's source, a run's input), drawn as a fenced block. */
export const CodeBlock = memo(function CodeBlock({
  code,
  language,
  streaming = false,
}: {
  code: string;
  language: string;
  /** The code is still being written. */
  streaming?: boolean;
}) {
  // An open fence lets the renderer highlight once at the end of the stream.
  const markdown = useMemo(() => fenceCode(code, language, streaming), [code, language, streaming]);
  return <MarkdownBody text={markdown} streaming={streaming} />;
});
