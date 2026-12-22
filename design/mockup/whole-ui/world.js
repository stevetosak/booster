(() => {
  "use strict";

  const B = window.B;
  const MORNING = 10 * 60 + 42;

  B.now = MORNING;
  B.clock = (at) => `${String(Math.floor(at / 60)).padStart(2, "0")}:${String(Math.floor(at % 60)).padStart(2, "0")}`;
  B.since = (at) => {
    const m = Math.max(0, Math.round(B.now - at));
    return m < 1 ? "now" : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h`;
  };

  const agents = [
    { id: "harbor", letters: "ha", colour: 0, main: "h-main", about: "Berths, bookings and guests of a small marina" },
    { id: "ledger", letters: "le", colour: 2, main: "l-main", about: "The books of the marina and of the shop" },
    { id: "tally", letters: "ta", colour: 3, main: "t-main", about: "Counts what the family spends" },
    { id: "fieldnotes", letters: "fi", colour: 1, main: "f-main", about: "Notes with a place and a photo", results: 1 },
    { id: "atlas", letters: "at", colour: 4, main: "a-main", about: "Maps that work with no signal" },
    { id: "shop-net", letters: "sn", colour: 5, about: "The server of the shop" },
    { id: "orchard", letters: "or", colour: 0, about: "Which tree needs water" },
    { id: "sketchbook", letters: "sk", colour: 3, about: "Drawings and their dates" },
  ];

  const at = (ago) => MORNING - ago;
  const mark = (ago, kind, text) => ({ at: at(ago), kind, text });
  const sessions = new Map();
  const add = (id, agent, role, state, title, more = {}) => {
    const s = { id, agent, role, state, title, branch: "main", marks: [], files: 0, added: 0, removed: 0, context: 30, does: [], lines: [], ...more };
    s.start = s.ago != null ? at(s.ago) : (s.start ?? B.now);
    s.now = 0;
    sessions.set(id, s);
    return s;
  };

  add("h-main", "harbor", "main", "working", "What the harbor needs this week", {
    ago: 176, context: 38,
    marks: [mark(148, "section", "What the guests call about"), mark(97, "section", "The week in four parts")],
    does: [["Reads", "docs/plan.md"], ["Runs", "git log --oneline -8"], ["Writes", "the answer"]],
    lines: [
      { k: "you", t: "Look at the calls that the office wrote down last week, and sort them." },
      { k: "tool", name: "Read", arg: "notes/calls.md", out: "61 lines" },
      { k: "say", t: "Of 43 calls, 19 ask when a guest can come in, 11 ask for the gate, 8 cannot pick a day on a phone, and 5 are about something else." },
      { k: "you", t: "Keep that as a Section, I read it tomorrow." },
      { k: "tool", name: "Bash", arg: 'kalfa planner section close "What the guests call about"', out: "Section recorded" },
      { k: "you", t: "Good morning. What is open from yesterday?" },
      { k: "tool", name: "Bash", arg: "git log --oneline -8 && kalfa planner task list", out: "8 commits, 2 open Tasks" },
      { k: "say", t: "Two things. The photos of the berths are nearly done, and the booking page at night has a plan in five parts. Nothing waits for you." },
      { k: "you", t: "Guests keep calling the office about the gate and the hours. What can we do about it this week?" },
      { k: "tool", name: "Read", arg: "docs/plan.md", out: "214 lines" },
      { k: "say", t: "Three small things would take most of those calls away:" },
      { k: "item", t: "1. The gate and the arrival hours stand in the first mail." },
      { k: "item", t: "2. A reminder goes out the day before." },
      { k: "item", t: "3. The calendar works on a phone, also at the end of a month." },
      { k: "you", t: "Good. Start with the phone and the reminder." },
      { k: "tool", name: "Bash", arg: 'kalfa worker --branch fix/phone-calendar "The calendar on a phone"', out: "worker started in harbor.worktrees/fix-phone-calendar" },
      { k: "tool", name: "Bash", arg: 'kalfa worker --branch feat/reminders "Reminders for guests"', out: "worker started in harbor.worktrees/feat-reminders" },
      { k: "say", t: "Both run now. The sign-out after an hour is with a third worker since 10:20. I tell you when one of them needs you." },
    ],
  });
  add("h-photos", "harbor", "worker", "finished", "Photos of the berths", {
    parent: "h-main", branch: "feat/berth-photos", ago: 124, end: at(24), came: "Three photos for each berth, 240 kB in all", pr: "PR #61", files: 9, added: 214, removed: 38, context: 61,
    marks: [mark(72, "section", "Three sizes of each photo"), mark(26, "pr", "PR #61 is merged")],
  });
  add("h-night", "harbor", "orchestrator", "working", "The booking page at night", {
    ago: 95, context: 52, marks: [mark(63, "section", "The plan in five parts")], does: [["Waits for", "two workers"], ["Reads", "the plan of the page"]],
    lines: [
      { k: "you", t: "Make every page of a booking readable in the dark. You lead it: split it as you like." },
      { k: "say", t: "Five parts. Two run now, one waits for the sums from ledger, and two come after the colours." },
      { k: "tool", name: "Bash", arg: 'kalfa request send ledger "the sums of a year as one file"', out: "ledger took the request" },
    ],
  });
  add("h-colours", "harbor", "worker", "working", "Colours for the dark", {
    parent: "h-night", branch: "feat/night-colours", ago: 54, files: 6, added: 88, removed: 41, context: 44, marks: [mark(21, "section", "The ground and the ink")],
    does: [["Edits", "src/theme/night.css"], ["Runs", "npm run contrast"], ["Reads", "src/pages/Booking.tsx"]],
    lines: [{ k: "say", t: "The ground, the ink and the lines are done. I check the contrast of each pair now." }, { k: "tool", name: "Bash", arg: "npm run contrast", out: "31 pairs, the least 5.1 to 1" }],
  });
  add("h-print", "harbor", "worker", "background", "A print view with no dark", {
    parent: "h-night", branch: "feat/print-view", ago: 36, files: 2, added: 40, removed: 3, context: 22, marks: [], tasks: 1,
    lines: [{ k: "say", t: "The page prints on white. The preview server runs on, so that you can look at it." }],
  });
  add("h-remind", "harbor", "worker", "waiting", "Reminders for guests", {
    parent: "h-main", branch: "feat/reminders", ago: 42, files: 5, added: 121, removed: 9, context: 57,
    marks: [mark(19, "section", "The mail on the day before"), mark(11, "ask", "Mail only, or mail and text?")],
    does: [["Edits", "src/mail/reminder.ts"], ["Runs", "npm test -- mail"]],
    asks: { text: "Which reminders do I build: mail only, or mail and text?", about: "A text message costs about 4 cents and needs an account at a provider. A mail is free, but a third of the guests read it too late." },
    lines: [
      { k: "say", t: "The mail on the day before works. It has the gate, the hours and the number of the office." },
      { k: "tool", name: "Bash", arg: "npm test -- mail", out: "18 passed" },
      { k: "say", t: "A text message costs about 4 cents and needs an account at a provider. A mail is free, but a third of the guests read it too late." },
      { k: "say", t: "Which reminders do I build: mail only, or mail and text?", strong: true },
    ],
  });
  add("h-calendar", "harbor", "worker", "working", "The calendar on a phone", {
    parent: "h-main", branch: "fix/phone-calendar", ago: 31, files: 4, added: 58, removed: 21, context: 46,
    marks: [mark(9, "section", "The 31st keeps its berth")],
    does: [["Runs", "npm test -- calendar"], ["Edits", "src/calendar/Month.tsx"], ["Reads", "src/calendar/days.ts"], ["Runs", "npx tsc --noEmit"]],
    lines: [
      { k: "say", t: "The second day of a stay jumped to the next month, because the page added one to the day and not to the date." },
      { k: "tool", name: "Edit", arg: "src/calendar/Month.tsx", out: "12 lines added, 7 removed" },
      { k: "tool", name: "Bash", arg: "npm test -- calendar", out: "34 passed" },
      { k: "say", t: "The 31st keeps its berth now. I look at the way back with the arrows next." },
    ],
  });
  add("h-signout", "harbor", "worker", "working", "Sign out after an hour", {
    parent: "h-main", branch: "feat/sign-out", ago: 22, files: 3, added: 47, removed: 6, context: 29,
    does: [["Edits", "src/session.ts"], ["Runs", "npm test -- session"], ["Reads", "src/pages/Office.tsx"]],
    lines: [
      { k: "say", t: "The office computer signs out after an hour with no touch. A line says so one minute before." },
      { k: "tool", name: "Edit", arg: "src/session.ts", out: "31 lines added, 4 removed" },
    ],
  });

  add("l-main", "ledger", "main", "idle", "The books of this year", {
    ago: 151, context: 33, marks: [mark(118, "section", "The sums of November")],
    lines: [
      { k: "you", t: "Do the sums of November agree with the bank?" },
      { k: "say", t: "Yes, to the cent. One booking was in the wrong month, and I moved it." },
    ],
  });
  add("l-year", "ledger", "worker", "working", "The year on two pages", {
    thread: "sums", branch: "feat/year-report", ago: 44, files: 7, added: 163, removed: 12, context: 40, marks: [mark(13, "section", "The first page")],
    does: [["Reads", "src/report/second.ts"], ["Edits", "src/report/year.ts"], ["Runs", "go test ./report"]],
    lines: [{ k: "say", t: "harbor needs the sums of a year as one file. The first page is done, and the second has the months." }, { k: "tool", name: "Bash", arg: "go test ./report", out: "ok, 0.41 s" }],
  });
  add("l-round", "ledger", "yours", "idle", "Rounding of sums", { ago: 66, context: 12, lines: [{ k: "you", t: "Where do we round?" }, { k: "say", t: "In four places. One is enough: at the end of a sum." }] });

  add("t-main", "tally", "main", "idle", "Tally, its next week", { ago: 133, context: 21, lines: [{ k: "say", t: "One worker looks at the slow start." }] });
  add("t-start", "tally", "worker", "waiting", "A faster start", {
    parent: "t-main", branch: "perf/first-second", ago: 39, files: 2, added: 19, removed: 4, context: 35,
    marks: [mark(16, "section", "Where the second goes"), mark(3, "ask", "May it run this command?")],
    does: [["Runs", "npm run build"]],
    asks: { text: "May it run this command?", command: "npm install --save-dev vitest" },
    lines: [
      { k: "say", t: "The start reads every month at once. I want a test for it before I change it." },
      { k: "tool", name: "Bash", arg: "npm install --save-dev vitest", out: "" },
      { k: "box", t: "Do you want to proceed?", options: ["Yes", "Yes, and do not ask again for npm install", "No, and tell Claude what to do instead"] },
    ],
  });

  add("f-main", "fieldnotes", "main", "idle", "Search in old notes", { ago: 101, context: 48, marks: [mark(58, "section", "The words with accents")], lines: [{ k: "say", t: "A search for the lake finds its old name too." }] });
  add("a-main", "atlas", "main", "idle", "Maps for the islands", { ago: 171, context: 27, lines: [{ k: "say", t: "The tiles of the islands are in work." }] });
  add("a-tiles", "atlas", "worker", "background", "Smaller tiles", { parent: "a-main", branch: "feat/small-tiles", ago: 67, files: 3, added: 72, removed: 30, context: 31, tasks: 1, marks: [mark(31, "section", "Half the size")], lines: [{ k: "say", t: "The tiles are half as large. The render of all islands runs in the background, 40 minutes more." }] });

  const shown = { Reads: "Read", Edits: "Edit", Runs: "Bash", Writes: "Write" };
  for (const s of sessions.values()) {
    if (s.role === "main" || s.lines.length > 6) continue;
    const works = s.does.filter(([verb]) => shown[verb]).slice(0, 3);
    s.lines.unshift(
      { k: "you", t: s.role === "yours" ? "Look at one thing for me." : `Your Task is “${s.title}”. Read it first, work in your own checkout, and close it when its Done when holds.` },
      { k: "tool", name: "Read", arg: "CLAUDE.md, docs/plan.md", out: "2 files" },
      { k: "say", t: "I read the Task and the code that it names. I begin with the smallest part that can be seen." },
      ...works.map(([verb, what], i) => ({ k: "tool", name: shown[verb], arg: what, out: ["96 lines", "done", "all passed"][i] })),
    );
  }

  const threads = [{ id: "sums", from: "harbor", by: "h-night", to: "ledger", what: "the sums of a year as one file", at: at(46) }];

  B.world = {
    agents, sessions, threads,
    apart: [{ id: "shop-docs", letters: "sd", colour: 2 }],
    folders: 1,
    limits: { hours: 31, days: 58 },
    fresh: new Set(),
  };
  B.agent = (id) => agents.find((a) => a.id === id);
  B.session = (id) => sessions.get(id);
  B.of = (agent) => [...sessions.values()].filter((s) => s.agent === agent);
  B.live = (s) => s.state !== "finished";
  B.waiting = () => [...sessions.values()].filter((s) => s.state === "waiting");
  B.working = () => [...sessions.values()].filter((s) => s.state === "working" || s.state === "background");
  B.doing = (s) => {
    if (s.state === "waiting") return s.asks?.command ? "Asks to run a command" : "Asks you a question";
    if (s.state === "background") return s.tasks === 1 ? "One task in the background" : `${s.tasks} tasks in the background`;
    if (s.state === "finished") return s.came;
    if (s.state === "idle") return "Its turn is over";
    const d = s.does[s.now % (s.does.length || 1)];
    return d ? `${d[0]} ${d[1]}` : "Starts";
  };
  B.doingParts = (s) => (s.state === "working" && s.does.length ? s.does[s.now % s.does.length] : [B.doing(s), ""]);

  B.rows = (agent) => {
    const own = B.of(agent.id);
    const rows = [];
    const put = (s, depth) => rows.push({ id: s.id, type: "session", s, depth });
    for (const s of own) if (s.role === "worker" && s.parent === agent.main) put(s, 0);
    for (const lead of own.filter((s) => s.role === "orchestrator")) {
      put(lead, 0);
      for (const s of own) if (s.parent === lead.id) put(s, 1);
      for (const t of threads) if (t.by === lead.id) rows.push({ id: `sent-${t.id}`, type: "sent", t, depth: 1 });
    }
    for (const t of threads) {
      if (t.to !== agent.id) continue;
      rows.push({ id: `got-${t.id}`, type: "got", t, depth: 0 });
      for (const s of own) if (s.thread === t.id) put(s, 1);
    }
    const yours = own.filter((s) => s.role === "yours");
    if (yours.length) rows.push({ id: `yours-${agent.id}`, type: "yours", depth: 0 });
    for (const s of yours) put(s, 1);
    return rows;
  };

  B.events = (agentId) => {
    const out = [];
    for (const s of B.of(agentId)) {
      if (s.role !== "main") out.push({ id: `${s.id}-start`, at: s.start, kind: "start", s, order: 0 });
      s.marks.forEach((m, i) => out.push({ id: `${s.id}-${i}`, at: m.at, kind: m.kind, text: m.text, s, order: 1 }));
      if (s.end != null) out.push({ id: `${s.id}-end`, at: s.end, kind: "end", text: s.came, s, order: 2 });
    }
    for (const t of threads) if (t.from === agentId || t.to === agentId) out.push({ id: `thread-${t.id}`, at: t.at, kind: "thread", t, s: B.session(t.by), order: 0 });
    return out.sort((a, b) => b.at - a.at || b.order - a.order);
  };

  B.board = {
    inbox: [
      { id: "g1", title: "Booking on a phone", n: 5, about: "the 31st, a deposit, two at once", of: ["harbor"], age: "21 min" },
      { id: "g2", title: "The confirmation mail", n: 4, about: "the gate, the phone, spam", of: ["harbor"], age: "37 min" },
      { id: "g3", title: "The year's books", n: 3, about: "last year beside it, a PDF", of: ["ledger", "tally"], age: "54 min" },
      { id: "g4", title: "Finding the right berth", n: 7, about: "photos, the map, length, colours", of: ["harbor"], age: "1 h" },
      { id: "g5", raw: "from the trip today, write it down before i forget: the place name is wrong when i start a note in the car", of: ["fieldnotes"], age: "yesterday" },
      { id: "g6", title: "To close", n: 5, about: "2 duplicates, 3 already built", of: [], age: "" },
      { id: "g7", title: "Deferred", n: 5, about: "ideas, not for now", of: [], age: "" },
    ],
    ready: [
      { id: "arrival", title: "The arrival hours in the first mail", about: "Guests call to ask when they can come in. Say the hours in the mail and on the page.", agent: "harbor" },
      { id: "cancel", title: "A guest cancels without a call", about: "A link in the mail cancels the stay, up to two days before.", agent: "harbor" },
      { id: "round", title: "Round a sum only at its end", about: "The 14 months that were a cent off agree with the bank.", agent: "ledger" },
      { id: "trees", title: "The young trees first", about: "A tree under three years stands on top of the watering list.", agent: "orchard" },
    ],
    done: [
      { id: "d1", title: "A stay over the end of a month", agent: "harbor", pr: "PR #60", age: "1 h" },
      { id: "d2", title: "The phone number on every page", agent: "harbor", pr: "PR #59", age: "yesterday" },
      { id: "d3", title: "The sums of a month", agent: "ledger", pr: "PR #22", age: "yesterday" },
      { id: "d4", title: "Bookings in the office's own calendar", agent: "harbor", pr: "PR #57", age: "11 Dec" },
      { id: "d5", title: "One entry in two taps", agent: "tally", pr: "PR #31", age: "10 Dec" },
      { id: "d6", title: "The islands with no signal", agent: "atlas", pr: "PR #18", age: "10 Dec" },
    ],
  };
  B.cards = () => {
    const tasks = [...sessions.values()].filter((s) => s.branch !== "main");
    return {
      ready: B.board.ready,
      work: tasks.filter((s) => s.state === "working" || s.state === "background"),
      you: [...tasks.filter((s) => s.state === "waiting"), ...tasks.filter((s) => s.state === "finished")],
      done: B.board.done,
    };
  };

  B.projects = [
    { agent: "harbor", days: [2, 0, 3, 1, 4, 2, 0, 0, 5, 3, 2, 6, 4, 3], ended: "The berth map", closed: ["A stay over the end of a month", "The phone number on every page"], plans: [{ title: "Every page at night", done: 2, of: 5, moved: true, next: "The sums on one page, once ledger sends them" }, { title: "Fewer calls to the office", done: 1, of: 4, moved: true, next: "A reminder on the day before" }], tasks: ["Reminders for guests", "The calendar on a phone", "Sign out after an hour"], waits: "Reminders for guests", later: "A guest cancels without a call" },
    { agent: "ledger", days: [0, 1, 1, 0, 2, 0, 0, 0, 1, 2, 0, 1, 3, 1], closed: ["The sums of a month"], plans: [{ title: "The year on paper", done: 3, of: 6, moved: true, next: "The months on the second page" }], tasks: ["The year on two pages"], later: "Round a sum only at its end" },
    { agent: "tally", days: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 2, 0, 0, 1], closed: ["One entry in two taps"], plans: [{ title: "A start under one second", done: 1, of: 3, moved: true, next: "Read one month at the start, and not all" }], tasks: ["A faster start"], waits: "A faster start" },
    { agent: "fieldnotes", days: [0, 0, 1, 2, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0], closed: ["The words with accents"], plans: [{ title: "Search that forgives", done: 4, of: 5, next: "The old names of places" }], tasks: [] },
    { agent: "atlas", days: [1, 1, 0, 0, 3, 0, 0, 0, 2, 1, 0, 0, 1, 0], ended: "The islands with no signal", closed: [], plans: [{ title: "Tiles half the size", done: 5, of: 7, moved: true, next: "The ferry lines over the tiles" }], tasks: ["Smaller tiles"] },
  ];

  B.changes = [
    { path: "src/calendar/Month.tsx", added: 32, removed: 12, last: true },
    { path: "src/calendar/days.ts", added: 14, removed: 6 },
    { path: "src/calendar/days.test.ts", added: 11, removed: 0, fresh: true },
    { path: "src/calendar/month.css", added: 1, removed: 3 },
  ];
  B.diff = [
    ["", 38, "export function Month({ stay, onPick }: Props) {"],
    ["", 39, "  const [shown, setShown] = useState(startOfMonth(stay.from));"],
    ["-", 40, "  const next = new Date(stay.from);"],
    ["-", 41, "  next.setDate(stay.from.getDate() + 1);"],
    ["-", 42, "  const days = monthDays(next);"],
    ["+", 40, "  const nights = nightsOf(stay.from, stay.to);"],
    ["+", 41, "  const days = monthDays(shown);"],
    ["", 42, ""],
    ["", 43, "  return ("],
    ["", 44, "    <div className=\"month\" role=\"grid\" aria-label={monthName(shown)}>"],
    ["", 45, "      {days.map((day) => ("],
    ["", 46, "        <Day"],
    ["", 47, "          key={day.id}"],
    ["-", 48, "          picked={day.date === next.getDate()}"],
    ["+", 48, "          picked={nights.has(day.id)}"],
    ["+", 49, "          first={day.id === dayId(stay.from)}"],
    ["", 50, "          free={day.free}"],
    ["", 51, "          onPick={() => onPick(day)}"],
    ["", 52, "        />"],
    ["", 53, "      ))}"],
    ["", 54, "    </div>"],
    ["", 55, "  );"],
    ["", 56, "}"],
  ];

  B.found = () => [
    ...[...sessions.values()].filter(B.live).map((s) => ({ id: s.id, group: "Sessions", title: s.title, sub: s.agent, s })),
    { id: "c-cancel", group: "Cards", title: "A guest cancels without a call", sub: "Ready", icon: "square-kanban" },
    { id: "c-deposit", group: "Cards", title: "Guests pay a deposit when they book", sub: "Inbox", icon: "square-kanban" },
    { id: "f-month", group: "Files", title: "Month.tsx", sub: "src/calendar", icon: "file-code" },
    { id: "f-rem", group: "Files", title: "reminder.ts", sub: "src/mail", icon: "file-code" },
    { id: "f-ses", group: "Files", title: "session.ts", sub: "src", icon: "file-code" },
    { id: "a-board", group: "Actions", title: "Go to the Board", sub: "Cmd Shift B", icon: "square-kanban", go: () => B.place("board") },
    { id: "a-overview", group: "Actions", title: "Go to the Overview of every Project", sub: "Cmd Shift O", icon: "layout-list", go: () => B.place("overview") },
    { id: "a-flow", group: "Actions", title: "Show the flow of every Agent", sub: "Cmd Shift M", icon: "waypoints", go: () => B.place("flow") },
    { id: "a-new", group: "Actions", title: "New session in this checkout", sub: "Cmd Shift T", icon: "plus" },
    { id: "a-note", group: "Actions", title: "Write a note", sub: "Cmd Shift N", icon: "notebook-pen", go: () => B.tell("note") },
  ];

  B.at = { place: "room", face: "agents", session: "h-main" };
  B.here = () => B.session(B.at.session);
  const change = (more) => {
    const was = { ...B.at };
    Object.assign(B.at, more);
    if (was.place === B.at.place && was.face === B.at.face && was.session === B.at.session) return;
    B.tell("move", was);
    B.tell("change");
  };
  B.go = (id) => {
    const s = B.session(id);
    if (!s) return;
    if (s.state === "finished") return B.go(s.parent ?? B.agent(s.agent).main);
    B.see(id);
    change({ place: "room", session: id, face: "agents" });
  };
  B.place = (place) => change({ place });
  B.face = (face) => change({ place: "room", face });
  B.next = () => {
    const waits = B.waiting();
    if (!waits.length) return;
    const i = waits.findIndex((s) => s.id === B.at.session);
    B.go(waits[(i + 1) % waits.length].id);
  };
  B.see = (id) => {
    const s = B.session(id);
    if (!s?.brings) return;
    s.brings = 0;
    B.tell("change");
  };

  const pool = [
    { id: "w-arrival", card: "arrival", title: "The arrival hours in the first mail", branch: "feat/arrival-hours", came: "The hours stand in the mail and on the page", pr: "PR #62", does: [["Reads", "src/mail/confirm.ts"], ["Edits", "src/mail/confirm.ts"], ["Runs", "npm test -- mail"]] },
    { id: "w-cancel", card: "cancel", title: "A guest cancels without a call", branch: "feat/cancel-link", came: "A link in the mail cancels the stay", pr: "PR #63", does: [["Reads", "src/booking/cancel.ts"], ["Edits", "src/mail/confirm.ts"], ["Runs", "npm test -- booking"]] },
  ];
  let turn = 0;

  const main = () => B.session("h-main");
  const speak = (s, line) => {
    s.lines.push(line);
    if (s.lines.length > 26) s.lines.splice(0, s.lines.length - 26);
    B.tell("line", { s, line });
  };

  B.story = {
    start() {
      const w = pool.find((p) => !sessions.has(p.id));
      if (!w) return false;
      const m = main();
      m.state = "working";
      const card = B.board.ready.findIndex((c) => c.id === w.card);
      if (card >= 0) B.board.ready.splice(card, 1);
      const s = add(w.id, "harbor", "worker", "working", w.title, { ...w, id: w.id, parent: "h-main", start: B.now, files: 1, added: 4, context: 8, lines: [{ k: "say", t: "I read the mail as it is now, and who sends it." }] });
      const later = [...sessions.entries()].filter(([, x]) => x.agent !== "harbor");
      for (const [k] of later) sessions.delete(k);
      for (const [k, x] of later) sessions.set(k, x);
      speak(m, { k: "tool", name: "Bash", arg: `kalfa worker --branch ${w.branch} "${w.title}"`, out: `worker started in harbor.worktrees/${w.branch.replace("/", "-")}`, fresh: true });
      B.tell("start", { s, from: "h-main" });
      B.tell("change");
      return s;
    },
    ask(id = "h-calendar") {
      const s = B.session(id);
      if (!s || s.state !== "working") return false;
      s.state = "waiting";
      s.asks = { text: "The way back with the arrows also skips the 1st. Do I mend it here, or as its own card?", about: "It is the same mistake in another file. It adds about ten lines to this change." };
      s.marks.push({ at: B.now, kind: "ask", text: "Mend it here, or as its own card?" });
      speak(s, { k: "say", t: s.asks.text, strong: true, fresh: true });
      B.tell("ask", { s });
      B.tell("change");
      return s;
    },
    answer(id) {
      const s = id ? B.session(id) : B.waiting().find((x) => x.id === "h-calendar") ?? B.waiting()[0];
      if (!s || s.state !== "waiting") return false;
      s.state = "working";
      const command = s.asks?.command;
      s.asks = null;
      s.lines = s.lines.filter((l) => l.k !== "box");
      speak(s, { k: "you", t: command ? "Yes" : s.id === "h-remind" ? "Mail only. We look at the text messages in the spring." : "Mend it here.", fresh: true });
      B.tell("answer", { s });
      B.tell("change");
      return s;
    },
    finish(id) {
      const s = id ? B.session(id) : (["w-arrival", "w-cancel", "h-signout"].map(B.session).find((x) => x && x.state === "working") ?? null);
      if (!s) return false;
      s.state = "finished";
      s.end = B.now;
      s.came ??= "The office signs out after an hour with no touch";
      s.pr ??= "PR #62";
      s.marks.push({ at: B.now, kind: "pr", text: `${s.pr} is merged` });
      const to = B.session(s.parent);
      if (B.at.session !== to.id || B.at.place !== "room") to.brings = (to.brings ?? 0) + 1;
      speak(to, { k: "result", t: s.title, sub: `${s.came}. ${s.pr} is merged.`, fresh: true });
      B.tell("finish", { s, to: to.id });
      B.tell("change");
      return s;
    },
    tidy() {
      let any = false;
      for (const s of [...sessions.values()]) {
        if (s.state !== "finished" || s.id === "h-photos") continue;
        const p = pool.find((x) => x.id === s.id);
        if (p) {
          sessions.delete(s.id);
          const titles = { arrival: "Guests call to ask when they can come in. Say the hours in the mail and on the page.", cancel: "A link in the mail cancels the stay, up to two days before." };
          if (!B.board.ready.some((c) => c.id === p.card)) B.board.ready.unshift({ id: p.card, title: p.title, about: titles[p.card], agent: "harbor" });
        } else {
          s.state = "working";
          s.end = null;
          s.came = s.pr = undefined;
          s.start = B.now;
          s.marks = [];
        }
        any = true;
      }
      if (any) B.tell("change");
      return any;
    },
    prompt(text = "How far is the calendar?") {
      const s = main();
      speak(s, { k: "you", t: text, fresh: true });
      s.state = "working";
      B.tell("prompt", { s });
      B.tell("change");
      setTimeout(() => {
        speak(s, { k: "say", t: "The 31st keeps its berth since 10:33. The way back with the arrows is next, and then its tests. I expect it before noon.", fresh: true, typed: true });
      }, 900);
      return s;
    },
  };

  B.run = { on: true };
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const whenRunning = async (ms) => {
    let left = ms;
    while (left > 0) {
      await wait(200);
      if (B.run.on && !document.hidden) left -= 200;
    }
  };

  B.live_on = () => {
    setInterval(() => {
      if (document.hidden) return;
      const busy = [...sessions.values()].filter((s) => s.state === "working" && s.does.length > 1);
      const s = busy[turn++ % (busy.length || 1)];
      if (!s) return;
      s.now++;
      if (s.branch !== "main" && Math.random() < 0.5) s.added += 1 + Math.floor(Math.random() * 6);
      B.tell("doing", { s });
    }, 1900);
    setInterval(() => {
      if (document.hidden || !B.run.on) return;
      B.now += 1;
      B.tell("minute");
    }, 9000);
    (async () => {
      await whenRunning(6500);
      for (;;) {
        B.story.start();
        await whenRunning(9000);
        B.story.ask();
        await whenRunning(15000);
        B.story.answer("h-calendar");
        await whenRunning(7000);
        B.story.finish();
        await whenRunning(12000);
        B.story.prompt();
        await whenRunning(14000);
        B.story.tidy();
        await whenRunning(8000);
      }
    })();
  };
})();
