/* booster, Agent first: the Agents tree, six ways for an Agent's main session and its workers to
   share the room, and the shells in the bottom panel. Plain script, no build; the whole window
   draws again after each change, as a small model of the page. */
(() => {
  "use strict";

  const frame = document.getElementById("frame");
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const svg = (name, body) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-${name}" aria-hidden="true">${body}</svg>`;
  // lucide's icons that Part 5's set does not have.
  const ICONS = Object.assign({}, window.P5_ICONS, {
    pin: svg("pin", '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>'),
    route: svg("arrow-right-left", '<path d="m16 3 4 4-4 4"/><path d="M20 7H4"/><path d="m8 21-4-4 4-4"/><path d="M4 17h16"/>'),
    out: svg("corner-down-right", '<path d="m15 10 5 5-5 5"/><path d="M4 4v7a4 4 0 0 0 4 4h12"/>'),
    pr: svg("git-pull-request", '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7"/><line x1="6" x2="6" y1="9" y2="21"/>'),
    maximize: svg("maximize-2", '<path d="M15 3h6v6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/><path d="M9 21H3v-6"/>'),
    network: svg("network", '<rect x="16" y="16" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="9" y="2" width="6" height="6" rx="1"/><path d="M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3"/><path d="M12 12V8"/>'),
    server: svg("server", '<rect width="20" height="8" x="2" y="2" rx="2" ry="2"/><rect width="20" height="8" x="2" y="14" rx="2" ry="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/>'),
    eye: svg("eye", '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>'),
    play: svg("play", '<polygon points="6 3 20 12 6 21 6 3"/>'),
    panelRight: svg("panel-right", '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/>'),
  });
  const ic = (name, cls) => {
    const s = ICONS[name] ?? "";
    return cls ? s.replace('class="lucide', `class="${cls} lucide`) : s;
  };

  // ---------------------------------------------------------------- The ways to share the room

  const VARIANTS = [
    {
      id: "tabs", key: "A", title: "Tabs",
      what: "The selected Agent's sessions are tabs: the main session first and fixed, then what it started, then the threads' sessions, then yours. Alt+1 is always the main session. Your answer D3-a, and today's way.",
      good: "Nothing new to learn: the keys, the rename and the close stay. One terminal has the whole room.",
      costs: "You leave the main session to look at a worker. The tree and the tabs list the same sessions.",
      touches: "Nothing: decision 23 kept the tabs.",
    },
    {
      id: "crew", key: "B", title: "Crew column",
      what: "The main session has the room. A column beside it shows what it started as cards: the state, the Task's last Section, the changes, and the question of a worker that waits. Open gives a worker the room; Alt+1 or Esc comes back.",
      good: "You talk and watch at the same time, with facts and not a second terminal. A question shows its text on its card.",
      costs: "The main terminal is 340 px narrower. A card is not the worker's screen: to answer a question you open the worker.",
      touches: "The core reads each Task's last Section, as the Board does.",
    },
    {
      id: "peek", key: "C", title: "Peek drawer",
      what: "The main session has the room. A worker opens in a drawer over the right part, live, and you can type in it; Esc closes it. Chips over the terminal peek at each session.",
      good: "One click to look and one key to go back, and the main session never leaves the screen. It works as Ask about code's drawer does.",
      costs: "The drawer covers the right part of the main session. One worker at a time.",
      touches: "Nothing.",
    },
    {
      id: "split", key: "D", title: "Follow split",
      what: "The main session on the left and one worker on the right. The right pane follows the session that changed last (it asks something, or ends its turn) until you pin it. Try Next event in its header.",
      good: "The worker that needs you comes to you, with no click.",
      costs: "Two terminals at half width. A pane that changes by itself can surprise you while you read it.",
      touches: "Decision 26 kept splits out of the window.",
    },
    {
      id: "feed", key: "E", title: "Activity feed",
      what: "The main session has the room. A feed beside it lists what the Agent's sessions did, newest first, with what waits for you on top: a question, a closed Section, a closed Task, a pull request, a thread's move. A click opens that session.",
      good: "You watch events, not screens: one line for each thing that happened while you talked.",
      costs: "The most new work: the core joins kalfa's Sections and threads with booster's states, and GitHub later.",
      touches: "Decision 23 rejected a tree without tabs. This room has no tab strip: the tree and the feed open a session. The feed reads more of what the Board reads.",
    },
    {
      id: "dock", key: "F", title: "Main docked",
      what: "The main session is a view in the right slot, so it stays at hand in both rooms. The middle shows the worker or the code that you look at, with the Agent's other sessions as tabs.",
      good: "You talk to the Agent while you read a worker's screen or its diff. It uses the views in slots that Part 5 built.",
      costs: "The main session gets a narrow terminal (about 70 columns). The right slot holds Notes and Ask about code today.",
      touches: "Nothing; one more view.",
    },
  ];

  // ---------------------------------------------------------------- The material

  const AGENTS = [
    { name: "infra", store: "cloud-infra", owns: ["cloud-infra"], systems: ["cluster", "DNS", "Secrets", "mail"] },
    { name: "kalfa", store: "kalfa", owns: ["kalfa", "booster", "symbiosis"] },
    { name: "work", store: "work-agent", owns: ["work-agent", "doma", "pult"], more: 4 },
  ];
  const WORKTREES = {
    "cloud-infra": ["feat/doma-hosting"],
    kalfa: ["feat/worker-start", "fix/nudge-wording"],
    booster: ["design/agents-tree", "feat/settings-themes"],
    symbiosis: [],
    "work-agent": [],
    doma: ["feat/deploy-manifests"],
    pult: [],
  };

  const THREADS = [
    { id: "t1", from: "work", to: "infra", summary: "doma: host the API in the cluster", status: "taken", hops: 1, age: "40 min", last: "infra took it" },
    { id: "t2", from: "infra", to: "work", summary: "doma: the deploy/ contract for its own manifests", status: "taken", hops: 2, age: "25 min", last: "work took it", for: "t1" },
  ];

  // A session names its Agent and role, and what started it: a session (parent), a thread, or you.
  const SESSIONS = [
    { id: "i-main", agent: "infra", role: "main", state: "idle", name: "Mail bounce reports", repo: "cloud-infra", branch: "main", now: "idle 25 min", model: "Opus 5.5", ctx: 31 },
    { id: "i-req", agent: "infra", role: "request", thread: "t1", state: "idle", name: "doma hosting", repo: "cloud-infra", branch: "main", now: "idle; it gave the work to a worker", model: "Opus 5.5", ctx: 12 },
    {
      id: "i-w1", agent: "infra", role: "worker", parent: "i-req", state: "working", name: "Host doma in the cluster", repo: "cloud-infra", branch: "feat/doma-hosting",
      task: "Host doma: its namespace, Deployment and route", section: "The namespace and the Deployment", now: "Bash <code>kubectl diff -k apps/doma</code>", changes: [5, 184, 2], model: "Opus 5.5", ctx: 44,
    },
    { id: "i-you", agent: "infra", role: "", state: "idle", name: "Mail phase 4", repo: "cloud-infra", branch: "main", now: "idle 2 h", model: "Opus 5.5", ctx: 58 },

    { id: "k-main", agent: "kalfa", role: "main", state: "working", name: "Agents tree in booster", repo: "kalfa", branch: "main", now: "answers you", model: "Opus 5.5", ctx: 37 },
    {
      id: "k-w1", agent: "kalfa", role: "worker", parent: "k-main", state: "working", name: "The Agent-first mockup round", repo: "booster", branch: "design/agents-tree",
      task: "The Agent-first mockup round", section: "The tree's rows", now: "Edit <code>design/mockup/agents-tree/agents-tree.js</code>", changes: [3, 412, 8],
      subs: [{ type: "Explore", what: "reads frontend/src/styles" }], model: "Opus 5.5", ctx: 52,
    },
    {
      id: "k-w2", agent: "kalfa", role: "worker", parent: "k-main", state: "waiting", name: "kalfa worker: a worker with no thread", repo: "kalfa", branch: "feat/worker-start",
      task: "kalfa worker: a worker with no thread", section: "The command and its Task", now: "waits: Bash <code>npm test -- worker</code>", changes: [4, 133, 12], model: "Opus 5.5", ctx: 29,
    },
    {
      id: "k-w3", agent: "kalfa", role: "worker", parent: "k-main", state: "idle", done: true, name: "The nudge's wording", repo: "kalfa", branch: "fix/nudge-wording",
      task: "The nudge's wording", section: "The thread's route in the nudge", now: "Task closed, PR #77 merged; it closes once its turn has ended", changes: [1, 6, 4], model: "Sonnet 5.5", ctx: 18,
    },
    { id: "k-you", agent: "kalfa", role: "", state: "idle", name: "Settings and themes", repo: "booster", branch: "feat/settings-themes", now: "idle 50 min", model: "Opus 5.5", ctx: 64 },

    { id: "w-main", agent: "work", role: "main", state: "idle", name: "Deploy manifests contract", repo: "work-agent", branch: "main", now: "idle 30 min", model: "Opus 5.5", ctx: 22 },
    { id: "w-req", agent: "work", role: "request", thread: "t2", state: "idle", name: "doma deploy contract", repo: "work-agent", branch: "main", now: "idle; it gave the work to a worker", model: "Opus 5.5", ctx: 15 },
    {
      id: "w-w1", agent: "work", role: "worker", parent: "w-req", state: "working", name: "doma's deploy/ manifests", repo: "doma", branch: "feat/deploy-manifests",
      task: "doma's deploy/ folder, by infra's contract", section: "The Deployment and its Secret", now: "Write <code>deploy/kustomization.yaml</code>", changes: [6, 221, 0], model: "Opus 5.5", ctx: 40,
    },
    { id: "w-you", agent: "work", role: "", state: "idle", name: "Phone layout", repo: "pult", branch: "main", now: "idle 3 h", model: "Opus 5.5", ctx: 47 },
  ];
  const FOLDERS = [{ id: "f-1", role: "", state: "idle", name: "A look at ~/Downloads", dir: "~/Downloads", now: "idle 1 d", model: "Sonnet 5.5", ctx: 9 }];

  /** What each Agent's sessions did, newest first: booster's states, kalfa's Sections, Tasks and threads, GitHub. */
  const EVENTS = {
    kalfa: [
      { at: "10:42", s: "k-w2", kind: "waiting", text: "asks to run <code>npm test -- worker</code>" },
      { at: "10:41", s: "k-w1", kind: "section", text: "closed the Section <b>The tree's rows</b>" },
      { at: "10:31", s: "k-w3", kind: "task", text: "closed its Task: Done when holds" },
      { at: "10:29", s: "k-w3", kind: "pr", text: "merged PR #77 after its checks passed" },
      { at: "10:24", s: "k-w1", kind: "sub", text: "started an Explore subagent on <code>frontend/src/styles</code>" },
      { at: "10:12", s: "k-main", kind: "start", text: "started a worker in kalfa: <b>kalfa worker: a worker with no thread</b>" },
      { at: "10:09", s: "k-main", kind: "start", text: "started a worker in booster: <b>The Agent-first mockup round</b>" },
      { at: "09:55", s: "k-main", kind: "start", text: "started a worker in kalfa: <b>The nudge's wording</b>" },
    ],
    infra: [
      { at: "10:40", s: "i-w1", kind: "section", text: "closed the Section <b>The namespace and the Deployment</b>" },
      { at: "10:05", s: "i-req", kind: "start", text: "started a worker in cloud-infra: <b>Host doma in the cluster</b>" },
      { at: "10:04", s: "i-req", kind: "thread", text: "asked work: <b>doma: the deploy/ contract</b> (hop 2)" },
      { at: "10:02", s: "i-req", kind: "thread", text: "took <b>doma: host the API in the cluster</b> from work" },
    ],
    work: [
      { at: "10:38", s: "w-w1", kind: "section", text: "closed the Section <b>The Deployment and its Secret</b>" },
      { at: "10:15", s: "w-req", kind: "start", text: "started a worker in doma: <b>doma's deploy/ manifests</b>" },
      { at: "10:14", s: "w-req", kind: "thread", text: "took <b>doma: the deploy/ contract</b> from infra" },
      { at: "09:50", s: "w-main", kind: "thread", text: "asked infra: <b>doma: host the API in the cluster</b>" },
    ],
  };
  const FEED_FILTERS = [
    ["all", "All"],
    ["waiting", "Waits for you"],
    ["section", "Sections"],
    ["task", "Tasks and PRs"],
    ["thread", "Threads"],
  ];

  // What each session's terminal shows.
  const D = (s) => `<span class="dim">${s}</span>`;
  const call = (tool, arg, out) => `${D("●")} <b>${tool}</b>(${arg})\n  ${D(`⎿  ${out}`)}`;
  const say = (s) => `${D("●")} ${s}`;
  const you = (s) => `<span class="acc">❯</span> ${s}`;
  const cursor = `<span class="acc">❯</span> <span class="acc">█</span>`;
  const SCREENS = {
    "k-main": [
      you("The Kalfa Agent owns kalfa and booster. I want booster's sidebar Agent first:\n  I talk to you, and you start the workers."),
      say("I read booster's design.md and plan.md and the Agents band on main.\n  The work has two parts, in two repositories:\n  1. booster: a mockup round of the Agents tree.\n  2. kalfa: <b>kalfa worker</b>, so that I can start a worker with no thread."),
      call("Bash", "kalfa worker --repo booster --branch design/agents-tree \"The Agent-first\n      mockup round\" --done-when \"The Operator chooses the options\"", "worker started in booster.worktrees/design-agents-tree"),
      call("Bash", "kalfa worker --repo kalfa --branch feat/worker-start \"kalfa worker: a\n      worker with no thread\" --done-when \"A main session starts one live\"", "worker started in kalfa.worktrees/feat-worker-start"),
      say("Two workers run. I tell you when one of them needs you."),
      you("Which one waits?"),
      say("The kalfa worker asks to run its tests (<b>npm test -- worker</b>). It works\n  in its own worktree, so a yes changes nothing outside it."),
      cursor,
    ].join("\n\n"),
    "k-w1": [
      call("Read", "frontend/src/styles/frame.css", "Read 128 lines"),
      call("Explore", "reads frontend/src/styles", "running, 9 tool uses"),
      call("Edit", "design/mockup/agents-tree/agents-tree.js", "Added 64 lines"),
      call("Bash", "kalfa section \"The tree's rows\"", "Section 2 closed"),
      `<span class="wk">✻ Working… (4m 12s · ↓ 3.1k tokens)</span>`,
    ].join("\n\n"),
    "k-w2": [
      call("Edit", "src/cli/worker.ts", "Added 48 lines"),
      call("Edit", "src/core/agent-host.ts", "Added 21 lines, removed 6 lines"),
      `<span class="wt">╭─────────────────────────────────────────────────────────────</span>
<span class="wt">│</span> <b>Bash command</b>
<span class="wt">│</span>
<span class="wt">│</span>   npm test -- worker
<span class="wt">│</span>   ${D("Run the worker tests")}
<span class="wt">│</span>
<span class="wt">│</span> Do you want to proceed?
<span class="wt">│</span> <span class="acc">❯</span> 1. Yes
<span class="wt">│</span>   2. Yes, and don't ask again for npm test in this folder
<span class="wt">│</span>   3. No, and tell Claude what to do differently ${D("(esc)")}
<span class="wt">╰─────────────────────────────────────────────────────────────</span>`,
    ].join("\n\n"),
    "k-w3": [
      call("Bash", "gh pr checks 77 --watch", "All checks passed"),
      call("Bash", "gh pr merge 77 --merge", "Merged"),
      call("Bash", "kalfa task close", "Task fix-nudge-wording closed: Done when holds"),
      say("Done: the nudge names the thread and its route. booster closes this\n  session once its turn has ended."),
      cursor,
    ].join("\n\n"),
    "k-you": [
      you("Go on with the theme presets."),
      say("The three presets resolve, and a theme of your own reloads on a change."),
      call("Bash", "go test -tags gtk3 ./internal/theme/...", "ok  github.com/stevetosak/booster/internal/theme  0.41s"),
      say("Section closed: the theme files. Next: the Settings place."),
      cursor,
    ].join("\n\n"),
    "i-main": [
      you("Do the bounce reports of the mail domain arrive?"),
      say("Yes. The reports go to the report mailbox, and the DNS record is live:\n  I read it with dig a minute ago."),
      cursor,
    ].join("\n\n"),
    "i-req": [
      call("Bash", "kalfa request take work-doma-host-the-api", "taken"),
      call("Bash", "kalfa request new --to work --for work-doma-host-the-api", "asked: the deploy/ contract (hop 2)"),
      call("Bash", "kalfa request worker work-doma-host-the-api --repo cloud-infra\n      --branch feat/doma-hosting \"Host doma in the cluster\"", "worker started in cloud-infra.worktrees/feat-doma-hosting"),
      say("The worker's Task close notes its result in the thread. I check it then."),
      cursor,
    ].join("\n\n"),
    "i-w1": [
      call("Bash", "kubectl kustomize apps/doma | kubeconform -strict", "apps/doma: 6 resources valid"),
      call("Edit", "apps/doma/httproute.yaml", "Added 22 lines"),
      call("Bash", "kubectl diff -k apps/doma", "running…"),
      `<span class="wk">✻ Working… (1m 40s · ↓ 1.2k tokens)</span>`,
    ].join("\n\n"),
    "i-you": [you("Plan phase 4 of the mail."), say("Phase 4 has three steps. The first needs your yes on the DNS change."), cursor].join("\n\n"),
    "w-main": [
      you("What do the apps need from infra for a deploy?"),
      say("A deploy/ folder in each app with its own manifests. infra asked for that\n  contract in a thread, and a request session took it."),
      cursor,
    ].join("\n\n"),
    "w-req": [
      call("Bash", "kalfa request take infra-doma-deploy-contract", "taken"),
      call("Bash", "kalfa request worker infra-doma-deploy-contract --repo doma\n      --branch feat/deploy-manifests \"doma's deploy/ manifests\"", "worker started in doma.worktrees/feat-deploy-manifests"),
      cursor,
    ].join("\n\n"),
    "w-w1": [
      call("Read", "the thread: paths, kinds, the Gateway's section names", "Read 1 thread"),
      call("Write", "deploy/deployment.yaml", "Wrote 58 lines"),
      call("Write", "deploy/kustomization.yaml", "writing…"),
      `<span class="wk">✻ Working… (52s)</span>`,
    ].join("\n\n"),
    "w-you": [you("The phone layout of the settings page."), say("Done: the page fits 390 px. The screenshots are in the PR."), cursor].join("\n\n"),
    "f-1": [you("What is big in ~/Downloads?"), call("Bash", "du -sh ~/Downloads/* | sort -h | tail -3", "3 files, 2.1 GB"), cursor].join("\n\n"),
  };

  const SHELL_TEXT = {
    kalfa: `<span class="ok">~/Projects/Active/kalfa</span> ${D("main")}
<span class="acc">❯</span> kalfa request list
- work-doma-host-the-api (taken, work → infra)
- infra-doma-deploy-contract (taken, infra → work, hop 2)
<span class="acc">❯</span> <span class="acc">█</span>`,
    "booster · design/agents-tree": `<span class="ok">~/Projects/Active/booster.worktrees/design-agents-tree</span> ${D("design/agents-tree")}
<span class="acc">❯</span> xdg-open design/mockup/agents-tree.html
<span class="acc">❯</span> <span class="acc">█</span>`,
    "cloud-infra": `<span class="ok">~/Projects/Active/cloud-infra</span> ${D("main")}
<span class="acc">❯</span> kubectl get pods -n doma
No resources found in doma namespace.
<span class="acc">❯</span> <span class="acc">█</span>`,
    "~": `<span class="ok">~</span>
<span class="acc">❯</span> df -h /
Filesystem      Size  Used Avail Use% Mounted on
/dev/nvme0n1p2  468G  301G  144G  68% /
<span class="acc">❯</span> <span class="acc">█</span>`,
  };

  // ---------------------------------------------------------------- The state

  const S = {
    v: "feed",
    tree: "metro",
    agent: "kalfa",
    room: "agents",
    focus: "k-main", // the session on the screen: the shells and the code room follow it
    shown: "k-main", // Tabs, Crew and Feed: the session with the room
    full: null, // Peek: a worker given the room
    drawer: null, // Peek: the worker in the drawer
    right: "k-w2", // Split: the worker in the right pane
    pinned: false,
    flash: false,
    lastEvent: "asks you something",
    stage: null, // Docked: the session in the middle
    dockFlash: false,
    feed: "all",
    open: { infra: true, kalfa: true, work: true, folders: false },
    shells: ["kalfa", "booster · design/agents-tree", "cloud-infra", "~"],
    shellFollow: true,
    shellPinned: "~",
    shellsOpen: true,
    codeAt: null,
    card: null,
    toast: "",
  };

  // ---------------------------------------------------------------- Who is who

  const byId = (id) => SESSIONS.find((s) => s.id === id) ?? FOLDERS.find((s) => s.id === id);
  const agentOf = (s) => s.agent ?? "folders";
  const mainOf = (agent) => SESSIONS.find((s) => s.agent === agent && s.role === "main");
  const childrenOf = (id) => SESSIONS.filter((s) => s.parent === id);
  const ofThread = (t) => SESSIONS.filter((s) => s.thread === t);
  const yoursOf = (agent) => SESSIONS.filter((s) => s.agent === agent && !s.role);
  const storeOf = (agent) => AGENTS.find((a) => a.name === agent)?.store;
  const RANK = { waiting: 3, working: 2, starting: 2, idle: 1 };

  /** The Agent's sessions in the tree's order: main and what it started, the threads' sessions, yours. */
  function lineage(agent) {
    if (agent === "folders") return FOLDERS;
    const out = [];
    const walk = (s) => {
      out.push(s);
      childrenOf(s.id).forEach(walk);
    };
    const m = mainOf(agent);
    if (m) walk(m);
    THREADS.filter((t) => t.to === agent).forEach((t) => ofThread(t.id).forEach(walk));
    yoursOf(agent).forEach(walk);
    return out;
  }

  const markOf = (agent) => lineage(agent).filter((s) => !s.done).reduce((m, s) => (RANK[s.state] > RANK[m] ? s.state : m), "idle");
  const checkout = (s) => s.dir ?? (s.branch === "main" ? s.repo : `${s.repo} · ${s.branch}`);
  const pathOf = (s) => s.dir ?? (s.branch === "main" ? `~/Projects/Active/${s.repo}` : `~/Projects/Active/${s.repo}.worktrees/${s.branch.replace(/\//g, "-")}`);
  /** A row's chip: the checkout, short; the Agent's store on main needs none. */
  function chipOf(s) {
    if (s.dir) return s.dir;
    const store = storeOf(s.agent);
    if (s.branch === "main") return s.repo === store ? "" : s.repo;
    return s.repo === store ? s.branch : `${s.repo} · ${s.branch}`;
  }
  const startedBy = (s) => {
    if (s.role === "main") return "kalfa's registry: the Agent's entry, kept live by booster";
    if (s.parent) {
      const p = byId(s.parent);
      return p.role === "main" ? `${p.agent}'s main session` : `the request session of “${THREADS.find((t) => t.id === p.thread).summary}”`;
    }
    if (s.thread) return `the thread “${THREADS.find((t) => t.id === s.thread).summary}”`;
    return "you";
  };
  const isMain = (id) => byId(id)?.role === "main";
  /** The session whose move a thread waits for: the receiver's request session, else its main session. */
  const targetOf = (t) => ofThread(t.id)[0] ?? mainOf(t.to);
  const defaultFollow = (agent) =>
    lineage(agent)
      .filter((s) => s.role !== "main" && !s.done)
      .sort((a, b) => RANK[b.state] - RANK[a.state])[0];

  // ---------------------------------------------------------------- The window

  function render() {
    const dock = S.v === "dock" && S.agent !== "folders";
    frame.innerHTML = `<div class="p5win at-win" data-v="${S.v}">
      ${topbar()}
      <div class="p5mid">
        ${stripe(dock)}
        <div class="p5side left" style="width:300px"><section class="p5view" aria-label="Agents">${treeView()}</section></div>
        <div class="p5edge"></div>
        <div class="p5center">
          <main class="main-area">${S.room === "code" ? codeRoom() : room()}</main>
          ${shellsPanel()}
        </div>
        ${dock ? dockSide() : ""}
        ${rightStripe(dock)}
      </div>
      ${statusbar()}
      ${S.toast ? `<div class="at-toast" role="status">${S.toast}</div>` : ""}
    </div>`;
    about();
    S.flash = false;
    S.dockFlash = false;
  }

  function about() {
    document.querySelector(".trees").innerHTML =
      `<span>The tree</span>` +
      TREES.map((t) => `<button type="button" data-tree="${t.id}" aria-pressed="${S.tree === t.id}"><b>${t.key}</b> ${esc(t.title)}${t.id === "metro" ? ' <span class="chosen">chosen</span>' : ""}</button>`).join("");
    document.getElementById("tree-about").innerHTML = `<p>${esc(TREES.find((t) => t.id === S.tree).what)}</p>`;
    document.querySelector(".variants").innerHTML =
      `<span>The room</span>` +
      VARIANTS.map((v) => `<button type="button" data-v="${v.id}" aria-pressed="${S.v === v.id}"><b>${v.key}</b> ${esc(v.title)}${v.id === "feed" ? ' <span class="chosen">chosen</span>' : ""}</button>`).join("");
    const v = VARIANTS.find((x) => x.id === S.v);
    document.getElementById("about").innerHTML = `<h2>${v.key}. ${esc(v.title)}</h2><p>${esc(v.what)}</p>
      <dl><dt>Good</dt><dd>${esc(v.good)}</dd><dt>Costs</dt><dd>${esc(v.costs)}</dd><dt>Earlier decisions</dt><dd>${esc(v.touches)}</dd></dl>`;
  }

  function topbar() {
    const s = byId(S.focus);
    const name = S.agent === "folders" ? "Folders" : S.agent;
    const waiting = SESSIONS.filter((x) => x.state === "waiting").length;
    const files = s.changes ? s.changes[0] : 0;
    return `<header class="topbar">
      <div class="left">
        <button class="widget" type="button" title="Switch Agent (Ctrl+Shift+P)"><strong>${esc(name)}</strong>${ic("chevronDown", "chev")}</button>
        <span class="widget" title="The checkout of the session on the screen">${ic("gitBranch")}<span class="label">${esc(checkout(s))}</span></span>
      </div>
      <div class="rooms"><div class="track" role="group" aria-label="Room">
        <button class="room" type="button" data-room="agents" aria-pressed="${S.room === "agents"}" title="The agents' room (Ctrl+Shift+Space)">${ic("bot")}<span class="label">Agents</span>${S.room !== "agents" && waiting ? `<span class="held waiting">${waiting}</span>` : ""}</button>
        <button class="room" type="button" data-room="code" aria-pressed="${S.room === "code"}" title="The code room (Ctrl+Shift+Space)">${ic("codeXml")}<span class="label">Code</span>${S.room !== "code" && files ? `<span class="held changes">${files}</span>` : ""}</button>
      </div><kbd>Ctrl+Shift+Space</kbd></div>
      <div class="right">
        <button class="tool-btn" type="button" title="Search Everywhere (Shift Shift)">${ic("search")}<span class="label">Search</span><kbd>Shift Shift</kbd></button>
        <button class="tool-btn" type="button" title="Write a note (Ctrl+Shift+N)">${ic("notebookPen")}<span class="label">Note</span></button>
        <button class="tool-btn waiting" type="button" data-session="k-w2" title="Go to the session that waits (Ctrl+Shift+J)">${ic("hand")}<span class="label">${waiting} waiting</span><kbd>Ctrl+Shift+J</kbd></button>
        <button class="icon-btn" type="button" title="Settings (Ctrl+,)">${ic("settings")}</button>
      </div>
    </header>`;
  }

  function stripe() {
    const b = (icon, title, pressed) => `<button type="button" aria-pressed="${pressed}" data-tip="${esc(title)}">${ic(icon)}<span class="visually-hidden">${esc(title)}</span></button>`;
    return `<nav class="stripe" aria-label="The left views">
      <div class="group top">${b("network", "Agents  Ctrl+Shift+1", true)}${b("folderTree", "Files  Ctrl+Shift+2", false)}${b("gitCompare", "Changes  Ctrl+Shift+3", false)}</div>
      <div class="group bottom">${b("layers", "Projects", false)}</div>
    </nav>`;
  }

  function rightStripe(dock) {
    const b = (icon, title, pressed) => `<button type="button" aria-pressed="${pressed}" data-tip="${esc(title)}">${ic(icon)}<span class="visually-hidden">${esc(title)}</span></button>`;
    return `<nav class="stripe right" aria-label="The right views">
      <div class="group top">${S.v === "dock" ? b("panelRight", "Main session  Alt+1", dock) : ""}${b("notebookPen", "Notes  Ctrl+Shift+5", false)}${b("msgQ", "Ask about code  Ctrl+Shift+Y", false)}</div>
      <div class="group bottom"></div>
    </nav>`;
  }

  function statusbar() {
    const s = byId(S.focus);
    const working = [...SESSIONS, ...FOLDERS].filter((x) => x.state === "working").length;
    const waiting = SESSIONS.filter((x) => x.state === "waiting").length;
    return `<footer class="statusbar">
      <div class="panel-btns"><button type="button" data-toggle-shells aria-pressed="${S.shellsOpen}" title="Shells (Ctrl+Shift+\`)">${ic("squareTerminal")}Shells</button></div>
      ${s.branch ? `<span class="item">${ic("gitBranch")}${esc(s.branch)}</span>` : ""}<span class="item dir">${esc(pathOf(s))}</span>
      <span class="fill"></span>
      <span class="item sb-limits" title="The Claude account's limits">5h <span class="meter" style="--p:31%"><i></i></span> 31%<span class="gap"></span>7d <span class="meter" style="--p:58%"><i></i></span> 58%</span>
      <span class="item"><span class="state working"></span>${working} working</span>
      <button class="item waiting" type="button" data-session="k-w2">${ic("hand")}${waiting} waiting</button>
    </footer>`;
  }

  // ---------------------------------------------------------------- The Agents tree

  /** The designs of the spine, the line that holds one Agent's sessions together. */
  const TREES = [
    {
      id: "rail", key: "1", title: "Rail",
      what: "One line runs down the Agent's left edge, its header included. The part of the line beside a session that waits turns amber, and beside the session on the screen magenta.",
    },
    {
      id: "metro", key: "2", title: "Metro",
      what: "The line runs through the sessions' marks as stations, from the main session down. A thread and Yours branch off at their heading. The session on the screen has a magenta ring.",
    },
    {
      id: "branches", key: "3", title: "Branches",
      what: "Connectors as in a file tree lead from the main session to each session it started, and from each heading to its sessions. The connector of a session that waits is amber, of the one on the screen magenta.",
    },
    {
      id: "frame", key: "4", title: "Frame",
      what: "A bracket drawn as in a terminal's box drawing encloses the Agent: its name sits in the top line, and the bracket closes below the repositories. Amber and magenta mark their part of the bracket.",
    },
  ];

  function treeView() {
    return `<header><h2>Agents</h2><span class="acts">
        <button class="icon-btn" type="button" data-fold-all title="Fold every Agent">${ic("chevronRight")}</button>
        <button class="icon-btn" type="button" title="Fold Agents (Ctrl+Shift+1)">${ic("panelLeftClose")}</button></span></header>
      <div class="scroll">
        <ul class="rail">
          <li><button class="row" type="button" title="The Board of every Agent and Project">${ic("kanban")}<span class="name">Board</span><kbd class="end">Ctrl+Shift+B</kbd></button></li>
          <li><button class="row" type="button">${ic("notebookPen")}<span class="name">Notes</span><span class="end">3</span></button></li>
        </ul>
        <div class="agroups sp-${S.tree}">${AGENTS.map(group).join("")}${foldersGroup()}</div>
      </div>`;
  }

  const current = (id) => S.room === "agents" && S.focus === id;
  /** A row's one word: the repository, when it is not the Agent's store. */
  const trailing = (s) => (s.dir || s.repo === storeOf(s.agent) ? "" : s.repo);

  function group(a) {
    const m = mainOf(a.name);
    const live = lineage(a.name).filter((s) => s !== m && !s.done);
    const waits = live.filter((s) => s.state === "waiting").length;
    const working = live.filter((s) => s.state === "working").length;
    const sum = waits ? `<span class="gwaits">${waits} waits</span>` : `<span class="gsum">${working ? `${working} working` : live.length ? `${live.length} idle` : ""}</span>`;
    const open = S.open[a.name];
    const head = `<div class="gh${current(m.id) ? " here" : ""}" role="button" tabindex="0" data-session="${m.id}" data-card="a:${a.name}" aria-current="${current(m.id)}">
        <span class="gfold" data-twist="${a.name}" title="${open ? "Fold" : "Open"} ${a.name}">${ic(open ? "chevronDown" : "chevronRight")}</span>
        <span class="gname">${a.name}</span><span class="gline"></span>${sum}
        <span class="state ${m.state} gdot"></span><span class="gtopic">${esc(m.name)}</span></div>`;
    const cls = `ag-group${waits ? " waits" : ""}${open ? " open" : " folded"}${current(m.id) ? " here" : ""}`;
    if (!open) return `<section class="${cls}" aria-label="${a.name}">${head}</section>`;
    // The main line: the sessions main started, then a branch per thread received, then Yours.
    const line = childrenOf(m.id).map((s) => (last) => row(s, 0, last));
    THREADS.filter((t) => t.to === a.name).forEach((t) => {
      const workers = ofThread(t.id).flatMap((r) => childrenOf(r.id));
      line.push((last) => branch(threadHead(t), workers, last));
    });
    const yours = yoursOf(a.name);
    if (yours.length) line.push((last) => branch(`<div class="gsub"><span class="t">Yours</span></div>`, yours, last));
    const repos = a.owns.map((r) => `<button class="rp" type="button" data-repo="${r}" title="Open ${r} in the code room">${r}</button>`).join("");
    const foot = `<div class="grepos" title="${esc(a.name)} owns these repositories">${ic("folderGit")}<span class="rps">${repos}${a.more ? `<span class="more">${a.more} more</span>` : ""}</span></div>`;
    return `<section class="${cls}" aria-label="${a.name}">${head}<div class="grows">${line.map((f, i) => f(i === line.length - 1)).join("")}${foot}</div></section>`;
  }

  /** A row; last ends its line. */
  function row(s, depth, last) {
    const end = trailing(s);
    const cls = `gr d${depth}${last ? " last" : ""}${s.done ? " done" : ""}${s.state === "waiting" ? " waits" : ""}${current(s.id) ? " here" : ""}`;
    return `<div class="${cls}" role="button" tabindex="0" data-session="${s.id}" data-card="s:${s.id}" aria-current="${current(s.id)}">
        <span class="state ${s.state}"></span><span class="name">${esc(s.name)}</span>${end ? `<span class="end">${esc(end)}</span>` : ""}</div>`;
  }

  /** A heading that branches off the main line, and its sessions. */
  function branch(heading, sessions, last) {
    return `<div class="gbranch${last ? " last" : ""}">${heading}${sessions.map((s, i) => row(s, 1, i === sessions.length - 1)).join("")}</div>`;
  }

  /** A thread the Agent received: its asker and what it asks; a click goes to its request session. */
  function threadHead(t) {
    const target = targetOf(t);
    return `<div class="gsub thread${current(target.id) ? " here" : ""}" role="button" tabindex="0" data-session="${target.id}" data-card="t:${t.id}" aria-current="${current(target.id)}">
        ${ic("route")}<span class="t"><b>${t.from}</b> ${esc(t.summary)}</span></div>`;
  }

  function foldersGroup() {
    const open = S.open.folders;
    const head = `<div class="gh folders" role="button" tabindex="0" data-agent="folders" title="Sessions in a folder that no Agent owns">
        <span class="gfold" data-twist="folders">${ic(open ? "chevronDown" : "chevronRight")}</span><span class="gname">Folders</span><span class="gline"></span><span class="gsum">${FOLDERS.length}</span></div>`;
    return `<section class="ag-group folders${open ? " open" : " folded"}">${head}${open ? `<div class="grows">${FOLDERS.map((s, i) => row(s, 0, i === FOLDERS.length - 1)).join("")}</div>` : ""}</section>`;
  }

  // ---------------------------------------------------------------- The agents' room, six ways

  function room() {
    if (S.agent === "folders") return `<div class="aroom">${tabsOf(FOLDERS, S.focus)}${term(S.focus)}</div>`;
    switch (S.v) {
      case "tabs": return `<div class="aroom">${tabsOf(lineage(S.agent), S.shown)}${term(S.shown)}</div>`;
      case "crew": return crewRoom();
      case "peek": return peekRoom();
      case "split": return splitRoom();
      case "feed": return feedRoom();
      case "dock": return dockRoom();
    }
    return "";
  }

  const term = (id) => `<div class="stage"><pre class="fake-term">${SCREENS[id] ?? cursor}</pre></div>`;

  function changesBtn(id) {
    const s = byId(id);
    if (!s?.changes) return "";
    const [n, add, del] = s.changes;
    return `<button class="handoff" type="button" data-review="${s.id}" title="Review in the code room">${ic("gitCompare")}${n} files <span class="add">+${add}</span><span class="del">-${del}</span></button>`;
  }

  function tabsOf(list, selected) {
    const tabs = list
      .map((s, i) => {
        const main = s.role === "main";
        const lead = main ? `<span class="pin" title="The Agent's entry, fixed as the first tab">${ic("pin")}</span>` : "";
        const name = main ? "main" : esc(s.name);
        const dir = main ? `<span class="dir">${esc(s.name)}</span>` : chipOf(s) ? `<span class="dir">${esc(chipOf(s))}</span>` : "";
        return `<div class="tab${s.done ? " done" : ""}${main ? " main" : ""}" role="tab" data-session="${s.id}" aria-selected="${s.id === selected}" title="Alt+${i + 1}">
          <span class="state ${s.state}"></span>${lead}<span class="name">${name}</span>${dir}${main ? "" : `<span class="x">${ic("x")}</span>`}</div>`;
      })
      .join("");
    return `<div class="tabs" role="tablist">${tabs}<button class="new" type="button" title="New session for ${esc(S.agent)} (Ctrl+Shift+T): one of its checkouts, then what runs">${ic("plus")}</button><span class="fill"></span>${changesBtn(selected)}</div>`;
  }

  function mainBar(m, extra = "") {
    return `<div class="mainbar"><span class="pin">${ic("pin")}</span><span class="state ${m.state}"></span><strong>${esc(m.agent)} · main</strong><span class="sub">${esc(m.name)}</span><span class="fill"></span>${extra}<kbd>Alt+1</kbd></div>`;
  }

  function backBar(id) {
    const s = byId(id);
    return `<div class="backbar"><button class="back" type="button" data-back>${ic("arrowLeft")}main<kbd>Alt+1</kbd></button>
      <span class="state ${s.state}"></span><strong>${esc(s.name)}</strong><span class="sub">${esc(checkout(s))}</span><span class="fill"></span>${changesBtn(id)}</div>`;
  }

  // B: a column of cards beside the main session.
  function crewRoom() {
    const m = mainOf(S.agent);
    if (S.shown !== m.id) return `<div class="aroom">${backBar(S.shown)}${term(S.shown)}</div>`;
    const others = lineage(S.agent).filter((s) => s !== m);
    const fromMain = others.filter((s) => s.parent === m.id);
    const threads = others.filter((s) => s.thread || (s.parent && byId(s.parent).thread));
    const yours = others.filter((s) => !s.role);
    const group = (title, list) => (list.length ? `<h3>${title}</h3>${list.map(crewCard).join("")}` : "");
    const body = group("Started by main", fromMain) + group("Threads", threads) + group("Yours", yours) || `<p class="none">The main session has started nothing.</p>`;
    return `<div class="aroom crew-room"><div class="aroom">${mainBar(m)}${term(m.id)}</div><aside class="crew" aria-label="What the main session started">${body}</aside></div>`;
  }

  function crewCard(s) {
    const lines = [`<span class="l now${s.state === "waiting" ? " ask" : ""}">${s.now}</span>`];
    if (s.section) lines.push(`<span class="l">${ic("check")}<span>${esc(s.section)}</span></span>`);
    if (s.changes) lines.push(`<span class="l">${ic("gitCompare")}<span>${s.changes[0]} files <span class="add">+${s.changes[1]}</span> <span class="del">-${s.changes[2]}</span></span></span>`);
    const acts = `<button type="button" data-open="${s.id}">${s.state === "waiting" ? "Open to answer" : "Open"}</button>${s.changes ? `<button type="button" data-review="${s.id}">Review</button>` : ""}`;
    return `<article class="ccard ${s.state}${s.done ? " done" : ""}" data-card="s:${s.id}">
      <header><span class="state ${s.state}"></span><span class="t">${esc(s.role === "request" ? `request: ${s.name}` : s.name)}</span>${s.done ? `<span class="pill">done</span>` : ""}</header>
      <span class="br">${esc(checkout(s))}</span>${lines.join("")}<div class="acts">${acts}</div></article>`;
  }

  // C: chips over the main session, and a drawer.
  function peekRoom() {
    const m = mainOf(S.agent);
    if (S.full) return `<div class="aroom">${backBar(S.full)}${term(S.full)}</div>`;
    const others = lineage(S.agent).filter((s) => s !== m);
    const chips = others
      .map((s) => `<button class="pchip${s.done ? " done" : ""}" type="button" data-session="${s.id}" aria-pressed="${S.drawer === s.id}" title="${esc(checkout(s))}"><span class="state ${s.state}"></span><span class="t">${esc(s.role === "request" ? "request" : s.name)}</span></button>`)
      .join("");
    const d = S.drawer && byId(S.drawer);
    const drawer = d
      ? `<section class="drawer" aria-label="${esc(d.name)}"><header><span class="state ${d.state}"></span><strong>${esc(d.name)}</strong><span class="sub">${esc(checkout(d))}</span><span class="fill"></span>${changesBtn(d.id)}
          <button class="icon-btn" type="button" data-full title="Give it the room">${ic("maximize")}</button><button class="icon-btn" type="button" data-close-drawer title="Close (Esc)">${ic("x")}</button></header>${term(d.id)}</section>`
      : "";
    return `<div class="aroom peek-room">${mainBar(m, `<span class="peek">${chips}</span>`)}${term(m.id)}${drawer}</div>`;
  }

  // D: main on the left, a worker that follows on the right.
  function splitRoom() {
    const m = mainOf(S.agent);
    const r = byId(S.right) && agentOf(byId(S.right)) === S.agent ? byId(S.right) : defaultFollow(S.agent);
    const right = r
      ? `<section class="pane${S.flash ? " flash" : ""}"><header><span class="state ${r.state}"></span><strong>${esc(r.name)}</strong><span class="sub">${esc(checkout(r))}${S.pinned ? "" : ` · ${esc(S.lastEvent)}`}</span><span class="fill"></span>
          <button class="follow" type="button" data-pin aria-pressed="${!S.pinned}" title="${S.pinned ? "Follow the session that changes next" : "Keep this session here"}">${ic(S.pinned ? "pin" : "eye")}${S.pinned ? "Pinned" : "Follows"}</button>
          <button class="mock" type="button" data-sim title="The mockup's own button: one of the Agent's sessions changes">${ic("play")}Next event</button></header>${term(r.id)}</section>`
      : `<section class="pane"><p class="none">The main session has started nothing.</p></section>`;
    return `<div class="aroom split-room"><section class="pane">${mainBar(m)}${term(m.id)}</section>${right}</div>`;
  }

  // E: the main session, and a feed of what the Agent's sessions did.
  function feedRoom() {
    const m = mainOf(S.agent);
    const left = S.shown === m.id ? `${mainBar(m)}${term(m.id)}` : `${backBar(S.shown)}${term(S.shown)}`;
    const all = EVENTS[S.agent] ?? [];
    const kinds = { waiting: ["waiting"], section: ["section"], task: ["task", "pr"], thread: ["thread"] };
    const shown = S.feed === "all" ? all : all.filter((e) => kinds[S.feed].includes(e.kind));
    const top = shown.filter((e) => e.kind === "waiting");
    const rest = shown.filter((e) => e.kind !== "waiting");
    const filters = FEED_FILTERS.map(([id, t]) => `<button class="chip" type="button" data-feed="${id}" aria-pressed="${S.feed === id}">${t}</button>`).join("");
    const body =
      (top.length ? `<h3 class="yours">Waits for you</h3>${top.map(evRow).join("")}` : "") +
      (rest.length ? `<h3>Before</h3>${rest.map(evRow).join("")}` : "") ||
      `<p class="none">Nothing of this kind.</p>`;
    return `<div class="aroom feed-room"><div class="aroom">${left}</div>
      <aside class="feed" aria-label="What ${esc(S.agent)}'s sessions did"><header><h2>What ${esc(S.agent)}'s sessions did</h2><span class="later-tag" title="Needs kalfa's Sections and threads joined in the core">new data</span></header>
        <div class="filters">${filters}</div><div class="scroll">${body}</div></aside></div>`;
  }

  function evRow(e) {
    const s = byId(e.s);
    const who = s.role === "main" ? "main" : s.role === "request" ? "request" : s.name;
    const icon = { waiting: `<span class="state waiting"></span>`, section: ic("check"), task: ic("circleCheck"), pr: ic("pr"), sub: `<span class="state working"></span>`, start: ic("squarePlus"), thread: ic("route") }[e.kind];
    return `<button class="ev ${e.kind}" type="button" data-session="${e.s}" data-card="s:${e.s}"><span class="at">${e.at}</span><span class="k">${icon}</span><span class="what"><b>${esc(who)}</b> ${e.text}</span></button>`;
  }

  // F: the main session docked at the right; the middle has the rest.
  function dockRoom() {
    const m = mainOf(S.agent);
    const others = lineage(S.agent).filter((s) => s !== m);
    if (!others.length) return `<div class="aroom"><p class="none center">The main session has started nothing. It sits at the right.</p></div>`;
    const sel = others.some((o) => o.id === S.stage) ? S.stage : others[0].id;
    return `<div class="aroom">${tabsOf(others, sel)}${term(sel)}</div>`;
  }

  function dockSide() {
    const m = mainOf(S.agent);
    return `<div class="p5edge"></div><div class="p5side right dock${S.dockFlash ? " flash" : ""}" style="width:480px">
      <section class="p5view"><header><span class="pin">${ic("pin")}</span><span class="state ${m.state}"></span><h2>${esc(m.agent)} · main</h2><span class="sub">${esc(m.name)}</span>
        <span class="acts"><kbd>Alt+1</kbd><button class="icon-btn" type="button" title="Fold">${ic("panelRightClose")}</button></span></header>${term(m.id)}</section></div>`;
  }

  // ---------------------------------------------------------------- The code room, as today

  const TS = `<span class="ln">1</span><span class="c">/** The Agents tree: each Agent, its main session first, then what it started. */</span>
<span class="ln">2</span><span class="k">export function</span> <span class="f">treeOf</span>(agents: <span class="ty">Agent</span>[], sessions: <span class="ty">Session</span>[]): <span class="ty">AgentNode</span>[] {
<span class="ln">3</span>  <span class="k">return</span> agents.<span class="f">map</span>((a) =&gt; {
<span class="ln">4</span>    <span class="k">const</span> mine = sessions.<span class="f">filter</span>((s) =&gt; s.kalfaAgent === a.name);
<span class="ln">5</span>    <span class="k">const</span> main = mine.<span class="f">find</span>((s) =&gt; s.kalfaRole === <span class="s">"main"</span>);
<span class="ln">6</span>    <span class="k">return</span> { agent: a, main, started: <span class="f">startedBy</span>(main, mine) };
<span class="ln">7</span>  });
<span class="ln">8</span>}`;
  const YAML = `<span class="ln">1</span><span class="k">apiVersion</span>: apps/v1
<span class="ln">2</span><span class="k">kind</span>: Deployment
<span class="ln">3</span><span class="k">metadata</span>:
<span class="ln">4</span>  <span class="k">name</span>: <span class="s">doma-api</span>
<span class="ln">5</span>  <span class="k">namespace</span>: <span class="s">doma</span>
<span class="ln">6</span><span class="k">spec</span>:
<span class="ln">7</span>  <span class="k">replicas</span>: <span class="n">1</span>`;

  function codeRoom() {
    const s = byId(S.focus);
    const co = S.codeAt ?? { repo: s.repo ?? "~", branch: s.branch ?? "" };
    const label = !co.branch || co.branch === "main" ? co.repo : `${co.repo} · ${co.branch}`;
    const ts = co.repo === "kalfa" || co.repo === "booster";
    const file = ts ? "frontend/src/agents.ts" : "deploy/deployment.yaml";
    return `<div class="aroom">
      <div class="tabs"><button class="cpick" type="button" title="The checkout on the screen; the menu lists every checkout of ${esc(S.agent)}'s repositories">${ic("folderGit")}${esc(label)}${ic("chevronDown")}</button>
        <div class="tab" role="tab" aria-selected="true">${ic("file")}<span class="name">${file.split("/").pop()}</span><span class="x">${ic("x")}</span></div><span class="fill"></span></div>
      <div class="crumb">${esc(file.replace(/\//g, " › "))}</div>
      <div class="stage code"><pre class="fake-code">${ts ? TS : YAML}</pre></div></div>`;
  }

  // ---------------------------------------------------------------- The shells

  function shellsPanel() {
    if (!S.shellsOpen) return "";
    const s = byId(S.focus);
    const want = checkout(s);
    const cur = S.shellFollow ? want : S.shellPinned;
    const has = S.shells.includes(cur);
    const tabs = S.shells.map((c) => `<button class="ttab" type="button" data-shell="${esc(c)}" aria-selected="${c === cur}">${ic("squareTerminal")}${esc(c)}</button>`).join("");
    const body = has
      ? `<div class="p5term"><pre class="fake-term">${SHELL_TEXT[cur] ?? `<span class="ok">${esc(cur)}</span>\n<span class="acc">❯</span> <span class="acc">█</span>`}</pre></div>`
      : `<div class="shell-empty"><p>No shell in <b>${esc(cur)}</b> yet.</p><button class="btn" type="button" data-new-shell="${esc(cur)}">${ic("plus")}Open a shell here</button>
          <p class="hint">A checkout gets its shell the first time you use it, and keeps it.</p></div>`;
    return `<div class="p5split"></div><section class="p5view bottom shells" style="height:210px" aria-label="Shells">
      <header><h2>Shells</h2><div class="ttabs">${tabs}</div>
        <span class="acts">
          <button class="follow" type="button" data-shell-follow aria-pressed="${S.shellFollow}" title="${S.shellFollow ? "The panel shows the shell of the session on the screen" : "The panel keeps this shell"}">${ic(S.shellFollow ? "eye" : "pin")}${S.shellFollow ? "Follows the session" : "Pinned"}</button>
          <button class="icon-btn" type="button" data-toggle-shells title="Fold (Ctrl+Shift+\`)">${ic("panelBottomClose")}</button></span></header>${body}</section>`;
  }

  // ---------------------------------------------------------------- The card on hover

  function cardHtml(key) {
    const [kind, id] = key.split(/:(.*)/s);
    if (kind === "a") {
      const a = AGENTS.find((x) => x.name === id);
      const live = lineage(id).filter((s) => !s.done);
      const threads = THREADS.filter((t) => t.from === id || t.to === id).length;
      return `<div class="hc-head"><span class="state ${markOf(id)}"></span><strong>${id}</strong><span class="br">click: its main session</span></div><dl>
        <dt>Store</dt><dd>${a.store}</dd><dt>Owns</dt><dd>${esc(a.owns.join(", "))}${a.more ? ` and ${a.more} more` : ""}</dd>
        ${a.systems ? `<dt>Live systems</dt><dd>${esc(a.systems.join(", "))}</dd>` : ""}
        <dt>Sessions</dt><dd>${live.length} live<span class="m">, ${live.filter((s) => s.state === "working").length} working, ${live.filter((s) => s.state === "waiting").length} waiting</span></dd>
        <dt>Threads</dt><dd>${threads}</dd></dl>`;
    }
    if (kind === "t") {
      const t = THREADS.find((x) => x.id === id);
      return `<div class="hc-head">${ic("route")}<strong>${esc(t.from)} → ${esc(t.to)}</strong><span class="br">${t.age} ago</span></div><dl>
        <dt>Asks</dt><dd>${esc(t.summary)}</dd><dt>Status</dt><dd>${t.status}<span class="m">, hop ${t.hops}${t.for ? ", made for the thread before it" : ""}</span></dd>
        <dt>Last</dt><dd>${esc(t.last)}<span class="m">; ${t.to}'s move</span></dd><dt>Click</dt><dd>the session whose move it is</dd></dl>`;
    }
    const s = byId(id);
    return `<div class="hc-head"><span class="state ${s.state}"></span><strong>${esc(s.name)}</strong><span class="br">${esc(s.role || (s.dir ? "no Agent" : "no role"))}</span></div><dl>
      <dt>Started by</dt><dd>${esc(startedBy(s))}${s.parent || s.role === "main" || !s.role ? "" : ""}</dd>
      <dt>Checkout</dt><dd>${esc(pathOf(s))}</dd>
      ${s.task ? `<dt>Task</dt><dd>${esc(s.task)}${s.section ? `<span class="m">; last Section: ${esc(s.section)}</span>` : ""}</dd>` : ""}
      <dt>Now</dt><dd>${s.now}</dd>
      ${s.changes ? `<dt>Changes</dt><dd>${s.changes[0]} files <span class="m">+${s.changes[1]} -${s.changes[2]}</span></dd>` : ""}
      <dt>Context</dt><dd><span class="meter" style="--p:${s.ctx}%"><i></i></span> ${s.ctx}%<span class="m">, ${esc(s.model)}</span></dd></dl>`;
  }

  function placeCard(target) {
    frame.querySelector(".hovercard")?.remove();
    if (!target) return;
    const card = document.createElement("div");
    card.className = "hovercard";
    card.setAttribute("role", "tooltip");
    card.innerHTML = cardHtml(target.dataset.card);
    frame.appendChild(card);
    const f = frame.getBoundingClientRect();
    const r = target.getBoundingClientRect();
    const h = card.offsetHeight;
    const inTree = target.closest(".p5side.left");
    const left = inTree ? frame.querySelector(".p5side.left").getBoundingClientRect().right - f.left + 8 : Math.max(8, r.left - f.left - card.offsetWidth - 8);
    card.style.left = `${left}px`;
    card.style.top = `${Math.min(Math.max(8, r.top - f.top), f.height - h - 8)}px`;
  }

  // ---------------------------------------------------------------- What a click does

  function selectAgent(name) {
    S.agent = name;
    S.room = "agents";
    S.codeAt = null;
    S.full = null;
    S.drawer = null;
    S.pinned = false;
    S.stage = null;
    if (name === "folders") {
      S.focus = FOLDERS[0].id;
      S.shown = S.focus;
      S.open.folders = true;
      return;
    }
    const m = mainOf(name);
    S.focus = m.id;
    S.shown = m.id;
    S.right = defaultFollow(name)?.id ?? null;
    S.lastEvent = byId(S.right)?.state === "waiting" ? "asks you something" : "changed last";
  }

  function show(id) {
    const s = byId(id);
    if (!s) return;
    if (agentOf(s) !== S.agent) selectAgent(agentOf(s));
    S.room = "agents";
    S.codeAt = null;
    S.focus = id;
    const main = isMain(id);
    switch (S.v) {
      case "tabs":
      case "crew":
      case "feed":
        S.shown = id;
        break;
      case "peek":
        S.full = null;
        S.drawer = main ? null : id;
        break;
      case "split":
        if (!main) {
          S.right = id;
          S.pinned = true;
        }
        break;
      case "dock":
        if (main) S.dockFlash = true;
        else S.stage = id;
        break;
    }
  }

  function toMain() {
    if (S.agent === "folders") return;
    const m = mainOf(S.agent);
    S.room = "agents";
    S.focus = m.id;
    S.shown = m.id;
    S.full = null;
    S.drawer = null;
    if (S.v === "dock") S.dockFlash = true;
  }

  /** Split's Next event: another of the Agent's sessions changes; the pane follows it unless pinned. */
  function nextEvent() {
    const list = lineage(S.agent).filter((s) => s.role !== "main" && !s.done);
    if (!list.length) return;
    const at = list.findIndex((s) => s.id === S.right);
    const next = list[(at + 1) % list.length];
    const what = next.state === "waiting" ? "asks you something" : next.state === "working" ? "closed a Section" : "ended its turn";
    if (S.pinned) {
      S.toast = `${esc(next.name)} ${what}. The pane is pinned, so it stays; the tree marks the change.`;
      return;
    }
    S.right = next.id;
    S.lastEvent = `${what}, now`;
    S.flash = true;
  }

  frame.addEventListener("click", (ev) => {
    const t = ev.target.closest("button, [role=button], [role=tab], [data-twist], [data-new-in]");
    if (!t) return;
    const d = t.dataset;
    S.toast = "";
    if (d.twist) S.open[d.twist] = !S.open[d.twist];
    else if (d.newIn) {
      S.toast = `New session in ${esc(d.newIn)}: its checkouts as chips, then what runs, as New session does today.`;
    } else if (d.repo) {
      S.room = "code";
      S.codeAt = { repo: d.repo, branch: "main" };
    } else if (d.agent) selectAgent(d.agent);
    else if ("back" in d) toMain();
    else if ("closeDrawer" in d) S.drawer = null;
    else if ("full" in d) {
      S.full = S.drawer;
      S.drawer = null;
    } else if ("pin" in d) S.pinned = !S.pinned;
    else if ("sim" in d) nextEvent();
    else if (d.shell) {
      S.shellFollow = false;
      S.shellPinned = d.shell;
    } else if ("shellFollow" in d) S.shellFollow = !S.shellFollow;
    else if (d.newShell) {
      S.shells.push(d.newShell);
      S.toast = `A shell started in ${esc(d.newShell)}; it stays until you close it.`;
    } else if ("toggleShells" in d) S.shellsOpen = !S.shellsOpen;
    else if ("foldAll" in d) Object.keys(S.open).forEach((k) => (S.open[k] = false));
    else if (d.room) {
      S.room = d.room;
      if (d.room === "agents") S.codeAt = null;
    } else if (d.review) {
      show(d.review);
      S.room = "code";
    } else if (d.open) {
      show(d.open);
    } else if (d.feed) S.feed = d.feed;
    else if (d.session) show(d.session);
    else return;
    render();
  });

  frame.addEventListener("mouseover", (ev) => {
    const t = ev.target.closest("[data-card]");
    if (t?.dataset.card === S.card) return;
    S.card = t?.dataset.card ?? null;
    placeCard(t);
  });
  frame.addEventListener("mouseleave", () => {
    S.card = null;
    placeCard(null);
  });

  document.querySelector(".trees").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-tree]");
    if (!b) return;
    S.tree = b.dataset.tree;
    render();
  });

  document.querySelector(".variants").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-v]");
    if (!b) return;
    S.v = b.dataset.v;
    const keep = S.focus;
    selectAgent(S.agent);
    if (keep && S.agent !== "folders") show(keep);
    render();
  });

  document.addEventListener("keydown", (ev) => {
    const shift = ev.ctrlKey && ev.shiftKey;
    if (ev.altKey && /^Digit[1-9]$/.test(ev.code)) {
      const n = Number(ev.code.slice(5));
      if (n === 1) toMain();
      else {
        const list = S.agent === "folders" ? FOLDERS : lineage(S.agent);
        const pick = S.v === "dock" ? list.filter((s) => s.role !== "main")[n - 2] : list[n - 1];
        if (pick) show(pick.id);
      }
    } else if (ev.key === "Escape") {
      if (S.drawer) S.drawer = null;
      else toMain();
    } else if (shift && ev.code === "KeyJ") show("k-w2");
    else if (shift && ev.code === "Space") S.room = S.room === "agents" ? "code" : "agents";
    else if (shift && ev.code === "Backquote") S.shellsOpen = !S.shellsOpen;
    else return;
    ev.preventDefault();
    S.toast = "";
    render();
  });

  const tree = new URLSearchParams(location.search).get("tree");
  if (tree && TREES.some((t) => t.id === tree)) S.tree = tree;
  const only = new URLSearchParams(location.search).get("v");
  if (only && VARIANTS.some((v) => v.id === only)) S.v = only;
  const agent = new URLSearchParams(location.search).get("agent");
  if (agent) selectAgent(agent);
  const at = new URLSearchParams(location.search).get("show");
  if (at) show(at);
  if (new URLSearchParams(location.search).get("room") === "code") S.room = "code";
  if (new URLSearchParams(location.search).has("only")) document.body.dataset.only = "";
  render();
})();
