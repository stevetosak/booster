import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { WindowFrame } from "./frame";
import { Pane } from "./pane";

/** A canvas of the page: how it lies, and the grey of its first px each time that something is drawn. */
function aCanvas() {
  const drawn: number[] = [];
  const canvas = { width: 1, height: 1, style: { transform: "" }, getContext: () => ({ putImageData: (px: { data: Uint8ClampedArray }) => drawn.push(px.data[0]) }) };
  return { canvas: canvas as unknown as HTMLCanvasElement, drawn };
}

/** The window's own answers: a picture of 4 by 2 px, all of one grey; one that is held comes when it is let go. */
const held = new Map<string, () => void>();
const greys: Record<string, number> = { "/glass/1/dark": 10, "/glass/1/light": 200, "/glass/2/dark": 110, "/glass/3/dark": 60 };
let still = false;

beforeEach(() => {
  vi.useFakeTimers();
  held.clear();
  still = false;
  vi.stubGlobal("ImageData", class { constructor(readonly data: Uint8ClampedArray, readonly width: number) { if (typeof data === "number") return new ImageData(new Uint8ClampedArray(4 * data * width), data); } get height() { return this.data.length / 4 / this.width; } });
  vi.stubGlobal("window", Object.assign(new EventTarget(), { innerWidth: 1000, innerHeight: 600 }));
  vi.stubGlobal("matchMedia", () => ({ matches: still }));
  vi.stubGlobal("fetch", async (url: string) => {
    if (held.has(url)) await new Promise<void>((go) => held.set(url, go));
    return { ok: url in greys, arrayBuffer: async () => new Uint8ClampedArray(4 * 4 * 2).fill(greys[url]).buffer };
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

let n = 0;
const show = (f: WindowFrame, picture: number, at = { x: 100, y: 50 }) =>
  f.take({ n: ++n, own: true, round: true, maximized: false, at, picture: { dark: `/glass/${picture}/dark`, light: `/glass/${picture}/light`, columns: 4, x: 0, y: 0, width: 32, height: 16 } });

test("the picture lies where the desktop has it, and a move only shifts it", async () => {
  const [f, { canvas, drawn }] = [new WindowFrame(), aCanvas()];
  show(f, 1);
  const pane = new Pane(canvas, f, false);
  await vi.advanceTimersByTimeAsync(0);
  expect([canvas.width, canvas.height, canvas.style.transform]).toEqual([4, 2, "translate(-100px, -50px) scale(8)"]);
  show(f, 1, { x: 130, y: 50 });
  expect(canvas.style.transform).toBe("translate(-130px, -50px) scale(8)");
  expect(drawn).toEqual([10]);
  pane.end();
  show(f, 1, { x: 0, y: 0 });
  expect(canvas.style.transform).toBe("translate(-130px, -50px) scale(8)");
});

test("a light theme has the light one", async () => {
  const [f, { canvas, drawn }] = [new WindowFrame(), aCanvas()];
  show(f, 1);
  new Pane(canvas, f, true);
  await vi.advanceTimersByTimeAsync(0);
  expect(drawn).toEqual([200]);
});

test("a change after a rest fades in, and one that follows it closely shows at once", async () => {
  const [f, { canvas, drawn }] = [new WindowFrame(), aCanvas()];
  show(f, 1);
  new Pane(canvas, f, false);
  await vi.advanceTimersByTimeAsync(2000);
  show(f, 2);
  await vi.advanceTimersByTimeAsync(100);
  expect(drawn.length).toBe(4);
  expect(drawn.every((grey, i) => !i || (grey > drawn[i - 1] && grey < 110))).toBe(true);
  show(f, 3);
  await vi.advanceTimersByTimeAsync(2000);
  expect(drawn.slice(4)).toEqual([60]);
});

test("nothing fades for who asked for less motion", async () => {
  still = true;
  const [f, { canvas, drawn }] = [new WindowFrame(), aCanvas()];
  show(f, 1);
  new Pane(canvas, f, false);
  await vi.advanceTimersByTimeAsync(2000);
  show(f, 2);
  await vi.advanceTimersByTimeAsync(2000);
  expect(drawn).toEqual([10, 110]);
});

test("a picture that comes after a newer one is not shown, and none is after the end", async () => {
  const [f, { canvas, drawn }] = [new WindowFrame(), aCanvas()];
  held.set("/glass/2/dark", () => {});
  show(f, 1);
  const pane = new Pane(canvas, f, false);
  await vi.advanceTimersByTimeAsync(0);
  show(f, 2);
  show(f, 3);
  await vi.advanceTimersByTimeAsync(500);
  held.get("/glass/2/dark")!();
  await vi.advanceTimersByTimeAsync(2000);
  expect(drawn).toEqual([10, 60]);
  show(f, 1);
  pane.end();
  await vi.advanceTimersByTimeAsync(2000);
  expect(drawn).toEqual([10, 60]);
});
