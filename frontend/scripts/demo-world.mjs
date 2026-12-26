/** What the demonstration (demo.mjs) shows: invented Agents at invented work. Real names stay out, since the repository is public. The cards and the Plans are in demo-board.mjs. */
import { closedTasksOf, closes, deferredOf, planOfTask, plansOf } from "./demo-board.mjs";

const you = (text) => ({ kind: "you", text });
const say = (text) => ({ kind: "say", text });
const item = (text) => ({ kind: "item", text });
const tool = (name, input, output) => ({ kind: "tool", name, input, output });
const question = (text, ...options) => ({ kind: "question", text, options });

/** Some have no session, as in daily life. */
export const agents = ["harbor", "ledger", "tally", "lighthouse", "slipway", "fieldnotes", "atlas", "shop-net", "tide-table", "ropewalk"];
export const projects = [...agents, "orchard"];
/** Repositories beside them that are no Project yet, for Import Projects and what else brings one in. */
export const notYetProjects = ["berth-map", "crew-list", "gate-camera", "mail-bridge", "tide-log", "wind-sensor"];

/** The files that the Operator looked at before the window opened, for Recent: the Project, the path and how many minutes ago. */
export const filesSeen = [["harbor", "src/session/guests.ts", 6], ["harbor", "src/types.ts", 26], ["ledger", "src/calendar/Month.tsx", 74], ["harbor", "docs/plan.md", 190], ["lighthouse", "README.md", 1510], ["harbor", "src/mail/reminder.ts", 1720]];

/** The sessions in the order in which they start. `parent` is the session that started one, `minutes` its age, `sections` what it closed, `next` what its Task does after them, `does` what it does
 * now, and `tools` with what, one after the other and around again; `moved` says how many minutes ago its work went on on the other machine, and `later` is what happens so many seconds after the window opened: a question in its last text, a command that it wants a yes for,
 * a worker that it starts, or the end of its work. */
