import { describe, expect, test } from "vitest";
import { aboutOf, firstOf } from "./about";
import type { Brief, Session } from "./core";
import { agent, finished, node, overviewTask, past, project, session, thread } from "./fixtures";
import { noMain } from "./tree";
import type { CardOf } from "./treeCards";

const now = new Date("2026-12-12T11:00:00Z");
const at = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
const says = (of: CardOf) => {
  const { task, status, state, age } = aboutOf(of, "/home/me", now);
  return [task, status, state, age].filter(Boolean).join(" | ");
};
const brief = (minutes: number, more: Partial<Brief> = {}): Brief => ({ task: "Draw a map of the harbor", status: "The piers are drawn, the cranes come next", at: at(minutes), ...more });

describe("a session", () => {
  const live = (state: "working" | "waiting" | "idle", more: Partial<Session> = {}): Session => ({
    ...session("s@harbor"), title: "Harbor map", status: { state, since: at(6) }, brief: brief(5), ...more,
  });
  const of = (s: Session, task?: Parameters<typeof overviewTask>[1]): CardOf => ({ row: { session: s, node: node("s", task && { task: overviewTask("map", task) }), end: "", done: false } });

  test("says what the work is for and where it stands, in the words that were written for it", () => {
    expect(says(of(live("idle")))).toBe("Draw a map of the harbor | The piers are drawn, the cranes come next | idle | 6 min");
    expect(says(of(live("working")))).toContain("the cranes come next | working | 6 min");
  });
  test("whose work another machine has now says that, until it asks", () => {
    const to = (since?: string, state: "idle" | "waiting" = "idle"): CardOf => ({ row: { session: live(state), node: node("s", { task: overviewTask("map") }), end: "on macbook", done: false, moved: { to: "macbook", since, session: { host: "booster", id: "s" } } } });
    expect(says(to(at(130)))).toBe("Draw a map of the harbor | macbook has its work now | idle | 2 h ago");
    expect(says(to())).toBe("Draw a map of the harbor | macbook has its work now | idle");
    expect(says(to(at(130), "waiting"))).not.toContain("macbook");
  });
  test("that went on since says itself what it does", () => {
    const old = { brief: brief(7) };
    const runs = { name: "Bash", detail: "make check", since: at(1) };
    expect(says(of(live("working", { ...old, tool: runs })))).toBe("Draw a map of the harbor | Runs make check | working | 6 min");
    expect(says(of(live("working", old)))).toContain(" | Works | working");
    expect(says(of(live("waiting", { ...old, tool: { name: "AskUserQuestion", detail: "Which crane?", since: "" } })))).toContain(" | Which crane? | waiting");
    const waits = (detail?: string) => says(of(live("waiting", { ...old, tool: runs, status: { state: "waiting", since: at(6), detail } })));
    expect(waits("Bash")).toContain(" | Asks for your yes to run make check | waiting");
    expect(waits("an answer in the terminal")).toContain(" | Waits for you: an answer in the terminal | waiting");
    expect(waits()).toContain(" | Waits for you | waiting");
    expect(says(of(live("working", { ...old, status: { state: "working", since: at(6), background: 2 } })))).toContain(" | Its turn has ended; 2 tasks run on in the background | background");
    const asks = { status: { state: "idle" as const, since: at(6) }, shown: { state: "waiting" as const, since: at(6), question: "Which pier is the first?" } };
    expect(says(of(live("idle", { ...old, ...asks })))).toContain(" | Which pier is the first? | waiting | 6 min");
    expect(says(of(live("idle", old)))).toContain(" | Its turn has ended | idle");
    const sections = { sectionTitles: ["the shore", "the piers"] };
    expect(says(of(live("idle", old), sections))).toContain(" | Its turn has ended | idle");
    expect(says(of(live("idle", { brief: undefined })))).toBe("Harbor map | Nothing runs in it now | idle | 6 min");
    expect(says(of(live("idle", { brief: undefined }), sections))).toContain(" | Last done: the piers | idle");
  });
  test.each([
    ["Read", "/p/harbor/src/pier.ts", "Reads src/pier.ts"],
    ["Grep", "crane", "Searches for crane"],
    ["Agent", "Count the piers", "Gives work to a subagent: Count the piers"],
    ["mcp__drive__search", undefined, "Uses drive search"],
    ["Bash", undefined, "Uses Bash"],
  ])("says of the tool %s %s: %s", (name, detail, want) => {
    expect(says(of(live("working", { brief: undefined, tool: { name, detail, since: "" } })))).toContain(` | ${want} | working`);
  });
  test("keeps the words of a turn that goes on for ten minutes, and those of its end for good", () => {
    const long = (state: "working" | "idle", minutes: number) => says(of(live(state, { status: { state, since: at(90) }, brief: brief(minutes) })));
    expect(long("working", 9)).toContain(" | The piers are drawn, the cranes come next | working | 1 h");
    expect(long("working", 11)).toContain(" | Works | working | 1 h");
    expect(long("idle", 89)).toContain(" | The piers are drawn, the cranes come next | idle | 1 h");
  });
  test("with no words of its own takes those of its Task, of its thread, or its name", () => {
    const none = live("idle", { brief: undefined });
    expect(says(of(none, { goal: "Draw every pier. Then the cranes, each with its number." }))).toMatch(/^Draw every pier \| /);
    expect(says({ ...of(none), thread: thread("r", { summary: "raise the limit" }) })).toMatch(/^raise the limit \| /);
    expect(says(of(none))).toMatch(/^Harbor map \| /);
  });
  test("waits for the Operator while their text holds a prompt back", () => {
    expect(says(of(live("idle", { waiting: { count: 1, reason: "draft", first: "x" } })))).toBe("Draw a map of the harbor | 1 prompt waits: your text is not sent | waiting");
    expect(says(of(live("working", { waiting: { count: 1, reason: "turn", first: "x" } })))).toContain("the cranes come next | working");
  });
  test("says no age in its first minute", () => expect(says(of(live("working", { status: { state: "working", since: at(0) }, brief: undefined })))).toBe("Harbor map | Works | working"));
});

