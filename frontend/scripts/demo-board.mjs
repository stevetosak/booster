/** What the Board and the Overview of the demonstration show: invented cards, Plans and Tasks of the Agents in demo-world.mjs, as they are after some weeks of work. */

const DAY = 24 * 60;
/** So many minutes ago, as the files of the cards and kalfa say a time. */
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const dayOf = (minutes) => ago(minutes).slice(0, 10);

/* The cards -------------------------------------------------------------------------------------------------------- */

const topics = [
  { id: "topicbooking", project: "harbor", name: "Booking on a phone", about: "the 31st, a deposit, two at once" },
  { id: "topicmail", project: "harbor", name: "The confirmation mail", about: "the gate, the phone, spam" },
  { id: "topicberth", project: "harbor", name: "Finding the right berth", about: "photos, the map, length, colours", yours: ["name"] },
  { id: "topicbooks", project: "ledger", name: "The year's books", about: "last year beside it, a PDF" },
];

/** A note as it was written: only the Operator's words. */
const raw = (id, project, minutes, text, more = {}) => ({ id, project, column: "inbox", notes: [{ text, written: ago(minutes) }], ...more });
/** A card that an agent gave a title and a goal. */
const shaped = (id, project, minutes, text, title, goal, doneWhen, more = {}) => ({ ...raw(id, project, minutes, text), title, ...(goal && { goal, doneWhen }), ...more });
const done = (id, project, minutes, title, result, how = "accepted") => ({ ...raw(id, project, minutes + 3 * DAY, title.toLowerCase()), column: "done", title, closed: { how, at: ago(minutes), result } });