export const sessions = [
  { id: "harbor", agent: "harbor", role: "main", state: "working", title: "What the harbor needs this week", minutes: 176, does: "Writing the answer", tools: [["Read", "docs/plan.md"], ["Bash", "git log --oneline -8"], ["Read", "docs/hours.md"]], later: { after: 28, starts: true } },
  { id: "photos", agent: "harbor", role: "worker", state: "idle", title: "Photos of the berths", parent: "harbor", branch: "feat/berth-photos", minutes: 124, sections: ["Three sizes of each photo", "The slow photo of berth 12"], closed: true },
  { id: "night", agent: "harbor", role: "orchestrator", state: "working", title: "The booking page at night", parent: "harbor", minutes: 95, next: "The colours first, then the photos of a berth", sections: ["The plan in five parts"], does: "Waiting for two workers", tools: [["Bash", "kalfa planner task show --handoff"], ["Read", "docs/night.md"], ["Bash", "booster overview"]] },
  { id: "colours", agent: "harbor", role: "worker", state: "working", title: "Colours for the dark", parent: "night", branch: "feat/night-colours", minutes: 54, next: "The calendar in the dark", sections: ["The ground and the ink"], does: "Checking the contrast", tools: [["Bash", "npm run contrast"], ["Read", "src/theme/night.css"], ["Edit", "src/theme/night.css"], ["Edit", "src/theme/ink.css"]], later: { after: 75, runs: "npx playwright install chromium", why: "The contrast is measured in a real browser, and none is installed here." } },
  { id: "print", agent: "harbor", role: "worker", state: "background", title: "A print view with no dark", parent: "night", branch: "feat/print-view", minutes: 36, next: "A page for the pocket", sections: ["White paper, black ink"] },
  { id: "reminders", agent: "harbor", role: "worker", state: "waiting", title: "Reminders for guests", parent: "harbor", branch: "feat/reminders", minutes: 42, next: "The mail on the day itself", sections: ["The mail on the day before"] },
  { id: "calendar", agent: "harbor", role: "worker", state: "working", title: "The calendar on a phone", parent: "harbor", branch: "fix/phone-calendar", minutes: 31, next: "The last week of a month", sections: ["The 31st keeps its berth"], does: "Running the tests", tools: [["Bash", "npm test -- calendar"], ["Edit", "src/calendar/month.ts"], ["Read", "src/calendar/week.ts"]], later: { after: 45, done: "The calendar fits a phone, also at the end of a month. PR #41 is merged." } },
  { id: "sign-out", agent: "harbor", role: "worker", state: "working", title: "Sign out after an hour", parent: "harbor", branch: "feat/sign-out", minutes: 22, next: "A word before the page signs out", sections: ["When a guest did something last"], does: "Editing", tools: [["Edit", "src/session/idle.ts"], ["Bash", "npm test -- session"], ["Read", "src/session/clock.ts"]], later: { after: 15, asks: "A guest who types a long message is signed out too. Shall I count typing as doing something?" } },
  { id: "ledger", agent: "ledger", role: "main", state: "idle", title: "The books of this year", minutes: 151 },
  { id: "year", agent: "ledger", role: "worker", state: "working", title: "The year on two pages", branch: "feat/year-report", minutes: 44, next: "Last year beside this one", sections: ["The months on one page"], does: "Reading the months", tools: [["Read", "src/report/months.ts"], ["Edit", "src/report/year.ts"], ["Bash", "npm test -- report"], ["Edit", "src/report/page.css"]], thread: "sums" },
  { id: "rounding", agent: "ledger", state: "idle", title: "Rounding of sums", minutes: 66 },
  { id: "tally", agent: "tally", role: "main", state: "idle", title: "Tally, its next week", minutes: 133 },
  { id: "faster", agent: "tally", role: "worker", state: "waiting", title: "A faster start", parent: "tally", branch: "perf/first-second", minutes: 39, next: "Load this month first, the rest later", sections: ["Where the first second goes"] },
  { id: "lighthouse", agent: "lighthouse", role: "main", state: "idle", title: "The lamp and its hours", minutes: 118 },
  { id: "dusk", agent: "lighthouse", role: "worker", state: "working", title: "A lamp that dims", parent: "lighthouse", branch: "feat/soft-dusk", minutes: 27, next: "Dim in ten steps", sections: ["The hour of the sunset"], does: "Editing", tools: [["Edit", "src/lamp/dusk.ts"], ["Bash", "npm test -- lamp"], ["Read", "src/lamp/hours.ts"], ["Edit", "src/lamp/dim.ts"]] },
  { id: "slipway", agent: "slipway", role: "main", state: "working", title: "Which boat goes out first", minutes: 64, does: "Reading the list of the boats", tools: [["Read", "docs/boats.md"], ["Bash", "npm run tides"], ["Edit", "docs/launch.md"]] },
  { id: "fieldnotes", agent: "fieldnotes", role: "main", state: "idle", title: "Notes from the walk", minutes: 90 },
  { id: "atlas", agent: "atlas", role: "main", state: "idle", title: "Tiles for the coast", minutes: 80 },
  { id: "rope", agent: "ropewalk", role: "worker", state: "idle", title: "Lengths of rope by the metre", branch: "feat/rope-by-metre", minutes: 210, next: "The price of a cut", sections: ["A field for the length"], moved: 64 },
];

/** The workers that an agent starts while the window is open, each of them once. A worker ends of itself, so many seconds after it began. */
const workersToCome = [
  { title: "A sign at the gate", branch: "feat/gate-sign", does: "Writing the mail", tools: [["Read", "src/mail/first.html"], ["Edit", "src/mail/first.html"], ["Bash", "npm test -- mail"]], done: "The first mail has the code of the gate. PR #45 is merged." },
  { title: "The berths of the winter", branch: "feat/winter-berths", does: "Reading the calendar", tools: [["Read", "src/calendar/year.ts"], ["Edit", "src/berths/winter.ts"], ["Bash", "npm test -- berths"]], done: "The page shows the winter from October on. PR #46 is merged." },
  { title: "Prices with the tax", branch: "fix/price-tax", does: "Editing", tools: [["Edit", "src/price/total.ts"], ["Bash", "npm test -- price"], ["Read", "docs/prices.md"]], done: "Guests see the price that they pay. PR #47 is merged." },
  { title: "Photos keep their place", branch: "fix/photo-place", does: "Running the tests", tools: [["Bash", "npm test -- photos"], ["Read", "src/photos/place.ts"], ["Edit", "src/photos/place.ts"]], done: "A photo from the phone stays where it was taken. PR #48 is merged." },
];
/** The next worker of an Agent; isThere says of a branch that one has it already. */
export function workerToCome(agent, isThere) {
  const next = workersToCome.find((w) => !isThere(w.branch));
  if (!next) return undefined;
  const { done, ...worker } = next;
  return { agent, role: "worker", state: "working", minutes: 0, ...worker, later: { after: 30, done } };
}

