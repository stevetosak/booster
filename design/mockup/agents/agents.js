// The Agents band mockup: one moment of kalfa's Agents, their sessions and
// their threads, drawn three ways over the same Board.

const agents = [
  {
    name: "infra",
    meta: "store hetzner-cloud-infra · cluster, DNS, Secrets, mail",
    sessions: [{ role: "main", state: "waiting", place: "cloud-infra", branch: "master", what: "asks: open port 587 on the ingress for doma's relay?" }],
  },
  {
    name: "kalfa",
    meta: "store kalfa · kalfa, booster, symbiosis",
    sessions: [
      { role: "main", state: "idle", place: "kalfa", branch: "main", what: "idle since 11:14" },
      { role: "worker", state: "working", place: "booster", branch: "feat/agents-view", what: "Task feat-agents-view · runs make check" },
      { role: "", state: "working", place: "kalfa", branch: "main", what: "Task feat-agents-in-booster" },
    ],
  },
  {
    name: "work",
    meta: "no store, so no main session · alarmi.mk, doma, pult +3",
    sessions: [
      { role: "", state: "idle", place: "alarmi-mk", branch: "main", what: "a reply is its move: kalfa asked back" },
      { role: "", state: "idle", place: "doma", branch: "feat/mail-relay", what: "idle 25 min" },
    ],
  },
];

// status is kalfa's; move is whose turn it is; yours when it waits for the Operator.
const threads = [
  { id: "r-1211-k4", from: "work", to: "infra", summary: "DNS: a staging record for doma", status: "open", hops: 4, yours: true, last: "hop 4", when: "9 min" },
  { id: "r-1211-a1", from: "work", to: "infra", summary: "doma: an SMTP relay on port 587 for the password-reset mail", status: "taken", hops: 1, move: "infra", last: "infra took it", when: "6 min" },
  { id: "r-1211-c3", from: "work", to: "kalfa", summary: "booster: show the Work Agent's sessions in alarmi-mk", status: "question", hops: 1, move: "work", last: "kalfa asked back", when: "18 min" },
  { id: "r-1211-b2", from: "infra", to: "kalfa", summary: "kalfa: name the Secrets in a request's first message", status: "answered", hops: 1, move: "infra", last: "kalfa answered with 36c57a6", when: "52 min" },
];

const variants = [
  {
    key: "va",
    title: "A. A card per Agent",
    text: "Each Agent is a card, side by side: its sessions first (main at the top), then its live threads, in and out, two lines each. A card with something that waits for you has an amber edge, as a waiting tile of Now has. A thread shows on both of its Agents' cards, with the arrow from each one's side.",
    facts: [
      ["Height", "the tallest card; three Agents fit in one row at 1150 px"],
      ["A click", "a session goes to its tab; a thread goes to the session whose move it is"],
      ["Waits for you", "a session in the Waiting state, a thread at its fourth hop"],
      ["Cost", "a thread between two Agents shows twice"],
    ],
    draw: drawCards,
  },
  {
    key: "vb",
    title: "B. A block per Agent, as the Projects below",
    text: "Each Agent is a block like a Project's: its name and its sessions as chips on the header line, then one line per live thread in the Project lines' columns. It reads as one list with the Projects under it, and it is the shortest of the three.",
    facts: [
      ["Height", "one line per Agent and one per thread"],
      ["A click", "a chip goes to its session; a thread goes to the session whose move it is"],
      ["Waits for you", "an amber chip, an amber bar on the thread's line"],
      ["Cost", "a session's detail (what it does) only in the chip's tooltip; a thread shows twice"],
    ],
    draw: drawBlocks,
  },
  {
    key: "vc",
    title: "C. The Agents in a row, then every thread once (chosen, 2026-12-11)",
    text: "A head per Agent with its sessions as marks, then one list of the live threads, each once with its route (from → to). The threads are the subject: who asked whom, what is open and whose move it is. The second frame is the Board with the Notes pane open; under 640 px a thread's last move goes to a second line.",
    narrow: true,
    facts: [
      ["Height", "one row of heads, then one line per thread"],
      ["A click", "a mark goes to its session; a thread goes to the session whose move it is"],
      ["Waits for you", "an amber head, an amber bar on the thread's line"],
      ["Cost", "an Agent's threads are not under the Agent"],
    ],
    draw: drawRoutes,
  },
];

