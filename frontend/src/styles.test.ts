import { expect, test } from "vitest";

/**
 * Monaco's widgets sit in the page, so a bare class rule of booster's styles
 * reaches every element of the editor with that class: booster's .main once
 * turned the rows of the completion list into columns, which hid their labels.
 */

const raw = (files: Record<string, string>) => Object.values(files).map((css) => css.replace(/\/\*[\s\S]*?\*\//g, ""));

const booster = raw(import.meta.glob("./styles/*.css", { query: "?raw", import: "default", eager: true }));
const editor = raw(
  import.meta.glob("/node_modules/@codingame/monaco-vscode-api/vscode/src/vs/{base,editor,platform}/**/*.css", { query: "?raw", import: "default", eager: true }),
);

/** The classes that begin a selector of a rule, with nothing before them that scopes it. */
function bareClasses(sheets: string[]): Set<string> {
  const out = new Set<string>();
  for (const css of sheets) {
    for (const [, selectors] of css.matchAll(/([^{}@]+)\{/g)) {
      for (const sel of selectors.split(",")) {
        const m = /^\.([\w-]+)/.exec(sel.trim());
        if (m) out.add(m[1]);
      }
    }
  }
  return out;
}

/** Every class that the editor's styles name. */
function classes(sheets: string[]): Set<string> {
  return new Set(sheets.flatMap((css) => [...css.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1])));
}

/** Classes that mean the same in both. */
const shared = new Set(["visually-hidden"]);

test("no bare class rule of booster's styles names a class of the editor's", () => {
  expect(booster.length).toBeGreaterThan(5);
  expect(editor.length).toBeGreaterThan(50);
  const theirs = classes(editor);
  expect(theirs.has("suggest-widget")).toBe(true);
  expect([...bareClasses(booster)].filter((c) => theirs.has(c) && !shared.has(c)).sort()).toEqual([]);
});