const talks = {
  harbor: [
    you("Good morning. What is open from yesterday?"),
    tool("Bash", "git log --oneline -8 && kalfa planner task list", "8 commits, 2 open Tasks"),
    say("Two things. The photos of the berths are nearly done, and the booking page at night has a plan in five parts. Nothing waits for you."),
    you("Guests keep calling the office about the gate and the hours. What can we do about it this week?"),
    tool("Read", "docs/plan.md", "214 lines"),
    say("Three small things would take most of those calls away:"),
    item("1. The gate and the arrival hours stand in the first mail."),
    item("2. A reminder goes out the day before."),
    item("3. The calendar works on a phone, also at the end of a month."),
    you("Good. Start with the phone and the reminder."),
    tool("Bash", 'kalfa agents worker --branch fix/phone-calendar "The calendar on a phone"', "worker started in harbor.worktrees/fix-phone-calendar"),
    tool("Bash", 'kalfa agents worker --branch feat/reminders "Reminders for guests"', "worker started in harbor.worktrees/feat-reminders"),
    say("Both run now. The sign-out after an hour is with a third worker since 10:20. I tell you when one of them needs you."),
  ],
  reminders: [
    say("The mail on the day before works. It has the gate, the hours and the number of the office."),
    tool("Bash", "npm test -- mail", "18 passed"),
    say("A text message costs about 4 cents and needs an account at a provider. A mail is free, but a third of the guests read it too late."),
    question("Which reminders do I build?", "Mail only", "Mail and text"),
  ],
  faster: [
    say("The start reads every month at once. I want a test for it before I change it."),
    tool("Bash", "npm install --save-dev vitest", "waits for you"),
    question("Do you want to proceed?", "Yes", "Yes, and do not ask again for npm install", "No, and tell Claude what to do instead"),
  ],
};

/** What stands in a session's terminal. */
export const talkOf = ({ id, title }) => talks[id] ?? [say(`${title}: the first part is done. I look at the second one now.`), tool("Bash", "npm test", "34 passed")];

/** What the small model says of a session by its title: what the work is for, then where it stands; the state in which that is another sentence has its own. */
const words = {
  "What the harbor needs this week": { task: "Take the calls about berths off the phone", status: "The workers build the plan; their questions wait for you" },
  "Photos of the berths": { task: "Show guests a sharp photo of each berth", status: "Finished: all photos are in" },
  "Reminders for guests": { task: "Remind guests a day before they arrive", status: "Pick what a reminder says: the day, or the berth too" },
  "The calendar on a phone": { task: "Let guests pick their days on a phone", works: "The month fits a phone; its tests run now", status: "Finished: the calendar fits a phone, also a long month" },
  "Sign out after an hour": { task: "Sign guests out after an hour", waits: "Say if typing counts as doing something", status: "The clock is built; what it counts comes next" },
  "A sign at the gate": { task: "Put the gate's code in the first mail", works: "The code is in; the hours come next", status: "Finished: the mail has the code and the hours" },
  "The berths of the winter": { task: "Let guests book a berth in winter", works: "The calendar goes past December; the berths come next", status: "Finished: the page shows the winter from October on" },
  "Prices with the tax": { task: "Show guests the whole price that they pay", works: "The sum has the tax; the mail comes next", status: "Finished: the page and the mail say the whole price" },
  "Photos keep their place": { task: "Keep a photo where it was taken", works: "The place is read from the photo; its test runs", status: "Finished: a photo stays where it was taken" },
  "The booking page at night": { task: "Give the booking page dark colours at night", status: "Two of five parts are done" },
  "Colours for the dark": { task: "Find dark colours that are easy to read", waits: "Allow a real browser for the test", status: "The text is done; the buttons come next" },
  "A print view with no dark": { task: "Print a booking on one page", status: "The page fits; a server for its preview still runs" },
  "The books of this year": { task: "Close the books of this year", status: "One worker writes the report; nothing waits for you" },
  "The year on two pages": { task: "Show the sums of a year on one page", status: "The table is done; its columns come next" },
  "Rounding of sums": { task: "Find out why two months are one cent off", status: "Found: both are rounded twice. Say if I repair it" },
  "Tally, its next week": { task: "Choose what Tally gets next week", status: "Two ideas are ready; a worker measures the start first" },
  "A faster start": { task: "Show Tally's first number within a second", status: "Allow npm install for the measuring tool" },
  "The lamp and its hours": { task: "Let the lamp follow the sun all year", status: "One worker makes the dusk softer" },
  "A lamp that dims": { task: "Let the lamp get bright slowly at dusk", status: "The curve is drawn; the winter hours come next" },
  "Which boat goes out first": { task: "Decide which boat goes out first", status: "Three rules are written; it tries them on last week" },
  "Notes from the walk": { task: "Turn the notes of a walk into a map", status: "The notes are read; the map waits for tiles" },
  "Tiles for the coast": { task: "Draw the tiles of the coast", status: "The south is done; fieldnotes asked for the north" },
};

