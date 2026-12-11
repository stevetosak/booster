import { describe, expect, test } from "vitest";
import { boardView, dayTime, linesOf, nowTiles, quietText, readAgo, sessionsOf, taskState, whenOf, type Line } from "./board";
import type { Board, BoardPlan, BoardProject, BoardTask, Session } from "./core";
import { project as feedProject, session } from "./fixtures";
import { groupsOf } from "./model";

const task = (id: string, more: Partial<BoardTask> = {}): BoardTask => ({ id, goal: `goal ${id}`, status: "open", updated: "2026-12-01T10:00:00Z", ...more });
const plan = (path: string, status = "active"): BoardPlan => ({ path, title: `Plan ${path}`, status, progress: { done: 1, total: 4 } });
const reading = { readAt: "2026-12-02T10:00:00Z", problems: [], errors: [] };
const project = (name: string, more: Partial<BoardProject> = {}): BoardProject => ({ name, dir: "/p/" + name, tasks: [], plans: [], deferred: [], ...reading, ...more });
const board = (...projects: BoardProject[]): Board => ({ projects, personal: { deferred: [], ...reading }, agents: { agents: [], threads: [], ...reading } });
const groups = (names: string[], ...sessions: string[]) => groupsOf({ projects: names.map((n) => feedProject(n)), sessions: sessions.map(session) });
/** A line in short: the Plan's path when it is the first of its Plan, ">" for a later one, "-" for none; then the Task or "no Task". */
const short = (l: Line) => `${l.plan ? (l.first ? l.plan.path : ">") : "-"} ${l.task?.id ?? "no Task"}`;
const at = (day: string) => `2026-${day}Z`;

describe("linesOf", () => {
  test("each Plan with its open Tasks, the last worked on first, then the Plans with no Task", () => {
    const p = project("p", {
      plans: [plan("a.md"), plan("b.md", "proposed"), plan("c.md"), plan("d.md")],
      tasks: [
        task("old", { plan: "c.md", updated: at("11-20T10:00:00") }),
        task("new", { plan: "c.md", updated: at("12-01T10:00:00") }),
        task("closed", { plan: "a.md", status: "closed", updated: at("12-02T10:00:00") }),
        task("alone", { updated: at("11-25T10:00:00") }),
        task("gone", { plan: "x.md", updated: at("11-10T10:00:00") }),
        task("d", { plan: "d.md", updated: at("11-30T10:00:00") }),
      ],
    });
    expect(linesOf(p).map(short)).toEqual(["c.md new", "> old", "d.md d", "- alone", "- gone", "a.md no Task", "b.md no Task"]);
  });
});

describe("boardView", () => {
  const busy = project("busy", {
    plans: ["1", "2", "3", "4", "5", "6"].map((n) => plan(`${n}.md`)).concat([plan("p1.md", "proposed"), plan("p2.md", "proposed")]),
    tasks: [task("t", { plan: "1.md" })],
    deferred: [{ id: "d1", summary: "later", created: "" }],
  });
  const proposed = project("proposed", { plans: [plan("x.md", "proposed")] });
  const later = project("later", { deferred: [{ id: "d", summary: "one day", created: "" }] });
  const quiet = project("quiet");
  const broken = project("broken", { errors: ["kalfa: no"], problems: ["a page"] });
  const b = board(quiet, later, proposed, busy, broken);
  const g = groups(["later", "busy", "proposed", "quiet", "broken"]);

  test("the Projects with open work in the rail's order, the current one first; the rest at the foot", () => {
    const v = boardView(b, g, "proposed", "/home/me");
    expect(v.blocks.map((x) => `${x.project.name}${x.current ? "*" : ""}`)).toEqual(["proposed*", "busy", "broken"]);
    expect(v.rest.deferred).toEqual([{ project: "later", items: later.deferred }]);
    expect(v.rest.quiet).toEqual(["quiet"]);
    expect(v.blocks[2].faults).toEqual(["kalfa: no", "a page"]);
  });

  test("a block shows five lines and folds the rest, the proposed Plans with no Task unless they are all", () => {
    const v = boardView(b, g, "", "/home/me");
    const [busyBlock, proposedBlock] = [v.blocks.find((x) => x.project.name === "busy")!, v.blocks.find((x) => x.project.name === "proposed")!];
    expect(busyBlock.lines.map(short)).toEqual(["1.md t", "2.md no Task", "3.md no Task", "4.md no Task", "5.md no Task"]);
    expect(busyBlock.all).toHaveLength(8);
    expect(busyBlock.more).toBe("3 more: 1 active Plan with no Task, 2 proposed");
    expect(proposedBlock.lines.map(short)).toEqual(["x.md no Task"]);
    expect(proposedBlock.more).toBe("");
  });

  test("a query narrows the Board to what names it, unfolded", () => {
    const v = boardView(b, g, "", "/home/me", " PLAN 6");
    expect(v.blocks.map((x) => x.project.name)).toEqual(["busy"]);
    expect(v.blocks[0].lines.map(short)).toEqual(["6.md no Task"]);
    expect(v.blocks[0].more).toBe("");
    expect(boardView(b, g, "", "/home/me", "busy").blocks[0].lines).toHaveLength(8);
    expect(boardView(b, g, "", "/home/me", "quiet").rest.quiet).toEqual(["quiet"]);
    expect(boardView(b, g, "", "/home/me", "nothing")).toEqual({ tiles: [], blocks: [], rest: { deferred: [], quiet: [], personal: [], faults: [] } });
  });

  test("before the first read: Now only", () => {
    const v = boardView(null, groups(["p"], "a@p:working"), "", "/home/me");
    expect(v.tiles.map((t) => t.session.id)).toEqual(["a"]);
    expect(v.blocks).toEqual([]);
  });
});

