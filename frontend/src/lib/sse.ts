export interface SseFrame {
  id: string | null;
  event: string;
  data: string;
}

/**
 * Incremental parser for text/event-stream bytes. A network chunk can end anywhere: inside a
 * multi-byte character, between CR and LF, or half way through a frame.
 */
export function createSseParser(onFrame: (frame: SseFrame) => void) {
  const decoder = new TextDecoder();
  let buffer = "";
  let id: string | null = null;
  let event = "";
  let data: string[] = [];

  function line(text: string) {
    if (text === "") {
      if (data.length) onFrame({ id, event: event || "message", data: data.join("\n") });
      event = "";
      data = [];
      return;
    }
    if (text.startsWith(":")) return;
    const colon = text.indexOf(":");
    const field = colon === -1 ? text : text.slice(0, colon);
    const value = colon === -1 ? "" : text.slice(colon + 1).replace(/^ /, "");
    if (field === "data") data.push(value);
    else if (field === "event") event = value;
    else if (field === "id") id = value;
  }

  return {
    push(chunk: Uint8Array) {
      buffer += decoder.decode(chunk, { stream: true });
      let start = 0;
      for (;;) {
        const rest = /\r\n|\n|\r/g;
        rest.lastIndex = start;
        const match = rest.exec(buffer);
        if (!match) break;
        // A trailing CR may be the first half of CRLF, so wait for the next chunk.
        if (match[0] === "\r" && match.index === buffer.length - 1) break;
        line(buffer.slice(start, match.index));
        start = match.index + match[0].length;
      }
      buffer = buffer.slice(start);
    },
  };
}
