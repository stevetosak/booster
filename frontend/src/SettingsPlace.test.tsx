import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import type { Theme, ThemesState } from "./core";
import { readLayout } from "./layout";
import { settingDefs } from "./pageSettings";
import { SettingsPlace } from "./SettingsPlace";

const theme = (id: string, name: string, own = false): Theme => ({ id, name, own, ground: "dark", colors: { "paper-deep": "#111" }, glass: { tint: "#222", "light-a": "#333", "light-b": "#444" }, terminal: {}, syntax: {} });
const dark = theme("deep-water", "Deep water");
const noop = () => {};

function html(settings: Record<string, unknown>, themes: ThemesState = { themes: [dark, theme("mine", "Mine", true)] }, shown = dark, at: { key: string } | null = null) {
  return renderToStaticMarkup(
    <SettingsPlace
      defs={settingDefs}
      settings={settings}
      file="~/.config/booster/settings.json"
      themes={themes}
      theme={shown}
      layout={readLayout(settings.layout)}
      at={at}
      onSet={noop}
      onDefault={noop}
      onViewMenu={noop}
      onResetLayout={noop}
      onMakeTheme={noop}
      onOpen={noop}
    />,
  );
}

/** The row of a setting. */
const row = (page: string, key: string) => page.split("data-setting=").find((part) => part.startsWith(`"${key}"`))!;

test("every setting of the schema has a row with a control", () => {
  const page = html({});
  for (const d of settingDefs) expect(row(page, d.key), d.key).toMatch(/<button|<input/);
  expect(page.match(/<h2>[^<]*/g)?.map((h) => h.slice(4))).toEqual(["Appearance", "Layout", "Agents", "Ask about code", "Inbox", "Files", "Editor", "Terminal"]);
});

test("each control shows the value in use, and Default only for a value the file names", () => {
  const page = html({ "editor.autosave": false, "ask.effort": "high", "terminal.fontSize": 18 });
  expect(row(page, "editor.autosave")).toContain('role="switch" aria-checked="false"');
  expect(row(page, "ask.effort")).toContain('aria-pressed="true">high');
  expect(row(page, "terminal.fontSize")).toContain('value="18"');
  expect(row(page, "terminal.fontSize")).toContain("Back to the default: 14 px");
  expect(row(page, "ask.model")).toContain('aria-pressed="true">Opus');
  expect(row(page, "ask.model")).not.toContain("Back to the default");
});

test("a slider stands at its value, with a mark at the default", () => {
  const at = (settings: Record<string, unknown>) => row(html(settings), "window.transparency");
  expect(at({})).toMatch(/type="range" min="0" max="100"[^>]*aria-valuetext="50 %"[^>]*value="50"/);
  expect(at({})).not.toContain("Back to the default");
  const clear = at({ "window.transparency": 80 });
  expect(clear).toContain("--at:0.8;--mark:0.5");
  expect(clear).toContain('<span class="at">80 %</span>');
  expect(clear).toContain("Back to the default: 50 %");
});

describe("the themes", () => {
  test("one card each, the chosen one pressed, and only the Operator's own with a button to edit it", () => {
    const page = row(html({ theme: "mine" }, undefined, theme("mine", "Mine", true)), "theme");
    expect(page.match(/aria-pressed="(true|false)"/g)).toEqual(['aria-pressed="false"', 'aria-pressed="true"']);
    expect(page.match(/title="Edit [^"]*"/g)).toEqual(['title="Edit mine.json"']);
    expect(page).toContain("Make a theme from Mine");
  });
  test("the card of a theme whose glass takes the Agent's colour shows several of them", () => {
    const light = { ...dark, agent: { "light-a": "oklch(0.64 0.16 0 / 0.25)" } };
    const page = row(html({}, { themes: [dark, light] }), "theme");
    expect(page.match(/oklch\(0\.64 0\.16 \d+ \/ 0\.25\)/g)).toHaveLength(5);
    expect(page.match(/radial-gradient/g)).toHaveLength(2);
  });
  test("a theme that is gone and a file that is no theme say so", () => {
    const page = row(html({ theme: "old" }, { themes: [dark], faults: [{ file: "old.json", fault: "line 2, column 1" }] }), "theme");
    expect(page).toContain("The settings name old, which is no theme now, so Deep water is in use.");
    expect(page).toContain("old.json is no theme: line 2, column 1");
  });
});

test("each view shows the slot it is in", () => {
  const page = row(html({ layout: { slots: { bottom: ["files"] } } }), "layout");
  expect(page).toMatch(/Files<\/span><button[^>]*>The bottom panel/);
  expect(page).toMatch(/Ask about code<\/span><button[^>]*>Right, top/);
});

test("the list of groups marks the first one, or the one of the setting to show", () => {
  const marked = (page: string) => page.match(/aria-current="true">([^<]*)/)?.[1];
  expect(marked(html({}))).toBe("Appearance");
  const at = html({}, undefined, undefined, { key: "terminal.scrollback" });
  expect(marked(at)).toBe("Terminal");
  expect(at.match(/class="setting found" data-setting="([^"]*)"/)?.[1]).toBe("terminal.scrollback");
});
