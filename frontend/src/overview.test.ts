import { describe, expect, test } from "vitest";
import {
  allOpen, overviewOf, cardOf, dayOf, dayTime, deferredKey, doneKey, doneLines, firstStep, flipped, flippedAll, hiddenPlans, isEmpty, linesOf, newDays, planName, quietText, readAgo, rowKey, taskName, wayText,
  type OverviewView, type Line, type Row,
} from "./overview";
import type { AgentsTree, Overview, OverviewPlan, OverviewProject } from "./core";
import { agent, overviewTask as task, node, orchestrator, project as feedProject, session, thread, tree } from "./fixtures";
import { groupsOf } from "./model";

/** Saturday 12 December 2026, 10:42, on the Operator's clock. */
const now = new Date(2026, 11, 12, 10, 42);
/** A moment on a day of December; 0 and below are days of November. */
const at = (day: number, hour = 9) => new Date(2026, 11, day, hour, 5).toISOString();
const reading = { readAt: "2026-12-12T09:00:00Z", problems: [], errors: [] };
const plan = (path: string, done: number, total: number, more: Partial<OverviewPlan> = {}): OverviewPlan => ({ path, title: `Plan ${path}`, status: "active", progress: { done, total }, ...more });
const closed = (id: string, day: number, more = {}) => task(id, { status: "closed", closedAt: at(day), updated: at(day), ...more });
const item = (id: string, summary = `later ${id}`) => ({ id, summary, created: "2026-12-01" });
const project = (name: string, more: Partial<OverviewProject> = {}): OverviewProject => ({ name, dir: `/p/${name}`, tasks: [], plans: [], finished: [], deferred: [], ...reading, ...more });
const overview = (...projects: OverviewProject[]): Overview => ({ projects, personal: { deferred: [], ...reading } });
const groups = (names: string[], ...sessions: string[]) => groupsOf({ projects: names.map((n) => feedProject(n)), sessions: sessions.map(session) });

/** The Overview of one Project, with the sessions and the tree that say who works on it. */
function rowOf(p: OverviewProject, { sessions = [], agents = null, query = "" }: { sessions?: string[]; agents?: AgentsTree | null; query?: string } = {}): Row {
  return overviewOf(overview(p), groups([p.name], ...sessions), agents, "", now, query).rows[0];
}
const rowNames = (v: OverviewView) => v.rows.map((r) => r.project.name);
/** A line in short: what Now says, then the step beside it. */
const short = ({ plan, task, shared, mark, still, step }: Line) =>
  `${plan ? `[${plan.name} ${plan.done}/${plan.total}${mark === "none" ? "" : ` ${mark}`}${still && ` ${still}`}]` : `${shared || task!.name} (${task!.when})`}${step && ` → ${step}`}`;

