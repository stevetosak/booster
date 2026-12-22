/**
 * What lies behind the window, on a small canvas that the graphics card makes
 * large. The canvas is a layer of its own, so a window that moves shifts it,
 * and nothing of the page is drawn again. No React: a film behind the window
 * brings a new picture some times each second.
 */

import { placeIn, type Picture, type WindowFrame } from "./frame";

/** A picture that comes after this rest fades in; one that follows another closely takes its place at once. */
const rest = 700;
const fadeTime = 260;
const fadeStep = 32;

export class Pane {
  private shown: { picture: Picture; px: ImageData } | null = null;
  private last = -Infinity;
  private fade: ReturnType<typeof setInterval> | undefined;
  private ended = false;
  private readonly stops: (() => void)[];

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly frame: WindowFrame,
    private readonly light: boolean,
  ) {
    window.addEventListener("resize", this.lay);
    this.stops = [frame.onMove(this.lay), frame.onBehind(this.take), () => window.removeEventListener("resize", this.lay)];
    void this.take();
  }

  end(): void {
    this.ended = true;
    clearInterval(this.fade);
    for (const stop of this.stops) stop();
  }

  /** Puts the canvas where the desktop has what it shows. */
  private readonly lay = (): void => {
    if (!this.shown) return;
    const { picture } = this.shown;
    const at = placeIn(picture, this.frame.at, { width: window.innerWidth, height: window.innerHeight });
    this.canvas.style.transform = `translate(${-at.x}px, ${-at.y}px) scale(${picture.width / picture.columns})`;
  };

  /** Fetches the newest picture and shows it. */
  private readonly take = async (): Promise<void> => {
    const picture = this.frame.behind;
    if (!picture) return;
    const px = await pixelsOf(this.light ? picture.light : picture.dark, picture.columns);
    if (!px || this.ended || this.frame.behind !== picture) return; // a newer one is on its way
    const before = this.shown?.px;
    this.shown = { picture, px };
    const now = performance.now();
    const fades = before?.width === px.width && before.height === px.height && now - this.last > rest && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.last = now;
    clearInterval(this.fade);
    if (!fades) {
      Object.assign(this.canvas, { width: px.width, height: px.height });
      this.lay();
      this.put(px);
      return;
    }
    this.lay();
    this.fade = setInterval(() => {
      const part = Math.min(1, (performance.now() - now) / fadeTime);
      if (part === 1) clearInterval(this.fade);
      this.put(part === 1 ? px : between(before, px, part));
    }, fadeStep);
  };

  private put(px: ImageData): void {
    this.canvas.getContext("2d")?.putImageData(px, 0, 0);
  }
}

/** A picture on the way from one to another. */
export function between(from: ImageData, to: ImageData, part: number): ImageData {
  const out = new ImageData(to.width, to.height);
  for (let i = 0; i < out.data.length; i++) out.data[i] = from.data[i] + (to.data[i] - from.data[i]) * part;
  return out;
}

/** The px of a picture; none when the window that made them is gone. */
async function pixelsOf(url: string, columns: number): Promise<ImageData | null> {
  const answer = await fetch(url).catch(() => null);
  return answer?.ok ? new ImageData(new Uint8ClampedArray(await answer.arrayBuffer()), columns) : null;
}
