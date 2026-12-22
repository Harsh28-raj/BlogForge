import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/styles/tokens.css", "utf8");
const [light = "", dark = ""] = css.split(':root[data-theme="dark"]');
const tokens = (block: string) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1]!, m[2]!]));

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function ratio(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const TEXT: [string, string][] = [
  ["ink", "bg"], ["ink", "sheet"], ["ink", "slug"], ["lead", "bg"], ["lead", "sheet"], ["lead", "slug"], ["sheet", "ink"],
  ["molten-ink", "molten"], ["molten-ink", "molten-high"], ["molten-text", "bg"], ["molten-text", "sheet"],
  ["cooled", "bg"], ["cooled", "sheet"], ["danger", "bg"], ["danger", "sheet"], ["sheet", "danger"], ["code-blue", "bg"],
];
const PARTS: [string, string][] = [["control", "bg"], ["control", "sheet"], ["cooled", "sheet"], ["ink", "bg"]];

describe.each([["light", tokens(light)], ["dark", tokens(dark)]])("%s theme", (_, t) => {
  it.each(TEXT)("text %s on %s reaches 4.5:1", (a, b) => expect(ratio(t[a]!, t[b]!)).toBeGreaterThanOrEqual(4.5));
  it.each(PARTS)("control %s on %s reaches 3:1", (a, b) => expect(ratio(t[a]!, t[b]!)).toBeGreaterThanOrEqual(3));
});
