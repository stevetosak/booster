// Draws the Overview with the page's own components (frontend/src/OverviewRows.tsx),
// so that the mockup shows it as it is: node design/mockup/board-cards/overview.mjs writes overview.js from the
// invented work below. It stands still in the mockup, since nothing in it changes but its name.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = import.meta.dirname;
const frontend = join(here, "../../../frontend");
const fromPage = (name) => createRequire(join(frontend, "package.json")).resolve(name);

/** The Overview's HTML for a core's answers: `booster overview -json` (board), the Projects with their sessions, and the Agents tree. */
export async function overviewHtml({ board, groups, tree, current, now }) {
  const { createServer } = await import(pathToFileURL(join(frontend, "node_modules/vite/dist/node/index.js")));
  const vite = await createServer({ root: frontend, server: { middlewareMode: true, ws: false }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true } });
  try {
    const React = (await import(pathToFileURL(fromPage("react")))).default;
    const { renderToStaticMarkup } = (await import(pathToFileURL(fromPage("react-dom/server")))).default;
    const { OverviewRows } = await vite.ssrLoadModule("/src/OverviewRows.tsx");
    const { overviewOf } = await vite.ssrLoadModule("/src/overview.ts");
    const icons = await vite.ssrLoadModule("lucide-react");
    const icon = (name) => renderToStaticMarkup(React.createElement(icons[name]));
    const nothing = () => {};
    const rows = renderToStaticMarkup(React.createElement(OverviewRows, { view: overviewOf(board, groups, tree, current, now, ""), filtered: false, unfolded: new Set(), onFlip: nothing, onProject: nothing, onCard: nothing }));
    // The line over the rows, as OverviewPage.tsx has it.
    const bar = `<div class="bar-row"><label class="filter">${icon("Search")}<input type="text" placeholder="Type to filter the Overview" autocomplete="off" spellcheck="false" data-field="overview"></label><span class="hint">Read from kalfa 22 s ago</span><button class="btn" type="button" data-say="Opens or folds every row, as today.">${icon("ChevronsUpDown")}<span class="label">Open or fold all</span></button><button class="btn" type="button" data-say="Reads kalfa again, as today.">${icon("RotateCw")}Read again</button></div>`;
    return `<section class="overview" aria-label="The Overview of every Project">${bar}<div class="overview-scroll" data-say="As today: the Overview does not change, so it stands still here.">${rows}</div></section>`;
  } finally {
    await vite.close();
  }
}

// ------------------------------------------------------------------ The invented work

const now = new Date("2026-12-13T10:42:00");
const at = (day, time = "12:00") => new Date(2026, 11, day, ...time.split(":").map(Number)).toISOString();

const plan = (path, title, done, total, next, status = "active") => ({ path: `docs/${path}.md`, title, status, progress: { done, total }, ...(next && { next: { label: next } }) });
const open = (id, updated, goal, next, more = {}) => ({ id, goal, status: "open", record: `/r/${id}`, updated, next, sectionTitles: [], ...more });
const closed = (list) => list.map(([day, id, plan]) => ({ id, goal: id.replace(/-/g, " "), status: "closed", record: `/r/${id}`, closed: at(day).slice(0, 10), closedAt: at(day), updated: at(day), ...(plan && { plan: `docs/${plan}.md` }) }));
const item = (id, summary, condition) => ({ id, summary, created: at(1), condition });
const project = (name, { plans = [], finished = [], tasks = [], deferred = [] } = {}) => ({ name, dir: `/home/you/Projects/${name}`, plans, finished, tasks, deferred, problems: [], errors: [], readAt: now.toISOString() });

