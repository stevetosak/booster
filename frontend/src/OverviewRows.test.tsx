import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { overviewOf, cardOf, rowKey } from "./overview";
import { OverviewCard } from "./OverviewCard";
import { OverviewHeads, OverviewRows } from "./OverviewRows";
import type { Overview, OverviewProject } from "./core";
import { agent, overviewTask as task, node, project as feedProject, session, tree } from "./fixtures";
import { groupsOf } from "./model";

const now = new Date(2026, 11, 12, 10, 42);
const at = (day: number) => new Date(2026, 11, day, 9).toISOString();
const reading = { readAt: "", problems: [], errors: [] };
const closed = (id: string, day: number, plan?: string) => task(id, { status: "closed", closedAt: at(day), updated: at(day), plan });

const mine = task("feat-second-layout", { plan: "layout.md", branch: "master", sessions: ["w"], updated: at(12), next: "Draw the narrow one", worktree: "/p/app" });
const app: OverviewProject = {
  name: "app", dir: "/p/app", ...reading, errors: ["kalfa defer list: no"],
  plans: [
    { path: "layout.md", title: "Layout: two of them", status: "proposed", progress: { done: 30, total: 33 }, next: { label: "The narrow window" } },
    { path: "light.md", title: "A light theme", status: "proposed", progress: { done: 0, total: 3 } },
  ],
  finished: [{ path: "meter.md", title: "The meter: what it costs" }],
  tasks: [mine, task("fix-tab-arrows", { branch: "master", sessions: ["w"], updated: at(3) }), closed("feat-restart", 11, "meter.md"), closed("feat-index", 11), closed("feat-slots", 11)],
  deferred: [{ id: "d", summary: "A plugin for the mail", created: "2026-11-30", condition: "a week is free" }],
};
const overview: Overview = { projects: [app, { name: "lib", dir: "/p/lib", tasks: [], plans: [], deferred: [], ...reading }], personal: { ...reading, deferred: [{ id: "q", summary: "A quiz", created: "2026-11-30" }] } };
const groups = groupsOf({ projects: [feedProject("app"), feedProject("lib")], sessions: [session("w@app:waiting")] });
const agents = tree([agent("app", { yours: [node("w", { task: mine })] })]);

const nothing = () => {};
const drawn = (unfolded: string[] = [], query = "") =>
  renderToStaticMarkup(<OverviewRows view={overviewOf(overview, groups, agents, "app", now, query)} filtered={query !== ""} unfolded={new Set(unfolded)} onFlip={nothing} onProject={nothing} onCard={nothing} />);
