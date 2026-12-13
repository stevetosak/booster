// Writes real-data.local.js, the Operator's own cards for board-cards.html?data=yours: node real-data.mjs
// It only reads: the running core's notes, sessions and Agents, and kalfa's Tasks through it. Git ignores what it
// writes, since this repository is public, and it prints no text of a note.
//
// Where a note stands in Inbox comes from real-sort.local.json, which an agent writes after it read the notes; git
// ignores it too. A note that it does not name is new when it is younger than `sortedAt`, else it stands alone:
//   { "sortedAt": "<ISO time>", "topics": [{ "id": "t-…", "name": "…", "about": "…" }],
//     "cards": { "<note id>": { "topic": "t-…" } | { "later": true } | { "title": "…", "mark": { "kind": "built", "text": "…", "proof": "PR #…" } } } }
// This script adds `marks` to it, so that a Project keeps its letters and its colour at the next run.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { overviewHtml } from "./overview.mjs";

const here = import.meta.dirname;
const KEPT_DAYS = 14;
const sortFile = join(here, "real-sort.local.json");
const sort = existsSync(sortFile) ? JSON.parse(readFileSync(sortFile, "utf8")) : { sortedAt: null, topics: [], cards: {} };
const now = new Date();

const json = (command, args, cwd) => JSON.parse(execFileSync(command, args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));

const fromCore = (path) =>
  new Promise((resolve, reject) => {
    const socketPath = join(process.env.XDG_RUNTIME_DIR, "booster", "core.sock");
    request({ socketPath, path }, (res) => {
      let body = "";
      res.on("data", (part) => (body += part)).on("end", () => (res.statusCode === 200 ? resolve(JSON.parse(body)) : reject(new Error(`${path}: ${res.statusCode}`))));
    }).on("error", reject).end();
  });

const [board, tree, notes] = [json("booster", ["board", "-json"]), await fromCore("/api/agents"), await fromCore("/api/notes")];

// ------------------------------------------------------------------ Sessions and Agents

const minutes = (iso) => (iso ? Math.max(0, Math.round((now - new Date(iso)) / 60000)) : 0);
const projectOf = (dir) => board.projects.find((p) => dir === p.dir || dir.startsWith(`${p.dir}/`) || dir.startsWith(`${p.dir}.worktrees/`))?.name;
const live = json("booster", ["list", "-json"]).filter((s) => s.kind !== "shell").map((s) => ({ ...s, project: projectOf(s.dir) }));
const tasks = board.projects.flatMap((p) => p.tasks.map((task) => ({ ...task, project: p.name })));
/** A Task's live session: the last one that worked on it. */
const sessionFor = (task) => [task.session?.id, ...(task.sessions ?? []).toReversed()].find((id) => live.some((s) => s.id === id));

const sessions = live.map((s) => ({
  id: s.id, agent: s.kalfaAgent, role: s.kalfaRole ?? "", project: s.project ?? "", title: s.name ?? s.title,
  state: s.status?.state ?? "idle", since: minutes(s.status?.since), branch: tasks.find((t) => t.status === "open" && sessionFor(t) === s.id)?.branch ?? "",
}));
const known = new Set(live.map((s) => s.id));
const agents = tree.agents.map((a) => ({
  name: a.name, project: a.repositories[0]?.project ?? "", ...(known.has(a.main) && { main: a.main }),
  workers: [...a.orchestrators, ...a.workers].map((w) => w.id).filter((id) => known.has(id)),
}));
const inTree = new Set(agents.flatMap((a) => [a.main, ...a.workers]));
const folders = sessions.filter((s) => !inTree.has(s.id)).map(({ id, state, title }) => ({ id, state, title }));

// ------------------------------------------------------------------ Cards: open notes, then Tasks

