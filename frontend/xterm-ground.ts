import type { Plugin } from "vite";

/**
 * xterm.js' WebGL renderer paints the ground of each cell that has a mark, such
 * as dim, italic or a link, in the terminal's own colour and solid. The
 * terminal lies on glass, so that ground is a dark box behind the word. The
 * terminal's ground is there already, so such a cell needs none of its own.
 */
export function clearMarkedCells(code: string): string {
  const [inverse, coloured] = [0x4000000, 0x3000000]; // FgFlags.INVERSE and Attributes.CM_MASK
  let found = 0;
  const out = code.replace(/(_updateRectangle\(\w+,\w+,(\w+),(\w+),\w+,\w+,\w+\)\{[^]*?\w+)=1,this\._addRectangle\(/g, (_, before: string, fg: string, bg: string) => {
    found++;
    return `${before}=${fg}&${inverse}||${bg}&${coloured}?1:0,this._addRectangle(`;
  });
  if (found !== 1) throw new Error("xterm.js' WebGL renderer has another form than xterm-ground.ts knows: see whether it still paints a dim cell's ground solid, and correct or remove that file");
  return out;
}

export function xtermGround(): Plugin {
  return {
    name: "xterm-ground",
    transform: (code, id) => (/@xterm\/addon-webgl\/lib\/[\w-]+\.m?js$/.test(id) ? { code: clearMarkedCells(code), map: null } : null),
  };
}
