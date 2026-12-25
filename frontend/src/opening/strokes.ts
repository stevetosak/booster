/** The two strokes that the opening's jellyfish swims with, as its pose at each time. Times are in ms. No DOM. */

import type { Box } from "../islandPlace";
import type { Point, Size } from "../popup";
import drawing from "../logo/jellyfish.json";
import { headingOf, smooth, stroke, through, towards, wayOf } from "./movement";

/** How the jellyfish is in the window at one moment. */
export interface Pose extends Point {
  /** In degrees from straight up, clockwise. */
  tilt: number;
  /** 1 is its size in the middle of the window. */
  size: number;
  /** How far the bell is closed, from 0 to 1. A little below 0 it is wide open. */
  closed: number;
  /** How far the arms are drawn out behind it, from 0 to 1. */
  drawn: number;
  /** How far the arms lean to a side, in degrees. */
  lean: number;
}

/** How it lies in booster's mark: the middle of its rim in parts of the mark's box, its tilt, and what a unit of the drawing has of the mark's height. */
const { mark } = drawing;

/** How many px a unit of the drawing has in the middle of a window. */
export const unitIn = ({ width, height }: Size): number => Math.min(0.62 * width, height) / 300;

/** How long each stroke takes. The first one comes to rest a little after its time. */
export const firstTakes = 640;
export const secondTakes = 680;

/** The first stroke: from below to the middle, in the direction of its tilt. There it breathes until the page is there. */
export function arrival({ width, height }: Size): (t: number) => Pose {
  const middle = { x: 0.5 * width, y: 0.47 * height };
  const gone = stroke({ closes: [60, 235], glides: 230, ends: 660, lands: 400 });
  const closed = through([0, -0.12], [70, -0.12], [225, 1], [430, -0.2], [firstTakes, 0]);
  const drawn = through([0, 0], [110, 0], [265, 1], [470, -0.24], [660, 0]);
  return (t) => {
    const left = 1 - gone(t);
    const breath = Math.sin((t - 1100) / 420) * smooth(1100, 2400, t);
    const { x, y } = towards(middle, mark.tilt, -0.24 * height * left);
    return { x, y: y + 5 * breath, tilt: mark.tilt - 7 * left, size: 0.8 + 0.2 * smooth(-200, 420, t), closed: closed(t) + 0.12 * breath, drawn: drawn(t), lean: 3.5 * left };
  };
}

/** The second stroke: on in its direction, round in a wide curve, and from below into the mark, as which it ends. */
export function departure(from: Pose, box: Box, window: Size): (t: number) => Pose {
  const end = { x: box.x + mark.x * box.width, y: box.y + mark.y * box.height };
  const way = wayOf(from, towards(from, from.tilt, 0.2 * window.height), { x: end.x + 0.1 * window.width, y: end.y + 0.115 * window.height }, end);
  const size = (mark.unit * box.height) / unitIn(window);
  const gone = stroke({ closes: [10, 215], glides: 520, ends: secondTakes, lands: 360 });
  const closed = through([0, from.closed], [170, 1], [400, -0.12], [secondTakes, 0]);
  const drawn = through([0, from.drawn], [50, 0], [215, 1], [450, 0.2], [secondTakes, 0]);
  // It leans into the curve, less than the way itself does, and ends with the tilt of the mark.
  const tilt = (part: number) => {
    const swims = from.tilt + 0.62 * (headingOf(way, part) - from.tilt) * smooth(0, 0.35, part);
    return swims + (mark.tilt - swims) * smooth(0.55, 1, part);
  };
  return (t) => {
    const part = gone(t);
    const lean = 0.7 * (tilt(Math.max(0, part - 0.06)) - tilt(part));
    return { ...way(part), tilt: tilt(part), size: 1 + (size - 1) * smooth(0.02, 1.02, part) ** 0.8, closed: closed(t), drawn: drawn(t), lean: Math.max(-14, Math.min(14, lean)) };
  };
}
