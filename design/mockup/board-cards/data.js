/* booster, the Board of cards: the material of the mockup. Every Project, Agent, note and Task is invented.
   One moment: Sunday 13 December 2026, 10:42.

   A card is a note that can grow: `notes` holds the Operator's own words and never changes; an agent adds
   `title`, `goal` and `done` (its Done when); `task` is the kalfa Task that the card became. `at` is its column, and
   in Inbox `topic`, `later` or a `mark` says its group. `placed` is a place that the Operator gave. */
(() => {
  "use strict";

  const now = "2026-12-13T10:42:00";
  const dec = (day, time) => `2026-${day > 0 ? "12" : "11"}-${String(day > 0 ? day : 30 + day).padStart(2, "0")}T${time}:00`;

  const projects = ["harbor", "ledger", "tally", "fieldnotes", "atlas", "shop-docs", "shop-net", "orchard", "sketchbook"];
  /** Each Project's mark, as the core keeps it: given by marks.js when the Project was added, the colour by its number there. */
  const marks = {
    harbor: { letters: "ha", colour: 0 }, ledger: { letters: "le", colour: 2 }, tally: { letters: "ta", colour: 3 }, fieldnotes: { letters: "fi", colour: 1 }, atlas: { letters: "at", colour: 4 },
    orchard: { letters: "or", colour: 5 }, sketchbook: { letters: "sk", colour: 6 }, "shop-docs": { letters: "sd", colour: 8 }, "shop-net": { letters: "sn", colour: 9 },
  };

  // ---------------------------------------------------------------- The Agents and their sessions

  const session = (id, agent, role, state, title, branch = "main", since = 10) => ({ id, agent, role, state, title, project: agent, branch, since });
  const sessions = [
    session("h-main", "harbor", "main", "idle", "What the harbor needs this week", "main", 22),
    session("h-calendar", "harbor", "worker", "working", "The calendar on a phone", "fix/phone-calendar", 4),
    session("h-signout", "harbor", "worker", "working", "Sign out after an hour", "feat/sign-out", 1),
    session("h-remind", "harbor", "worker", "waiting", "Reminders for guests", "feat/reminders", 11),
    { ...session("h-photos", "harbor", "worker", "idle", "Photos of the berths", "feat/berth-photos", 30), closed: true }, // its Task
    session("l-main", "ledger", "main", "idle", "The books of this year", "main", 48),
    session("l-year", "ledger", "worker", "working", "The year on two pages", "feat/year-report", 2),
    session("t-main", "tally", "main", "idle", "Tally, its next week", "main", 65),
    session("t-start", "tally", "worker", "waiting", "A faster start", "perf/first-second", 3),
    session("f-main", "fieldnotes", "main", "idle", "Search in old notes", "main", 41),
    session("a-main", "atlas", "main", "idle", "Maps for the islands", "main", 90),
    session("a-tiles", "atlas", "worker", "idle", "Smaller tiles", "feat/small-tiles", 26),
    session("s-net", "shop-net", "main", "idle", "The shop's server this month", "main", 120),
  ];
  const agents = [
    { name: "harbor", main: "h-main", workers: ["h-calendar", "h-signout", "h-remind", "h-photos"], results: 1 },
    { name: "ledger", main: "l-main", workers: ["l-year"] },
    { name: "tally", main: "t-main", workers: ["t-start"] },
    { name: "fieldnotes", main: "f-main", workers: [], results: 1 },
    { name: "atlas", main: "a-main", workers: ["a-tiles"] },
    { name: "shop-docs", workers: [] },
    { name: "shop-net", main: "s-net", workers: [] },
    { name: "orchard", workers: [] },
    { name: "sketchbook", workers: [] },
  ];
  const folders = [{ id: "x-photos", state: "idle", title: "Sort the photos by year" }];

  // ---------------------------------------------------------------- Inbox: its topics, then its cards

  /** An agent sorted the notes five minutes after the last one, that of 10:21. */
  const sortedAt = dec(13, "10:26");
  const topics = [
    { id: "t-booking", name: "Booking on a phone", about: "the 31st, a deposit, two at once" },
    { id: "t-mail", name: "The confirmation mail", about: "the gate, the phone, spam" },
    { id: "t-finding", name: "Finding the right berth", about: "photos, the map, length, colours", yours: true },
    { id: "t-books", name: "The year's books", about: "last year beside it, a PDF" },
  ];
  /** Where each card of Inbox stands; one that is named nowhere stands alone. */
  const places = {
    "t-booking": ["c-calendar-31", "c-pay", "c-empty-month", "c-same-minute", "c-length-first"],
    "t-mail": ["c-gate", "c-mail-phone", "c-mail-spam", "c-arrival-mail"],
    "t-finding": ["c-photo-size", "c-sort-length", "c-map-start", "c-boat-name", "c-price-unit", "c-upside-down", "c-red-orange"],
    "t-books": ["c-last-year", "c-year-pdf", "c-category"],
  };
  /** In Later: two whose words say so, so the agent put them there, and three that the Operator put there. */
  const laterOnes = { "c-offline": {}, "c-down": {}, "c-shift-note": { placed: true }, "c-arrivals": { placed: true }, "c-place-names": { placed: true } };
  const standing = (c) => ({ ...c, topic: Object.keys(places).find((id) => places[id].includes(c.id)), ...(laterOnes[c.id] && { later: true, ...laterOnes[c.id] }) });

  const note = (written, text, context = "") => ({ written, text, context });
  const raw = (id, project, written, text, context) => ({ id, project, at: "inbox", notes: [note(written, text, context)] });
  const shaped = (id, project, notes, title, goal, done, more = {}) => ({ id, project, at: "inbox", notes, title, goal, done, shaped: { by: project }, ...more });

  const inbox = [
    raw("c-calendar-31", "harbor", dec(13, "10:21"), "when i book two nights on the phone and the first is the 31st, the second day jumps to the next month and the page loses the berth i picked. saw it twice today, it also happens when you go back with the arrow and pick again", "the session “The calendar on a phone”"),
    raw("c-gate", "harbor", dec(13, "10:05"), "the confirmation mail should say which gate to use", "the Board"),
    raw("c-last-year", "ledger", dec(13, "09:48"), "a way to see last year beside this year without opening two windows, maybe just a thin grey line behind the bars. i do not want another page for it", "the session “The year on two pages”"),
    shaped("c-photo-size", "harbor", [note(dec(13, "09:30"), "the photos of the berths load so slow on my phone in the harbor itself, there is almost no signal there", "the Board")],
      "Smaller photos where the signal is weak",
      "A berth's page loads three photos of about 2 MB each. Keep three sizes of every photo and let the browser take the one that fits the screen.",
      "A berth's page loads less than 300 kB of photos at 390 px, measured; a click still opens the large photo."),
    raw("c-mail-phone", "harbor", dec(13, "09:20"), "put the office phone in that mail too, they answer the mail and nobody reads it"),
    raw("c-category", "tally", dec(13, "09:12"), "tally should remember the last category i picked"),
    shaped("c-dark-again", "harbor", [note(dec(13, "08:55"), "make the page dark at night, it blinds me in the cabin")],
      "A dark page at night", "", "", { mark: { kind: "duplicate", of: "c-night", text: "Asks for the same as “Night mode for the booking page”, which is in Ready." } }),
    shaped("c-pay", "harbor", [
      note(dec(12, "21:40"), "can they pay when they book? half of them never come and i lose the night"),
      note(dec(12, "12:15"), "a deposit would be enough, like 20 euro"),
      note(dec(11, "19:02"), "the money must come back on its own when they cancel two days before"),
      note(dec(10, "08:30"), "who paid and who did not, in the day list, with a colour or a sign", "the session “What the harbor needs this week”"),
    ],
      "Guests pay a deposit when they book",
      "A guest pays 20 euro with the booking, gets it back on their own when they cancel two days before, and the day list says who paid.",
      "A test payment goes through on the live page, a cancelled one comes back, and the day list shows both.",
      { plan: { path: "docs/plan-deposit.md", done: 0, steps: ["The deposit in the booking's data", "The payment page of the provider, with test money", "The money back after a cancel", "Who paid, in the day list", "One real payment, by the Operator"] } }),
    raw("c-mail-spam", "harbor", dec(12, "20:50"), "for two guests the confirmation went to spam, they thought the booking failed and booked again"),
    raw("c-field-trip", "fieldnotes", dec(12, "20:15"), "from the trip today, write it down before i forget:\n- the place name is wrong when i start a note in the car and end it on the hill\n- i want to speak a note, my hands were cold\n- photos should sit in the note where i took them, not all at the end\n- the battery went from 80 to 35 in three hours with the app open, something runs the gps all the time\nthe last one is the most important i think, without it i can not use the app for a whole day", "the Board"),
    shaped("c-tide", "harbor", [note(dec(12, "18:02"), "show the tide next to the berth, people ask for it on the phone every day")],
      "The tide beside each berth", "", "", { mark: { kind: "built", text: "The tide table stands beside each berth since 4 December.", proof: "PR #48, Task tide-table" } }),
    shaped("c-empty-month", "harbor", [note(dec(12, "17:20"), "january looks broken when there are no bookings, its just white")],
      "A month with no bookings says so",
      "The calendar shows a white page when a month has no booking. Say that the month is free, and lead to the first free berth.",
      "January 2027 shows the line and the link, on a phone and on a desk."),
    raw("c-down", "shop-net", dec(12, "17:02"), "some day: the shop was gone for a few minutes last night and a customer told me, i want to know it before they do"),
    raw("c-same-minute", "harbor", dec(12, "16:44"), "what happens if two people book the same berth in the same minute???"),
    shaped("c-year-pdf", "ledger", [note(dec(12, "15:10"), "the accountant wants the year as a file, she does not want to log in anywhere", "the session “The books of this year”")],
      "The year as one PDF for the accountant",
      "One button on the year's page makes a PDF of both pages, with the sums and the date it was made.",
      "The PDF of 2025 opens, has both pages and the same sums as the screen."),
    raw("c-sort-length", "harbor", dec(12, "14:31"), "the berth list is sorted by number but i think by length would be better for owners, or let them choose. ask the harbor master first"),
    shaped("c-map-start", "harbor", [note(dec(11, "18:26"), "the map starts with the whole country, i have to zoom every single time")],
      "The map opens at the harbor",
      "The map opens on the whole country. Open it at the harbor, at the zoom that shows every pier.",
      "The map shows the piers on the first paint, on a phone and on a desk."),
    raw("c-boat-name", "harbor", dec(11, "15:03"), "search box: a boat name finds nothing"),
    shaped("c-logout-office", "harbor", [note(dec(11, "11:48"), "second time i forget to log out on the office computer, do it for me after some time")],
      "Log out on the office computer", "", "", { mark: { kind: "duplicate", of: "c-signout", text: "A worker builds this now: “Sign out after an hour”." } }),
    raw("c-offline", "atlas", dec(11, "09:37"), "offline maps!! the whole island is one dead zone. not now, after the summer"),
    shaped("c-shift-note", "harbor", [note(dec(10, "19:55"), "when my shift ends i tell the next one what is open, on paper. there must be a better way")],
      "A note for the next shift",
      "One text field on the day list that the next shift sees first, with who wrote it and when.",
      "A note written at 14:00 stands on top of the day list for the next sign-in, and goes when it is marked read."),
    shaped("c-returns", "shop-docs", [note(dec(10, "15:44"), "the page about returns says 14 days and the shop says 30, which one is it")],
      "One number of days for a return", "", "", { mark: { kind: "built", text: "Both pages say 30 days since 12 December.", proof: "PR #4" } }),
    raw("c-price-unit", "harbor", dec(10, "13:20"), "price per metre or per berth? the table mixes both"),
    raw("c-arrivals", "harbor", dec(9, "16:12"), "print a day's arrivals on one page for the office wall, big letters, the boat first and then the name"),
    shaped("c-month-total", "tally", [note(dec(9, "08:15"), "a total at the bottom of the month please")],
      "A total for each month", "", "", { mark: { kind: "built", text: "Each month has its total since 30 November.", proof: "Task tally-totals" } }),
    shaped("c-arrival-mail", "harbor", [note(dec(8, "20:30"), "guests call me the day before to ask when they can come in")],
      "The arrival hours stand in the first mail",
      "Guests call to ask when they can come in. Say the hours in the confirmation and on the booking's page.",
      "A test booking's mail and page both say the hours of its day."),
    raw("c-upside-down", "harbor", dec(7, "18:41"), "photos upside down when they come from an old phone"),
    shaped("c-place-names", "fieldnotes", [note(dec(6, "21:09"), "i renamed the lake and all old notes still say the old name")],
      "A place keeps one name",
      "A renamed place stays under its old name in the notes that exist. Keep the name with the place, not in each note.",
      "One rename changes every note of the place, and a search finds the old name too."),
    raw("c-red-orange", "harbor", dec(5, "12:34"), "the red for a taken berth is too close to the orange for a reserved one, my father can not tell them apart"),
    raw("c-length-first", "harbor", dec(4, "17:06"), "ask for the boat's length before the dates, then show only what fits"),
  ].map(standing);

  // ---------------------------------------------------------------- Ready, in the order in which agents start them

  const ready = [
    { ...shaped("c-night", "harbor", [note(dec(10, "22:18"), "night mode for the booking page, a white screen at 3 in the morning is terrible")],
      "Night mode for the booking page",
      "Follow the device's dark setting, with the colours of the harbor's own sign.",
      "Every page of a booking is readable in the dark setting, each text at 4.5:1 or more."), at: "ready", yes: dec(13, "09:02") },
    { ...shaped("c-round", "ledger", [note(dec(11, "10:11"), "the sums are 1 cent off sometimes, i think it rounds too early")],
      "Round a sum only at its end",
      "Each line is rounded before the sum, so a page can be a cent off. Keep tenths of a cent until the end.",
      "The 14 months that were a cent off now agree with the bank, in a test."), at: "ready", yes: dec(13, "09:03") },
    { ...shaped("c-cancel", "harbor", [note(dec(9, "09:41"), "people want to cancel without calling me"), note(dec(9, "09:44"), "but not on the same day")],
      "A guest cancels without a call",
      "A link in the confirmation cancels the booking, until the evening before it starts.",
      "A test booking is cancelled from its mail, and one for today gets the phone number in place of the button."), at: "ready", yes: dec(13, "09:03") },
    { ...raw("c-young-trees", "orchard", dec(12, "07:50"), "the young trees first in the watering list, they die first"), at: "ready", yes: dec(13, "09:05") },
  ];

  // ---------------------------------------------------------------- In work: an agent has the card's Task

  const work = [
    { ...shaped("c-calendar", "harbor", [note(dec(11, "08:10"), "the calendar does not fit on a phone, i see four days and then nothing")],
      "The calendar fits a phone held upright",
      "The month is wider than a phone. Show it as a list of weeks under 480 px.",
      "A whole month is readable at 360 px with no sideways scroll, and a booking can be made there."),
    at: "work", task: { id: "fix-phone-calendar", session: "h-calendar", doing: "Runs the page's tests", sections: ["The month as a list", "The arrows between months"] } },
    { ...shaped("c-signout", "harbor", [note(dec(10, "17:32"), "the office computer is open all night with my account")],
      "Sign out after an hour",
      "A session ends after one hour with no click, on every device but the Operator's own phone.",
      "A test with a moved clock is signed out, and the page says why."),
    at: "work", task: { id: "feat-sign-out", session: "h-signout", doing: "Edits src/session.ts", sections: ["The clock of a session"] } },
    { ...shaped("c-year", "ledger", [note(dec(7, "10:02"), "i want to print the year and put it in the folder, two pages at most"), note(dec(7, "10:20"), "first page in and out, second page what changed since last year")],
      "The year on two pages",
      "The year as two printed pages: what came in and went out, then what changed since last year.",
      "2025 prints on two A4 pages with the same sums as the screen."),
    at: "work", plan: { path: "docs/plan-year.md", done: 2, steps: ["The sums per month", "The first page", "The second page", "The print's margins", "2025 on paper"] },
    task: { id: "feat-year-report", session: "l-year", doing: "Reads src/report/second.ts", sections: ["The sums per month", "What came in, what went out"] } },
    { ...shaped("c-tiles", "atlas", [note(dec(5, "09:15"), "old phones are so slow with the map")],
      "Smaller tiles for old phones",
      "Serve tiles of 256 px to phones with little memory.",
      "The map scrolls at 30 frames a second on the oldest test phone."),
    at: "work", task: { id: "feat-small-tiles", session: "a-tiles", doing: "", sections: ["Which phones are slow", "The smaller set of tiles"] } },
  ];

  // ---------------------------------------------------------------- For you: a question first, then a result

  const you = [
    { ...shaped("c-remind", "harbor", [note(dec(8, "19:12"), "remind the guest the day before, so they do not forget that they booked")],
      "Guests get a reminder the day before",
      "A guest gets one reminder at 17:00 on the day before the arrival.",
      "A test booking for tomorrow gets its reminder once, and a cancelled one gets none."),
    at: "you", task: { id: "feat-reminders", session: "h-remind", sections: ["When a reminder goes out"] },
    ask: { kind: "question", at: dec(13, "10:31"), text: "A text message costs about 4 cents each and needs an account at a provider. Which reminders do I build?", options: ["Mail only", "Mail, and a text message for who wants one", "Text messages only"] } },
    { ...shaped("c-start", "tally", [note(dec(9, "22:05"), "it takes forever to open, i only want to type one number")],
      "Tally opens in half a second",
      "The first screen waits for every month. Load this month only, and the others after it.",
      "The field takes a number 500 ms after the tap on the oldest test phone."),
    at: "you", task: { id: "perf-first-second", session: "t-start", sections: ["Where the first second goes"] },
    ask: { kind: "permission", at: dec(13, "10:39"), text: "May it run this command?", code: "npm install --save-dev vite@8" } },
    { ...shaped("c-photos", "harbor", [note(dec(6, "14:22"), "one photo of a berth is not enough, they always ask if there is power")],
      "Three photos for each berth",
      "A berth has one photo. Take up to three, the first one large, one of them of the power post.",
      "Each berth's page shows its photos, and the office can add one from a phone."),
    at: "you", task: { id: "feat-berth-photos", session: "h-photos", sections: ["Three photos for each berth", "A photo from a phone"] },
    result: { at: dec(13, "10:12"), holds: true, text: "Each berth shows up to three photos, and the office adds one from a phone. Eleven berths have no photo of their power post yet.", proof: "PR #61 merged, checks passed" } },
    { ...shaped("c-old-notes", "fieldnotes", [note(dec(5, "20:48"), "search does not find notes from last year")],
      "Search finds the notes of every year",
      "The index holds only this year's notes. Build it over all of them.",
      "A word from a note of 2024 is found in less than a second."),
    at: "you", task: { id: "feat-search-years", sections: ["An index over every year"] },
    result: { at: dec(13, "10:01"), holds: false, text: "Notes of every year are found in 0.2 s. A word with an accent still finds nothing: the index drops the accents, and the fix needs a new index on each phone.", proof: "PR #17 open" } },
  ];

  // ---------------------------------------------------------------- Done, for fourteen days

  const ended = (id, project, at, title, text, how = "accepted", words = title.toLowerCase()) => ({ id, project, at: "done", notes: [note(dec(2, "09:00"), words)], title, ended: { at, how, text } });
  const done = [
    ended("c-d1", "harbor", dec(13, "09:20"), "A stay over the end of a month", "PR #60", "accepted", "i can not book from the 30th to the 2nd"),
    ended("c-d2", "harbor", dec(12, "18:30"), "The phone number on every page", "PR #59", "accepted", "they never find the number"),
    ended("c-d3", "ledger", dec(12, "11:05"), "The sums per month", "PR #22"),
    ended("c-d4", "harbor", dec(11, "20:12"), "Bookings in the office's own calendar", "Same as “The day list on the wall”", "duplicate"),
    ended("c-d5", "harbor", dec(11, "16:40"), "The page after a booking", "PR #57"),
    ended("c-d6", "tally", dec(10, "09:31"), "One entry in three seconds", "PR #12"),
    ended("c-d7", "harbor", dec(9, "19:00"), "One page for each berth", "PR #54"),
    ended("c-d8", "harbor", dec(9, "10:15"), "Ask two guests to book on their phone", "Done by hand", "hand"),
    ended("c-d9", "atlas", dec(8, "13:44"), "Names of the small islands", "PR #8"),
    ended("c-d10", "harbor", dec(4, "17:50"), "The tide table beside each berth", "PR #48"),
    ended("c-d11", "fieldnotes", dec(3, "12:00"), "A note starts with one tap", "PR #15"),
    ended("c-d12", "tally", dec(0, "18:20"), "Totals for each month", "PR #9"),
  ];

  // What an agent makes of the notes that the mockup lets it shape, by the start of the first note's words.
  const shapes = {
    "the confirmation mail should": {
      title: "The confirmation mail answers the first questions",
      goal: "Guests call after a booking, since the mail does not say the gate or the office's phone, and for some it lands in spam. Say both in the mail, and sign it so that it arrives.",
      done: "A test booking's mail names the gate and the phone, and arrives in the inbox of three mail providers.",
      steps: ["The gate and the phone in the mail", "A signature that mail providers accept", "A test booking for three providers"],
    },
    "a guest with a trailer": { title: "Where a trailer can stay", goal: "The page does not say where a trailer can stay. Add a line with the place and its price to the berth's page and to the confirmation.", done: "Both say it, and the office has read the words." },
    "when i book two nights": { title: "A stay that starts on the 31st", goal: "The second day of a stay jumps a month when the first is the 31st, and the berth is lost. Count the days from the first one.", done: "A test books from the 31st over every month's end, and goes back with the arrow once." },
  };

  // Three notes of the last minutes, and where an agent puts them, by the start of their words: two in a topic that is there, one alone.
  const fresh = [
    { project: "harbor", written: dec(13, "10:34"), text: "the mail should say the weather of the day they arrive, they ask for it every time" },
    { project: "harbor", written: dec(13, "10:37"), text: "on the phone the button to book sits under the thumb bar, i pressed back three times by mistake" },
    { project: "orchard", written: dec(13, "10:40"), text: "the list of the trees should print in the order in which i walk, not by name" },
  ];
  const sorting = { "the mail should say": { topic: "t-mail" }, "on the phone the button": { topic: "t-booking" }, "the list of the trees": {}, "a guest with a trailer": {}, "a guest asked where": {} };

  window.CardsData = { now, projects, marks, topics, sortedAt, fresh, sorting, sessions, agents, folders, cards: [...inbox, ...ready, ...work, ...you, ...done], current: "harbor", together: ["c-gate", "c-mail-phone", "c-mail-spam"], shapes, limits: { fiveHour: 31, sevenDay: 58 } };
})();