const el = (tag, cls, ...kids) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const k of kids) if (k != null) e.append(k);
  return e;
};
const mark = (state) => {
  const e = el("span", `state ${state}`);
  e.title = { waiting: "waits for you", working: "works", idle: "idle" }[state] ?? state;
  return e;
};
const strongest = (a) => (a.sessions.some((s) => s.state === "waiting") ? "waiting" : a.sessions.some((s) => s.state === "working") ? "working" : a.sessions.length ? "idle" : "none");
const yours = (a) => a.sessions.some((s) => s.state === "waiting") || threads.some((t) => t.yours && (t.from === a.name || t.to === a.name));
const threadsOf = (a) => threads.filter((t) => t.from === a.name || t.to === a.name);
const pill = (t) => (t.yours ? el("span", "ag-pill yours", "waits for you") : el("span", "ag-pill", t.status));
const lastOf = (t) => (t.yours ? `${t.last}: kalfa request release ${t.id}` : `${t.last} · ${t.move}'s move`);
const roleOf = (s) => el("span", s.role === "main" ? "ag-role main" : "ag-role", s.role);

function drawCards() {
  const wrap = el("div", "ag-cards");
  for (const a of agents) {
    const card = el("section", `ag-card${yours(a) ? " yours" : ""}`);
    card.append(el("header", "", mark(strongest(a)), el("span", "ag-name", a.name), el("span", "ag-meta", a.meta)));
    for (const s of a.sessions) {
      const row = el("button", `ag-row ses${s.state === "waiting" ? " yours" : ""}`, mark(s.state), el("span", "tt", `${s.place} · ${s.branch}`), roleOf(s), el("span", "last", s.what));
      row.title = "Go to the session";
      card.append(row);
    }
    if (!a.sessions.length) card.append(el("p", "ag-none", "no session"));
    const ts = threadsOf(a);
    card.append(el("p", "ag-sub", ts.length ? "Threads" : "No live thread"));
    for (const t of ts) {
      const out = t.from === a.name;
      card.append(el("button", `ag-row thr${t.yours ? " yours" : ""}`, el("span", `ag-dir ${out ? "out" : "in"}`, out ? t.to : t.from), el("span", "tt", t.summary), pill(t), el("span", "last", `${lastOf(t)} · ${t.when}`)));
    }
    wrap.append(card);
  }
  return wrap;
}

function drawBlocks() {
  const wrap = el("div", "ag-blocks");
  for (const a of agents) {
    const block = el("section", "ag-block");
    const chips = el("span", "chips");
    for (const s of a.sessions) {
      const c = el("button", `chip${s.state === "waiting" ? " waiting" : ""}`, mark(s.state), s.role ? el("b", "", s.role) : null, `${s.place} · ${s.branch}`);
      c.title = s.what;
      chips.append(c);
    }
    if (!a.sessions.length) chips.append(el("span", "ag-none", "no session"));
    block.append(el("header", "", el("span", "ag-name", a.name), chips, el("span", "ag-meta", a.meta)));
    for (const t of threadsOf(a)) {
      const out = t.from === a.name;
      block.append(el("button", `ag-row thr${t.yours ? " yours" : ""}`, el("span", `ag-dir ${out ? "out" : "in"}`, out ? t.to : t.from), el("span", "tt", t.summary), pill(t), el("span", "last", lastOf(t)), el("span", "when", t.when)));
    }
    wrap.append(block);
  }
  return wrap;
}