const sentence = (text, most) => {
  const first = text.split(/(?<=[.;:])\s/)[0];
  return first.length <= most ? first : `${first.slice(0, first.lastIndexOf(" ", most))}…`;
};
/** A Task has no title yet: the mockup reads one from its name, as an agent would write it on the card. */
const titleOf = (id) => id.replace(/^(feat|fix|docs|design|perf|chore|refactor|test)-/, "").replace(/-/g, " ").replace(/^./, (a) => a.toUpperCase());

const inbox = notes.filter((n) => !n.sent && !n.done).sort((a, b) => b.created.localeCompare(a.created))
  .map((n) => ({ id: n.id, project: n.project, at: "inbox", notes: [{ written: n.created, text: n.text, context: n.context ?? "" }], ...sort.cards[n.id] }));

function cardOf(task) {
  const card = { id: `t-${task.project}-${task.id}`, project: task.project, title: titleOf(task.id), goal: sentence(task.goal, 280), done: "", notes: [{ written: task.startedAt ?? task.started, text: sentence(task.goal, 160), context: "" }] };
  if (task.status === "closed") return { ...card, at: "done", ended: { at: task.closedAt ?? task.closed, how: "accepted", text: "Task closed" } };
  const s = live.find((x) => x.id === sessionFor(task));
  const at = s?.status?.state === "waiting" ? "you" : "work";
  return {
    ...card, at,
    task: { id: task.id, session: s?.id, doing: s?.tool ? `${s.tool.name} ${s.tool.detail ?? ""}`.trim() : "Works", sections: task.sectionTitles ?? [] },
    ...(at === "you" && { ask: { kind: "question", at: s.status.since, text: s.status.detail ?? "It waits for an answer in its session." } }),
  };
}
/** An open Task with no session stands on the Overview only: no agent has it in work. */
const kept = (t) => (t.status === "open" ? Boolean(sessionFor(t)) : now - new Date(t.closedAt ?? t.closed) < KEPT_DAYS * 86400000);
const cards = [...inbox, ...tasks.filter(kept).sort((a, b) => (b.closedAt ?? b.updated).localeCompare(a.closedAt ?? a.updated)).map(cardOf)];

// ------------------------------------------------------------------ The Overview, as the page draws it

const groups = board.projects.map((p) => ({ key: p.name, name: p.name, project: { name: p.name, dir: p.dir, worktrees: [] }, sessions: live.filter((s) => s.project === p.name), state: "none" }));
const current = board.projects.some((p) => p.name === "booster") ? "booster" : board.projects[0].name;
const overview = await overviewHtml({ board, groups, tree, current, now });

/** The marks by the page's own rule (marks.js): those that are kept stay, and a new Project gets a free one. */
function marksFor(projects) {
  const window = {};
  new Function("window", readFileSync(join(here, "marks.js"), "utf8"))(window);
  return window.cardsMarks(projects, sort.marks);
}
const projects = board.projects.map((p) => p.name);
const marks = marksFor([...new Set([...projects, ...cards.map((c) => c.project)])]);
writeFileSync(sortFile, `${JSON.stringify({ ...sort, marks }, null, 1)}\n`);

const real = { now: now.toISOString(), projects, marks, topics: sort.topics, sortedAt: sort.sortedAt, sessions, agents, folders, cards, current, overview };
writeFileSync(join(here, "real-data.local.js"), `window.CardsReal = ${JSON.stringify(real).replaceAll("</", "<\\/")};\n`);
const count = (at) => cards.filter((c) => c.at === at).length;
console.log(`${board.projects.length} Projects, ${sessions.length} agent sessions; cards: ${["inbox", "work", "you", "done"].map((at) => `${count(at)} ${at}`).join(", ")}`);
const fresh = inbox.filter((c) => !sort.cards[c.id] && new Date(c.notes[0].written) > new Date(sort.sortedAt ?? 0)).length;
console.log(sort.sortedAt ? `Inbox: ${sort.topics.length} topics, ${fresh} new since the sort of ${sort.sortedAt}` : "Inbox is not sorted yet: no agent wrote real-sort.local.json");
