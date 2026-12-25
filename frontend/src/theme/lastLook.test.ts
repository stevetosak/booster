import { beforeEach, expect, test, vi } from "vitest";
import type { Theme } from "../core";
import { applyTheme } from "./apply";
import { keepLook, showLastLook } from "./lastLook";

const theme = (ground: Theme["ground"], colors: Record<string, string>): Theme => ({ id: "t", name: "t", own: false, ground, colors, glass: { tint: "#234" }, terminal: {}, syntax: {} });
const kept = new Map<string, string>();
let props: Map<string, string>;
let root: HTMLElement;
beforeEach(() => {
  kept.clear();
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
  vi.stubGlobal("document", {});
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "#012" })); // what tokens.css has
  props = new Map();
  root = { style: { setProperty: (n: string, v: string) => props.set(n, v), removeProperty: (n: string) => props.delete(n) }, dataset: {} } as unknown as HTMLElement;
});

test("a window starts in the look of the last one, and the next theme takes its place whole", () => {
  keepLook(theme("light", { ink: "#111", rule: "#ccc" }), 0.4);
  expect(showLastLook(root)).toEqual({ light: true, tint: "#234", through: 0.4 });
  expect(root.dataset.ground).toBe("light");
  expect(Object.fromEntries(props)).toEqual({ "--color-ink": "#111", "--color-rule": "#ccc", "--glass-tint": "#234" });
  applyTheme(root, theme("dark", { ink: "#eee" }));
  expect(root.dataset.ground).toBe("dark");
  expect(Object.fromEntries(props)).toEqual({ "--color-ink": "#eee", "--glass-tint": "#234" });
});

test.each([["nothing"], ["{}"], ['{"tokens":7}'], ["no JSON"]])("a first window, or one with %s kept, has the look of tokens.css", (was) => {
  if (was !== "nothing") kept.set("booster.look", was);
  expect(showLastLook(root)).toEqual({ light: false, tint: "#012", through: 0.5 });
  expect(root.dataset.ground).toBe("dark");
  expect(props.size).toBe(0);
});