const inbox = [
  raw("gatemail", "harbor", 12, "the confirmation mail should say which gate to use"),
  raw("weathermail", "harbor", 7, "the mail should say the weather of the day they arrive, they ask for it every time"),
  raw("walkorder", "orchard", 4, "the list of the trees should print in the order in which i walk, not by name"),
  raw("thirtyfirst", "harbor", 70, "when i book two nights on the phone and the first is the 31st, the second day jumps to the next month and the page loses the berth i picked", { topic: "topicbooking" }),
  shaped("deposit", "harbor", 13 * 60, "can they pay when they book? half of them never come and i lose the night", "Guests pay a deposit when they book", "A guest pays 20 euro with the booking and gets it back when they cancel two days before.", "A test payment goes through on the live page, and a cancelled one comes back.", { topic: "topicbooking" }),
  shaped("emptymonth", "harbor", 17 * 60, "january looks broken when there are no bookings, its just white", "A month with no bookings says so", "The calendar shows a white page when a month has no booking.", "January shows the line and the link, on a phone and on a desk.", { topic: "topicbooking" }),
  raw("sameminute", "harbor", 18 * 60, "what happens if two people book the same berth in the same minute???", { topic: "topicbooking" }),
  raw("lengthfirst", "harbor", 9 * DAY, "ask for the boat's length before the dates, then show only what fits", { topic: "topicbooking" }),
  raw("mailphone", "harbor", 85, "put the office phone in that mail too, they answer the mail and nobody reads it", { topic: "topicmail" }),
  raw("mailspam", "harbor", 14 * 60, "for two guests the confirmation went to spam, they thought the booking failed and booked again", { topic: "topicmail" }),
  shaped("arrivalmail", "harbor", 5 * DAY, "guests call me the day before to ask when they can come in", "The arrival hours stand in the first mail", "Guests call to ask when they can come in.", "A test booking's mail and page both say the hours of its day.", { topic: "topicmail" }),
  shaped("photosize", "harbor", 75, "the photos of the berths load so slow on my phone in the harbor itself, there is almost no signal there", "Smaller photos where the signal is weak", "Keep three sizes of every photo and let the browser take the one that fits.", "A berth's page loads less than 300 kB of photos at 390 px.", { topic: "topicberth" }),
  raw("sortlength", "harbor", 20 * 60, "the berth list is sorted by number but i think by length would be better for owners, or let them choose", { topic: "topicberth" }),
  shaped("mapstart", "harbor", 2 * DAY, "the map starts with the whole country, i have to zoom every single time", "The map opens at the harbor", "Open the map at the zoom that shows every pier.", "The map shows the piers on the first paint.", { topic: "topicberth" }),
  raw("boatname", "harbor", 2 * DAY + 90, "search box: a boat name finds nothing", { topic: "topicberth" }),
  raw("priceunit", "harbor", 3 * DAY, "price per metre or per berth? the table mixes both", { topic: "topicberth" }),
  raw("redorange", "harbor", 8 * DAY, "the red for a taken berth is too close to the orange for a reserved one, my father can not tell them apart", { topic: "topicberth" }),
  raw("lastyear", "ledger", 55, "a way to see last year beside this year without opening two windows, maybe just a thin grey line behind the bars", { topic: "topicbooks" }),
  shaped("yearpdf", "ledger", 19 * 60, "the accountant wants the year as a file, she does not want to log in anywhere", "The year as one PDF for the accountant", "One button on the year's page makes a PDF of both pages.", "The PDF of last year opens and has the same sums as the screen.", { topic: "topicbooks" }),
  raw("lastcategory", "tally", 92, "tally should remember the last category i picked"),
  raw("fieldtrip", "fieldnotes", 15 * 60, "from the trip today: the place name is wrong when i start a note in the car and end it on the hill, and the battery went from 80 to 35 in three hours"),
  shaped("darkagain", "harbor", 110, "make the page dark at night, it blinds me in the cabin", "A dark page at night", "", "", { mark: { kind: "duplicate", of: "cancelcard", reason: "A worker builds this now: “The booking page at night”." } }),
  shaped("tide", "harbor", 16 * 60, "show the tide next to the berth, people ask for it on the phone every day", "The tide beside each berth", "", "", { mark: { kind: "built", reason: "The tide table stands beside each berth since last week.", proof: "PR #48" } }),
  raw("offlinemaps", "atlas", 2 * DAY + 400, "offline maps!! the whole island is one dead zone. not now, after the summer", { later: true }),
  raw("shopdown", "shop-net", 17 * 60 + 20, "some day: the shop was gone for a few minutes last night and a customer told me", { later: true }),
  shaped("shiftnote", "harbor", 3 * DAY + 100, "when my shift ends i tell the next one what is open, on paper. there must be a better way", "A note for the next shift", "One text field on the day list that the next shift sees first.", "A note written at 14:00 stands on top of the day list for the next sign-in.", { later: true, yours: ["place"] }),
];

/** What the Operator said yes to. The Agents of these are at work, so the cards stand in their line. */
const ready = [
  shaped("lateboat", "slipway", 2 * DAY, "the tide on the list is ten minutes late sometimes, i think it is the summer hour", "The list follows the summer hour", "Read each tide in the harbor's own hour.", "Every tide of last June agrees with the table on the wall, in a test."),
  shaped("cancelcard", "harbor", 4 * DAY, "people want to cancel without calling me", "A guest cancels without a call", "A link in the confirmation cancels the booking, until the evening before it starts.", "A test booking is cancelled from its mail."),
  raw("slipwaylist", "slipway", DAY, "the list of the boats for a high tide, on one page that i can print"),
];

/** What agents have in work: a card has the Task of its session, and what the session does says the column. */
const atWork = [
  shaped("nightcard", "harbor", 6 * DAY, "night mode for the booking page, a white screen at 3 in the morning is terrible", "The booking page at night", "Follow the device's dark setting.", "Every page of a booking is readable in the dark setting.", {
    column: "ready",
    task: { id: "the-booking-page-at-night" },
    joined: { how: "merge", plan: true, at: ago(5 * DAY), cards: [raw("nightwhite", "harbor", 6 * DAY, "night mode for the booking page, a white screen at 3 in the morning is terrible"), raw("nightprint", "harbor", 6 * DAY + 50, "and when i print a booking at night it must stay white")] },
  }),
  shaped("calendarcard", "harbor", 5 * DAY, "the calendar does not fit on a phone, i see four days and then nothing", "The calendar fits a phone held upright", "Show the month as a list of weeks under 480 px.", "A whole month is readable at 360 px with no sideways scroll.", { column: "ready", task: { id: "fix-phone-calendar" } }),
  shaped("photoscard", "harbor", 7 * DAY, "one photo of a berth is not enough, they always ask if there is power", "Three photos for each berth", "Take up to three photos, one of them of the power post.", "Each berth's page shows its photos, and the office can add one.", { column: "ready", task: { id: "feat-berth-photos" } }),
];