describe("Done", () => {
  test("the Tasks closed in fourteen days, the last one first, and how many on each day", () => {
    const { done } = rowOf(project("p", { tasks: [closed("feat-b", 11, { closedAt: at(11, 8) }), closed("feat-a", 12), closed("fix-c", 11, { closedAt: at(11, 20) }), closed("first-day", -1), closed("too-old", -2), task("open", { updated: at(12) })] }));
    expect(done.tasks.map((t) => `${t.name} ${t.day}`)).toEqual(["A today", "C yesterday", "B yesterday", "First day 29 Nov"]);
    expect(done.perDay).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 1]);
  });

  test("without its moment, a Task was closed when its record was last written, or on its day when that was later", () => {
    const { done } = rowOf(project("p", { tasks: [
      task("same-day", { status: "closed", closed: "2026-12-10", updated: at(10, 15) }),
      task("written-later", { status: "closed", closed: "2026-12-08", updated: at(12) }),
      task("no-day", { status: "closed", updated: at(11) }),
    ] }));
    expect(done.tasks.map((t) => `${t.task.id} ${t.day}`)).toEqual(["no-day yesterday", "same-day 10 Dec", "written-later 8 Dec"]);
  });

  test("a Plan that ended counts while one of its Tasks closed in these days", () => {
    const p = project("p", {
      finished: [{ path: "a.md", title: "The meter: what a session costs" }, { path: "b.md", title: "Old" }],
      tasks: [closed("x", 10, { plan: "a.md" }), closed("y", -5, { plan: "b.md" })],
    });
    expect(rowOf(p).done.plans).toEqual(["The meter"]);
    expect(rowOf({ ...p, finished: undefined }).done.plans).toEqual([]); // from an older core
  });

  test("one scale for every Project, and the days that the bars name", () => {
    const v = overviewOf(overview(project("a", { tasks: [closed("x", 10), closed("y", 10), closed("z", 10)] }), project("b", { tasks: [closed("x", 9)] })), groups(["a", "b"]), null, "", now);
    expect([v.most, v.days[0], v.days[12], v.days[13]]).toEqual([3, "29 Nov", "yesterday", "today"]);
    expect(overviewOf(overview(project("q", { deferred: [item("d")] })), groups(["q"]), null, "", now).most).toBe(1);
  });

  test("a folded row names two, a Plan that ended among them; an open one eight, then the rest on a click", () => {
    const tasks = Array.from({ length: 11 }, (_, i) => closed(`t-${i}`, 12, { plan: i < 2 ? `${i}.md` : undefined }));
    const row = rowOf(project("p", { tasks, finished: [{ path: "0.md", title: "One" }, { path: "1.md", title: "Two" }] }));
    const counts = (open: boolean, all: boolean) => {
      const d = doneLines(row, open, all);
      return [d.plans.length, d.tasks.length, d.more];
    };
    expect([counts(false, false), counts(true, false), counts(true, true)]).toEqual([[1, 1, 10], [2, 8, 3], [2, 11, 3]]);
  });

  test("the day stands where it changes", () => {
    const { done } = rowOf(project("p", { tasks: [closed("a", 12), closed("b", 12), closed("c", 10)] }));
    expect(newDays(done.tasks)).toEqual(["today", "", "10 Dec"]);
  });
});

