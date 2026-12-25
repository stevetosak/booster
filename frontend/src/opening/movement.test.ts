import { describe, expect, test } from "vitest";
import { eased, headingOf, inSteps, moments, smooth, stroke, through, towards, wayOf } from "./movement";

/** The most that a curve changes from one ms to the next. */
const steepest = (curve: (t: number) => number, end: number) => Math.max(...moments(end, 1).map((t) => Math.abs(curve(t + 1) - curve(t))));

test("smooth goes from 0 to 1 and rests at both ends", () => {
  expect([0, 10, 15, 20, 30].map((t) => smooth(10, 20, t))).toEqual([0, 0, 0.5, 1, 1]);
});

test("a curve goes through its moments with no jump, and rests outside them", () => {
  const curve = through([0, -1], [100, 3], [300, 2]);
  expect([-50, 0, 100, 300, 900].map(curve)).toEqual([-1, -1, 3, 2, 2]);
  expect(steepest(curve, 300)).toBeLessThan(0.07);
});

describe("a stroke", () => {
  const go = stroke({ closes: [60, 235], glides: 230, ends: 660, lands: 400 });

  test("carries it from 0 to 1, always on, and at rest at both ends", () => {
    expect(go(0)).toBe(0);
    expect(go(660)).toBeCloseTo(1, 6);
    expect(go(5000)).toBeCloseTo(1, 6);
    const way = moments(660, 10).map(go);
    expect(way.every((part, i) => i === 0 || part >= way[i - 1])).toBe(true);
    expect(go(20) - go(0)).toBeLessThan(0.001);
    expect(go(660) - go(640)).toBeLessThan(0.001);
  });

  test("the closing bell gives the speed, and the rest is a glide", () => {
    const speed = (t: number) => go(t + 10) - go(t);
    expect(speed(235)).toBeGreaterThan(speed(120));
    expect(speed(235)).toBeGreaterThan(speed(420));
  });
});

test("an eased time starts and ends with the way, and follows its curve", () => {
  const ease = eased(0.42, 0, 0.2, 1);
  expect(ease(0)).toBeCloseTo(0, 6);
  expect(ease(1)).toBeCloseTo(1, 6);
  expect(ease(0.1)).toBeLessThan(0.05);
  expect(ease(0.5)).toBeGreaterThan(0.7);
  expect(eased(0.25, 0.25, 0.75, 0.75)(0.3)).toBeCloseTo(0.3, 6); // a straight line
});

test("a way starts and ends where it should, and its heading is that of its handles", () => {
  const way = wayOf({ x: 0, y: 100 }, { x: 0, y: 50 }, { x: 50, y: 0 }, { x: 100, y: 0 });
  expect(way(0)).toEqual({ x: 0, y: 100 });
  expect(way(1)).toEqual({ x: 100, y: 0 });
  expect(Math.abs(headingOf(way, 0))).toBeLessThan(2); // straight up
  expect(Math.abs(headingOf(way, 1) - 90)).toBeLessThan(2); // to the right
});

test("a step goes in its direction", () => {
  const { x, y } = towards({ x: 10, y: 10 }, 90, 5);
  expect([x, y].map((v) => Math.round(v))).toEqual([15, 10]);
  expect(towards({ x: 10, y: 10 }, 0, 5)).toEqual({ x: 10, y: 5 });
});

test("a movement in steps has each moment at its place in the time", () => {
  expect(moments(100, 33)).toEqual([0, 100 / 3, 200 / 3, 100]);
  expect(inSteps([0, 50, 200], (t) => `translate(${t}px)`)).toEqual([
    { transform: "translate(0px)", offset: 0, easing: "linear" },
    { transform: "translate(50px)", offset: 0.25, easing: "linear" },
    { transform: "translate(200px)", offset: 1, easing: "linear" },
  ]);
});