/** Answers what the core asks about a session (internal/brief), as the small model would: with the words above, and once the Operator typed something, with what was said since. */
export function aboutOf({ name, state, asks, goal, prompts, said }) {
  const last = prompts.at(-1);
  const typed = last && !Object.values(talks).flat().some((line) => line.text === last) ? last : "";
  const known = words[goal || name]; // the goal of a Task is the title here
  if (known && !typed) return { task: known.task, status: known[state] ?? known.status };
  const first = (text = "") => text.split(/(?<=[.!?])\s/)[0].replace(/\.$/, "");
  return { task: first(typed || goal || name), status: asks || (state === "works" ? "It works on that now" : first(said.at(-1))) };
}

/** The files of every Project's repository. */
export const filesOf = (project) => ({
  ".gitignore": "node_modules\n",
  "README.md": `# ${project}\n\nA small program of the marina.\n`,
  "docs/plan.md": "# The plan\n\n1. The calendar on a phone\n2. Reminders for guests\n",
  "package.json": `{\n  "name": "${project}",\n  "private": true,\n  "scripts": { "test": "vitest run" }\n}\n`,
  "tsconfig.json": `{\n  "compilerOptions": { "target": "es2022", "module": "esnext", "moduleResolution": "bundler", "jsx": "preserve" }\n}\n`,
  "src/mail/reminder.ts": "export const reminder = (guest: string) => `Dear ${guest}, tomorrow is your day.`;\n",
  "src/session/guests.ts": `import type { Stay } from "../types";

/** What the harbor knows of a guest who is signed in. */
export interface Session {
  guest: string;
  /** The stay that the guest looked at last. */
  stay: Stay | null;
  language: string;
  started: number;
}

const sessions = new Map<string, Session>();

/** Signs a guest in. A second device gets a session of its own. */
export function signIn(id: string, guest: string, language = "en"): Session {
  const session: Session = { guest, stay: null, language, started: Date.now() };
  sessions.set(id, session);
  return session;
}

export function signOut(id: string): void {
  sessions.delete(id);
}

/** The session of a request; null for a stranger. */
export function sessionOf(id: string): Session | null {
  return sessions.get(id) ?? null;
}

/** Keeps the stay that a guest looks at, so the next page opens with it. */
export function lookAt(id: string, stay: Stay): void {
  const session = sessions.get(id);
  if (session) session.stay = stay;
}

/** The pages of a session change to another language at once. */
export function speak(id: string, language: string): void {
  const session = sessions.get(id);
  if (session) session.language = language;
}

/** The guests by name, for the office. */
export function guestList(): string[] {
  const names = [...sessions.values()].map((s) => s.guest);
  return [...new Set(names)].sort((a, b) => a.localeCompare(b));
}

/** How many devices a guest is signed in on. */
export function devicesOf(guest: string): number {
  return [...sessions.values()].filter((s) => s.guest === guest).length;
}

/** What a restart of the server brings back. */
export const toSave = () => [...sessions.entries()];

export function restore(saved: Iterable<[string, Session]>): void {
  for (const [id, session] of saved) {
    sessions.set(id, session);
  }
}
`,
  "src/types.ts": `export interface Berth {
  id: string;
  /** Length in metres. */
  length: number;
}

export interface Stay {
  berth: string;
  guest: string;
  from: Date;
  to: Date;
}
`,
  "src/calendar/days.ts": `const DAY = 86_400_000;

/** The same hour on another day; it steps over the change of the clock. */
export function addDays(day: Date, n: number): Date {
  const next = new Date(day);
  next.setDate(next.getDate() + n);
  return next;
}

export const isSameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
export const daysBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / DAY);
`,
  "src/calendar/Month.tsx": `import { addDays, isSameDay } from "./days";
import type { Berth, Stay } from "../types";

interface Props {
  first: Date;
  berths: Berth[];
  stays: Stay[];
  onPick(berth: Berth, day: Date): void;
}

/** One month of the harbor: a row for each berth, a cell for each day. */
export function Month({ first, berths, stays, onPick }: Props) {
  const days = Array.from({ length: 31 }, (_, i) => addDays(first, i));
  return (
    <table className="month">
      {berths.map((berth) => (
        <tr key={berth.id}>
          {days.map((day) => {
            const stay = stays.find((s) => s.berth === berth.id && isSameDay(s.from, day));
            return <td key={day.getTime()} onClick={() => onPick(berth, day)}>{stay?.guest ?? ""}</td>;
          })}
        </tr>
      ))}
    </table>
  );
}
`,
});

