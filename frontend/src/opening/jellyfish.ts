import type { Theme } from "../core";
import type { Box } from "../islandPlace";
import drawing from "../logo/jellyfish.json";
import type { Point } from "../popup";
import { eased, inSteps, moments } from "./movement";
import type { Play } from "./play";
import type { Pose } from "./strokes";

/** One picture on the stage. Its outer element moves and its inner one fades. */
interface Piece {
  moves: HTMLElement;
  fades: HTMLElement;
}

type Layer = keyof typeof drawing.shapes;
const layers = Object.keys(drawing.shapes) as Layer[];

const radians = Math.PI / 180;
/** What a pose does to the parts: the bell gets narrow and high, and what hangs from it gets long. */
const scales = {
  bell: ({ closed }: Pose): Point => ({ x: 1 - 0.2 * closed, y: 1 + 0.09 * closed }),
  arms: ({ closed, drawn }: Pose): Point => ({ x: 1 - 0.17 * closed, y: 1 + 0.15 * drawn }),
  threads: ({ closed, drawn }: Pose): Point => ({ x: 1 - 0.17 * closed, y: 1 + 0.21 * drawn }),
  halo: ({ closed }: Pose): Point => ({ x: 1 + 0.1 * closed, y: 1 + 0.1 * closed }),
};
const place = ({ x, y }: Point) => `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
const placed = (pose: Pose, scale: Point, lean = 0) =>
  `${place(pose)} rotate(${pose.tilt.toFixed(2)}deg) skewX(${lean.toFixed(2)}deg) scale(${(pose.size * scale.x).toFixed(4)}, ${(pose.size * scale.y).toFixed(4)})`;

/** How a light goes: soon on its way, and slowly to its end. */
const flies = eased(0.42, 0, 0.2, 1);

/** The logo's jellyfish as a thing that moves. Its layers are drawn once, and a pose gives each of them its transform. */
export class Jellyfish {
  private readonly halo: Piece;
  private readonly body: Record<Layer, Piece>;
  private readonly lights: Piece[];

  /** unit is how many px a unit of the drawing has at size 1. */
  constructor(
    private readonly stage: HTMLElement,
    private readonly play: Play,
    private readonly unit: number,
    ground: Theme["ground"],
  ) {
    const { frame, shapes, ends, halo, [ground]: on } = drawing;
    this.halo = this.piece(on.halo, halo);
    const layer = (name: Layer) => this.piece(`<svg viewBox="${frame.x} ${frame.y} ${frame.width} ${frame.height}"><defs>${on.paints[name]}</defs>${shapes[name]}</svg>`, frame);
    this.body = Object.fromEntries(layers.map((name) => [name, layer(name)])) as Record<Layer, Piece>;
    this.lights = ends.map(({ radius: r }, i) => this.piece(on.lights[i], { x: -4 * r, y: -4 * r, width: 8 * r, height: 8 * r }));
  }

  /** It swims through the poses of some moments. */
  swim(pose: (t: number) => Pose, times: number[]): void {
    const { inside, threads, arms, ends, bell } = this.body;
    const move = ({ moves }: Piece, transform: (p: Pose) => string) => this.play.run(moves, inSteps(times, (t) => transform(pose(t))), { duration: times[times.length - 1] });
    for (const piece of [inside, bell]) move(piece, (p) => placed(p, scales.bell(p)));
    for (const piece of [arms, ends]) move(piece, (p) => placed(p, scales.arms(p), p.lean));
    move(threads, (p) => placed(p, scales.threads(p), 1.3 * p.lean));
    move(this.halo, (p) => placed(p, scales.halo(p)));
  }

  /** Its lights stay at the ends of its arms while it swims. */
  carryLights(pose: (t: number) => Pose, times: number[]): void {
    this.lights.forEach((light, i) => this.play.run(light.moves, inSteps(times, (t) => `${place(this.endOf(i, pose(t)))} scale(${pose(t).size.toFixed(3)})`), { duration: times[times.length - 1] }));
  }

  /** One of its lights leaves it on a way of its own, gets to a size, and goes out where the way ends. */
  sendLight(i: number, way: (part: number) => Point, size: number, { delay, duration }: { delay: number; duration: number }): void {
    const at = (part: number) => `${place(way(part))} scale(${(1 + (size - 1) * part).toFixed(3)})`;
    this.play.run(this.lights[i].moves, inSteps(moments(duration, duration / 40), (t) => at(flies(t / duration))), { delay, duration });
    this.play.run(this.lights[i].fades, [{ opacity: 1 }, { opacity: 0 }], { delay: delay + duration - 40, duration: 170 });
  }

  /** It comes in, and its halo with the stroke. */
  comes(stroke: number): void {
    for (const { fades } of [...Object.values(this.body), ...this.lights]) this.play.run(fades, [{ opacity: 0 }, { opacity: 1 }], { duration: 100 });
    this.play.run(this.halo.fades, [{ opacity: 0 }, { opacity: 0.55, offset: 0.2 }, { opacity: 1, offset: 0.4 }, { opacity: 0.7 }], { duration: stroke });
  }

  /** Its body goes at a moment of the stroke that led it to its end, and its halo along the way. */
  goes(stroke: number, body: { delay: number; duration: number }): void {
    for (const { fades } of Object.values(this.body)) this.play.run(fades, [{ opacity: 1 }, { opacity: 0 }], body);
    this.play.run(this.halo.fades, [{ opacity: 0.7 }, { opacity: 1, offset: 0.3 }, { opacity: 0 }], { duration: 0.8 * stroke });
  }

  /** Where the end of an arm is in the window. */
  endOf(arm: number, pose: Pose): Point {
    const end = drawing.ends[arm];
    const scale = scales.arms(pose);
    const y = end.y * this.unit * pose.size * scale.y;
    const x = end.x * this.unit * pose.size * scale.x + y * Math.tan(pose.lean * radians);
    const [cos, sin] = [Math.cos(pose.tilt * radians), Math.sin(pose.tilt * radians)];
    return { x: pose.x + x * cos - y * sin, y: pose.y + x * sin + y * cos };
  }

  /** Puts a picture on the stage; its box is in units of the drawing, round the point that a pose places. */
  private piece(picture: string, { x, y, width, height }: Box): Piece {
    const [moves, fades] = [document.createElement("div"), document.createElement("div")];
    const px = (units: number) => `${units * this.unit}px`;
    Object.assign(fades.style, { left: px(x), top: px(y), width: px(width), height: px(height) });
    fades.innerHTML = picture;
    moves.append(fades);
    this.stage.append(moves);
    return { moves, fades };
  }
}
