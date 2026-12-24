import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { actionsAt } from "./actions";
import type { RestartPlan, Session } from "./core";
import { harnessFault, harnessText, heldNow, rowsOf } from "./restart";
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

test("the question names the harnesses, and what each held session waits for", () => {
  expect(harnessText(plan)).toBe("Claude Code 2.1.354 and pi 1.5.2");
  const { held, ready } = rowsOf(plan, [session("cart"), session("pier", { status: { state: "working", since: "2026-12-22T08:00:00Z" } }), session("dock")]);
  expect(held).toEqual([{ id: "pier", name: "pier", state: "working", when: "when its turn ends" }]);
  expect(ready.map((r) => r.id)).toEqual(["cart", "dock"]);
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
  expect(html).toMatch(/<button[^>]* disabled=""[^>]*>Restart<kbd>Enter/);
  expect(html.match(/<path /g)).toHaveLength(2);
  expect(html).not.toContain("Restart all now");
  expect(restartAgents).not.toHaveBeenCalled();
});

test("while sessions wait, the dialog says which and why, and can leave them", () => {
  const sessions = [session("cart"), session("pier", { restart: "draft" }), session("dock", { restart: "trial" })];
  expect(heldNow(sessions).map((s) => s.id)).toEqual(["pier", "dock"]);
  const html = renderToStaticMarkup(<RestartDialog core={{ restartPlan: never, restartAgents: never, keepAgents: never }} sessions={sessions} onDismiss={nothing} />);
  expect(html).toContain("2 sessions still wait for the restart");
  expect(html).toContain('<span class="name">pier</span><span class="when">after you send or clear its text</span>');
  expect(html).toContain("Later, so that nothing is lost <span>2</span>");
  expect(html).not.toContain("At once");
  expect(html).toContain("Leave them as they are");
  expect(html).toContain("Restart them now");
});

test("the action shows only while an agent's session lives", () => {
  const nowhere = { group: false, project: false, code: false, session: false, prompt: false, question: false, transcript: false, ordered: false, agent: false, file: false, shellKept: false, offers: false, picked: 0, unsorted: false };
  const names = (agents: boolean) => actionsAt({ ...nowhere, agents }).map((a) => a.name);
  expect(names(true)).toContain("Restart all Agent sessions");
  expect(names(false)).not.toContain("Restart all Agent sessions");
});
