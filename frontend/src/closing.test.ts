import { describe, expect, test, vi } from "vitest";
import { closeQuestion } from "./closing";
import type { ShellCommand } from "./core";
import { session, shell } from "./fixtures";

const running = (...commands: ShellCommand[]) => ({ commands: vi.fn(async () => commands) });

describe("the end of a shell", () => {
  test("asks nothing at its prompt", async () => {
    const core = running();
    expect(await closeQuestion(shell("a@p"), core)).toBeNull();
    expect(core.commands).toHaveBeenCalledExactlyOnceWith("a");
  });

  test.each(["foreground", "background", "stopped"] as const)("asks about a command that is %s", async (state) => {
    const command = { line: "sleep 600", state };
    expect(await closeQuestion(shell("a@p"), running(command))).toEqual({ kind: "close", session: "a", commands: [command] });
  });

  test("asks when the core cannot tell", async () => {
    const core = { commands: () => Promise.reject(new Error("404 page not found")) };
    expect(await closeQuestion(shell("a@p"), core)).toEqual({ kind: "close", session: "a", commands: null });
  });
});

test.each([["working", true], ["waiting", true], ["idle", false], ["starting", false]])("the end of an agent that is %s asks: %s", async (state, asks) => {
  const core = running({ line: "sleep 600", state: "foreground" });
  expect(await closeQuestion(session("a:" + state), core)).toEqual(asks ? { kind: "close", session: "a" } : null);
  expect(core.commands).not.toHaveBeenCalled();
});
