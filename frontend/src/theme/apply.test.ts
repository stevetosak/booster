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
  expect(glassTone(light, 180)).toEqual({ light: false, tint: "oklch(0.25 0.08 180 / 0.6)" });
  expect(glassTone({ ...light, ground: "light" })).toEqual({ light: true, tint: "#222" });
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
