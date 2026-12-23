import { expect, test } from "vitest";
import { pageSettings, settingDefs, settingsFor } from "./pageSettings";

test("the page's settings are the schema's defaults until the settings name them", () => {
  expect(pageSettings({})).toEqual({
    theme: "deep-water",
    through: 0.5,
    sessionKind: "claude",
    writtenOrder: false,
    autosave: true,
    serverIdle: 10 * 60_000,
    terminalFontSize: 14,
    scrollback: 10_000,
  });
  expect(pageSettings({ theme: "mine", "window.transparency": 80, "sessions.kind": "pi", "files.writtenOrder": true, "editor.autosave": false, "languageServers.idleMinutes": 2, "terminal.fontSize": 16, "terminal.scrollback": 5000 })).toEqual({
    theme: "mine",
    through: 0.8,
    sessionKind: "pi",
    writtenOrder: true,
    autosave: false,
    serverIdle: 2 * 60_000,
    terminalFontSize: 16,
    scrollback: 5000,
  });
});

test("a shell for New session, from an older file, means Claude Code", () => {
  expect(pageSettings({ "sessions.kind": "shell" }).sessionKind).toBe("claude");
});

test("a window with no glass has no setting for how much shows through it", () => {
  expect(settingsFor(true)).toEqual(settingDefs);
  const gone = settingDefs.filter((d) => !settingsFor(false).includes(d));
  expect(gone.map((d) => d.key)).toEqual(["window.transparency"]);
});

test("a value of the wrong type gives the default", () => {
  expect(pageSettings({ "terminal.fontSize": "big", "sessions.kind": "bash" })).toMatchObject({ terminalFontSize: 14, sessionKind: "claude" });
});
