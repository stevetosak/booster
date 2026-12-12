import { expect, test } from "vitest";
import type { Theme } from "../core";
import { applyTheme, chosenTheme, themeTokens } from "./apply";

const theme = (id: string, colors: Record<string, string> = {}): Theme => ({ id, name: id, own: false, colors, terminal: {}, syntax: {} });

test("a theme's tokens are its roles and its code colours", () => {
  expect(themeTokens({ ...theme("t", { accent: "#f0f" }), syntax: { string: "#0f0" } })).toEqual([
    ["--color-accent", "#f0f"],
    ["--syn-string", "#0f0"],
  ]);
});

test("the theme the settings name, else tosak Dark, else none", () => {
  const list = [theme("tosak-dark"), theme("mine")];
  expect(chosenTheme(list, "mine")?.id).toBe("mine");
  expect(chosenTheme(list, "gone")?.id).toBe("tosak-dark");
  expect(chosenTheme([], "mine")).toBeNull();
});

test("a new theme takes the place of the last one's tokens", () => {
  const props = new Map<string, string>();
  const style = { setProperty: (n: string, v: string) => props.set(n, v), removeProperty: (n: string) => props.delete(n), getPropertyValue: (n: string) => props.get(n) ?? "" };
  const root = { style } as unknown as HTMLElement;
  applyTheme(root, theme("a", { accent: "#f0f", ink: "#fff" }));
  expect(root.style.getPropertyValue("--color-ink")).toBe("#fff");
  applyTheme(root, theme("b", { accent: "#0ff" }));
  expect(root.style.getPropertyValue("--color-accent")).toBe("#0ff");
  expect(root.style.getPropertyValue("--color-ink")).toBe("");
  applyTheme(root, null);
  expect(root.style.getPropertyValue("--color-accent")).toBe("");
});