test("a finished session says what came of it, in the words written at its end, else in those of its result", () => {
  const of = (b?: Brief): CardOf => {
    const f = finished("w@harbor", { ended: at(12), brief: b, finished: { task: "map", text: "The map is merged. It has 9 piers." } });
    return { row: { session: f, node: node("w", { task: overviewTask("map", { goal: "Draw the map" }) }), end: "", done: false, finished: f } };
  };
  expect(says(of(brief(12, { status: "The map is on the wall" })))).toBe("Draw a map of the harbor | The map is on the wall | finished | 12 min ago");
  expect(says(of(brief(20)))).toBe("Draw a map of the harbor | The map is merged | finished | 12 min ago");
  expect(says(of())).toBe("Draw the map | The map is merged | finished | 12 min ago");
});

test("a past session says what came of it, else the last that was known of it", () => {
  const of = (more: Parameters<typeof past>[1]): CardOf => ({ past: past("p@harbor", { label: "Harbor map", ended: at(180), ...more }) });
  expect(says(of({ verdict: "holds", result: "all counted", brief: brief(300) }))).toBe("Draw a map of the harbor | All counted | finished | 3 h ago");
  expect(says(of({ verdict: "not met", result: "no review yet", task: { id: "map", goal: "Draw the map", status: "closed" } }))).toBe("Draw the map | No review yet | off | 3 h ago");
  expect(says(of({ brief: brief(300) }))).toBe("Draw a map of the harbor | The piers are drawn, the cranes come next | off | 3 h ago");
  expect(says(of({}))).toBe("Harbor map | Nothing says what came of it | off | 3 h ago");
});

test("a thread says what it asks and whose move it is; one that is held waits for the Operator, also with a session on it", () => {
  const asks = thread("r", { summary: "raise the limit" });
  expect(says({ thread: asks })).toBe("raise the limit | Infra took it 40 min ago; infra's move | off");
  const held = { ...asks, waits: "operator" as const };
  const row = { session: { ...session("q@infra:idle"), brief: brief(5) }, node: node("q"), end: "", done: false };
  expect(says({ thread: held, row })).toBe("raise the limit | Waits for your release | waiting");
  expect(says({ thread: asks, row })).toMatch(/^Draw a map of the harbor \| /);
});

test("an Agent with no main session says what it keeps, and what a click does; so does a Project that no Agent owns", () => {
  const quay = agent("quay");
  expect(says({ agent: quay, none: noMain(quay, { offered: false, starts: false }) })).toBe("quay keeps its own repository | No main session runs; a click starts one | off");
  const more = (n: number) => says({ agent: agent("quay", { repositories: [...quay.repositories, ...[..."abcde"].slice(0, n).map((name) => ({ key: `h/o/${name}` }))] }), none: noMain(quay, { offered: false, starts: false }) }).split(" | ")[0];
  expect([more(1), more(3), more(5)]).toEqual(["quay keeps its own repository and a", "quay keeps its own repository, a, b and c", "quay keeps its own repository, a, b and 3 more"]);
  expect(says({ agent: quay, none: noMain(quay, { offered: false, starts: true }) })).toContain(" | Its main session starts | off");
  const bare = agent("bare", { store: undefined, repositories: [] });
  expect(says({ agent: bare, none: noMain(bare, { offered: false, starts: false }) })).toBe("bare keeps no repository yet | No store, so no main session | off");
  expect(says({ project: project("pier"), starts: true })).toBe("pier is a Project that no Agent keeps | No session runs; a click starts one | off");
});

test.each([
  ["Fix it. Then test it.", "Fix it"],
  ["Is it fast? No.", "Is it fast?"],
  ["Take a map, e.g. the one of the harbor", "Take a map, e.g. the one of the harbor"],
  ["- Read 2.5 pages\nof it", "Read 2.5 pages of it"],
  ["", ""],
  [`${"harbor ".repeat(30)}`, `${"harbor ".repeat(11)}harbor…`],
])("the first sentence of %j is %j", (text, want) => expect(firstOf(text)).toBe(want));