const ended = [
  done("weekmonday", "tally", 40, "The week starts on Monday", "It does, in every view.", "hand"),
  done("pricetax", "harbor", 95, "Prices with the tax", "Guests see the price that they pay."),
  done("endofmonth", "harbor", 1 * DAY + 60, "A stay over the end of a month", "PR #60"),
  done("phonenumber", "harbor", 1 * DAY + 400, "The phone number on every page", "PR #59"),
  done("monthsums", "ledger", 2 * DAY, "The sums per month", "PR #22"),
  done("ownpage", "harbor", 4 * DAY, "One page for each berth", "PR #54"),
  done("askguests", "harbor", 5 * DAY, "Ask two guests to book on their phone", "Two of three found the button.", "hand"),
  done("smallislands", "atlas", 8 * DAY, "Names of the small islands", "PR #8"),
  done("onetap", "fieldnotes", 10 * DAY, "A note starts with one tap", "PR #15"),
];

/** What the core keeps beside the files of the cards: when an agent sorted Inbox last, before the three newest notes, and that a card of Ready waits for another. */
export const besideCards = (machine) => ({
  "cards-here.json": { machine, sorted: ago(20) },
  "cards-starts.json": { given: {}, waits: { cancelcard: { for: "nightcard", reason: "both change the page of a booking", since: ago(50) } } },
});

/** Each card and topic as the file that the core reads at its start, by its name; `machine` is the one that the Operator said yes on. */
export function cardFiles(machine) {
  const rank = (cards) => cards.map((c, i) => ({ ...c, column: "ready", rank: i + 1, approved: ago(60 - i), readyOn: machine }));
  return Object.fromEntries([
    ...topics.map((t) => [`topic-${t.id}.json`, { schema: 1, made: ago(6 * DAY), ...t }]),
    ...[...inbox, ...rank(ready), ...atWork, ...ended].map((c) => [`${c.id}.json`, { schema: 1, machine, ...c }]),
  ]);
}
/* What the Overview reads ------------------------------------------------------------------------------------------ */

const plan = (path, title, doneSteps, total, next, status = "active") => ({ path: `docs/${path}.md`, title, status, progress: { done: doneSteps, total }, ...(next && { next: { label: next, line: 4 } }) });

export const plansOf = {
  harbor: [
    plan("plan", "The harbor, version 2", 9, 14, "Reminders for guests"),
    plan("plan-night", "The booking page at night", 2, 5, "The buttons in the dark"),
    plan("plan-deposit", "Guests pay a deposit", 0, 5, "The deposit in the booking's data", "proposed"),
    plan("plan-berths", "One page for each berth", 7, 7, "", "done"),
  ],
  ledger: [plan("plan-year", "The year on two pages", 3, 5, "The second page: what changed since last year"), plan("plan-bank", "The bank's new file", 0, 4, "The order of its columns", "proposed")],
  tally: [plan("plan-start", "A first number in one second", 1, 3, "Load this month only"), plan("plan-first", "The first tally", 6, 6, "", "done")],
  lighthouse: [plan("plan-lamp", "The lamp follows the sun", 4, 6, "The winter hours")],
  slipway: [plan("plan-tides", "Which boat goes out first", 1, 4, "Try the rules on last week")],
  fieldnotes: [plan("plan-map", "A walk becomes a map", 2, 7, "The tiles of the north coast")],
  atlas: [plan("plan-coast", "Tiles for the coast", 5, 8, "The north coast"), plan("plan-offline", "Maps with no network", 0, 6, "", "proposed")],
};

