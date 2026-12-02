import { expect, test } from "vitest";
import css from "../theme/tokens.css?raw";
import { cssToHex } from "./color";
import { themeOf } from "./theme";

/** The tokens as tokens.css declares them, with var() taken as the page's computed style takes it. */
function tokens(): (name: string) => string {
  const all = new Map([...css.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  const read = (name: string): string => {
    const v = all.get(name) ?? "";
    const ref = /^var\(--([\w-]+)\)$/.exec(v);
    return ref ? read(ref[1]) : v;
  };
  return read;
}

test("the editor's theme takes its colours from tokens.css", () => {
  const read = tokens();
  const theme = themeOf(read);
  expect(theme.colors["editor.background"]).toBe(cssToHex(read("color-paper")));
  expect(theme.colors["editorCursor.foreground"]).toBe(cssToHex(read("color-accent")));
  const keyword = theme.tokenColors.find((t) => t.scope.includes("keyword"));
  expect(keyword?.settings.foreground).toBe(cssToHex(read("syn-keyword")));
  for (const [id, value] of Object.entries(theme.colors)) expect(value, id).toMatch(/^#[0-9a-f]{6}([0-9a-f]{2})?$/);
});

test("amber, the waiting agent's colour, is nowhere in the editor", () => {
  const read = tokens();
  const amber = cssToHex(read("color-waiting"));
  const theme = themeOf(read);
  expect(Object.values(theme.colors)).not.toContain(amber);
  expect(theme.tokenColors.map((t) => t.settings.foreground)).not.toContain(amber);
});

test("a token that is not a colour the editor can take is named", () => {
  expect(() => themeOf((name) => (name === "color-paper" ? "color-mix(in oklab, red, blue)" : "oklch(0.5 0 0)"))).toThrow(/--color-paper/);
});
