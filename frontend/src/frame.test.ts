import { describe, expect, test, vi } from "vitest";
import { placeOf, sheetsOf, WindowFrame, type FrameState, type Picture } from "./frame";

const state = (n: number, more: Partial<FrameState> = {}): FrameState => ({ n, own: true, round: true, maximized: false, ...more });
const left = { x: 0, y: 0, width: 1920, height: 1080 };
const right = { x: 1920, y: -120, width: 2560, height: 1440 };
const picture = (fit: Picture["fit"]): Picture => ({ dark: "/glass/1/dark.jpg", light: "/glass/1/light.jpg", width: 800, height: 600, fit });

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

describe("the sheets of the glass", () => {
  test("each monitor has the picture for itself, and one that spans has it once", () => {
    expect(sheetsOf([left, right], picture("cover")).map((s) => [s.x, s.width, s.size])).toEqual([[0, 1920, "cover"], [1920, 2560, "cover"]]);
    expect(sheetsOf([left, right], picture("span"))).toEqual([{ x: 0, y: -120, width: 4480, height: 1440, size: "cover", position: "center", repeat: "no-repeat" }]);
    expect(sheetsOf([], picture("span"))).toEqual([]);
  });

  test("a desktop that does not scale its picture gives its own size", () => {
    expect(sheetsOf([left], picture("center"))[0]).toMatchObject({ size: "800px 600px", position: "center", repeat: "no-repeat" });
    expect(sheetsOf([left], picture("tile"))[0]).toMatchObject({ size: "800px 600px", position: "0 0", repeat: "repeat" });
  });

  test("a window that does not know its place lies in the middle of the first monitor", () => {
    expect(placeOf(null, [right, left], { width: 1400, height: 900 })).toEqual({ x: 2500, y: 150 });
    expect(placeOf({ x: 3, y: 4 }, [left], { width: 1400, height: 900 })).toEqual({ x: 3, y: 4 });
    expect(placeOf(null, [], { width: 1400, height: 900 })).toEqual({ x: 0, y: 0 });
  });
});