const item = (id, days, summary, condition) => ({ id, summary, created: dayOf(days * DAY), ...(condition && { condition }) });
/** What stands for later in each Project. */
export const deferredOf = {
  harbor: [item("weather", 29, "A message to the guest when the weather turns"), item("two-languages", 12, "The page in two languages", "the first guest from abroad asks")],
  ledger: [item("two-years", 20, "Two years beside each other on paper")],
  atlas: [item("old-phones", 40, "Smaller tiles for old phones")],
};

/** The Tasks that were closed in the last two weeks, by Project: how many days ago, the id, its Plan, and what its Sections did. */
const closed = {
  harbor: [
    [1, "feat-stay-over-month", "plan", "A stay over the end of a month"], [1, "feat-phone-number", "plan", "The number on every page"], [2, "feat-booking-confirm", "plan", "The page after a booking", "The mail to the guest"],
    [2, "fix-double-click", "", "One booking for two clicks"], [4, "feat-berth-page", "plan-berths", "One page for each berth"], [5, "feat-berth-list", "plan-berths", "The list", "The map above it"], [5, "feat-tide-table", "plan-berths", "The tide beside a berth"],
    [8, "feat-booking-schema", "plan-berths", "Berths, guests and stays"], [9, "feat-first-berth", "plan-berths", "A berth with its photo"], [12, "docs-the-words", "", "What a stay is"],
  ],
  ledger: [[2, "feat-month-sums", "plan-year", "The sums per month"], [3, "feat-year-frame", "plan-year", "Two pages with a frame"], [7, "fix-old-bank-file", "", "The bank's file of last year"]],
  tally: [[3, "feat-week-monday", "plan-first", "The week starts on Monday"], [6, "feat-totals", "plan-first", "A total for each month"], [6, "feat-categories", "plan-first", "Six kinds"], [11, "feat-entry", "plan-first", "One entry in three seconds"]],
  lighthouse: [[1, "feat-sunset-hour", "plan-lamp", "The hour of the sunset"], [4, "feat-lamp-clock", "plan-lamp", "A clock for the lamp"]],
  atlas: [[2, "feat-south-coast", "plan-coast", "The south coast"], [8, "feat-small-islands", "plan-coast", "Names of the small islands"]],
};

/** Those Tasks as kalfa tells them. */
export const closedTasksOf = (project) =>
  (closed[project] ?? []).map(([days, id, planOf, ...sectionTitles]) => {
    const minutes = days * DAY + (id.length % 7) * 40;
    return {
      id, goal: `${id.replace(/^[a-z]+-/, "").replace(/-/g, " ")}, whole and with its tests`, doneWhen: "it works, and a test shows it", record: `/none/${project}-${id}.md`, status: "closed",
      started: dayOf(minutes + 300), startedAt: ago(minutes + 300), closed: dayOf(minutes), closedAt: ago(minutes), updated: ago(minutes), sectionTitles, sectionTimes: sectionTitles.map(() => ago(minutes)), ...(planOf && { plan: `docs/${planOf}.md` }),
    };
  });

const close = (done, pullRequest) => [
  { name: "Done", text: done },
  { name: "Done when", text: `holds — PR #${pullRequest} is merged, its checks passed` },
];

/** How each Task was closed whose result waits for the Operator, by its id. */
export const closes = {
  "feat-berth-photos": close("Each berth shows up to three photos, and the office adds one from a phone. Eleven berths have no photo of their power post yet.", 61),
  "fix-phone-calendar": close("Under 480 px a month is a list of weeks, and a tap opens the day. A week with no guest folds to one line.", 58),
};

/** The Plan that an open Task works on, by the Task's name. */
export const planOfTask = {
  "the-booking-page-at-night": "docs/plan-night.md", "feat-night-colours": "docs/plan-night.md", "feat-print-view": "docs/plan-night.md", "feat-reminders": "docs/plan.md", "fix-phone-calendar": "docs/plan.md",
  "feat-year-report": "docs/plan-year.md", "perf-first-second": "docs/plan-start.md", "feat-soft-dusk": "docs/plan-lamp.md",
};
