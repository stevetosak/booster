import { expect, test } from "vitest";
import { pageSettings } from "./pageSettings";

test("the page's settings are the schema's defaults until the settings name them", () => {
  expect(pageSettings({})).toEqual({
    theme: "tosak-dark",
    sessionKind: "claude",
    writtenOrder: false,
    autosave: true,
    serverIdle: 10 * 60_000,
    terminalFontSize: 14,
    scrollback: 10_000,
  });
  expect(pageSettings({ theme: "mine", "sessions.kind": "pi", "files.writtenOrder": true, "editor.autosave": false, "languageServers.idleMinutes": 2, "terminal.fontSize": 16, "terminal.scrollback": 5000 })).toEqual({
    theme: "mine",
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

test("a value of the wrong type gives the default", () => {
  expect(pageSettings({ "terminal.fontSize": "big", "sessions.kind": "bash" })).toMatchObject({ terminalFontSize: 14, sessionKind: "claude" });
});
