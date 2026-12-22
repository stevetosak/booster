import { expect, test } from "vitest";
import css from "../theme/tokens.css?raw";
import { cssToHex } from "./color";
import { themeOf } from "./theme";

/** The tokens as tokens.css declares them on the page, with var() taken as its computed style takes it; the glass and the well have others. */
function tokens(): (name: string) => string {
  const page = [...css.matchAll(/^:root(?:, [^{]+)? \{([^}]*)\}/gm)].map((m) => m[1]).join("");
  const all = new Map([...page.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  const read = (name: string): string => {
    return (all.get(name) ?? "").replace(/var\(--([\w-]+)\)/g, (_, ref: string) => read(ref));
  };
  return read;
}

test("the editor's theme takes its colours from tokens.css", () => {
  const read = tokens();
  const theme = themeOf(read);
  expect(theme.colors["editor.background"]).toBe("#00000000"); // the well's glass is the ground of the code
  expect(theme.colors["editorStickyScroll.background"]).toBe(cssToHex(read("color-paper")));
  expect(theme.colors["editorCursor.foreground"]).toBe(cssToHex(read("color-accent")));
  expect(theme.colors["diffEditor.insertedLineBackground"]).toBe(cssToHex(read("color-diff-add")));
  expect(theme.colors["diffEditor.insertedLineBackground"]).toMatch(/^#[0-9a-f]{6}14$/); // 8% of the ok colour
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
