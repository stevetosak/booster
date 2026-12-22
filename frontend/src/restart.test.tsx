import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { actionsAt } from "./actions";
import type { RestartPlan, Session } from "./core";
import { harnessFault, harnessText, heldIn, heldNow, readyText } from "./restart";
import { RestartDialog } from "./RestartDialog";

const nothing = () => {};
const never = () => new Promise<never>(nothing);
const session = (id: string, more: Partial<Session> = {}): Session => ({ id, kind: "claude", dir: "/w", title: "", name: id, size: { cols: 80, rows: 24 }, started: "2026-12-22T08:00:00Z", clients: 0, ...more }) as Session;
const plan: RestartPlan = {
  harnesses: [
    { id: "claude", found: true, version: "2.1.354", needed: true },
    { id: "pi", found: true, version: "1.5.2", needed: false },
  ],
  sessions: [
    { session: "cart", kind: "claude" },
    { session: "pier", kind: "claude", holds: "turn" },
    { session: "dock", kind: "pi", holds: "quiet" },
    { session: "gone", kind: "pi", holds: "draft" },
  ],
};

test("the question names the harnesses and the sessions that something holds", () => {
  expect(harnessText(plan)).toBe("Claude Code 2.1.354 and pi 1.5.2");
  expect(heldIn(plan, [session("cart"), session("pier"), session("dock")])).toEqual([{ id: "pier", name: "pier", why: "its turn is not at its end" }]);
  expect(readyText(3, 1)).toBe("3 sessions restart at once.");
  expect(readyText(3, 0)).toBe("All 3 restart at once.");
  expect(readyText(0, 2)).toBe("None can restart at once.");
});

test("a harness that does not run stops the restart with its reason", () => {
  expect(harnessFault(plan)).toBe("");
  expect(harnessFault({ ...plan, harnesses: [{ id: "claude", found: false, needed: true }] })).toBe("Claude Code is not found on the PATH.");
  expect(harnessFault({ ...plan, harnesses: [{ id: "claude", found: false, needed: true, fault: "claude does not run" }] })).toBe("claude does not run");
});

test("the question restarts nothing by itself and waits for the core's look", () => {
  const restartAgents = vi.fn(never);
  const html = renderToStaticMarkup(<RestartDialog core={{ restartPlan: never, restartAgents, keepAgents: never }} sessions={[session("cart"), session("pier"), session("sh", { kind: "shell" })]} onDismiss={nothing} />);
  expect(html).toContain("Restart 2 Agent sessions?");
  expect(html).toMatch(/<button[^>]* disabled=""[^>]*>Restart \(Enter\)/);
  expect(html).not.toContain("Restart all now");
  expect(restartAgents).not.toHaveBeenCalled();
});

test("while sessions wait, the dialog says which and why, and can leave them", () => {
  const sessions = [session("cart"), session("pier", { restart: "draft" }), session("dock", { restart: "trial" })];
  expect(heldNow(sessions).map((s) => s.id)).toEqual(["pier", "dock"]);
  const html = renderToStaticMarkup(<RestartDialog core={{ restartPlan: never, restartAgents: never, keepAgents: never }} sessions={sessions} onDismiss={nothing} />);
  expect(html).toContain("2 sessions still wait for the restart");
  expect(html).toContain("“pier”: it holds text that is not sent");
  expect(html).toContain("Leave them as they are");
  expect(html).toContain("Restart them now");
});

test("the action shows only while an agent's session lives", () => {
  const nowhere = { group: false, project: false, code: false, session: false, prompt: false, question: false, transcript: false, ordered: false, agent: false, file: false, shellKept: false, offers: false, picked: 0, unsorted: false };
  const names = (agents: boolean) => actionsAt({ ...nowhere, agents }).map((a) => a.name);
  expect(names(true)).toContain("Restart all Agent sessions");
  expect(names(false)).not.toContain("Restart all Agent sessions");
});