describe("Now and Next", () => {
  test("a Plan that says proposed and is nearly finished is under way; one that no one began is not", () => {
    const row = rowOf(project("p", {
      plans: [
        plan("nearly.md", 30, 33, { status: "proposed", next: { label: "The Overview's groups: a mockup round, then the change" } }),
        plan("fresh.md", 0, 4, { status: "proposed" }),
        plan("chosen.md", 0, 4),
        plan("with-a-task.md", 0, 4, { status: "proposed" }),
      ],
      tasks: [task("feat-x", { plan: "with-a-task.md", updated: at(12) })],
    }));
    expect(linesOf(row, false).map(short)).toEqual(["[Plan with-a-task.md 0/4]", "[Plan nearly.md 30/33] → The Overview's groups", "[Plan chosen.md 0/4]"]);
    expect(row.later.map((p) => p.path)).toEqual(["fresh.md"]);
  });

  test("the last touched first, and a Task on no open Plan stands alone", () => {
    const row = rowOf(project("p", {
      plans: [plan("a.md", 1, 4), plan("b.md", 1, 4)],
      tasks: [
        task("one", { plan: "b.md", updated: at(9) }), task("two", { plan: "b.md", updated: at(11) }),
        task("alone", { updated: at(10), next: "Ask for a check; then merge" }), task("its-plan-ended", { plan: "gone.md", updated: at(8) }),
      ],
    }));
    expect(linesOf(row, true).map(short)).toEqual(["[Plan b.md 1/4]", "Two (yesterday)", "One (9 Dec)", "Alone (10 Dec) → Ask for a check", "Its plan ended (8 Dec)", "[Plan a.md 1/4]"]);
    expect(linesOf(row, true).map((l) => l.first)).toEqual([true, false, false, true, true, true]);
  });

  test("a Task that no one touched for more than a week stands still, and says since when", () => {
    const row = rowOf(project("p", { plans: [plan("a.md", 1, 4), plan("b.md", 1, 4)], tasks: [task("old", { plan: "a.md", updated: at(4) }), task("week", { plan: "b.md", updated: at(5) })] }));
    expect(row.entries.map((e) => [e.moves, e.tasks[0].when])).toEqual([[true, "5 Dec"], [false, "still since 4 Dec"]]);
    expect(linesOf(row, false).map(short)).toEqual(["[Plan b.md 1/4]", "[Plan a.md 1/4 4 Dec]"]);
  });

  test("a Task of today has its time", () => {
    expect(rowOf(project("p", { tasks: [task("t", { updated: at(12, 8) })] })).entries[0].tasks[0].when).toBe("today 08:05");
  });

  test("of two Tasks on one branch, only the one that the Agents tree gives the session has its mark", () => {
    const mine = task("mine", { branch: "master", sessions: ["w"], updated: at(1) });
    const other = task("other", { branch: "master", sessions: ["w"], updated: at(12) });
    const agents = tree([agent("p", { yours: [node("w", { task: mine })] })]);
    const states = (sessions: string[], t: AgentsTree | null) => rowOf(project("p", { tasks: [mine, other] }), { sessions, agents: t }).entries.map((e) => `${e.tasks[0].task.id} ${e.tasks[0].state} ${e.tasks[0].when}`);
    expect(states(["w@p:working"], agents)).toEqual(["other none today 09:05", "mine working now"]);
    expect(states(["w@p:waiting"], agents)).toEqual(["other none today 09:05", "mine waiting waits for you"]);
    expect(states(["w@p:asks"], agents)).toEqual(["other none today 09:05", "mine waiting waits for you"]);
    expect(states(["w@p:background"], agents)).toEqual(["other none today 09:05", "mine background in the background"]);
    expect(states(["w@p:idle"], agents)).toEqual(["other none today 09:05", "mine none still since 1 Dec"]);
    // The session ended since the tree was read, or the tree is not there yet.
    expect(states([], agents)).toEqual(["other none today 09:05", "mine none still since 1 Dec"]);
    expect(states(["w@p:working"], null)).toEqual(["other none today 09:05", "mine none still since 1 Dec"]);
  });

  test("a Task of the same name in another Project does not take the mark", () => {
    const mine = { ...task("main"), record: "/p/a/.kalfa/tasks/main.md" };
    const theirs = { ...task("main"), record: "/p/b/.kalfa/tasks/main.md" };
    const v = overviewOf(overview(project("a", { tasks: [mine] }), project("b", { tasks: [theirs] })), groups(["a", "b"], "w@a:working"), tree([], [node("w", { task: mine })]), "", now);
    expect(v.rows.map((r) => r.entries[0].tasks[0].state)).toEqual(["working", "none"]);
  });

  test("every place of the tree gives its mark: a worker, one it started, one on a thread, an orchestrator, one it started, and Folders", () => {
    const tasks = ["a", "b", "c", "d", "e", "f"].map((id) => task(id));
    const [a, b, c, d, e, f] = tasks;
    const agents = tree([agent("p", { workers: [node("sa", { task: a, started: [node("sb", { task: b })] })], orchestrators: [orchestrator("se", { task: e, started: [node("sf", { task: f })] })], threads: [thread("r", { workers: [node("sc", { task: c })] })] })], [node("sd", { task: d })]);
    const row = rowOf(project("p", { tasks }), { sessions: ["sa@p:working", "sb@p:working", "sc@p:working", "sd:working", "se@p:working", "sf@p:working"], agents });
    expect(row.entries.map((e) => e.tasks[0].state)).toEqual(tasks.map(() => "working"));
  });

  test("a folded Plan shows the strongest mark of its Tasks, and what they say in its tip", () => {
    const [a, b] = [task("a", { plan: "p.md" }), task("b", { plan: "p.md" })];
    const row = rowOf(project("p", { plans: [plan("p.md", 1, 2)], tasks: [a, b] }), { sessions: ["sa@p:working", "sb@p:waiting"], agents: tree([agent("p", { workers: [node("sa", { task: a }), node("sb", { task: b })] })]) });
    const [line] = linesOf(row, false);
    expect([line.mark, line.tasks]).toEqual(["waiting", ["A: now", "B: waits for you"]]);
  });

  test("the Plan's next step stands beside it, else that of its last Task; a Task does not say the same again", () => {
    const p = project("p", {
      plans: [plan("a.md", 1, 2, { next: { label: "The check of a page that moved. It needs the list" } }), plan("b.md", 2, 2), plan("c.md", 1, 2), plan("d.md", 0, 0)],
      tasks: [task("t", { plan: "a.md", next: "The check of a page that moved: the test first", updated: at(12) }), task("u", { plan: "a.md", next: "Write the page", updated: at(11) }), task("v", { plan: "c.md", next: "Push it", updated: at(10) })],
    });
    const row = rowOf(p);
    expect(linesOf(row, true).map((l) => l.step)).toEqual(["The check of a page that moved", "", "Write the page", "", "Push it", "Every step is done: close the Plan", ""]);
    expect(linesOf(row, false).map((l) => [l.step, l.tip])).toEqual([
      ["The check of a page that moved", "The check of a page that moved. It needs the list"], ["Push it", "Push it"], ["Every step is done: close the Plan", ""],
    ]);
  });

  describe("a folded row", () => {
    const plans = (n: number) => Array.from({ length: n }, (_, i) => plan(`${i + 1}.md`, 1, 2));
    const folded = (p: Partial<OverviewProject>, on: { sessions?: string[]; agents?: AgentsTree } = {}) => {
      const row = rowOf(project("p", p), on);
      const hidden = hiddenPlans(row);
      return [...linesOf(row, false).map(short), hidden ? `${hidden.text}${hidden.waits ? " (waiting)" : ""}` : ""];
    };
    const night = task("feat-night-mode", { updated: at(12), next: "Try it at night" });
    const print = task("feat-print-view", { updated: at(11), next: "Draw the page" });
    const search = task("fix-slow-search", { updated: at(3) });

    test("the Plans come first, and the Tasks with no Plan share one line, the last touched first", () => {
      expect(folded({ plans: plans(2), tasks: [search, print, night] })).toEqual([
        "[Plan 1.md 1/2]", "[Plan 2.md 1/2]", "3 Tasks: Night mode, Print view, Slow search (today 09:05) → Try it at night", "",
      ]);
    });

    test("the shared line says in its tips each Task's time, and whose step stands beside it", () => {
      const [line] = linesOf(rowOf(project("p", { tasks: [print, night] })), false);
      expect([line.tasks, line.tip]).toEqual([["Night mode: today 09:05", "Print view: yesterday"], "Night mode: Try it at night"]);
    });

    test("one Task with no Plan has a line of its own after the Plans", () => {
      expect(folded({ plans: plans(1), tasks: [night] })).toEqual(["[Plan 1.md 1/2]", "Night mode (today 09:05) → Try it at night", ""]);
    });

    test("with no such Task, the Plans have all three lines", () => {
      expect(folded({ plans: plans(3) })).toEqual(["[Plan 1.md 1/2]", "[Plan 2.md 1/2]", "[Plan 3.md 1/2]", ""]);
      expect(folded({ plans: plans(5) }).slice(2)).toEqual(["[Plan 3.md 1/2]", "2 more Plans under way"]);
    });

    test("with more Plans than lines, the Tasks keep the last line, one or several", () => {
      expect(folded({ plans: plans(3), tasks: [night] }).slice(1)).toEqual(["[Plan 2.md 1/2]", "Night mode (today 09:05) → Try it at night", "1 more Plan under way"]);
      expect(folded({ plans: plans(4), tasks: [night, print] }).slice(1)).toEqual(["[Plan 2.md 1/2]", "2 Tasks: Night mode, Print view (today 09:05) → Try it at night", "2 more Plans under way"]);
    });

    describe("with Plans whose Task waits", () => {
      /** Four Plans with a Task each, 1.md touched last and 4.md longest ago, and who works on them. */
      const four = Array.from({ length: 4 }, (_, i) => task(`on-${i + 1}`, { plan: `${i + 1}.md`, updated: at(12 - i) }));
      const on = (...states: string[]) => ({
        sessions: states.map((s, i) => `s${i + 1}@p:${s}`),
        agents: tree([agent("p", { workers: four.map((t, i) => node(`s${i + 1}`, { task: t })) })]),
      });
      const plansOf = (lines: string[]) => lines.map((l) => /^\[Plan (\d)\.md 1\/2( \w+)?\]/.exec(l)?.slice(1).join("") ?? l);

      test("the Plan touched longest ago comes first when its Task waits, and the others keep their order", () => {
        const states = on("idle", "working", "idle", "waiting");
        expect(plansOf(folded({ plans: plans(4), tasks: four }, states))).toEqual(["4 waiting", "1", "2 working", "1 more Plan under way"]);
        expect(plansOf(folded({ plans: plans(4), tasks: [...four, night, print] }, states))).toEqual([
          "4 waiting", "1", "2 Tasks: Night mode, Print view (today 09:05) → Try it at night", "2 more Plans under way",
        ]);
      });

      test("several that wait keep their order among themselves", () => {
        expect(plansOf(folded({ plans: plans(4), tasks: four }, on("idle", "waiting", "idle", "waiting")))).toEqual(["2 waiting", "4 waiting", "1", "1 more Plan under way"]);
      });

      test("more of them than lines: the line of the Plans left out says that one waits", () => {
        const all = on("waiting", "waiting", "waiting", "waiting");
        expect(plansOf(folded({ plans: plans(4), tasks: four }, all))).toEqual(["1 waiting", "2 waiting", "3 waiting", "1 more Plan under way (waiting)"]);
        expect(plansOf(folded({ plans: plans(4), tasks: [...four, night] }, on("idle", "waiting", "waiting", "waiting")))).toEqual([
          "2 waiting", "3 waiting", "Night mode (today 09:05) → Try it at night", "2 more Plans under way (waiting)",
        ]);
      });

      test("opened, the Plans stand in the order of the last touched, whoever waits", () => {
        const row = rowOf(project("p", { plans: plans(4), tasks: four }), on("idle", "working", "idle", "waiting"));
        expect(linesOf(row, true).filter((l) => l.plan).map((l) => l.plan!.path)).toEqual(["1.md", "2.md", "3.md", "4.md"]);
      });
    });

    test("the Task that waits stands first on the shared line and gives it its mark, then the one at work", () => {
      const seen = (...sessions: string[]) => {
        const row = rowOf(project("p", { tasks: [night, print, search] }), { sessions, agents: tree([agent("p", { workers: [node("s", { task: print }), node("i", { task: search })] })]) });
        const [line] = linesOf(row, false);
        return [line.task!.state, short(line)];
      };
      expect(seen("s@p:working", "i@p:waiting")).toEqual(["waiting", "3 Tasks: Slow search, Print view, Night mode (waits for you)"]);
      expect(seen("s@p:working", "i@p:idle")).toEqual(["working", "3 Tasks: Print view, Night mode, Slow search (now) → Draw the page"]);
    });

    test("Tasks that all stand still say since when the last one does", () => {
      expect(folded({ tasks: [search, task("older", { updated: at(1) })] })).toEqual(["2 Tasks: Slow search, Older (still since 3 Dec)", ""]);
    });

    test("opened, each Task has its own line again, in the order of the last touched", () => {
      expect(linesOf(rowOf(project("p", { plans: plans(1), tasks: [night, print] })), true).map(short)).toEqual([
        "Night mode (today 09:05) → Try it at night", "Print view (yesterday) → Draw the page", "[Plan 1.md 1/2]",
      ]);
    });
  });
});

