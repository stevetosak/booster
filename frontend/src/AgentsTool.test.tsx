import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { AgentsTool, hasRow } from "./AgentsTool";
import type { AgentsTree, Core, FinishedSession, Offer, Project, Session, WaitingResult } from "./core";
import { agent, finished, overviewTask, past, project, result, session, shell, tree as shown } from "./fixtures";
import type { FrameOf } from "./Slots";
import { ProjectMarks } from "./ProjectMark";
import { foldersGroup, treeView } from "./tree";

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

type More = { live?: Session[]; finished?: FinishedSession[]; results?: WaitingResult[]; renaming?: string; opening?: string[]; offers?: Offer[]; past?: boolean; pastSession?: string; projects?: Project[]; onScreen?: string };
const html = (...of: Parameters<typeof tool>) => renderToStaticMarkup(tool(...of));
const tool = (t: AgentsTree | null, folded: string[] = [], current: string | null = null, error = "", more: More = {}) => (
  <AgentsTool
    frame={frame} core={core} tree={t} view={t && treeView(t, more.live ?? live, more.finished, more.projects)} error={error} live={more.live ?? live} results={more.results ?? []} home="/home/me" place={null} forYou={2} onPlace={nothing} current={current} folded={new Set(folded)} onFolded={nothing} rising={new Map()} covered={false} onMap={nothing}
    wantsKeys={false} onKeysTaken={nothing} onLeave={nothing} onSession={nothing} onFinished={nothing} onTakeAway={nothing} onOpenAgent={nothing} opening={new Set(more.opening)}
    renaming={more.renaming ?? null} onRenamed={nothing} onMenu={nothing} onFinishedMenu={nothing} onAgentMenu={nothing} onNewAgent={nothing} onMakeAgent={nothing} past={more.past ?? false} onPast={nothing} pastSession={more.pastSession ?? null} onPastSession={nothing} onAllPast={nothing} onRepository={nothing} offers={more.offers ?? []} onOffer={nothing} onProjects={nothing} onProject={nothing} onNewIn={nothing} onScreen={more.onScreen ?? null} onRefresh={nothing}
  />
  );
test("New Agent stands in the header, also with nothing in the tree, where it is the first way on", () => {
  const empty = html({ ...tree, agents: [], folders: [], problems: [] });
  expect(empty).toContain('title="New Agent"');
  expect(empty).not.toContain("Fold every group");
  expect(empty).toMatch(/class="btn primary"[^>]*>New Agent</);
  expect(html(tree)).toContain('title="New Agent"');
});

