import { describe, expect, it } from "vitest";
import { createSseParser } from "./sse";
import type { SseFrame } from "./sse";

const bytes = (text: string) => new TextEncoder().encode(text);
function parse(chunks: Uint8Array[]) {
  const frames: SseFrame[] = [];
  const parser = createSseParser((frame) => frames.push(frame));
  chunks.forEach((chunk) => parser.push(chunk));
  return frames;
}

describe("createSseParser", () => {
  const stream = 'id: 1\nevent: section_delta\ndata: {"text":"café 日本 🙂"}\n\n: ping\n\nid: 2\nevent: done\ndata: {}\n\n';
  const expected = [
    { id: "1", event: "section_delta", data: '{"text":"café 日本 🙂"}' },
    { id: "2", event: "done", data: "{}" },
  ];

  it("gives the same frames wherever the network splits the bytes", () => {
    const all = bytes(stream);
    expect(parse([all])).toEqual(expected);
    // Every split point, including inside multi-byte characters.
    for (let at = 1; at < all.length; at++) expect(parse([all.slice(0, at), all.slice(at)])).toEqual(expected);
    expect(parse([...all].map((byte) => Uint8Array.of(byte)))).toEqual(expected);
  });

  it("handles CRLF split between chunks", () => {
    expect(parse([bytes("event: a\r"), bytes("\ndata: 1\r\n\r"), bytes("\n")])).toEqual([{ id: null, event: "a", data: "1" }]);
  });

  it("joins several data lines and defaults the event name", () => {
    expect(parse([bytes("data: one\ndata: two\n\n")])).toEqual([{ id: null, event: "message", data: "one\ntwo" }]);
  });

  it("holds back an unfinished frame", () => {
    expect(parse([bytes("event: done\ndata: {}\n")])).toEqual([]);
  });
});