describe("the Overview", () => {
  const busy = project("busy", { plans: [plan("a.md", 1, 4)], deferred: [item("d1"), item("d2")] });
  const later = project("later", { deferred: [item("d")] });
  const doneOnly = project("done", { tasks: [closed("x", 10)] });
  const quiet = project("quiet", { tasks: [closed("long-ago", -20)] });
  const broken = project("broken", { errors: ["kalfa: no"], problems: ["a page"] });
  const all = overview(quiet, broken, later, doneOnly, busy);
  const g = groups(["later", "busy", "done", "quiet", "broken"]);

  test("a row per Project with anything to show, in the rail's order, the one the Operator came from first; the rest in one line", () => {
    const v = overviewOf(all, g, null, "done", now);
    expect(v.rows.map((r) => `${r.project.name}${r.current ? "*" : ""}`)).toEqual(["done*", "later", "busy", "broken"]);
    expect(v.quiet).toEqual(["quiet"]);
    expect(v.totals).toEqual({ done: 1, plans: 1, tasks: 0, later: 0, deferred: 3 });
  });

  test("a read that failed gives its Project a row, also with nothing else in it", () => {
    expect(overviewOf(all, g, null, "", now).rows.find((r) => r.project.name === "broken")!.faults).toEqual(["kalfa: no", "a page"]);
  });

  test("a row says when one of its Tasks was last touched", () => {
    expect(rowOf(project("p", { tasks: [closed("a", 9), task("b", { updated: at(11) })] })).last).toBe("yesterday");
    expect(rowOf(later).last).toBe("");
  });

  test("the personal deferred items and their faults", () => {
    const b: Overview = { ...all, personal: { ...reading, deferred: [item("quiz", "A quiz")], errors: ["no home"] } };
    expect(overviewOf(b, g, null, "", now).personal).toEqual({ deferred: [item("quiz", "A quiz")], faults: ["no home"] });
    expect(overviewOf(b, g, null, "", now).totals.deferred).toBe(4);
    expect(overviewOf(b, g, null, "", now, "quiz").personal).toEqual({ deferred: [item("quiz", "A quiz")], faults: [] });
    expect(overviewOf(b, g, null, "", now, "busy").personal).toEqual({ deferred: [], faults: [] });
  });

  test("before the first read, and with no Project, it is empty", () => {
    expect(isEmpty(overviewOf(null, g, null, "", now))).toBe(true);
    expect(isEmpty(overviewOf(overview(), g, null, "", now))).toBe(true);
    expect(isEmpty(overviewOf(overview(quiet), g, null, "", now))).toBe(false);
  });
});

