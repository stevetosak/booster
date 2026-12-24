import { describe, expect, test, vi } from "vitest";
import { closeQuestion, endAsks } from "./closing";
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

test("the end of an idle agent asks while a prompt waits in it", async () => {
  const waiting = { count: 1, reason: "draft" as const, first: "look at the log" };
  expect(await closeQuestion({ ...session("a:idle"), waiting }, running())).toEqual({ kind: "close", session: "a" });
});

test.each([["working", true], ["waiting", true], ["background", true], ["idle", false], ["asks", false], ["starting", false]])("the end of an agent that is %s asks: %s", async (state, asks) => {
  const core = running({ line: "sleep 600", state: "foreground" });
  expect(await closeQuestion(session("a:" + state), core)).toEqual(asks ? { kind: "close", session: "a" } : null);
  expect(core.commands).not.toHaveBeenCalled();
});

test("the question names what the end would stop", () => {
  const asks = (state: string, more = {}) => endAsks({ ...session("a:" + state), ...more });
  expect(asks("working")).toBe("End it while Claude Code works?");
  expect(asks("waiting")).toBe("End it while it waits for you?");
  expect(asks("background")).toBe("End it with the task in its background?");
  expect(asks("background", { shown: { state: "working", since: "", background: 3 } })).toBe("End it with the 3 tasks in its background?");
  expect(asks("idle")).toBe("End it?");
});