/** What a worktree holds that is not committed: a new file, or a text in one that is another now. */
export const unsaved = {
  "feat/sign-out": [
    { file: "src/session/idle.ts", now: "/** A guest who does nothing for an hour is signed out. */\nexport const LIMIT = 60 * 60 * 1000;\n\nexport const isOver = (last: number, now: number) => now - last > LIMIT;\n" },
    { file: "src/session/guests.ts", was: 'import type { Stay } from "../types";\n', now: 'import type { Stay } from "../types";\nimport { isOver } from "./idle";\n' },
    { file: "src/session/guests.ts", was: "  started: number;\n", now: "  started: number;\n  /** When the guest did something last. */\n  seen: number;\n" },
    { file: "src/session/guests.ts", was: "language, started: Date.now() };", now: "language, started: Date.now(), seen: Date.now() };" },
    {
      file: "src/session/guests.ts",
      was: "/** The session of a request; null for a stranger. */\nexport function sessionOf(id: string): Session | null {\n  return sessions.get(id) ?? null;\n}\n",
      now: "/** The session of a request; null for a stranger, and for a guest who did nothing for too long. */\nexport function sessionOf(id: string): Session | null {\n  const session = sessions.get(id);\n  if (!session) return null;\n  if (isOver(session.seen, Date.now())) {\n    signOut(id);\n    return null;\n  }\n  session.seen = Date.now();\n  return session;\n}\n",
    },
    { file: "src/session/guests.ts", was: "    sessions.set(id, session);\n  }\n}", now: "    if (!isOver(session.seen, Date.now())) sessions.set(id, session);\n  }\n}" },
    { file: "src/types.ts", was: "  guest: string;\n", now: "  guest: string;\n  /** When the guest did something last. */\n  seen: number;\n" },
  ],
  "fix/phone-calendar": [
    { file: "src/calendar/Month.tsx", was: '<table className="month">', now: '<table className="month" data-narrow={berths.length > 6}>' },
    { file: "src/calendar/days.ts", was: "(b.getTime() - a.getTime()) / DAY", now: "(noon(b) - noon(a)) / DAY" },
  ],
};

export const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const today = () => ago(0).slice(0, 10);

/** What kalfa says of a Task that was closed so many minutes ago. */
export const closedFor = (minutes) => ({ status: "closed", closed: today(), closedAt: ago(minutes) });

/** How many minutes ago a session closed each of its Sections. The last one is just closed: booster says who did it only of what came after the session's start, which is now too. */
const agesOf = ({ sections = [], minutes, closed }) => sections.map((_, i) => (i === sections.length - 1 && !closed ? 0 : (minutes * (sections.length - i)) / (sections.length + 1)));