describe("a filter", () => {
  const p = project("ledger", {
    plans: [plan("a.md", 1, 4, { title: "Reports: one per year" }), plan("b.md", 1, 4, { title: "Import" }), plan("c.md", 0, 4, { title: "Budget", status: "proposed" })],
    finished: [{ path: "z.md", title: "Accounts" }],
    tasks: [
      task("feat-first-page", { plan: "a.md" }), task("feat-total", { plan: "a.md", goal: "The sum of the year" }), task("fix-rounding", {}),
      closed("feat-open-account", 10, { plan: "z.md" }), closed("feat-colours", 9, { sectionTitles: ["Green for a gain"] }),
    ],
    deferred: [item("d", "A budget on paper")],
    errors: ["kalfa defer list: no"],
  });
  const found = (query: string) => {
    const v = overviewOf(overview(p, project("other")), groups(["ledger", "other"]), null, "", now, query);
    const [r] = v.rows;
    return r && { done: r.done.tasks.map((t) => t.task.id), plans: r.done.plans, now: r.entries.map((e) => e.plan?.name ?? e.tasks[0].name), later: r.later.map((l) => l.name), deferred: r.deferred.length };
  };

  test("narrows every column to what it names", () => {
    expect(found(" BUDGET ")).toEqual({ done: [], plans: [], now: [], later: ["Budget"], deferred: 1 });
    expect(found("first page")).toEqual({ done: [], plans: [], now: ["Reports"], later: [], deferred: 0 });
    expect(found("rounding")).toEqual({ done: [], plans: [], now: ["Rounding"], later: [], deferred: 0 });
    expect(found("green")).toEqual({ done: ["feat-colours"], plans: [], now: [], later: [], deferred: 0 });
    expect(found("accounts")).toEqual({ done: ["feat-open-account"], plans: ["Accounts"], now: [], later: [], deferred: 0 });
  });

  test("a Project's name keeps all of it, and a quiet one stays in its line", () => {
    expect(found("ledger")).toEqual({ done: ["feat-open-account", "feat-colours"], plans: ["Accounts"], now: ["Reports", "Rounding", "Import"], later: ["Budget"], deferred: 1 });
    expect(overviewOf(overview(p, project("other")), groups(["ledger", "other"]), null, "", now, "oth").quiet).toEqual(["other"]);
  });

  test("a fault shows with what was found, and alone only under its Project's name", () => {
    const view = (query: string) => overviewOf(overview(p, project("torn", { errors: ["no"] })), groups(["ledger", "torn"]), null, "", now, query);
    expect(view("rounding").rows.map((r) => r.faults)).toEqual([["kalfa defer list: no"]]);
    expect(rowNames(view("torn"))).toEqual(["torn"]);
    expect(isEmpty(view("nothing like it"))).toBe(true);
  });
});

