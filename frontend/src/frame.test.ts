import { expect, test, vi } from "vitest";
import { WindowFrame, type FrameState } from "./frame";

const state = (n: number, more: Partial<FrameState> = {}): FrameState => ({ n, own: true, glass: true, round: true, maximized: false, ...more });

test("only a frame that looks different is told", () => {
  const f = new WindowFrame();
  const look = vi.fn();
  const stop = f.onLook(look);
  f.take(state(1));
  const drawn = f.look;
  f.take(state(2));
  expect(look.mock.calls.length).toBe(1);
  expect(f.look).toBe(drawn);
  f.take(state(3, { round: false }));
  expect(look.mock.calls.length).toBe(2);
  expect(f.look.round).toBe(false);
  stop();
  f.take(state(4));
  expect(look.mock.calls.length).toBe(2);
});

test("the answer to the first question changes nothing when a newer state came before it", () => {
  const f = new WindowFrame();
  f.take(state(5));
  f.take(state(4, { own: false }));
  expect(f.look.own).toBe(true);
});
