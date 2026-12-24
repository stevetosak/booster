/** What the demonstration (demo.mjs) shows: invented Agents at invented work. Real names stay out, since the repository is public. */

const you = (text) => ({ kind: "you", text });
const say = (text) => ({ kind: "say", text });
const item = (text) => ({ kind: "item", text });
const tool = (name, input, output) => ({ kind: "tool", name, input, output });
const question = (text, ...options) => ({ kind: "question", text, options });

/** Some have no session, as in daily life. */
export const agents = ["harbor", "ledger", "tally", "lighthouse", "slipway", "fieldnotes", "atlas", "shop-net", "tide-table", "ropewalk"];
export const projects = [...agents, "orchard"];

/** The sessions in the order in which they start. `parent` is the session that started one, `minutes` its age, `sections` what it closed, `does` what it does
 * now, and `tools` with what, one after the other and around again; `later` is what happens so many seconds after the window opened: a question in its last text, a command that it wants a yes for,
 * a worker that it starts, or the end of its work. */
export const sessions = [
  { id: "harbor", agent: "harbor", role: "main", state: "working", title: "What the harbor needs this week", minutes: 176, does: "Writing the answer", tools: [["Read", "docs/plan.md"], ["Bash", "git log --oneline -8"], ["Read", "docs/hours.md"]], later: { after: 28, starts: true } },
  { id: "photos", agent: "harbor", role: "worker", state: "idle", title: "Photos of the berths", parent: "harbor", branch: "feat/berth-photos", minutes: 124, sections: ["Three sizes of each photo", "The slow photo of berth 12"], closed: true },
  { id: "night", agent: "harbor", role: "orchestrator", state: "working", title: "The booking page at night", parent: "harbor", minutes: 95, sections: ["The plan in five parts"], does: "Waiting for two workers", tools: [["Bash", "kalfa planner task show --handoff"], ["Read", "docs/night.md"], ["Bash", "booster overview"]] },
  { id: "colours", agent: "harbor", role: "worker", state: "working", title: "Colours for the dark", parent: "night", branch: "feat/night-colours", minutes: 54, sections: ["The ground and the ink"], does: "Checking the contrast", tools: [["Bash", "npm run contrast"], ["Read", "src/theme/night.css"], ["Edit", "src/theme/night.css"], ["Edit", "src/theme/ink.css"]], later: { after: 75, runs: "npx playwright install chromium", why: "The contrast is measured in a real browser, and none is installed here." } },
  { id: "print", agent: "harbor", role: "worker", state: "background", title: "A print view with no dark", parent: "night", branch: "feat/print-view", minutes: 36, sections: ["White paper, black ink"] },
  { id: "reminders", agent: "harbor", role: "worker", state: "waiting", title: "Reminders for guests", parent: "harbor", branch: "feat/reminders", minutes: 42, sections: ["The mail on the day before"] },
  { id: "calendar", agent: "harbor", role: "worker", state: "working", title: "The calendar on a phone", parent: "harbor", branch: "fix/phone-calendar", minutes: 31, sections: ["The 31st keeps its berth"], does: "Running the tests", tools: [["Bash", "npm test -- calendar"], ["Edit", "src/calendar/month.ts"], ["Read", "src/calendar/week.ts"]], later: { after: 45, done: "The calendar fits a phone, also at the end of a month. PR #41 is merged." } },
  { id: "sign-out", agent: "harbor", role: "worker", state: "working", title: "Sign out after an hour", parent: "harbor", branch: "feat/sign-out", minutes: 22, sections: ["When a guest did something last"], does: "Editing", tools: [["Edit", "src/session/idle.ts"], ["Bash", "npm test -- session"], ["Read", "src/session/clock.ts"]], later: { after: 15, asks: "A guest who types a long message is signed out too. Shall I count typing as doing something?" } },
  { id: "ledger", agent: "ledger", role: "main", state: "idle", title: "The books of this year", minutes: 151 },
  { id: "year", agent: "ledger", role: "worker", state: "working", title: "The year on two pages", branch: "feat/year-report", minutes: 44, sections: ["The months on one page"], does: "Reading the months", tools: [["Read", "src/report/months.ts"], ["Edit", "src/report/year.ts"], ["Bash", "npm test -- report"], ["Edit", "src/report/page.css"]], thread: "sums" },
  { id: "rounding", agent: "ledger", state: "idle", title: "Rounding of sums", minutes: 66 },
  { id: "tally", agent: "tally", role: "main", state: "idle", title: "Tally, its next week", minutes: 133 },
  { id: "faster", agent: "tally", role: "worker", state: "waiting", title: "A faster start", parent: "tally", branch: "perf/first-second", minutes: 39, sections: ["Where the first second goes"] },
  { id: "lighthouse", agent: "lighthouse", role: "main", state: "idle", title: "The lamp and its hours", minutes: 118 },
  { id: "dusk", agent: "lighthouse", role: "worker", state: "working", title: "A lamp that dims", parent: "lighthouse", branch: "feat/soft-dusk", minutes: 27, sections: ["The hour of the sunset"], does: "Editing", tools: [["Edit", "src/lamp/dusk.ts"], ["Bash", "npm test -- lamp"], ["Read", "src/lamp/hours.ts"], ["Edit", "src/lamp/dim.ts"]] },
  { id: "slipway", agent: "slipway", role: "main", state: "working", title: "Which boat goes out first", minutes: 64, does: "Reading the list of the boats", tools: [["Read", "docs/boats.md"], ["Bash", "npm run tides"], ["Edit", "docs/launch.md"]] },
  { id: "fieldnotes", agent: "fieldnotes", role: "main", state: "idle", title: "Notes from the walk", minutes: 90 },
  { id: "atlas", agent: "atlas", role: "main", state: "idle", title: "Tiles for the coast", minutes: 80 },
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
  "What the harbor needs this week": { task: "Take the calls about berths, gates and hours off the harbor's phone", status: "The workers build the parts of the plan; the questions wait in their sessions" },
  "Photos of the berths": { task: "Show guests a sharp photo of each berth before they book", status: "Finished: all photos are in, and the slow one of berth 12 is fast" },
  "Reminders for guests": { task: "Remind guests a day before they arrive, so that fewer of them forget", status: "Pick what a reminder says: only the day, or the berth too" },
  "The calendar on a phone": { task: "Let guests pick their days in the calendar on a phone", works: "The month fits a small screen; its tests on a phone run now", status: "Finished: the calendar fits a phone, also at the end of a month" },
  "Sign out after an hour": { task: "Sign guests out after an hour, so that nobody else sees their booking", waits: "Say if typing counts as doing something; all else is built", status: "The clock is built; it looks at what counts as doing something" },
  "A sign at the gate": { task: "Put the gate's code and its hours in the first mail to a guest", works: "The code is in the mail; the hours of the gate come next", status: "Finished: the first mail has the code and the hours of the gate" },
  "The berths of the winter": { task: "Let guests book a berth for the winter too", works: "The calendar goes past December; the winter berths come next", status: "Finished: the page shows the winter from October on" },
  "Prices with the tax": { task: "Show guests the price that they pay, with the tax in it", works: "The sum has the tax; the page and the mail come next", status: "Finished: the page and the mail say the whole price" },
  "Photos keep their place": { task: "Keep a photo from the phone at the place where it was taken", works: "The place is read from the photo; its test runs now", status: "Finished: a photo stays where it was taken" },
  "The booking page at night": { task: "Give the booking page dark colours for guests who book at night", status: "Two of five parts are done; the colours and the print view go on" },
  "Colours for the dark": { task: "Find dark colours that stay easy to read on the booking page", waits: "Allow a real browser for the test; the colours are ready", status: "The text is easy to read on all five grounds; the buttons come next" },
  "A print view with no dark": { task: "Print a booking on one page, also from the dark page", status: "The page fits; a server for its preview still runs" },
  "The books of this year": { task: "Close the books of this year with no gap in them", status: "One worker writes the year's report; nothing waits for you" },
  "The year on two pages": { task: "Show the sums of a whole year on one page", status: "The table is done; it sets the widths of the columns now" },
  "Rounding of sums": { task: "Find out why the sums of two months are one cent off", status: "Found: both months are rounded twice. Say if I repair it" },
  "Tally, its next week": { task: "Choose what Tally gets next week", status: "Two ideas are ready to compare; a worker measures the start first" },
  "A faster start": { task: "Show the first number of Tally within a second", status: "Allow npm install for the measuring tool; then it can begin" },
  "The lamp and its hours": { task: "Let the lamp follow the sun through the year", status: "One worker makes the dusk softer; nothing waits for you" },
  "A lamp that dims": { task: "Let the lamp get bright slowly at dusk, not at once", status: "The curve of the light is drawn; the winter hours come next" },
  "Which boat goes out first": { task: "Decide which boat goes out first when two are ready", status: "Three rules are written; it tries them on last week's boats" },
  "Notes from the walk": { task: "Turn the notes from a walk into a map with photos", status: "The notes are read; the map waits for tiles from atlas" },
  "Tiles for the coast": { task: "Draw the tiles of the coast for the other maps", status: "The south is done; fieldnotes asked for the north" },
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

/** The cards on the Board; `result` is how a closed one ended. */
export const notes = [
  { project: "harbor", title: "The calendar for the winter", text: "Guests ask in October when the winter berths open. The page shows the months of this year only." },
  { project: "harbor", title: "A sign at the gate", text: "The code of the gate changes on Mondays. Say it in the mail, or put it on the page?" },
  { project: "ledger", title: "The bank's new file", text: "The bank sends CSV with another order of columns from January on." },
  { project: "fieldnotes", title: "", text: "Photos lose their place when they come from the phone." },
  { project: "harbor", title: "Prices with the tax", text: "The price on the berth's page is without the tax.", result: "Guests see the price that they pay." },
  { project: "tally", title: "The week starts on Monday", text: "", result: "It does, in every view." },
];

/** The files of every Project's repository. */
export const filesOf = (project) => ({
  ".gitignore": "node_modules\n",
  "README.md": `# ${project}\n\nA small program of the marina.\n`,
  "docs/plan.md": "# The plan\n\n1. The calendar on a phone\n2. Reminders for guests\n",
  "package.json": `{\n  "name": "${project}",\n  "private": true,\n  "scripts": { "test": "vitest run" }\n}\n`,
  "src/mail/reminder.ts": "export const reminder = (guest: string) => `Dear ${guest}, tomorrow is your day.`;\n",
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
    { file: "src/types.ts", was: "  guest: string;\n", now: "  guest: string;\n  /** When the guest did something last. */\n  seen: number;\n" },
  ],
  "fix/phone-calendar": [
    { file: "src/calendar/Month.tsx", was: '<table className="month">', now: '<table className="month" data-narrow={berths.length > 6}>' },
    { file: "src/calendar/days.ts", was: "(b.getTime() - a.getTime()) / DAY", now: "(noon(b) - noon(a)) / DAY" },
  ],
};

const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const today = () => ago(0).slice(0, 10);

/** What kalfa says of a Task that was closed so many minutes ago. */
export const closedFor = (minutes) => ({ status: "closed", closed: today(), closedAt: ago(minutes) });

/** How many minutes ago a session closed each of its Sections. The last one is just closed: booster says who did it only of what came after the session's start, which is now too. */
const agesOf = ({ sections = [], minutes, closed }) => sections.map((_, i) => (i === sections.length - 1 && !closed ? 0 : (minutes * (sections.length - i)) / (sections.length + 1)));

/** The Task of a session as kalfa tells it; hostOf names a session as kalfa does. */
export function taskOf(session, hostOf) {
  const { id, title, branch, parent, minutes, thread, closed, sections = [] } = session;
  const name = (branch ?? title.toLowerCase()).replace(/[/ ]/g, "-");
  return {
    id: name, goal: title, doneWhen: "it works, and a test shows it", next: "The second part", record: `/none/${name}.md`,
    status: "open", started: today(), startedAt: ago(minutes), updated: ago(3), sectionTitles: sections, sectionTimes: agesOf(session).map(ago),
    ...(branch ? { branch } : { session: hostOf(id) }), ...(parent && { starter: hostOf(parent) }), ...(thread && { thread }),
    ...(closed && closedFor(24)),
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
  const tasksOf = (project) => sessions.filter((s) => s.agent === project && (s.role === "worker" || s.role === "orchestrator")).map((s) => taskOf(s, hostOf));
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
    "defer-list": { schema: 1, items: [], problems: [] },
    "planner-note-list": { schema: 1, machine: "desk", notes: [], topics: [] },
    "planner-plan-list": { schema: 1, plans: [], problems: [] },
    "harbor/planner-plan-list": {
      schema: 1,
      problems: [],
      plans: [{ path: "docs/plan.md", title: "The harbor, version 2", status: "active", progress: { done: 9, total: 14 }, next: { label: "Reminders for guests", line: 4 } }],
    },
    "planner-task-list": { schema: 1, tasks: [] },
    ...Object.fromEntries(projects.map((p) => [`${p}/planner-task-list`, { schema: 1, tasks: tasksOf(p) }])),
  };
}