describe("what is unfolded", () => {
  const v = overviewOf(overview(project("a", { deferred: [item("d")] }), project("b", { deferred: [item("d")] })), groups(["a", "b"]), null, "", now);

  test("a key flips, and leaves the others", () => {
    const one = flipped(new Set([doneKey("a")]), rowKey("a"));
    expect([...one]).toEqual([doneKey("a"), rowKey("a")]);
    expect([...flipped(one, rowKey("a"))]).toEqual([doneKey("a")]);
    expect(new Set([rowKey("a"), doneKey("a"), deferredKey("a"), deferredKey()]).size).toBe(4);
  });

  test("one button opens every row, and folds everything once all are open", () => {
    const some = new Set([rowKey("a"), deferredKey("b")]);
    const every = flippedAll(v, some);
    expect([allOpen(v, some), allOpen(v, every), every.has(deferredKey("b"))]).toEqual([false, true, true]);
    expect(flippedAll(v, every).size).toBe(0);
    expect(allOpen(overviewOf(null, [], null, "", now), new Set())).toBe(false);
  });
});

describe("a Task's card", () => {
  const open = task("feat-x", { plan: "a.md", updated: at(11), sessions: ["w", "main"], worktree: "/p/app-x" });
  const other = task("feat-y", { sessions: ["w"] });
  const ended = closed("fix-z", 10, { plan: "z.md", sessions: undefined });
  const b = overview(project("app", { plans: [plan("a.md", 1, 2, { title: "Pages: all of them" })], finished: [{ path: "z.md", title: "The meter" }], tasks: [open, other, ended] }));
  const agents = tree([agent("app", { main: "main", workers: [node("w", { task: open }), node("v", { task: open })] })]);
  const live = ["w@app:idle", "v@app:waiting", "main@app:working"].map(session);
  const of = (id: string, t: AgentsTree | null = agents, sessions = live) => cardOf(b, { project: "app", record: `/r/${id}.md` }, t, sessions, now);
  const ways = (id: string, t?: AgentsTree | null, sessions?: typeof live) => {
    const w = of(id, t, sessions)!.ways!;
    return [w.sessions.map((s) => s.id), w.nearby.map((s) => s.id), w.dir];
  };

  test("a closed Task says when and on which Plan, and has no way to a session", () => {
    expect(of("fix-z")).toEqual({ task: ended, name: "Z", about: "closed 10 Dec, The meter" });
  });

  test("an open one leads to its sessions, the one that needs the Operator first", () => {
    expect(of("feat-x")!.about).toBe("last touched yesterday, Pages: all of them");
    expect(ways("feat-x")).toEqual([["v", "w"], [], "/p/app-x"]);
  });

  test("with none, to those of its checkout that have no Task, and to a new one there", () => {
    expect(ways("feat-x", tree([agent("app", { main: "main" })]))).toEqual([[], ["main", "w"], "/p/app-x"]);
    // The session in its checkout works on the other Task.
    expect(ways("feat-y")).toEqual([[], [], "/p/app"]);
    expect(ways("feat-x", agents, [])).toEqual([[], [], "/p/app-x"]);
  });

  test("it is gone with its Task", () => {
    expect(of("gone")).toBeNull();
    expect(cardOf(null, { project: "app", record: "/r/feat-x.md" }, null, [], now)).toBeNull();
  });

  test("a way names the session, and that it waits", () => {
    expect(wayText({ ...session("a@app:waiting"), title: "The layout" })).toBe("The layout, waits for you");
    expect(wayText(session("a@app:asks"))).toBe("Claude Code, waits for you");
    expect(wayText(session("a@app:idle"))).toBe("Claude Code");
  });
});