/** The texts on the screen, in their order, without the letters that stand where an Agent has no mark. */
const says = (h: string) => h.replace(/<span class="(?:visually-hidden|pmark plain)"[^>]*>[^<]*<\/span>/g, "").replace(/<[^>]+>/g, "|").replace(/&#x27;/g, "'").split("|").map((t) => t.trim()).filter(Boolean);

describe("the Agents tree", () => {
  test("a group: its header with its main session, the workers, the threads, Yours, the repositories", () => {
    const text = says(html(tree));
    expect(text.slice(text.indexOf("infra"), text.indexOf("finki"))).toEqual(["infra", "Mail reports", "DMARC reports", "asks", "work", "raise the limit", "Yours", "Old grafana", "doma", "infra", "charts"]);
    expect(text.slice(text.indexOf("finki"), text.indexOf("Folders"))).toEqual(["finki", "no store"]);
    expect(text.slice(text.indexOf("Folders"))).toEqual(["Folders", "Draft", "x", "a thread file is bad", "Read again"]);
  });

  test("a session whose work another machine has: the sign of a machine and its name, and still amber when it asks", () => {
    const moved = { to: "macbook", session: { host: "booster", id: "w" } };
    const at = (state: string) => {
      const worker = { ...tree.agents[0].workers[0], task: overviewTask("feat-dmarc", { moved }) };
      return html({ ...tree, agents: [{ ...tree.agents[0], workers: [worker] }] }, [], null, "", { live: live.map((s) => (s.id === "w" ? { ...session(`w@infra:${state}`), title: "DMARC reports", kalfaRole: "worker" as const } : s)) });
    };
    expect(at("idle")).toMatch(/class="gr[^"]* moved"[^>]*>(?:<[^>]+>)*<svg[^>]*gaway[^]*?DMARC reports[^]*?on macbook/);
    expect(at("waiting")).toMatch(/class="gr[^"]* waits moved"/);
    expect(at("waiting")).not.toContain("gaway");
  });

  test("a group counts its sessions once it is folded, since its rows say it before", () => {
    const text = says(html(tree, ["infra", foldersGroup]));
    expect(text.slice(text.indexOf("infra"), text.indexOf("finki"))).toEqual(["infra", "1 waits", "Mail reports"]);
    expect(text.slice(text.indexOf("Folders"), text.indexOf("Folders") + 2)).toEqual(["Folders", "1 idle"]);
  });

  test("a question in a last text and a background task: the mark, the count, and a word where there is no mark", () => {
    const at = (w: string, q = "q@infra:idle") => {
      const sessions = live.map((s) => (s.id === "w" ? { ...s, status: undefined, ...session(`w@infra:${w}`), title: "DMARC reports" } : s));
      const thread = { ...tree.agents[0].threads[0], session: "q" };
      return html({ ...tree, agents: [{ ...tree.agents[0], threads: [thread] }] }, [], null, "", { live: [...sessions, session(q)] });
    };
    expect(at("asks")).toMatch(/class="gr waits[^]*?class="state waiting"[^]*?DMARC reports/);
    expect(says(at("asks")).join("|")).toContain("DMARC reports|asks");
    expect(at("background")).toMatch(/class="state background"[^]*?DMARC reports[^]*?1 task/);
    const main = (state: string, folded: string[]) => says(html(tree, folded, null, "", { live: [{ ...session(`m@infra:${state}`), title: "Mail reports" }] })).join(" ");
    expect(main("background", [])).toContain("infra Mail reports 1 task");
    expect(main("background", ["infra"])).toContain("infra 1 working Mail reports 1 task");
    expect(main("waiting", [])).toContain("infra Mail reports asks");
    expect(says(at("idle", "q@infra:asks")).join("|")).toContain("raise the limit|asks");
    expect(says(at("idle", "q@infra:background"))).toContain("1 task");
    expect(says(at("idle"))).not.toContain("asks");
  });

  test("the header of an Agent with no main session says that none runs, and that a click starts one", () => {
    const none = live.filter((s) => s.id !== "m");
    const head = (opening: string[]) => {
      const text = says(html(tree, [], null, "", { live: none, opening }));
      return text[text.indexOf("infra") + 1];
    };
    expect(head([])).toBe("no main session runs");
    expect(head(["infra"])).toBe("its main session starts");
  });

  describe("the recent past sessions", () => {
    const quay = agent("quay", { past: { sessions: [past("a@quay", { label: "Count the crates", result: "all counted", verdict: "holds" }), past("b@quay", { label: "Paint the crane" })], all: 12 } });
    const h = html(shown([quay]), [], null, "", { live: [], past: true, pastSession: "b" });

    test("stand under a heading that leads to all of their Agent, with what came of each and when", () => {
      const text = says(h);
      expect(text.slice(text.indexOf("Past"), text.indexOf("Past") + 4)).toEqual(["Past", "12 in all", "Count the crates", "all counted"]);
      expect(text).toContain("All past sessions");
      expect(h).toContain('title="All past sessions of quay"');
    });
    test("are rows for the keys and the card, and the open one is marked", () => {
      expect(h.match(/data-card="p:\w+"/g)).toEqual(['data-card="p:a"', 'data-card="p:b"']);
      expect(h).toMatch(/class="gr past d1 last here" aria-current="true" data-nav="true" data-card="p:b"/);
    });
    test("fold with their group", () => expect(says(html(shown([quay]), ["quay"], null, "", { live: [], past: true }))).not.toContain("Count the crates"));
    test("leave the tree as it was while they are off", () => {
      const off = says(html(shown([agent("quay")]), [], null, "", { live: [] }));
      expect(off).not.toContain("All past sessions");
      expect(off).not.toContain("Past");
    });
  });

  describe("an Agent with no session at all", () => {
    const group = (a: AgentsTree["agents"][number], more: More = {}, folded: string[] = []) => /<section class="ag-group[^]*?<\/section>/.exec(html(shown([a]), folded, null, "", { live: [], ...more }))![0];
    /** What a screen reader gets and the eye does not. */
    const hidden = (h: string) => [...h.matchAll(/class="visually-hidden">([^<]*)/g)].map((m) => m[1]);

    test("is one line: its name, with a word only for what is out of the ordinary", () => {
      const h = group(agent("quay"));
      expect(says(h)).toEqual(["quay"]);
      expect(hidden(h)).toEqual(["no main session runs"]);
      expect(h).toContain('data-card="a:quay"');
      expect(says(group(agent("quay"), { opening: ["quay"] }))).toEqual(["quay", "starts"]);
      expect(says(group(agent("quay"), { results: [result("a@quay")] }))).toEqual(["quay"]);
      expect(hidden(group(agent("quay"), { results: [result("a@quay")] }))).toEqual(["no main session runs", "1 result waits"]);
    });

    test("has nothing to fold, unless it names several repositories", () => {
      expect(group(agent("quay"))).not.toMatch(/aria-expanded|gfold/);
      const two = agent("quay", { repositories: [...agent("quay").repositories, { key: "h/o/pier", project: "pier", dir: "/p/pier" }] });
      expect(says(group(two))).toEqual(["quay", "quay", "pier"]);
      expect(group(two)).toMatch(/aria-expanded="true"[^]*gfold/);
      expect(says(group(two, {}, ["quay"]))).toEqual(["quay"]);
    });

    test("says more on a second line once a session stands under it", () => {
      const y = session("y@quay:idle");
      const h = group(agent("quay", { yours: [{ id: "y", started: [] }] }), { live: [{ ...y, title: "Ports" }] });
      expect(says(h)).toEqual(["quay", "no main session runs", "Yours", "Ports"]);
      expect(h).toMatch(/class="tile"/); // no state in the corner of the mark
      expect(html(tree)).toMatch(/class="tile lit"/);
    });
  });

  test("the one repository of an Agent is a button in its header, and several are the group's last line", () => {
    const h = html(shown([agent("quay"), tree.agents[0]]));
    expect(h.match(/class="grepo"[^>]*/g)).toEqual([expect.stringContaining('title="Open quay in the code room" aria-label="Open quay in the code room"')]);
    expect([...h.matchAll(/class="rp"[^>]*>([^<]*)/g)].map((m) => m[1])).toEqual(["infra", "charts"]);
    const bad = html(shown([agent("quay", { repositories: [{ key: "h/o/quay" }] })]));
    expect(bad).toMatch(/class="grepo"[^>]*disabled="" title="h\/o\/quay is not a Project in booster"/);
  });

  test("a repository that is no Project here leads to its offer, and so does the header of an Agent whose store is one", () => {
    const away = agent("harbour", { repositories: [{ key: "h/o/harbour" }] });
    const offers: Offer[] = [{ key: "h/o/harbour", agents: ["harbour"] }];
    const offered = html(shown([away]), [], null, "", { offers });
    expect(says(offered)).toContain("clone or add");
    expect(offered).toMatch(/class="visually-hidden">its repository is not here</);
    expect(offered).toMatch(/class="grepo offered"[^>]*title="h\/o\/harbour is not here: clone or add it"/);
    const several = html(shown([{ ...away, repositories: [...away.repositories, { key: "h/o/pier" }] }]), [], null, "", { offers });
    expect(several).toMatch(/class="rp offered"[^>]*title="h\/o\/harbour is not here: clone or add it"/);
    expect(says(offered)).toContain("Clone or add 1 missing repository");
    const none = html(shown([away]));
    expect(none).toContain("no main session runs");
    expect(none).toMatch(/class="grepo"[^>]*disabled="" title="h\/o\/harbour is not a Project in booster"/);
    expect(none).not.toContain("not here");
  });

  test("a header has the mark of the Agent's Project, with its name where the Agent has another", () => {
    const [harbor, quay] = [agent("harbor"), agent("quay", { store: "h/o/pier", repositories: [{ key: "h/o/pier", project: "pier", dir: "/p/pier" }] })];
    const marks = new Map([["harbor", { letters: "ha", colour: 0 }], ["pier", { letters: "pi", colour: 1 }]]);
    const h = renderToStaticMarkup(<ProjectMarks.Provider value={marks}>{tool(shown([harbor, quay, agent("ledger")]))}</ProjectMarks.Provider>);
    const heads = [...h.matchAll(/class="to-main".*?<\/button>/g)].map(([b]) => /<span class="pmark.*?<\/span>/.exec(b)?.[0]);
    expect(heads[0]).toMatch(/title="harbor" aria-hidden="true">ha</);
    expect(heads[1]).toMatch(/title="pier" role="img" aria-label="pier">pi</);
    expect(heads[2]).toBe('<span class="pmark plain" aria-hidden="true">le</span>');
  });

  test("a folded group keeps its header and what it counts", () => {
    const text = says(html(tree, ["infra", foldersGroup]));
    expect(text).toContain("1 waits");
    expect(text).not.toContain("DMARC reports");
    expect(text).not.toContain("Draft");
  });

  test("a session says that a prompt waits for the Operator's text, and not that one waits for its turn", () => {
    const waiting = (id: string, reason: "draft" | "turn") => says(html(tree, [], null, "", { live: live.map((s) => (s.id === id ? { ...s, waiting: { count: 1, reason, first: "look" } } : s)) }));
    expect(waiting("m", "draft").join("|")).toContain("Mail reports|prompt waits");
    expect(waiting("y", "draft").join("|")).toContain("Old grafana|prompt waits");
    expect(waiting("m", "turn")).not.toContain("prompt waits");
  });

  test("a worker that finished keeps its row: what came of it and when, with nothing that asks", () => {
    const w = finished("w@infra", { title: "DMARC reports", ended: new Date().toISOString(), finished: { task: "dmarc", text: "merged, <i>all</i> green" } });
    const h = html(tree, [], null, "", { live: live.filter((s) => s.id !== "w"), finished: [w] });
    const row = /<button(?:(?!<button).)*data-finished="w".*?<\/button>/.exec(h)![0];
    expect(says(row)).toEqual(["DMARC reports", "merged, &lt;i&gt;all&lt;/i&gt; green", expect.stringMatching(/^\d\d:\d\d$/)]);
    expect(row).toContain('aria-label="finished"');
    expect(row).toMatch(/class="gr finished"/);
    expect(row).not.toContain('class="state');
    expect(says(h)).not.toContain("1 waits");
    expect(html(tree, [], null, "", { live: live.filter((s) => s.id !== "w") })).not.toContain("data-finished");
    expect(html(tree, [], null, "", { finished: [{ ...w, ended: "2026-12-01T12:00:00Z" }], live: live.filter((s) => s.id !== "w") })).toContain(">1 Dec<");
  });

  describe("a result that waits", () => {
    /** The elements with a mark: their first text, what the mark says and its number. */
    const marks = (results: WaitingResult[], folded: string[] = [], with_ = live) =>
      html(tree, folded, null, "", { live: with_, results })
        .split("data-nav")
        .flatMap((part) => {
          const mark = /class="gresult" title="([^"]*)">.*?<\/svg>(?:<span aria-hidden="true">(\d+)<\/span>)?<span class="visually-hidden">([^<]*)/.exec(part);
          return mark ? [[says(part.slice(part.indexOf(">") + 1))[0], mark[1], mark[2] ?? "", mark[3]].join("|")] : [];
        });

    test("marks the Agent's header, with the number of more than one, also when it is folded", () => {
      expect(marks([result("a@infra:m")])).toEqual(["infra|1 result waits:\nresult a||1 result waits"]);
      const two = [result("a@infra:m"), result("b@infra:m", { text: "<i>b</i>" })];
      const want = ["infra|2 results wait:\nresult a\n&lt;i&gt;b&lt;/i&gt;|2|2 results wait"];
      expect(marks(two)).toEqual(want);
      expect(marks(two, ["infra"])).toEqual(want);
    });

    test("marks the header of an Agent with no main session", () => {
      expect(marks([result("a@infra")], [], live.slice(1))).toEqual(["infra|1 result waits:\nresult a||1 result waits"]);
    });

    test("marks the row of another session too", () => {
      expect(marks([result("a@infra:m"), result("b@infra:y")])).toEqual(["infra|2 results wait:\nresult a\nresult b|2|2 results wait", "Old grafana|1 result waits:\nresult b||1 result waits"]);
    });

    test("marks nothing once the Operator saw it, and stands beside what asks for them", () => {
      expect(marks([result("a@infra:m", { seen: true }), result("b@infra:y", { seen: true })])).toEqual([]);
      const h = html(tree, [], null, "", { results: [result("a@infra:m")] });
      expect(h).toMatch(/class="gside"><span class="gresult"[^]*?<\/span><\/span><span class="gtopic">/);
      expect(html(tree, ["infra"], null, "", { results: [result("a@infra:m")] })).toMatch(/class="gside"><span class="gresult"[^]*?<\/span><span class="gwaits">1 waits/);
    });
  });

  describe("an orchestrator", () => {
    const sessions: Session[] = [
      ...live,
      { ...session("o@infra:waiting"), title: "Move the mail", kalfaAgent: "infra", kalfaRole: "orchestrator", startedBy: "m" },
      { ...session("ow@infra:idle"), title: "The mailbox", kalfaAgent: "infra", kalfaRole: "worker", startedBy: "o" },
      { ...session("q@finki:idle"), title: "Ports" },
    ];
    const asked: AgentsTree["agents"][number]["threads"][number] = { ...tree.agents[0].threads[0], id: "r9", summary: "open a port", from: { agent: "infra" }, to: "finki", session: "q" };
    const with_ = (sent = asked): AgentsTree => ({
      ...tree,
      agents: [{ ...tree.agents[0], orchestrators: [{ id: "o", role: "orchestrator", started: [{ id: "ow", role: "worker", started: [] }], sent: ["r9"] }] }, { ...tree.agents[1], threads: [sent] }],
    });
    const show = (t = with_(), more: Parameters<typeof html>[4] = {}, current: string | null = null) => html(t, [], current, "", { live: sessions, ...more });
    const rowWith = (h: string, name: string) => h.split("data-nav").map((part, i, all) => (all[i - 1]?.slice(all[i - 1].lastIndexOf("<")) ?? "") + part).find((part) => part.includes(`>${name}</`))!;

    test("stands over its workers and the threads it sent, before the thread its Agent received", () => {
      const text = says(show());
      expect(text.slice(text.indexOf("DMARC reports"), text.indexOf("Yours"))).toEqual(["DMARC reports", "asks", "Move the mail", "asks", "The mailbox", "finki", "open a port", "work", "raise the limit"]);
      expect(text.slice(text.lastIndexOf("finki"))).toEqual(expect.arrayContaining(["infra", "open a port"])); // the thread stays under its receiver
    });

    test("waits in amber, counts in the folded header, and has the mark of a result", () => {
      const h = show(undefined, { results: [result("a@infra:o")] });
      expect(says(html(with_(), ["infra"], null, "", { live: sessions }))).toContain("2 wait");
      expect(rowWith(h, "Move the mail")).toMatch(/^<button[^>]*class="gr lead waits"[^]*state waiting[^]*class="gresult"/);
    });

    test("has a name that can be a field, as a row has", () => {
      expect(show(undefined, { renaming: "o" }).match(/<input[^>]*>/g)).toEqual([expect.stringContaining('value="Move the mail"')]);
      const view = treeView(with_(), sessions);
      expect([hasRow(view, new Set(), "o"), hasRow(view, new Set(["infra"]), "o"), hasRow(view, new Set(), "q")]).toEqual([true, false, false]);
    });

    test("leaves the session on a thread it sent in its own place, and says that the thread waits for a release", () => {
      const h = show(undefined, { results: [result("a@finki:q")] }, "q");
      expect(h.match(/aria-current="true"/g)).toHaveLength(1);
      expect(h).toMatch(/class="gsub thread alone here"[^]*?class="gresult"/);
      expect(rowWith(h, "finki")).not.toContain("gresult");
      expect(says(show(with_({ ...asked, waits: "operator" }))).filter((t) => t === "waits")).toHaveLength(2);
    });

    test("gives each line a card of its own, also the two of one thread", () => {
      const keys = [...show().matchAll(/data-card="([^"]*)"/g)].map((m) => m[1]);
      expect(keys).toEqual(expect.arrayContaining(["s:o", "s:ow", "t:sent r9", "t:r9"]));
      expect(new Set(keys).size).toBe(keys.length);
    });
  });

  test("only the session on the screen has the plate", () => {
    const h = html(tree, [], "w");
    expect(h.match(/class="gr[^"]* here"/g)).toHaveLength(1);
    expect(h).toMatch(/aria-current="true"[^>]*><span class="state waiting"/);
  });

  test("a repository outside booster cannot open", () => {
    expect(html(tree)).toMatch(/disabled=""[^>]*title="h\/o\/charts is not a Project in booster"/);
  });

  describe("a Project that no Agent owns", () => {
    const lone = [project("infra"), project("pier"), project("crane")];
    const start = { ...session("p@pier:idle"), title: "Paint the pier" };
    const withPier = (more: More = {}, folded: string[] = [], t = tree) => html({ ...t, folders: [...t.folders, { id: "p", started: [] }] }, folded, null, "", { live: [...live, start], projects: lone, ...more });
    const section = (h: string, name: string) => new RegExp(`<section[^>]*aria-label="The Project ${name},[^]*?</section>`).exec(h)?.[0] ?? "";

    test("has a group of its own after the Agents and before Folders, also with no session", () => {
      const text = says(html(tree, [], null, "", { projects: lone }));
      expect(text.slice(text.indexOf("Projects with no Agent"))).toEqual(["Projects with no Agent", "pier", "crane", "Folders", "Draft", "x", "a thread file is bad", "Read again"]);
      expect(text.indexOf("Projects with no Agent")).toBeGreaterThan(text.indexOf("finki"));
    });

    test("holds its sessions, and Folders only those in no Project", () => {
      const text = says(withPier());
      expect(text.slice(text.indexOf("pier"), text.indexOf("x"))).toEqual(["pier", "Paint the pier", "crane", "Folders", "Draft"]);
    });

    test("has the way to an Agent before the one to a session, and an Agent has none", () => {
      const h = html(tree, [], null, "", { projects: [project("pier")] });
      expect(h.indexOf('aria-label="Make pier an Agent"')).toBeGreaterThan(0);
      expect(h.indexOf('aria-label="Make pier an Agent"')).toBeLessThan(h.indexOf('aria-label="New session in pier"'));
      expect(h.match(/aria-label="Make /g)).toHaveLength(1);
    });

    test("shows with no Agent in kalfa, and with no kalfa", () => {
      const text = says(withPier({}, [], { ...tree, agents: [], problems: [], errors: ["kalfa is not installed"] }));
      expect(text.filter((t) => ["infra", "pier", "crane"].includes(t))).toEqual(["infra", "pier", "crane"]);
      expect(text).toContain("Paint the pier");
      expect(text).not.toContain("No Agents and no Projects yet.");
    });

    test("folds when it has sessions, and has nothing to fold with none", () => {
      const folded = withPier({}, ["project pier"]);
      expect(says(folded)).not.toContain("Paint the pier");
      expect(section(folded, "pier")).toMatch(/aria-expanded="false"/);
      expect(section(folded, "crane")).not.toMatch(/aria-expanded|gfold/);
      const rows = (keys: string[]) => hasRow(treeView({ ...tree, folders: [{ id: "p", started: [] }] }, [start], [], lone), new Set(keys), "p");
      expect([rows([]), rows(["project pier"])]).toEqual([true, false]);
    });

    test("starts a session and opens its code from the header, which is marked while the Project is on the screen", () => {
      const h = section(withPier({ onScreen: "crane" }), "crane");
      expect(h).toContain('aria-label="New session in crane"');
      expect(h).toContain('aria-label="Open crane in the code room"');
      expect(h).toMatch(/class="to-main"[^>]*aria-current="true"/);
      expect(h).toContain('class="visually-hidden">no Agent<');
    });

    test("leads to a click for the rest, when many have no session", () => {
      const many = ["a", "b", "c", "d", "e", "f", "g", "pier", "h"].map((n) => project(n));
      const names = (h: string) => [...h.matchAll(/aria-label="The Project (\w+),/g)].map((m) => m[1]).join(" ");
      const h = withPier({ projects: many, onScreen: "h" });
      expect(names(h)).toBe("a b c d e pier h");
      expect(says(h)).toContain("2 more Projects");
      expect(names(withPier({ projects: many.slice(1) }))).toBe("b c d e f pier");
      expect(names(withPier({ projects: many.slice(2) }))).toBe("c d e f g pier h");
      expect(names(withPier({ projects: many }, [], { ...tree, agents: [] }))).toBe("a b c d e f g pier h");
    });
  });

  test("with no Agents and no Projects it says so, and leads to the Projects view", () => {
    const text = says(html({ ...tree, agents: [], problems: [] }));
    expect(text).toContain("No Agents and no Projects yet.");
    expect(text).toContain("Open Projects");
    expect(text).toContain("Folders");
  });

  test("a running shell has no row: it is in the Shells view", () => {
    expect(html(tree, [], null, "", { live: [...live, shell("s@infra")] })).toBe(html(tree));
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
    const all = [...live, { ...session("q@infra:idle"), kalfaRole: "request" as const }];
    const t: AgentsTree = { ...tree, agents: [{ ...tree.agents[0], threads: [{ ...tree.agents[0].threads[0], session: "q" }] }] };
    const rows = (folded: string[]) => all.filter((s) => hasRow(treeView(t, all), new Set(folded), s.id)).map((s) => s.id).join("");
    expect(rows([])).toBe("mwyf");
    expect(rows(["infra"])).toBe("mf");
    expect(rows([foldersGroup])).toBe("mwy");
    expect(hasRow(null, new Set(), "m")).toBe(false);
  });

  test("says why there is no tree", () => expect(says(html(null, [], null, "core gone"))).toContain("The Agents cannot be read: core gone"));
});
