export interface SseEvent {
  /** The event's `id` field, when it has one. */
  id: string | undefined;
  /** The event's `data` lines, joined. */
  data: string;
}

/**
 * Parses a server-sent event stream fed to it in pieces. Network chunks may
 * split UTF-8, CRLF, or an event anywhere; comments and unknown fields are
 * skipped.
 *
 * Hermes copies strings on slice and concatenation, so the buffer is walked
 * with a cursor and copied once per line break. Copying per line or per chunk
 * makes large bursts and multi-megabyte events quadratic.
 */
export function createSseParser(onEvent: (event: SseEvent) => void) {
  let buffer = "";
  // Chunks within one long line, joined once the line ends.
  let pending: string[] = [];
  let id: string | undefined;
  let data: string[] = [];
  const lineBreak = /\r\n|[\r\n]/gu;
  return (chunk: string) => {
    if (!buffer.endsWith("\r") && !/[\r\n]/u.test(chunk)) {
      pending.push(chunk);
      return;
    }
    const head = pending.length ? buffer + pending.join("") : buffer;
    pending = [];
    // Earlier text has no line break, except a trailing CR awaiting its LF.
    lineBreak.lastIndex = Math.max(0, head.length - 1);
    buffer = head + chunk;
    let start = 0;
    try {
      let match: RegExpExecArray | null;
      while ((match = lineBreak.exec(buffer))) {
        const end = match.index;
        if (match[0] === "\r" && end === buffer.length - 1) break;
        const line = buffer.slice(start, end);
        start = lineBreak.lastIndex;
        if (line === "") {
          const event = { id, data: data.join("\n") };
          const complete = data.length > 0;
          id = undefined;
          data = [];
          if (complete) onEvent(event);
        } else if (!line.startsWith(":")) {
          const colon = line.indexOf(":");
          const field = colon < 0 ? line : line.slice(0, colon);
          const value =
            colon < 0 ? "" : line.slice(colon + 1).replace(/^ /u, "");
          if (field === "id") id = value;
          if (field === "data") data.push(value);
        }
      }
    } finally {
      if (start > 0) buffer = buffer.slice(start);
    }
  };
}