test.each([
  ["feat-board-overview", "Board overview"],
  ["docs-worker-start", "Worker start, docs"],
  ["fix-ci-of-the-api", "CI of the API"],
  ["docs", "Docs"],
])("the Task %s is %s", (id, name) => expect(taskName({ id, goal: "g" })).toBe(name));

test("a Task named after the trunk has the first words of its goal", () => {
  expect(taskName({ id: "main", goal: "Read the report of the month, then write what is new" })).toBe("Read the report of the month");
  expect(taskName({ id: "master", goal: "Short" })).toBe("Short");
});

test("a Plan's name is its title up to the colon, without the Project's own", () => {
  expect(["The meter: what it costs", "Booster: an IDE for agents", "Pages"].map((t) => planName(t, "booster"))).toEqual(["The meter", "An IDE for agents", "Pages"]);
});

test("firstStep: up to the first mark with enough before it", () => {
  expect(firstStep("Push, PR, CI, merge; then close the Task")).toBe("Push, PR, CI, merge");
  expect(firstStep("Waits for the Operator: the choice of a name. Then the page")).toBe("Waits for the Operator: the choice of a name");
  expect(firstStep("Next: one; two three four.")).toBe("Next: one; two three four");
  expect(firstStep(undefined)).toBe("");
});

test.each([
  [new Date(2026, 11, 2, 18, 20), "18:20", "today"],
  [new Date(2026, 11, 1, 20, 24), "yesterday 20:24", "yesterday"],
  [new Date(2026, 10, 23, 9, 0), "23 Nov", "23 Nov"],
  [new Date(2025, 11, 31, 9, 0), "31 Dec 2025", "31 Dec 2025"],
])("%s", (t, time, day) => {
  const evening = new Date(2026, 11, 2, 19, 0);
  expect([dayTime(t.toISOString(), evening), dayOf(t, evening)]).toEqual([time, day]);
});

test("a day with a clock change is one day", () => {
  expect(dayOf(new Date(2026, 9, 24, 23, 0), new Date(2026, 9, 25, 12, 0))).toBe("yesterday");
  expect(dayOf(new Date(2026, 2, 28, 1, 0), new Date(2026, 2, 29, 23, 0))).toBe("yesterday");
});

test("no time is nothing", () => expect([dayTime(""), dayOf(new Date(""), now)]).toEqual(["", ""]));

test("readAgo: the oldest read", () => {
  const b = { ...overview(project("p", { readAt: "2026-12-02T10:00:00Z" })), personal: { ...reading, deferred: [], readAt: "2026-12-02T09:59:48Z" } };
  expect(readAgo(b, new Date("2026-12-02T10:00:00Z"))).toBe("12 s ago");
  expect(readAgo(b, new Date("2026-12-02T10:03:30Z"))).toBe("3 min ago");
  expect(readAgo(b, new Date("2026-12-02T12:00:00Z"))).toBe("2 h ago");
});

test("quietText", () => {
  expect(quietText([])).toBe("");
  expect(quietText(["a"])).toBe("Nothing done, open or planned in a.");
  expect(quietText(["a", "b", "c"])).toBe("Nothing done, open or planned in a, b and c.");
});
