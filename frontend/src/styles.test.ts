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

/** The classes that begin a selector of a rule, alone or in a list of :is(), with nothing before them that scopes it. */
function bareClasses(sheets: string[]): Set<string> {
  const out = new Set<string>();
  for (const css of sheets) {
    for (const [, selectors] of css.matchAll(/([^{}@]+)\{/g)) {
      for (const sel of selectors.split(/,(?![^()]*\))/)) {
        const list = /^:is\(([^()]*)\)/.exec(sel.trim());
        for (const first of list ? list[1].split(",") : [sel]) {
          const m = /^\.([\w-]+)/.exec(first.trim());
          if (m) out.add(m[1]);
        }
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

/**
 * While a custom property of an element moves, WebKit shows what else moves on
 * it at its end: the island once jumped open instead of growing.
 */
test("no transition moves a custom property beside another one", () => {
  const lists = booster.flatMap((css) => [...css.matchAll(/transition:([^;}]+)/g)].map((m) => m[1].replace(/\([^()]*\)/g, "").split(",").map((t) => t.trim())));
  expect(lists.length).toBeGreaterThan(20);
  expect(lists.filter((l) => l.some((t) => t.startsWith("--")) && l.some((t) => !t.startsWith("--")))).toEqual([]);
});

/**
 * What floats over the page hides it with a picture of the window's glass,
 * which .of-glass lays in the box. A ground of its own takes that away: a
 * Task's card on the Overview once let the rows below it show through.
 */
test("no box of the window's glass has a ground of its own", () => {
  const pages = Object.values(import.meta.glob<string>("./*.tsx", { query: "?raw", import: "default", eager: true }));
  const boxes = new Set(pages.flatMap((code) => [...code.matchAll(/<Anchored\b[\s\S]{0,400}?className="([\w-]+)"|([\w-]+) of-glass/g)].map((m) => m[1] ?? m[2])));
  expect([...boxes]).toEqual(expect.arrayContaining(["anchored", "menu", "overview-card", "board-sheet", "tree-card"]));
  const ofBox = (selector: string) => [...boxes].some((b) => new RegExp(`\\.${b}(?![\\w-])(?!.*::)[^\\s>+~]*$`).test(selector.trim()));
  const rules = booster.flatMap((css) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]);
  expect(rules.filter(([, selectors, body]) => /(?:^|[\s;])(?:background|box-shadow):/.test(body) && selectors.split(",").some(ofBox)).map(([, selectors]) => selectors.trim())).toEqual([]);
});