function inventedWork() {
  const window = {};
  new Function("window", readFileSync(join(here, "data.js"), "utf8"))(window);
  const { sessions, agents, current } = window.CardsData;
  const taskOf = { "h-calendar": "fix-phone-calendar", "h-signout": "feat-sign-out", "h-remind": "feat-reminders", "l-year": "feat-year-report", "t-start": "perf-first-second", "a-tiles": "feat-small-tiles" };
  const projects = [
    project("harbor", {
      plans: [plan("plan-booking", "Guests book a berth on their phone", 7, 12, "The reminder's test booking"), plan("plan-deposit", "Guests pay a deposit", 0, 5, "The deposit in the booking's data", "proposed")],
      finished: [{ path: "docs/plan-berths.md", title: "A page for each berth" }],
      tasks: [
        open("feat-reminders", at(13, "10:31"), "One reminder on the day before", "The test booking for tomorrow", { plan: "docs/plan-booking.md" }),
        open("fix-phone-calendar", at(13, "10:38"), "The calendar fits a phone", "The arrows between months", { plan: "docs/plan-booking.md" }),
        open("feat-sign-out", at(13, "10:41"), "Sign out after an hour", "The page says why"),
        ...closed([[13, "feat-berth-photos", "plan-booking"], [13, "fix-month-end", "plan-booking"], [12, "feat-phone-number"], [11, "feat-after-booking", "plan-booking"], [9, "feat-berth-page", "plan-berths"], [9, "feat-berth-list", "plan-berths"], [4, "feat-tide-table"]]),
      ],
      deferred: [item("d-1", "A message to the guest when the weather turns"), item("d-2", "Two harbors in one page", "a second harbor asks for it")],
    }),
    project("ledger", { plans: [plan("plan-year", "The year on two pages", 2, 5, "The second page: what changed since last year")], tasks: [open("feat-year-report", at(13, "10:40"), "The second page", "The margins of the print", { plan: "docs/plan-year.md" }), ...closed([[12, "feat-month-sums", "plan-year"], [10, "feat-first-page", "plan-year"]])] }),
    project("tally", { plans: [plan("plan-import", "Tally reads a bank's export", 0, 6, "", "proposed")], tasks: [open("perf-first-second", at(13, "10:39"), "Tally opens in half a second", "Measure on the oldest phone"), ...closed([[10, "feat-three-second-entry"]])] }),
    project("fieldnotes", { tasks: closed([[13, "feat-search-years"], [3, "feat-one-tap"]]), deferred: [item("d-3", "Speak a note")] }),
    project("atlas", { plans: [plan("plan-offline", "Maps with no network", 1, 6, "How large the island is")], tasks: [open("feat-small-tiles", at(13, "10:16"), "Smaller tiles for old phones", "The oldest test phone"), ...closed([[8, "feat-island-names"]])] }),
    project("shop-docs"),
    project("shop-net"),
    project("orchard"),
    project("sketchbook"),
  ];
  const live = sessions.map((s) => ({ id: s.id, kind: "claude", title: s.title, project: s.project, branch: s.branch, dir: `/home/you/Projects/${s.project}`, status: { state: s.state, since: now.toISOString() }, kalfaAgent: s.agent, kalfaRole: s.role, started: now.toISOString(), size: { cols: 80, rows: 24 } }));
  const node = (id) => ({ id, role: "worker", started: [], ...(taskOf[id] && { task: { id: taskOf[id], status: "open", goal: "", record: `/r/${taskOf[id]}`, updated: now.toISOString() } }) });
  const tree = { agents: agents.map((a) => ({ name: a.name, store: a.name, systems: [], main: a.main, workers: a.workers.map(node), threads: [], yours: [], repositories: [], activity: [] })), folders: [], activity: [], readAt: "", problems: [], errors: [] };
  const groups = projects.map((p) => ({ key: p.name, name: p.name, project: { name: p.name, dir: p.dir, worktrees: [] }, sessions: live.filter((s) => s.project === p.name), state: "none" }));
  return { board: { projects, personal: { deferred: [item("d-p", "The laptop's fans after the last update")], problems: [], errors: [], readAt: now.toISOString() } }, groups, tree, current, now };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const html = await overviewHtml(inventedWork());
  writeFileSync(join(here, "overview.js"), `// The Overview, drawn by the page's own components from invented work: made by overview.mjs, do not edit.\nwindow.CardsOverview = ${JSON.stringify(html)};\n`);
  console.log(`overview.js: ${html.length} characters`);
}
