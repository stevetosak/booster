import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import type { PastSession } from "./core";
import { past } from "./fixtures";
import { cameOf, daysOf, markOf, noTranscript, ranAt, ranFor, starterText, whoseOf } from "./past";
import { PastRow } from "./PastPage";
import { Facts } from "./PastSessionPage";

/** A moment in the tests' own zone, whatever that is. */
const at = (day: number, hour: number, min = 0) => new Date(2026, 11, day, hour, min).toISOString();
const now = new Date(2026, 11, 14, 12);
const task = { id: "count-crates", goal: "Count the crates", status: "closed" as const };

describe("what came of a past session", () => {
  const came = (more: Partial<PastSession>) => cameOf(past("w@harbour", more));
  test("is the result that its Task's close gave", () => expect(came({ result: "every crate is counted", verdict: "holds", task })).toBe("every crate is counted"));
  test("is how its Task stands when there is no result", () => {
    expect(came({ task: { ...task, status: "open" } })).toBe("its Task is still open");
    expect(came({ task })).toBe("its Task is closed");
  });
  test("is how the thread of a request session stands", () => {
    const thread = { id: "r1", summary: "more light", from: "harbour", to: "lantern", status: "done" };
    expect(came({ role: "request", thread })).toBe("the thread is done");
    expect(came({ role: "request", thread: { ...thread, status: "open" } })).toBe("the thread is open");
  });
  test("is nothing where nothing says it", () => expect(came({})).toBe(""));
  test("its mark says if the Done when held", () => {
    expect([markOf({ verdict: "holds" }), markOf({ verdict: "not met" }), markOf({})]).toEqual(["done", "unmet", "unknown"]);
  });
});

test("how long it ran, and when", () => {
  const ran = (from: string, to: string) => `${ranAt({ started: from, ended: to }, now)} (${ranFor({ started: from, ended: to })})`;
  expect(ran(at(14, 9, 5), at(14, 9, 39))).toBe("Today, 09:05 to 09:39 (34 min)");
  expect(ran(at(13, 22), at(14, 0, 5))).toBe("Yesterday, 22:00 to Today, 00:05 (2 h 5 min)");
  expect(ran(at(1, 8), at(4, 12))).toBe("1 Dec, 08:00 to 4 Dec, 12:00 (3 d 4 h)");
  expect(ranFor({ started: at(14, 9), ended: at(14, 9) })).toBe("under 1 min");
});

test("whose it was, and what started it", () => {
  expect(whoseOf(past("w@harbour", { role: "worker" }))).toBe("harbour, worker");
  expect(whoseOf(past("y@harbour", { role: undefined }))).toBe("harbour, yours");
  expect(whoseOf(past("f", { agent: undefined, role: undefined }))).toBe("Claude Code");
  expect(starterText({ role: "worker", startedBy: "m", starter: { id: "m", name: "Berth plan", kind: "claude", agent: "harbour", role: "main" } })).toBe("harbour, main: Berth plan");
  expect(starterText({ role: "worker", startedBy: "gone" })).toBe("a session that booster does not know any more");
  expect([starterText({ role: "worker" }), starterText({ role: "main" }), starterText({})]).toEqual(["kalfa", "booster", "you"]);
});

test("the list has a heading for each day, in the order of the core", () => {
  const all = [past("a", { ended: at(14, 10) }), past("b", { ended: at(14, 8) }), past("c", { ended: at(13, 8) }), past("d", { ended: new Date(2025, 10, 2, 9).toISOString() })];
  expect(daysOf(all, now).map((d) => `${d.name}: ${d.sessions.map((s) => s.id)}`)).toEqual(["Today: a,b", "Yesterday: c", "2 Nov 2025: d"]);
});

test("a row says its name, whose it was, its Task, what came of it, and when", () => {
  const s = past("w@harbour", { label: "Count the crates", role: "worker", task, verdict: "holds", result: "every crate is counted", started: at(14, 9), ended: at(14, 9, 34) });
  const text = renderToStaticMarkup(<PastRow of={s} onOpen={() => {}} />).replace(/<[^>]+>/g, "|").split("|").filter(Boolean);
  expect(text).toEqual(["Count the crates", "Count the crates", "09:34", "harbour, worker", "every crate is counted", "34 min"]);
});

describe("an open one", () => {
  const facts = (more: Partial<Parameters<typeof Facts>[0]["of"]>) =>
    renderToStaticMarkup(<Facts of={{ ...past("w@harbour", { started: at(14, 9), ended: at(14, 9, 34), dir: "/home/me/src/harbour" }), conversation: true, dirGone: false, ...more }} home="/home/me" now={now} />);
  test("says what came of its Task, and that its folder is gone", () => {
    const h = facts({ task, verdict: "not met", proof: "one crate is missing", doneWhen: "the list is complete", branch: "count", dirGone: true });
    expect(h).toContain("one crate is missing");
    expect(h).toContain("Done when: the list is complete");
    expect(h).toContain("this folder is gone");
    expect(h).toContain('class="board-unmet"');
  });
  test("draws a Task's words as text, and a long one with a way to the rest", () => {
    const h = facts({ task: { ...task, goal: `<img src=x>${"long ".repeat(200)}` } });
    expect(h).not.toContain("<img");
    expect(h).toContain("Show the rest");
  });
  test("says why it has no transcript", () => {
    expect(noTranscript({ conversation: true, kind: "claude" }, false)).toBe("");
    expect(noTranscript({ conversation: true, kind: "claude" }, true)).toContain("is gone");
    expect(noTranscript({ conversation: false, kind: "claude" }, false)).toContain("cannot tell");
  });
});