describe("nowTiles", () => {
  const live = (text: string, since: string, more: Partial<Session> = {}): Session => {
    const s = session(text);
    return { ...s, ...more, status: { ...s.status!, since, ...more.status } };
  };

  test("the waiting ones first, the longest wait first, then the working ones in the rail's order", () => {
    const g = groupsOf({
      projects: [feedProject("p"), feedProject("q")],
      sessions: [
        live("w1@q:working", at("12-02T09:00:00")),
        live("a@p:waiting", at("12-02T09:30:00")),
        live("w2@p:working", at("12-02T09:10:00")),
        live("b@q:waiting", at("12-02T09:20:00")),
        live("i@p:idle", at("12-02T08:00:00")),
        session("sh@p"),
      ],
    });
    expect(nowTiles(g, null, "/home/me").map((t) => `${t.session.id}:${t.state}`)).toEqual(["b:waiting", "a:waiting", "w2:working", "w1:working"]);
  });

  test("a tile names its Project or folder, its Task or tab, and what it asks or did last", () => {
    const ask = live("a@p:waiting", at("12-02T09:00:00"), { status: { state: "waiting", since: "", detail: "Bash(make check)" } });
    const folder = { ...live("f:working", at("12-02T09:00:00")), dir: "/home/me/scratch", title: "Kernel upgrade" };
    const busy = live("w@p:working", at("12-02T09:00:00"));
    const g = groupsOf({ projects: [feedProject("p")], sessions: [ask, folder, busy] });
    const b = board(project("p", { tasks: [task("t", { goal: "The frame", sessions: ["w", "a"], sectionTitles: ["One", "Two"] }), task("c", { status: "closed", sessions: ["f"] })] }));
    expect(nowTiles(g, b, "/home/me").map((t) => [t.place, t.title, t.line])).toEqual([
      ["p", "The frame", "Waits for you: Bash(make check)"],
      ["p", "The frame", "Last: Two"],
      ["~/scratch", "Kernel upgrade", ""],
    ]);
    const plain = live("x@p:waiting", "");
    expect(nowTiles(groupsOf({ projects: [feedProject("p")], sessions: [plain] }), null, "")[0].line).toBe("Waits for you");
  });
});

test("sessionsOf: the live ones, the one that needs the Operator first", () => {
  const live = ["a:idle", "b:working", "c:waiting", "d", "e:starting", "x:waiting"].map(session);
  expect(sessionsOf(task("t", { sessions: ["a", "b", "c", "d", "e", "gone"] }), live).map((s) => s.id)).toEqual(["c", "b", "e", "a", "d"]);
  expect(sessionsOf(task("t"), live)).toEqual([]);
});

test("a Task's state and when it was last worked on", () => {
  const now = new Date(2026, 11, 2, 12, 0);
  const t = task("t", { sessions: ["a", "b"], updated: new Date(2026, 11, 2, 8, 5).toISOString() });
  expect(taskState(t, [session("a:idle"), session("b:working")])).toBe("working");
  expect(whenOf(t, [session("a:idle"), session("b:waiting")], now)).toBe("now");
  expect(whenOf(t, [session("a:idle")], now)).toBe("08:05");
  expect(taskState(t, [])).toBe("none");
});

test.each([
  [new Date(2026, 11, 2, 18, 20), "18:20"],
  [new Date(2026, 11, 1, 20, 24), "yesterday 20:24"],
  [new Date(2026, 10, 23, 9, 0), "23 Nov"],
  [new Date(2025, 11, 31, 9, 0), "31 Dec 2025"],
])("dayTime of %s is %s", (t, want) => expect(dayTime(t.toISOString(), new Date(2026, 11, 2, 19, 0))).toBe(want));

test("dayTime of no time is nothing", () => expect(dayTime("")).toBe(""));

test("readAgo: the oldest read", () => {
  const b = { ...board(project("p", { readAt: "2026-12-02T10:00:00Z" })), personal: { ...reading, deferred: [], readAt: "2026-12-02T09:59:48Z" } };
  expect(readAgo(b, new Date("2026-12-02T10:00:00Z"))).toBe("12 s ago");
  expect(readAgo(b, new Date("2026-12-02T10:03:30Z"))).toBe("3 min ago");
  expect(readAgo(b, new Date("2026-12-02T12:00:00Z"))).toBe("2 h ago");
});

test("quietText", () => {
  expect(quietText([])).toBe("");
  expect(quietText(["a"])).toBe("Nothing open in a.");
  expect(quietText(["a", "b", "c"])).toBe("Nothing open in a, b and c.");
});
