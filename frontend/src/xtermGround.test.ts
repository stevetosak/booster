import bundle from "../node_modules/@xterm/addon-webgl/lib/addon-webgl.mjs?raw";
import { expect, test } from "vitest";
import { clearMarkedCells } from "../xterm-ground";

/** The renderer's own method, cut out of its bundle, with what it gives as the alpha of a cell's ground. */
function alphaOf(code: string, fg: number, bg: number): number {
  const at = code.indexOf("{", code.search(/_updateRectangle\((?:\w+,){6}\w+\)\{/));
  const body = code.slice(at + 1, code.indexOf("}_addRectangle(", at));
  const names = [...body.matchAll(/(\w+)=/g)].map((m) => m[1]);
  const args = /_updateRectangle\(((?:\w+,){6}\w+)\)\{/.exec(code)![1];
  let alpha = -1;
  const colours = { ansi: Array(256).fill({ rgba: 0xff }), foreground: { rgba: 0xff }, background: { rgba: 0 } };
  const self = { _themeService: { colors: colours }, _terminal: { rows: 1, cols: 1 }, _dimensions: { device: { cell: { width: 1, height: 1 } } }, _addRectangle: (...a: number[]) => (alpha = a[9]) };
  const vars = [...new Set(names)].filter((n) => !args.split(",").includes(n) && n !== "attributes");
  new Function(...args.split(","), `let ${vars.join(",")};${body}`).call(self, { attributes: Array(99) }, 0, fg, bg, 0, 1, 0);
  return alpha;
}

const [dim, italic, link, inverse, blue, rgb] = [1 << 27, 1 << 26, 1 << 28, 1 << 26, (1 << 24) | 4, (3 << 24) | 0x336699];

test("a cell with no colour behind it stays clear, whatever its marks are", () => {
  expect([dim, italic, link].map((bg) => alphaOf(bundle, 0, bg))).toEqual([1, 1, 1]); // xterm.js as it comes; when this fails, xterm-ground.ts may go
  expect([dim, italic, link].map((bg) => alphaOf(clearMarkedCells(bundle), 0, bg))).toEqual([0, 0, 0]);
});

test("a colour behind a cell, and the inverse, stay solid", () => {
  const code = clearMarkedCells(bundle);
  expect([alphaOf(code, 0, blue), alphaOf(code, 0, rgb), alphaOf(code, 0, rgb | dim), alphaOf(code, inverse, 0)]).toEqual([1, 1, 1, 1]);
});

test("another form of the renderer stops the build", () => {
  expect(() => clearMarkedCells("_updateRectangle(a,b,c,d,e,f,g){}")).toThrow("another form");
});
