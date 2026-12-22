import { describe, expect, test, vi } from "vitest";
import { placeIn, WindowFrame, type FrameState, type Picture } from "./frame";

const state = (n: number, more: Partial<FrameState> = {}): FrameState => ({ n, own: true, round: true, maximized: false, ...more });
const picture = (n: number): Picture => ({ dark: `/glass/${n}/dark`, light: `/glass/${n}/light`, columns: 240, x: 0, y: 0, width: 1920, height: 1080 });

describe("the frame's newest state", () => {
  test("a move tells only those who ask for moves, and the rest only the others", () => {
    const f = new WindowFrame();
    const [look, move] = [vi.fn(), vi.fn()];
    f.onLook(look);
    f.onMove(move);
    f.take(state(1, { at: { x: 10, y: 20 } }));
    expect([look.mock.calls.length, move.mock.calls.length]).toEqual([1, 1]);
    const drawn = f.look;
    f.take(state(2, { at: { x: 11, y: 20 } }));
    expect([look.mock.calls.length, move.mock.calls.length]).toEqual([1, 2]);
    expect(f.look).toBe(drawn);
    f.take(state(3, { at: { x: 11, y: 20 }, round: false }));
    expect([look.mock.calls.length, move.mock.calls.length]).toEqual([2, 2]);
    expect(f.look.round).toBe(false);
  });

  test("a new picture tells only the glass", () => {
    const f = new WindowFrame();
    const [look, move, behind] = [vi.fn(), vi.fn(), vi.fn()];
    f.onLook(look);
    f.onMove(move);
    const stop = f.onBehind(behind);
    f.take(state(1, { picture: picture(1) }));
    f.take(state(2, { picture: picture(1) }));
    f.take(state(3, { picture: picture(2) }));
    expect(behind.mock.calls.length).toBe(2);
    expect(f.behind?.dark).toBe("/glass/2/dark");
    expect([look.mock.calls.length, move.mock.calls.length]).toEqual([1, 0]); // the first look: the frame is the page's own
    stop();
    f.take(state(4, { picture: picture(3) }));
    expect(behind.mock.calls.length).toBe(2);
  });

  test("the answer to the first question changes nothing when a newer state came before it", () => {
    const f = new WindowFrame();
    f.take(state(5, { at: { x: 50, y: 50 } }));
    f.take(state(4, { at: { x: 1, y: 1 }, own: false }));
    expect(f.at).toEqual({ x: 50, y: 50 });
    expect(f.look.own).toBe(true);
  });

  test("a place that is not known any more is gone", () => {
    const f = new WindowFrame();
    f.take(state(1, { at: { x: 5, y: 5 } }));
    f.take(state(2));
    expect(f.at).toBeNull();
  });
});

describe("where the glass lies", () => {
  const desktop = { x: -1280, y: 0, width: 3200, height: 1080 };
  const page = { width: 1400, height: 900 };

  test("the page is a part of the desktop that the glass shows", () => {
    expect(placeIn(desktop, { x: 100, y: 40 }, page)).toEqual({ x: 1380, y: 40 });
    expect(placeIn(desktop, { x: -1300, y: -5 }, page)).toEqual({ x: -20, y: -5 });
  });

  test("a window that does not know its place takes the middle", () => {
    expect(placeIn({ x: 0, y: 0, width: 1920, height: 1080 }, null, page)).toEqual({ x: 260, y: 90 });
  });
});