function drawRoutes() {
  const wrap = el("div", "");
  const strip = el("div", "ag-strip");
  for (const a of agents) {
    const marks = el("div", "marks");
    for (const s of a.sessions) {
      const m = el("button", "mk", mark(s.state), s.role ? el("b", "", s.role) : null, s.place);
      m.title = `${s.branch} — ${s.what}`;
      marks.append(m);
    }
    if (!a.sessions.length) marks.append(el("span", "ag-none", "no session"));
    const n = threadsOf(a).length;
    strip.append(el("section", `ag-head${yours(a) ? " yours" : ""}`, el("div", "top", el("span", "ag-name", a.name), el("span", "ag-meta", `${n} thread${n === 1 ? "" : "s"}`)), el("span", "ag-meta", a.meta), marks));
  }
  wrap.append(strip);
  const list = el("div", "threads");
  list.append(el("p", "ag-sub", "Threads"));
  for (const t of threads) {
    list.append(el("button", `ag-row thr${t.yours ? " yours" : ""}`, el("span", "route", t.from, el("i", "", "→"), t.to), el("span", "tt", t.summary), pill(t), el("span", "last", lastOf(t)), el("span", "when", t.when)));
  }
  wrap.append(list);
  return wrap;
}

// The Board around the band, as it is today.
const search = `<svg class="lucide" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>`;
const rotate = `<svg class="lucide" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>`;
const now = [
  ["cloud-infra · master", "waiting", "Open port 587 on the ingress for doma's relay?", ""],
  ["booster · feat/agents-view", "working", "Task feat-agents-view", "Last: The Agents band in the Board"],
  ["kalfa · main", "working", "Agents Plan part 4: Agents in booster", "Last: Daily core restart with the keeper live"],
];
const projects = [
  ["kalfa", [["Agents: a store, owned repositories and sessions", 72, "18 of 25", "working", "Agents Plan part 4: Agents in booster", "now"], ["Memory revision: Short-term and Long-term memory", 84, "26 of 31", "idle", "Part 5 step 4: the infrastructure layer", "18 d"]]],
  ["booster", [["booster: an IDE for the agentic workflow", 61, "40 of 66", "working", "feat-agents-view", "now"]]],
];

function board(band) {
  const b = el("section", "allboard");
  const bar = el("div", "bar-row");
  bar.innerHTML = `<label class="filter">${search}<input type="text" placeholder="Type to filter the Board"></label><span class="hint">Read from kalfa 12 s ago</span><button class="btn" type="button">${rotate}Read again</button>`;
  b.append(bar);
  const scroll = el("div", "bscroll");
  scroll.append(el("h3", "", "Agents"), band);
  scroll.append(el("h3", "", "Now"));
  const strip = el("div", "now-strip");
  for (const [place, state, title, last] of now) strip.append(el("button", `ntile ${state}`, el("span", "np", place), el("span", "nt", mark(state), el("span", "tt", title)), last ? el("span", "last", last) : null));
  scroll.append(strip);
  const lists = el("div", "plists");
  for (const [name, lines] of projects) {
    const sec = el("section", "plist", el("header", "", el("button", "proj", name)));
    const ul = el("ul");
    for (const [plan, p, num, state, task, when] of lines) {
      const mini = el("span", "mini", el("i"));
      mini.style.setProperty("--p", `${p}%`);
      ul.append(el("li", "", el("button", "prow", el("span", "pt", plan), mini, el("span", "num", num), el("span", "ptask", mark(state), el("span", "tt", task), el("span", "when", when)))));
    }
    sec.append(ul);
    lists.append(sec);
  }
  scroll.append(lists);
  b.append(el("div", "bsplit", scroll, el("div", "notes-fold", "Notes")));
  return b;
}

const only = new URLSearchParams(location.search).get("only");
if (only) document.body.dataset.only = only;
const root = document.getElementById("variants");
for (const v of variants) {
  if (only && only !== v.key) continue;
  const dl = el("dl");
  for (const [k, d] of v.facts) dl.append(el("dt", "", k), el("dd", "", d));
  const narrow = v.narrow ? el("div", "frame narrow", board(v.draw())) : null;
  if (narrow) narrow.style.marginTop = "var(--space-md)";
  root.append(el("section", `variant ${v.key}`, el("div", "about", el("h2", "", v.title), el("p", "", v.text), dl), el("div", "frame", board(v.draw())), narrow));
}