/** The name of a Task: its branch's, or its title's. */
export const nameOf = ({ branch, title }) => (branch ?? title.toLowerCase()).replace(/[/ ]/g, "-");

/** The Task of a session as kalfa tells it; hostOf names a session as kalfa does. */
export function taskOf(session, hostOf) {
  const { id, title, branch, parent, minutes, thread, closed, moved, sections = [], next = "A test, then the pull request" } = session;
  const name = nameOf(session);
  return {
    id: name, goal: title, doneWhen: "it works, and a test shows it", next, record: `/none/${name}.md`,
    status: "open", started: today(), startedAt: ago(minutes), updated: ago(3), sectionTitles: sections, sectionTimes: agesOf(session).map(ago), ...(planOfTask[name] && { plan: planOfTask[name] }),
    ...(branch ? { branch } : { session: hostOf(id) }), ...(parent && { starter: hostOf(parent) }), ...(thread && { thread }),
    ...(closed && closedFor(24)), ...(moved && { moved: { to: "macbook", since: ago(moved), session: hostOf(id) } }),
  };
}

const requestOf = ({ minutes, by, taker, ...request }, hostOf) => ({
  hops: 1, created: ago(minutes), ...request, from: { agent: request.from, session: hostOf(by) }, ...(taker && { taker: hostOf(taker) }),
  last: { verb: taker ? "take" : "request", by: taker ? request.to : request.from, at: ago(minutes / 2) },
});

/** What kalfa answers, by command, and by folder where it depends on that. `idOf` gives the id that booster gave to a session. */
export function kalfaAnswers(idOf) {
  const hostOf = (session) => ({ host: "booster", id: idOf(session) });
  const key = (name) => `github.com/acme/${name}`;
  const tasksOf = (project) => sessions.filter((s) => s.agent === project && (s.role === "worker" || s.role === "orchestrator")).map((s) => taskOf(s, hostOf)).concat(closedTasksOf(project));
  return {
    "agents-list": { schema: 1, problems: [], agents: agents.map((name) => ({ name, store: key(name), repositories: [key(name)], systems: [] })) },
    "agents-request-list": {
      schema: 1,
      problems: [],
      requests: [
        { id: "sums", summary: "The sums of a year as one file", from: "harbor", to: "ledger", status: "taken", minutes: 46, by: "night", taker: "year" },
        { id: "tiles", summary: "Tiles of the north coast", from: "fieldnotes", to: "atlas", status: "open", minutes: 12, by: "fieldnotes" },
        { id: "backup", summary: "A backup every night", from: "tally", to: "shop-net", status: "open", minutes: 7, by: "tally" },
      ].map((r) => requestOf(r, hostOf)),
    },
    ...Object.fromEntries(["sync-run", "sync-state"].map((command) => [command, { schema: 2, syncs: true, state: "in-step", busy: false, synced: ago(1), tried: ago(1), waiting: 0, "code-held": [], "old-kalfa-on": [] }])),
    "sync-machines": { schema: 1, syncs: true, machines: [{ name: "desk", here: true }, { name: "macbook", here: false }] },
    "defer-list": { schema: 1, items: [], problems: [] },
    "planner-note-list": { schema: 1, machine: "desk", notes: [], topics: [] },
    "planner-plan-list": { schema: 1, plans: [], problems: [] },
    ...Object.fromEntries(Object.entries(plansOf).map(([p, plans]) => [`${p}/planner-plan-list`, { schema: 1, plans, problems: [] }])),
    ...Object.fromEntries(Object.entries(deferredOf).map(([p, items]) => [`${p}/defer-list---layer`, { schema: 1, items, problems: [] }])),
    ...Object.fromEntries(Object.entries(closes).map(([task, close]) => [`planner-task-show-${task}`, { schema: 1, task: { close } }])),
    "planner-task-list": { schema: 1, tasks: [] },
    ...Object.fromEntries(projects.map((p) => [`${p}/planner-task-list`, { schema: 1, tasks: tasksOf(p) }])),
    "setup-modules": { schema: 1, modules: ["planner", "agents", "notes"].map((name) => ({ name, on: ["personal"], default: true })), unknown: [] },
    "setup-doctor": { schema: 1, harnesses: [{ name: "claude-code", settings: "~/.claude/settings.json", installed: true, changes: [] }] },
  };
}
