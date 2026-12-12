import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { AgentsTool, foldersGroup, hasRow } from "./AgentsTool";
import type { AgentsTree, Core, Session } from "./core";
import { session } from "./fixtures";
import type { FrameOf } from "./Slots";
import { treeView } from "./tree";
import { TreeCard, type CardOf } from "./TreeCard";

const frame: FrameOf = { side: "left", onFold() {}, onMove() {} } as unknown as FrameOf;
const core = {} as Core;
const nothing = () => {};

const live: Session[] = [
  { ...session("m@infra:idle"), title: "Mail reports", kalfaAgent: "infra", kalfaRole: "main" },
  { ...session("w@infra:waiting"), title: "DMARC reports", kalfaRole: "worker", startedBy: "m" },
  { ...session("y@doma:idle"), title: "Old grafana" },
  { ...session("f:idle"), title: "Draft" },
];
const tree: AgentsTree = {
  agents: [
    {
      name: "infra", store: "h/o/infra", systems: ["kluster"], main: "m", workers: [{ id: "w", role: "worker", started: [] }],
      threads: [{ id: "r1", summary: "raise the limit", from: { agent: "work" }, to: "infra", status: "open", hops: 1, last: { verb: "new", by: "work", at: "" }, workers: [] }],
      yours: [{ id: "y", started: [] }], repositories: [{ key: "h/o/infra", project: "infra", dir: "/p/infra" }, { key: "h/o/charts" }], activity: [],
    },
    { name: "finki", systems: [], workers: [], threads: [], yours: [], repositories: [], activity: [] },
  ],
  folders: [{ id: "f", started: [] }], activity: [], readAt: "", problems: ["a thread file is bad"], errors: [],
};

const html = (t: AgentsTree | null, folded: string[] = [], current: string | null = null, error = "", more: { live?: Session[]; renaming?: string } = {}) =>
  renderToStaticMarkup(
    <AgentsTool
      frame={frame} core={core} tree={t} view={t && treeView(t, more.live ?? live)} error={error} live={more.live ?? live} home="/home/me" onBoard={false} current={current} folded={new Set(folded)} onFolded={nothing}
      wantsKeys={false} onKeysTaken={nothing} onLeave={nothing} onToBoard={nothing} onSession={nothing}
      renaming={more.renaming ?? null} onRenamed={nothing} onMenu={nothing} onRepository={nothing} onProjects={nothing} onRefresh={nothing}
    />,
  );
/** The texts on the screen, in their order. */
const says = (h: string) => h.replace(/<span class="visually-hidden">[^<]*<\/span>/g, "").replace(/<[^>]+>/g, "|").replace(/&#x27;/g, "'").split("|").map((t) => t.trim()).filter(Boolean);

describe("the Agents tree", () => {
  test("a group: its header with its main session, the workers, the threads, Yours, the repositories", () => {
    const text = says(html(tree));
    expect(text.slice(text.indexOf("infra"), text.indexOf("finki"))).toEqual(["infra", "1 waits", "Mail reports", "DMARC reports", "work", "raise the limit", "Yours", "Old grafana", "doma", "infra", "charts"]);
    expect(text).toContain("no store, so no main session");
    expect(text.slice(text.indexOf("Folders"))).toEqual(["Folders", "1 idle", "Draft", "x", "a thread file is bad", "Read again"]);
  });

  test("a folded group keeps its header and what it counts", () => {
    const text = says(html(tree, ["infra", foldersGroup]));
    expect(text).toContain("1 waits");
    expect(text).not.toContain("DMARC reports");
    expect(text).not.toContain("Draft");
  });

  test("only the session on the screen has the ring", () => {
    const h = html(tree, [], "w");
    expect(h.match(/class="gr[^"]* here"/g)).toHaveLength(1);
    expect(h).toMatch(/aria-current="true"[^>]*><span class="state waiting"/);
  });

  test("a repository outside booster cannot open", () => {
    expect(html(tree)).toMatch(/disabled=""[^>]*title="h\/o\/charts is not a Project in booster"/);
  });

  test("with no Agents in kalfa it opens the Projects view instead", () => {
    const text = says(html({ ...tree, agents: [], problems: [] }));
    expect(text).toContain("kalfa has no Agents.");
    expect(text).toContain("Open Projects");
    expect(text).toContain("Folders");
  });

  const shell = { ...session("s@infra"), title: "me@host: ~/infra" };

  test("the running shells are at the foot, also with no Agents and with no tree", () => {
    const more = { live: [...live, shell] };
    const foot = ["Shells", "infra", "infra"]; // its folder's name, then its Project
    for (const t of [tree, { ...tree, agents: [], folders: [] }, null]) {
      const text = says(html(t, [], null, "", more)).filter((x) => x !== "a thread file is bad" && x !== "Read again");
      expect(text.slice(-3)).toEqual(foot);
    }
    expect(says(html(tree))).not.toContain("Shells");
  });

  test("the renamed session has a field in its row, the main one in the header", () => {
    const fields = (id: string) => html(tree, [], null, "", { renaming: id }).match(/<input[^>]*>/g);
    expect(fields("w")).toEqual([expect.stringContaining('value="DMARC reports"')]);
    expect(fields("m")).toEqual([expect.stringContaining('value="Mail reports"')]);
    expect(fields("gone")).toBeNull();
    // A button cannot hold a field.
    expect(html(tree, [], null, "", { renaming: "m" })).not.toMatch(/<button[^>]*>(?:(?!<\/button>).)*<input/);
  });

  test("a session has a row unless its group is folded or a thread's heading stands for it", () => {
    const all = [...live, shell, { ...session("q@infra:idle"), kalfaRole: "request" as const }];
    const t: AgentsTree = { ...tree, agents: [{ ...tree.agents[0], threads: [{ ...tree.agents[0].threads[0], session: "q" }] }] };
    const rows = (folded: string[]) => all.filter((s) => hasRow(treeView(t, all), all, new Set(folded), s.id)).map((s) => s.id).join("");
    expect(rows([])).toBe("mwyfs");
    expect(rows(["infra"])).toBe("mfs");
    expect(rows([foldersGroup])).toBe("mwys");
    expect(hasRow(null, all, new Set(), "s")).toBe(true);
  });

  test("says why there is no tree", () => expect(says(html(null, [], null, "core gone"))).toContain("The Agents cannot be read: core gone"));
});

test("the card of a worker names who started it, what it does and what it used", () => {
  const worker: Session = {
    ...live[1], usage: { model: "Opus 5.5", effort: "high", context: { tokens: 104_000, size: 1_000_000, percent: 13 } }, filesWritten: 2,
    status: { state: "waiting", since: "", detail: "Bash" }, tool: { name: "Bash", detail: "make check", since: "" }, subagents: [{ id: "s", type: "Explore", task: "reads", started: "" }],
  };
  const of: CardOf = { row: { session: worker, node: { id: "w", role: "worker", started: [], task: { id: "t", goal: "read the reports", status: "open", updated: "", sectionTitles: ["the mailbox"] } }, end: "", done: false } };
  const h = renderToStaticMarkup(<TreeCard id="c" of={of} at={{ top: 0 } as DOMRect} core={core} tree={tree} live={live} home="/home/me" />);
  const text = says(h).join(" ");
  for (const part of ["Started by infra's main session : Mail reports", "Checkout /p/infra , main", "Task read the reports last Section: the mailbox", "Now waits for you: Bash make check", "Changes …", "it wrote 2 files", "Model Opus 5.5 , high effort", "Context 104k tokens , 13%", "Subagents Explore: reads"]) expect(text).toContain(part);
});
