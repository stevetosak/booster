import { expect, test } from "vitest";
import type { Theme } from "../core";
import { applyTheme, chosenTheme, glassTone, themeTokens } from "./apply";

const theme = (id: string, colors: Record<string, string> = {}): Theme => ({ id, name: id, own: false, ground: "dark", colors, glass: {}, terminal: {}, syntax: {} });

test("a theme's tokens are the roles of its two grounds and its code colours", () => {
  expect(themeTokens({ ...theme("t", { accent: "#f0f" }), glass: { accent: "#0ff" }, syntax: { string: "#0f0" } })).toEqual([
    ["--color-accent", "#f0f"],
    ["--glass-accent", "#0ff"],
    ["--syn-string", "#0f0"],
  ]);
});

test("the glass takes the Agent's hue in a theme that says so, and only while there is an Agent", () => {
  const light = { ...theme("light"), glass: { tint: "#222", ink: "#fff" }, agent: { tint: "oklch(0.25 0.08 0 / 0.6)" } };
  expect(new Map(themeTokens(light, 180)).get("--glass-tint")).toBe("oklch(0.25 0.08 180 / 0.6)");
  expect(new Map(themeTokens(light, 180)).get("--glass-ink")).toBe("#fff");
  expect(new Map(themeTokens(light)).get("--glass-tint")).toBe("#222");
  expect(new Map(themeTokens({ ...light, agent: undefined }, 180)).get("--glass-tint")).toBe("#222");
  expect(glassTone(light, 180, 0.8)).toEqual({ light: false, tint: "oklch(0.25 0.08 180 / 0.6)", through: 0.8 });
  expect(glassTone({ ...light, ground: "light" })).toEqual({ light: true, tint: "#222", through: 0.5 });
});

test("the less shows through, the more solid the well is, and only a dark one gets clearer than its theme says", () => {
  const smoke = "rgb(0 0 0 / 0.5)";
  const dark = { ...theme("t", { "paper-deep": "#111" }), glass: { well: smoke } };
  const well = (of: Theme, through?: number) => new Map(themeTokens(of, null, through)).get("--glass-well");
  expect(well(dark)).toBe(smoke);
  expect(well(dark, 0)).toBe(`color-mix(in oklab, ${smoke} 0%, #111)`);
  expect(well(dark, 0.3)).toBe(`color-mix(in oklab, ${smoke} 60%, #111)`);
  expect(well(dark, 0.75)).toBe(`color-mix(in oklab, ${smoke} 83.3%, transparent)`);
  expect(well(dark, 1)).toBe(`color-mix(in oklab, ${smoke} 66.7%, transparent)`);
  expect(well({ ...dark, ground: "light" }, 0.3)).toBe(well(dark, 0.3));
  expect(well({ ...dark, ground: "light" }, 1)).toBe(smoke);
});

test("the theme the settings name, else Deep water, else none", () => {
  const list = [theme("deep-water"), theme("mine")];
  expect(chosenTheme(list, "mine")?.id).toBe("mine");
  expect(chosenTheme(list, "gone")?.id).toBe("deep-water");
  expect(chosenTheme([], "mine")).toBeNull();
});

test("a new theme takes the place of the last one's tokens", () => {
  const props = new Map<string, string>();
  const style = { setProperty: (n: string, v: string) => props.set(n, v), removeProperty: (n: string) => props.delete(n), getPropertyValue: (n: string) => props.get(n) ?? "" };
  const root = { style, dataset: {} as DOMStringMap } as unknown as HTMLElement;
  applyTheme(root, theme("a", { accent: "#f0f", ink: "#fff" }));
  expect(root.style.getPropertyValue("--color-ink")).toBe("#fff");
  expect(root.dataset.ground).toBe("dark");
  applyTheme(root, { ...theme("b", { accent: "#0ff" }), ground: "light" });
  expect(root.dataset.ground).toBe("light");
  expect(root.style.getPropertyValue("--color-accent")).toBe("#0ff");
  expect(root.style.getPropertyValue("--color-ink")).toBe("");
  applyTheme(root, null);
  expect(root.dataset.ground).toBe("dark");
  expect(root.style.getPropertyValue("--color-accent")).toBe("");
});

test("a token that stays the same is not set again: each one costs the styles of the whole page", () => {
  const set: string[] = [];
  const root = { style: { setProperty: (n: string) => set.push(n), removeProperty: () => {} }, dataset: {} } as unknown as HTMLElement;
  const dark = { ...theme("t", { "paper-deep": "#111", ink: "#fff" }), glass: { ink: "#fff", well: "#000" } };
  applyTheme(root, dark);
  expect(set.splice(0)).toHaveLength(4);
  applyTheme(root, dark, null, 0.2);
  expect(set).toEqual(["--glass-well"]);
});
