/* booster, the Board as the big picture: the material of the mockup, in the shapes the core answers with
   (frontend/src/core.ts): the feed, the Board and the Agents tree. Every text is invented, and the
   Projects but kalfa and booster too. One moment: Saturday 12 December 2026, 10:42. */
(() => {
  "use strict";

  const now = "2026-12-12T10:42:00";
  const home = "/home/you";
  const active = `${home}/Projects`;
  const readAt = "2026-12-12T10:41:38";
  const tree = (project, branch) => (branch === "main" ? `${active}/${project}` : `${active}/${project}.worktrees/${branch.replace(/\//g, "-")}`);
  const key = (project) => `github.com/you/${project}`;

  // ---------------------------------------------------------------- The feed

  const session = (id, state, title, project, branch, more = {}) => {
    const { since = "2026-12-12T10:30:00", detail, ...rest } = more;
    return { id, kind: "claude", title, project, branch, worktree: tree(project, branch), dir: tree(project, branch), started: "2026-12-12T08:30:00", status: { state, since, detail }, ...rest };
  };
  const of = (kalfaAgent, kalfaRole) => ({ kalfaAgent, kalfaRole });

  const sessions = [
    session("k-main", "working", "The week's work in booster", "kalfa", "main", of("kalfa", "main")),
    session("k-w2", "waiting", "A worker with no thread", "kalfa", "feat/worker-start", { ...of("kalfa", "worker"), startedBy: "k-main", since: "2026-12-12T10:39:00", detail: "Bash" }),
    session("k-w3", "idle", "The reminder's wording", "kalfa", "fix/reminder-wording", { ...of("kalfa", "worker"), startedBy: "k-main" }),
    session("k-w1", "working", "The second layout, drawn", "booster", "design/second-layout", { ...of("kalfa", "worker"), startedBy: "k-main" }),
    session("k-you", "idle", "Search over old sessions", "booster", "feat/session-search"),
    session("i-main", "idle", "The month's server report", "cloud-infra", "main", of("infra", "main")),
    session("i-req", "idle", "Harbor's route", "cloud-infra", "main", of("infra", "request")),
    session("i-w1", "working", "A route to the booking page", "cloud-infra", "feat/harbor-route", { ...of("infra", "worker"), startedBy: "i-req" }),
    session("w-main", "idle", "What the apps need this week", "work-agent", "main", of("work", "main")),
    session("w-req", "idle", "Harbor's deploy folder", "work-agent", "main", of("work", "request")),
    session("w-w1", "working", "Harbor's deploy folder", "harbor", "feat/deploy-folder", { ...of("work", "worker"), startedBy: "w-req" }),
    session("w-you", "idle", "The calendar on a phone", "harbor", "fix/phone-calendar"),
    session("l-you", "idle", "The report's first page", "ledger", "feat/year-report"),
    { id: "f-1", kind: "pi", title: "Sort the photos by year", dir: `${home}/Pictures`, started: "2026-12-12T10:20:00", status: { state: "working", since: "2026-12-12T10:40:00" } },
  ];

  const names = ["kalfa", "booster", "cloud-infra", "work-agent", "harbor", "tally", "atlas", "ledger", "fieldnotes", "orchard", "sketchbook"];
  const feed = {
    projects: names.map((name) => ({ name, dir: tree(name, "main"), worktrees: [] })),
    sessions,
    limits: { fiveHour: 31, sevenDay: 58 },
  };

  // ---------------------------------------------------------------- The Board

  const plan = (path, title, done, total, status = "active", next = "") => ({ path, title, status, progress: { done, total }, next: next ? { label: next } : undefined });
  const task = (project, branch, goal, updated, more = {}) => {
    const { live = [], ...rest } = more;
    return { id: branch.replace(/\//g, "-"), goal, status: "open", branch, updated, worktree: tree(project, branch), sessions: live, ...rest };
  };
  const item = (id, summary, created, condition) => ({ id, summary, created, condition });
  /** Closed Tasks, the last one first: the day in December (0 and below: November), the id, a Plan, what its Sections did. */
  const closedTasks = (list) =>
    list.map(([day, id, plan, ...sectionTitles]) => {
      const at = new Date(Date.UTC(2026, 11, day, 9 + (id.length % 8), 20)).toISOString();
      return { id, goal: `${id.replace(/^(feat|fix|docs|chore|design)-/, "").replace(/-/g, " ")}, whole and with its tests`, status: "closed", closed: at.slice(0, 10), closedAt: at, updated: at, plan, sectionTitles };
    });
  const project = (name, { plans = [], tasks = [], deferred = [], problems = [] } = {}) => ({ name, dir: tree(name, "main"), plans, tasks, deferred, problems, errors: [], readAt });

  const projects = [
    project("kalfa", {
      plans: [plan("docs/plan-workers.md", "Workers for a main session", 3, 4, "active", "One live run with a main session that asks for two workers at once"), plan("docs/plan-meter.md", "The meter: what a session costs", 7, 7, "done"), plan("docs/plan-pages.md", "Plans as pages that check themselves", 6, 9, "active", "The check of a page that moved")],
      tasks: [
        task("kalfa", "feat/worker-start", "A worker with no thread", "2026-12-12T10:38:00", { plan: "docs/plan-workers.md", live: ["k-w2"], sectionTitles: ["The command and its Task"], next: "Run the worker tests" }),
        task("kalfa", "feat/plan-links", "A Plan's links name the page they point at", "2026-12-11T18:05:00", { plan: "docs/plan-pages.md", sectionTitles: ["The link's two ends"], next: "The check of a moved page" }),
        { ...task("kalfa", "fix/reminder-wording", "The reminder's wording", "2026-12-12T09:58:00", { live: ["k-w3"] }), status: "closed", closed: "2026-12-12" },
        ...closedTasks([
          [11, "feat-worker-result", "docs/plan-workers.md", "The result as a prompt", "A worker that ends itself"],
          [11, "feat-worker-worktree", "docs/plan-workers.md", "A worktree next to the repository"],
          [10, "docs-worker-page", "docs/plan-workers.md", "The page in the docs"],
          [10, "feat-page-links", "docs/plan-pages.md", "Both ends of a link"],
          [9, "feat-page-index", "docs/plan-pages.md", "The index of every page"],
          [5, "feat-meter-colours", "docs/plan-meter.md", "The bar", "A word beside the colour"],
          [4, "feat-meter-limits", "docs/plan-meter.md", "The two limits", "The time until a limit ends"],
          [4, "fix-meter-after-midnight", "docs/plan-meter.md", "The day in the Operator's own zone"],
          [1, "feat-meter", "docs/plan-meter.md", "What a session costs", "The line under the prompt"],
        ]),
      ],
      deferred: [item("d-k1", "A list of the rules that no session read for a month", "2026-12-02"), item("d-k2", "The meter's colours on a light terminal", "2026-11-28", "someone asks for a light theme")],
    }),
    project("booster", {
      plans: [
        plan("docs/plan-layout.md", "The window's second layout", 5, 8, "active", "The narrow window: which side folds first"),
        plan("docs/plan-search.md", "Search over every session", 2, 6, "active", "The hits in order of time"),
        plan("docs/plan-start.md", "A core that starts in a second", 0, 4, "active", "Measure where the first second goes"),
        plan("docs/plan-window-tests.md", "Tests that drive the window", 1, 5, "active", "A test that opens a Project and closes it again"),
        plan("docs/plan-code-room.md", "The code room: read and change a file beside its agent", 9, 9, "done"),
        plan("docs/plan-plugins.md", "Plugins that add a view", 0, 5, "proposed"),
        plan("docs/plan-light.md", "A light theme", 0, 3, "proposed"),
      ],
      tasks: [
        task("booster", "design/second-layout", "The second layout as a mockup with three ways", "2026-12-12T10:36:00", { plan: "docs/plan-layout.md", live: ["k-w1"], sectionTitles: ["The frame", "The tree's rows"], next: "The narrow window" }),
        task("booster", "feat/layout-drag", "A view moves with the keys as it does by drag", "2026-12-10T16:20:00", { plan: "docs/plan-layout.md", sectionTitles: ["The keys"], next: "The test of a full stripe" }),
        task("booster", "feat/session-search", "One index over the transcripts of every Project", "2026-12-12T09:12:00", { plan: "docs/plan-search.md", live: ["k-you"], sectionTitles: ["The index on disk"], next: "The hits in order of time" }),
        task("booster", "fix/tab-arrows", "The tab strip keeps the chosen tab in view", "2026-12-09T11:02:00", { next: "Ask for a check on the laptop's screen" }),
        { ...task("booster", "fix/restart-notice", "A shorter notice after a restart", "2026-12-11T15:40:00"), status: "closed", closed: "2026-12-11" },
        ...closedTasks([
          [11, "feat-layout-slots", "docs/plan-layout.md", "The slots of each side", "A view keeps its slot"],
          [11, "feat-layout-menu", "docs/plan-layout.md", "Move a view from its menu"],
          [11, "feat-session-index", "docs/plan-search.md", "Every transcript in one index"],
          [10, "feat-layout-reset", "docs/plan-layout.md", "One command puts every view back"],
          [9, "fix-cursor-after-paste", undefined, "The cursor stands after the pasted text"],
          [9, "design-second-layout-study", "docs/plan-layout.md", "Six windows on one sheet"],
          [8, "feat-session-words", "docs/plan-search.md", "What a search may ask for"],
          [4, "feat-review-notes", "docs/plan-code-room.md", "A note beside a changed line"],
          [4, "feat-review-words", "docs/plan-code-room.md", "The changed words in a changed line"],
          [3, "feat-changed-files", "docs/plan-code-room.md", "The list", "The counts beside each file"],
          [3, "feat-open-files", "docs/plan-code-room.md", "Tabs that come back"],
          [2, "feat-editor", "docs/plan-code-room.md", "The editor", "The theme's colours in code"],
          [1, "feat-file-tree", "docs/plan-code-room.md", "The tree", "A file that another program changed"],
        ]),
      ],
      deferred: [
        item("d-b1", "A view for the pull requests that wait for a check", "2026-12-08"),
        item("d-b2", "The terminal's bell as a mark on the tab", "2026-12-03", "a program other than an agent needs it"),
        item("d-b3", "Two windows over one core", "2026-11-30"),
      ],
    }),
    project("cloud-infra", {
      plans: [plan("docs/plan-apps.md", "The apps move to one cluster", 4, 7, "active", "Harbor: its volume, then its first visitor"), plan("docs/plan-backups.md", "Backups that someone restored once", 1, 5, "active", "Restore one backup into an empty machine and write down the time")],
      tasks: [task("cloud-infra", "feat/harbor-route", "A route and a certificate for Harbor's booking page", "2026-12-12T10:33:00", { plan: "docs/plan-apps.md", live: ["i-w1"], sectionTitles: ["The namespace", "The certificate"], next: "The route itself" }), task("cloud-infra", "feat/old-machine-off", "The old machine goes off once nothing asks it for a page", "2026-11-19T15:10:00", { plan: "docs/plan-apps.md", sectionTitles: ["Who still asks"], next: "Read the log of a whole week" }),
        ...closedTasks([
          [11, "feat-harbor-namespace", "docs/plan-apps.md", "A namespace with its own limits"],
          [9, "feat-ledger-moves", "docs/plan-apps.md", "The database", "The page at its new address", "One day with both"],
          [2, "fix-certificate-renewal", undefined, "The renewal runs ten days earlier"],
          [-1, "feat-first-backup", "docs/plan-backups.md", "One backup each night"],
        ])],
      deferred: [item("d-i1", "One page that says what each server costs", "2026-12-05")],
    }),
    project("work-agent", {
      tasks: [task("work-agent", "docs/deploy-contract", "What every app keeps in its deploy folder", "2026-12-11T20:24:00", { sectionTitles: ["The list of files"], next: "Ask infra to read it" })],
    }),
    project("harbor", {
      plans: [plan("docs/plan-booking.md", "Guests book a berth on their phone", 7, 12, "active", "The volume for the photos")],
      tasks: [
        task("harbor", "feat/deploy-folder", "Harbor's own manifests in deploy/", "2026-12-12T10:35:00", { plan: "docs/plan-booking.md", live: ["w-w1"], sectionTitles: ["The Deployment"], next: "The volume for the photos" }),
        task("harbor", "fix/phone-calendar", "The calendar fits a phone held upright", "2026-12-12T08:50:00", { plan: "docs/plan-booking.md", live: ["w-you"], sectionTitles: ["The month as a list"], next: "The arrows between months" }),
        task("harbor", "feat/tide-table", "The tide table beside each berth", "2026-12-04T17:30:00", { next: "Where the numbers come from" }),
        ...closedTasks([
          [12, "feat-berth-photos", "docs/plan-booking.md", "Three photos for each berth"],
          [11, "feat-booking-confirm", "docs/plan-booking.md", "The page after a booking", "The mail to the guest"],
          [11, "feat-booking-dates", "docs/plan-booking.md", "A stay over the end of a month"],
          [10, "feat-berth-list", "docs/plan-booking.md", "The list", "The map above it"],
          [10, "feat-berth-page", "docs/plan-booking.md", "One page for each berth"],
          [9, "feat-booking-schema", "docs/plan-booking.md", "Berths, guests and stays"],
        ]),
      ],
      deferred: [item("d-h1", "A message to the guest when the weather turns", "2026-11-25")],
    }),
    project("tally", { tasks: closedTasks([
      [0, "feat-tally-totals", "docs/plan-first-tally.md", "A total for each month"],
      [0, "feat-tally-categories", "docs/plan-first-tally.md", "Six kinds of expense"],
      [-1, "feat-tally-entry", "docs/plan-first-tally.md", "One entry in three seconds"],
      [-1, "feat-tally-start", "docs/plan-first-tally.md", "An empty app that starts"],
    ]), plans: [plan("docs/plan-first-tally.md", "The first tally: what went out this month", 6, 6, "done"), plan("docs/plan-import.md", "Tally reads a bank's export", 0, 6, "proposed")] }),
    project("atlas", { deferred: [item("d-a1", "Maps that work with no network", "2026-11-19", "a trip is planned"), item("d-a2", "Smaller tiles for old phones", "2026-11-02")] }),
    project("ledger", {
      plans: [plan("docs/plan-year.md", "The year on two pages", 2, 5, "active", "The second page: what changed since last year")],
      tasks: [task("ledger", "feat/year-report", "The first page: what came in and what went out", "2026-12-12T09:40:00", { plan: "docs/plan-year.md", live: ["l-you"], sectionTitles: ["The sums per month"], next: "The second page" })],
    }),
    project("fieldnotes"),
    project("orchard"),
    project("sketchbook"),
  ];

  const at = (host) => ({ host: "booster", id: host });
  const threads = [
    { id: "work-harbor-route", summary: "harbor: a route and a certificate for the booking page", from: { agent: "work", session: at("w-main") }, to: "infra", status: "taken", hops: 1, taker: at("i-req"), last: { verb: "take", by: "infra", at: "2026-12-12T10:02:00" } },
    { id: "infra-harbor-deploy-folder", summary: "harbor: a deploy folder with its own manifests", from: { agent: "infra", session: at("i-req") }, to: "work", status: "taken", hops: 2, taker: at("w-req"), last: { verb: "take", by: "work", at: "2026-12-12T10:14:00" } },
    { id: "kalfa-release-files", summary: "a place for kalfa's release files", from: { agent: "kalfa", session: at("k-main") }, to: "infra", status: "open", hops: 3, waits: "operator", last: { verb: "request", by: "kalfa", at: "2026-12-12T10:37:00" } },
    { id: "work-request-age", summary: "the request list does not say how old a request is", from: { agent: "work", session: at("w-main") }, to: "kalfa", status: "answered", hops: 1, last: { verb: "answer", by: "kalfa", at: "2026-12-12T08:20:00" } },
  ];

  const ids = (...list) => list.map(([id, role]) => ({ id, role }));
  const agents = [
    { name: "infra", store: key("cloud-infra"), repositories: [key("cloud-infra")], systems: ["cluster", "DNS", "backups"], sessions: ids(["i-main", "main"], ["i-req", "request"], ["i-w1", "worker"]) },
    { name: "kalfa", store: key("kalfa"), repositories: ["kalfa", "booster"].map(key), systems: null, sessions: ids(["k-main", "main"], ["k-w1", "worker"], ["k-w2", "worker"], ["k-w3", "worker"], ["k-you"]) },
    { name: "work", store: key("work-agent"), repositories: ["work-agent", "harbor", "tally", "atlas", "orchard"].map(key), systems: null, sessions: ids(["w-main", "main"], ["w-req", "request"], ["w-w1", "worker"], ["w-you"]) },
    { name: "lab", repositories: [key("fieldnotes")], systems: null, sessions: [] },
  ];

  const board = {
    projects,
    personal: { deferred: [item("d-p1", "The laptop's fans after the last update", "2026-12-06"), item("d-p2", "One password list for the family", "2026-11-21"), item("d-p3", "A desk lamp that stays cold", "2026-11-11")], problems: [], errors: [], readAt },
    agents: { agents, threads, problems: [], errors: [], readAt },
  };

  // ---------------------------------------------------------------- The Agents tree

  const node = (id, role, task, started = []) => ({ id, role, task, started });
  const openTask = (id) => ({ id, status: "open" });
  const closed = { id: "fix-reminder-wording", goal: "The reminder's wording", status: "closed" };
  const thread = (id, session, workers) => ({ ...threads.find((t) => t.id === id), session, workers });
  const repositories = (list) => list.map((name) => ({ key: key(name), project: name }));
  const agentsTree = {
    agents: [
      { name: "infra", store: key("cloud-infra"), main: "i-main", workers: [], threads: [thread("work-harbor-route", "i-req", [node("i-w1", "worker", openTask("feat-harbor-route"))]), thread("kalfa-release-files", undefined, [])], yours: [], repositories: repositories(["cloud-infra"]) },
      { name: "kalfa", store: key("kalfa"), main: "k-main", workers: [node("k-w1", "worker", openTask("design-second-layout")), node("k-w2", "worker", openTask("feat-worker-start")), node("k-w3", "worker", closed)], threads: [thread("work-request-age", undefined, [])], yours: [node("k-you")], repositories: repositories(["kalfa", "booster"]) },
      { name: "work", store: key("work-agent"), main: "w-main", workers: [], threads: [thread("infra-harbor-deploy-folder", "w-req", [node("w-w1", "worker", openTask("feat-deploy-folder"))])], yours: [node("w-you")], repositories: repositories(["work-agent", "harbor", "tally", "atlas", "orchard"]) },
      { name: "lab", workers: [], threads: [], yours: [], repositories: repositories(["fieldnotes"]) },
    ],
    folders: [node("l-you"), node("f-1")],
  };

  const notes = [
    { id: "n-1", project: "booster", text: "The second layout: does the Board keep its place when a side opens?", created: "2026-12-12T09:15:00", context: "the Board" },
    { id: "n-2", project: "booster", text: "A key that goes back to the last session.", created: "2026-12-11T17:48:00" },
    { id: "n-3", project: "harbor", text: "Ask two guests to book on their own phone, and only watch.", created: "2026-12-10T12:30:00" },
  ];

  /** A fault of a read, as kalfa words one; the page's own switch adds it to a Project. */
  const fault = { project: "cloud-infra", text: "docs/plan-dns.md: the page has no status, so the Plan is left out" };

  window.BoardData = { now, home, feed, board, agentsTree, notes, fault, current: "booster" };
})();