/** The texts of the page, one per element. */
const says = (html: string) => html.split(/<[^>]*>/).map((t) => t.replace(/&#x27;/g, "'").trim()).filter(Boolean);
const between = (html: string, from: string, to: string) => html.slice(html.indexOf(from), html.indexOf(to, html.indexOf(from)));

describe("the Overview's rows", () => {
  test("the headings count each column", () => {
    expect(says(renderToStaticMarkup(<OverviewHeads view={overviewOf(overview, groups, agents, "app", now, "")} />))).toEqual(expect.arrayContaining(["Done", "3 Tasks since 29 Nov", "Now", "1 Plan under way, 2 open Tasks", "Next", "1 Plan not begun, 2 deferred"]));
  });

  test("a folded row: the pace, what ended, one line per thing under way, and what comes next", () => {
    const html = drawn();
    const row = between(html, 'aria-label="app"', "</section>");
    expect(html).toContain('aria-label="app" aria-current="true"');
    expect(row).toContain('<button class="overview-fold" type="button" aria-expanded="false" title="Show all of app">');
    expect(says(row).slice(1)).toEqual([
      "ap", "app", "today", "Done", "3 done", "The meter", "Plan finished", "Restart", "yesterday",
      "Layout", "30/33", "The narrow window",
      "Tab arrows", "still since 3 Dec",
      "Not begun", "A light theme", "1 deferred", "kalfa defer list: no",
    ]);
    // The Plan's bar has the mark of its Task and its light; the other Task of the branch has none.
    expect(row).toContain('<button class="overview-plan waiting moves" type="button" aria-expanded="false" title="Layout: two of them\nSecond layout: waits for you"><span class="overview-meter" style="--p:91%">');
    expect(row.match(/class="state waiting"/g)).toHaveLength(1);
    expect(row.match(/class="overview-dot"/g)).toHaveLength(1);
    expect(row).toContain('<p class="overview-fault">kalfa defer list: no</p>');
  });

  test("a folded row with several Tasks on no Plan: one line under the Plans, with the mark of the Task that waits", () => {
    const waits = task("fix-tab-arrows", { updated: at(3), next: "Try it on two screens" });
    const b: Overview = { ...overview, projects: [{ ...app, tasks: [task("feat-index", { updated: at(12) }), task("feat-slots", { updated: at(11) }), waits] }] };
    const view = overviewOf(b, groups, tree([agent("app", { workers: [node("w", { task: waits })] })]), "app", now);
    const row = (open: string[]) => between(renderToStaticMarkup(<OverviewRows view={view} filtered={false} unfolded={new Set(open)} onFlip={nothing} onProject={nothing} onCard={nothing} />), 'aria-label="app"', "</section>");

    const folded = row([]);
    expect(says(folded).slice(6, 12)).toEqual(["Layout", "30/33", "The narrow window", "3 Tasks: Tab arrows, Index, Slots", "waits for you", "Try it on two screens"]);
    expect(folded).toContain('title="Tab arrows: waits for you\nIndex: today 09:00\nSlots: yesterday"><span class="state waiting" role="img" aria-label="waits for you">');
    expect(folded).toContain('title="Tab arrows: Try it on two screens"');
    expect(folded).not.toContain("What this Task is about");

    expect(row([rowKey("app")]).match(/What this Task is about/g)).toHaveLength(3);
    expect(row([rowKey("app")])).not.toContain("3 Tasks");
  });

  test("a folded row with more waiting Plans than lines: the line of those left out has the mark", () => {
    const tasks = [1, 2, 3, 4].map((n) => task(`t-${n}`, { plan: `${n}.md`, updated: at(12 - n) }));
    const plans = tasks.map((t) => ({ path: t.plan!, title: t.plan!, status: "active", progress: { done: 1, total: 2 } }));
    const b: Overview = { ...overview, projects: [{ ...app, plans, tasks }] };
    const last = (states: string[]) => {
      const sessions = groupsOf({ projects: [feedProject("app")], sessions: states.map((s, i) => session(`w${i + 1}@app:${s}`)) });
      const view = overviewOf(b, sessions, tree([agent("app", { workers: tasks.map((t, i) => node(`w${i + 1}`, { task: t })) })]), "app", now);
      const html = renderToStaticMarkup(<OverviewRows view={view} filtered={false} unfolded={new Set()} onFlip={nothing} onProject={nothing} onCard={nothing} />);
      return /<button class="overview-more" type="button">(.*? under way)<\/button>/.exec(html)![1];
    };
    expect(last(["waiting", "waiting", "waiting", "waiting"])).toBe('<span class="state waiting" role="img" aria-label="waits for you"></span>1 more Plan under way');
    // The one that waits has a line of its own, so nothing is left to say.
    expect(last(["working", "working", "working", "waiting"])).toBe("1 more Plan under way");
  });

  test("an open row: every Task under its Plan, with its own step", () => {
    const row = between(drawn([rowKey("app")]), 'aria-label="app"', "</section>");
    expect(says(row)).toEqual(expect.arrayContaining(["Restart", "Index", "Slots", "Layout", "Second layout", "waits for you", "Draw the narrow one"]));
    expect(row).toContain('aria-expanded="true" title="Show less of app"');
    expect(row).toContain('class="overview-plan waiting moves" type="button" aria-expanded="true"');
    expect(row).toContain('<div class="overview-now under">');
  });

  test("a filter opens what it finds, with nothing to fold", () => {
    const html = drawn([], "plugin");
    expect(says(html)).toEqual(expect.arrayContaining(["1 deferred", "A plugin for the mail", "when a week is free"]));
    expect(html).not.toContain("aria-expanded");
    expect(html).not.toContain('aria-label="Personal"');
    // What the filter hides is not nothing.
    expect(html).not.toContain("Nothing");
  });

  test("the personal items have a row, and the quiet Projects a line", () => {
    const html = drawn();
    expect(says(between(html, 'aria-label="Personal"', "</section>")).slice(1)).toEqual(["Personal", "1 deferred"]);
    expect(html).toContain("Nothing done, open or planned in lib.");
  });

  test("the Agents, their threads and the tiles of Now are in the tree, not here", () => {
    expect(drawn()).not.toMatch(/class="(ag-|now-strip|ntile)/);
  });
});

describe("a Task's card", () => {
  const card = (id: string, sessions = [session("w@app:waiting")]): ReactElement => (
    <OverviewCard card={cardOf(overview, { project: "app", record: `/r/${id}.md` }, agents, sessions, now)!} at={{ x: 0, y: 0 }} onDismiss={nothing} onSession={nothing} onStart={nothing} />
  );

  test("an open Task: the way to its session, its next step and its goal", () => {
    expect(says(renderToStaticMarkup(card("feat-second-layout")))).toEqual(["Second layout", "Close", "last touched today, Layout: two of them", "Claude Code, waits for you", "Next", "Draw the narrow one", "Goal", "goal feat-second-layout"]);
  });

  test("with no session of its own, a new one in its checkout", () => {
    expect(says(renderToStaticMarkup(card("feat-second-layout", [])))).toContain("New session");
    expect(renderToStaticMarkup(card("fix-tab-arrows"))).toContain('title="A new session in /p/app"');
  });

  test("a closed Task: what its Sections did, and no way to a session", () => {
    const b: Overview = { ...overview, projects: [{ ...app, tasks: [task("done", { status: "closed", closedAt: at(10), sectionTitles: ["The core", "The page"], next: "nothing" })] }] };
    const html = renderToStaticMarkup(<OverviewCard card={cardOf(b, { project: "app", record: "/r/done.md" }, agents, [], now)!} at={{ x: 0, y: 0 }} onDismiss={nothing} onSession={nothing} onStart={nothing} />);
    expect(says(html)).toEqual(["Done", "Close", "closed 10 Dec", "What was done", "The core", "The page", "Goal", "goal done"]);
  });
});
