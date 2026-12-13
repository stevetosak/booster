/* booster, the Board of cards: what a card is, where it stands, and who may move it. No DOM here.

   The rule of the moves: the Operator moves a card only before its work starts (Inbox, Ready) and takes a result into
   Done. From In work to For you the place comes from kalfa and the session, so nothing here lets a hand set it.

   The rule of Inbox: a card stands in one group, or alone. New holds what was written since the last sort; an agent
   sorts it into topics, and leaves every place (`placed`) and every name (`yours`) that the Operator gave. */
(() => {
  "use strict";

  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const columns = [
    { id: "inbox", title: "Inbox", fills: "Your notes land here. Some minutes after your last one an agent sorts them into topics, and starts nothing. Ctrl+Shift+N writes one from anywhere." },
    { id: "ready", title: "Ready", fills: "What you said yes to. Agents start only these, from the top." },
    { id: "work", title: "In work", fills: "What an agent works on now, with what its session does." },
    { id: "you", title: "For you", fills: "A question that waits for your answer, or a result to accept." },
    { id: "done", title: "Done", fills: "What became of each card, for fourteen days." },
  ];
  /** An agent sorts when no note was written for this many minutes. */
  const QUIET = 5;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  const upper = (text) => text.charAt(0).toUpperCase() + text.slice(1);
  const time = (iso) => new Date(iso).getTime();

  /** The start of a raw note, as its name: the first sentence, cut at a word. */
  function firstWords(text, most = 60) {
    const line = text.trim().split("\n")[0];
    if (line.length <= most) return line;
    return `${line.slice(0, line.lastIndexOf(" ", most))}…`;
  }

  /** The words of a text that can say what it is about. */
  const common = new Set("that this when with have they from want what there then them would should their your which make into only same some more like does about every also".split(" "));
  const tellingWords = (text) => new Set((text.toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter((w) => !common.has(w)));

  window.cardsModel = (data) => {
    let now = new Date(data.now);
    const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const daysAgo = (iso) => Math.round((midnight(now) - midnight(new Date(iso))) / 86400000);
    const minutes = (iso) => Math.max(0, Math.round((now - new Date(iso)) / 60000));

    data.topics ??= [];
    let cards = structuredClone(data.cards);
    const past = [];
    let made = 0;

    /** A card by its id, also one that is a step of a Plan. */
    const find = (id) => cards.find((c) => c.id === id) ?? cards.flatMap((c) => c.cards ?? []).find((c) => c.id === id);
    const sessionOf = (c) => data.sessions.find((s) => s.id === c.task?.session);
    const written = (c) => c.notes[0].written;
    const nameOf = (c) => c.title || c.named || firstWords(c.notes[0].text);
    const isRaw = (c) => !c.title;
    /** The Projects of some cards, the one with the most cards first. */
    function projectsOf(list) {
      const names = list.flatMap((c) => (c.cards ?? [c]).map((x) => x.project));
      const count = (name) => names.filter((x) => x === name).length;
      return [...new Set(names)].sort((a, b) => count(b) - count(a));
    }

    // -------------------------------------------------------------- Times, in words

    const clock = (iso) => new Date(iso).toTimeString().slice(0, 5);
    /** A card's age, as short as it can be said. */
    function age(iso) {
      const days = daysAgo(iso);
      if (days === 1) return "yesterday";
      if (days > 1) return `${new Date(iso).getDate()} ${months[new Date(iso).getMonth()]}`;
      const m = minutes(iso);
      return m < 1 ? "now" : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h`;
    }
    const dayAndTime = (iso) => (daysAgo(iso) <= 0 ? `today ${clock(iso)}` : daysAgo(iso) === 1 ? `yesterday ${clock(iso)}` : `${age(iso)}, ${clock(iso)}`);

    // -------------------------------------------------------------- What the Board shows

    const order = {
      inbox: (a, b) => time(written(b)) - time(written(a)),
      you: (a, b) => Number(!!b.ask) - Number(!!a.ask),
      done: (a, b) => time(b.ended.at) - time(a.ended.at),
    };

    function inColumn(id, { project = "", query = "" } = {}) {
      const q = query.trim().toLowerCase();
      const says = (c) => [c.title, c.named, c.goal, c.project, ...c.notes.map((n) => n.text), ...(c.cards ?? []).flatMap(says)];
      const list = cards.filter((c) => c.at === id && (!project || projectsOf([c]).includes(project)) && (!q || says(c).some((t) => t?.toLowerCase().includes(q))));
      return order[id] ? list.sort(order[id]) : list;
    }

    const topicOf = (c) => data.topics.find((t) => t.id === c.topic);
    /** The group of Inbox that a card stands in: a topic's id, or new, close, later or alone. */
    function groupOf(c) {
      if (c.mark) return "close";
      if (c.later) return "later";
      if (topicOf(c)) return c.topic;
      return !c.placed && time(written(c)) > time(data.sortedAt ?? 0) ? "new" : "alone";
    }

    const unsorted = () => inColumn("inbox").filter((c) => groupOf(c) === "new");
    /** When the agent sorts what is new: some minutes after the last note. */
    const sortsAt = () => new Date(Math.max(time(written(unsorted()[0])) + QUIET * 60000, now.getTime()));

    /** Inbox from top to foot: New, the topics and the cards that stand alone (the newest note first), To close, Later. `all` counts a group's cards also where a filter shows fewer. */
    function groups(where) {
      const [every, shown] = [inColumn("inbox"), inColumn("inbox", where)];
      const group = (id, kind, name, about, more) => {
        const own = every.filter((c) => groupOf(c) === id);
        return { id, kind, name, about, cards: shown.filter((c) => own.includes(c)), all: own.length, newest: own.length ? time(written(own[0])) : 0, ...more };
      };
      const found = (kind) => every.filter((c) => c.mark?.kind === kind).length;
      const topics = data.topics.map((t) => group(t.id, "topic", t.name, t.about, { yours: t.yours }));
      const alone = shown.filter((c) => groupOf(c) === "alone").map((c) => ({ id: c.id, kind: "card", cards: [c], all: 1, newest: time(written(c)) }));
      return [
        group("new", "new", "New", unsorted().length ? `An agent sorts them at ${clock(sortsAt())}` : ""),
        ...[...topics, ...alone].sort((a, b) => b.newest - a.newest),
        group("close", "close", "To close", [found("duplicate") && plural(found("duplicate"), "duplicate", "duplicates"), found("built") && `${found("built")} already built`].filter(Boolean).join(", ")),
        group("later", "later", "Later", "Ideas, not for now"),
      ].filter((g) => g.cards.length);
    }

    /** What stands under a column's title. */
    function about(id, list) {
      const count = (is, one, many) => (list.filter(is).length ? plural(list.filter(is).length, one, many) : "");
      const sorted = data.sortedAt && (daysAgo(data.sortedAt) > 0 ? dayAndTime(data.sortedAt) : `at ${clock(data.sortedAt)}`);
      const words = {
        inbox: [unsorted().length && `${unsorted().length} new`, sorted && `${unsorted().length ? "last sorted" : "sorted"} ${sorted}`],
        ready: list.length ? ["agents start the first"] : [],
        work: [count((c) => sessionOf(c)?.state === "working", "agent works", "agents work")],
        you: [count((c) => c.ask, "question", "questions"), count((c) => c.result, "result", "results")],
        done: list.length ? ["14 days"] : [],
      }[id];
      return words.filter(Boolean).join(", ");
    }

    /** The Projects with a card that is not done, the current one first, and how many each has. */
    function chips() {
      const open = cards.filter((c) => c.at !== "done");
      const names = [...data.projects].sort((a, b) => Number(b === data.current) - Number(a === data.current));
      return { all: open.length, each: names.map((name) => ({ name, count: open.filter((c) => projectsOf([c]).includes(name)).length })).filter((c) => c.count) };
    }

    // -------------------------------------------------------------- What the Operator may do

    const beforeWork = (c) => c.at === "inbox" || c.at === "ready";
    /** The columns a hand may put the card in. */
    function mayGo(c) {
      if (c.at === "inbox") return c.mark ? ["done"] : ["ready", "done"];
      if (c.at === "ready") return ["inbox", "ready", "done"];
      if (c.result) return ["done"];
      return [];
    }
    /** Whether a hand may put the card in another group of Inbox. */
    const mayPlace = (c) => c.at === "inbox" && !c.mark;
    /** Why a hand cannot move the card; "" when it can. */
    function fixed(c) {
      if (c.at === "work") return "Its session says where it stands: it moves when the agent asks or ends.";
      if (c.ask) return "The agent waits for an answer: the card goes back to In work with it.";
      return "";
    }

    const parts = ["sessions", "agents", "topics", "sortedAt", "now"];
    const keep = () => past.push(structuredClone({ cards, ...Object.fromEntries(parts.map((name) => [name, data[name]])) }));
    function undo() {
      if (!past.length) return;
      const before = past.pop();
      cards = before.cards;
      for (const name of parts) data[name] = before[name];
      now = new Date(data.now);
    }

    const putIn = (going, before) => {
      const at = before ? cards.findIndex((c) => c.id === before) : -1;
      cards.splice(at < 0 ? cards.length : at, 0, ...going);
    };

    /** Puts cards in a column; in Ready the place counts, since agents start from the top. A topic's Plan that goes back to Inbox is its topic again. */
    function move(ids, to, before = null) {
      keep();
      const going = ids.map(find).filter((c) => mayGo(c).includes(to));
      cards = cards.filter((c) => !going.includes(c));
      for (const c of going) {
        if (to === "done") c.ended = { at: data.now, how: c.result ? "accepted" : "hand", text: c.result ? (c.result.proof ?? "").split(/[ ,](?=merged|checks|open)/)[0] : "Done by hand" };
        if (to === "ready") c.yes = data.now;
        if (to !== "done") delete c.ended;
        c.at = to;
        delete c.result;
      }
      putIn(to === "inbox" ? going.flatMap((c) => c.cards ?? [c]) : going, before);
      return going;
    }

    /** One step up or down in Ready. */
    function shift(id, by) {
      const list = inColumn("ready");
      const other = list[list.findIndex((c) => c.id === id) + by];
      if (!other) return false;
      keep();
      const [a, b] = [cards.findIndex((c) => c.id === id), cards.findIndex((c) => c.id === other.id)];
      [cards[a], cards[b]] = [cards[b], cards[a]];
      return true;
    }

    // -------------------------------------------------------------- The Operator's hand in Inbox

    const addTopic = (name, about, more = {}) => {
      const t = { id: `t-new-${++made}`, name, about, ...more };
      data.topics.push(t);
      return t;
    };
    /** Puts cards in a topic, in Later, or alone (null); `name` makes a topic of that name. The agent leaves them there. A card in Later remembers its topic. */
    function place(ids, to, name = "") {
      keep();
      const going = ids.map(find).filter(mayPlace);
      const topic = name ? addTopic(name, "", { yours: true }).id : to;
      for (const c of going) {
        c.placed = true;
        if (to === "later") c.later = true;
        else {
          delete c.later;
          c.topic = topic ?? undefined;
        }
      }
      return going;
    }
    /** Out of Later, to the topic the card had. */
    function takeBack(ids) {
      keep();
      for (const c of ids.map(find)) {
        delete c.later;
        c.placed = true;
      }
    }
    function rename(id, name) {
      const t = data.topics.find((x) => x.id === id);
      if (!name || name === t.name) return;
      keep();
      Object.assign(t, { name, yours: true });
    }

    /** A whole topic as one Plan in Ready: its cards are the steps, as they stand in the topic, and each keeps its words. */
    function topicToReady(id, before = null) {
      const from = inColumn("inbox").filter((c) => groupOf(c) === id);
      keep();
      const c = { id: `p-${id}`, project: projectsOf(from)[0], at: "ready", yes: data.now, title: data.topics.find((t) => t.id === id).name, topic: id, cards: from, notes: from.flatMap((x) => x.notes), plan: { done: 0, steps: from.map(nameOf) } };
      cards = cards.filter((x) => !from.includes(x));
      putIn([c], before);
      return c;
    }

    /** The Operator confirms what an agent found: each card closes as a duplicate, or as built. */
    function confirmMarks(ids) {
      keep();
      for (const c of ids.map(find)) {
        const twin = c.mark.of && find(c.mark.of);
        if (twin) twin.notes.push(...c.notes); // the words go on with the card that stays
        Object.assign(c, { at: "done", ended: { at: data.now, how: c.mark.kind, text: twin ? `Same as “${nameOf(twin)}”` : c.mark.proof } });
        delete c.mark;
      }
    }
    /** The agent was wrong: the card is a note again, in its topic or alone, and no agent marks it a second time. */
    function refuseMark(id) {
      keep();
      const c = find(id);
      for (const key of ["mark", "title", "goal", "done", "shaped"]) delete c[key];
      c.kept = c.placed = true;
    }

    function putBack(id) {
      keep();
      const c = find(id);
      if (c.cards) cards = cards.flatMap((x) => (x === c ? c.cards : [x]));
      else {
        c.at = "inbox";
        delete c.ended;
      }
    }

    function add({ project, title, text }) {
      keep();
      const c = { id: `c-new-${++made}`, project, at: "inbox", notes: [{ written: data.now, text: text || title, context: "the Board" }], ...(title && { named: title }) };
      cards.unshift(c);
      return c;
    }

    /** A raw card has a title and the words; a shaped one a title, a goal and a Done when, over words that stay as they were written. */
    function edit(id, { project, title, text, goal, done }) {
      keep();
      const c = find(id);
      if (project) c.project = project;
      if (text) c.notes[0].text = text;
      if (title !== undefined) c[isRaw(c) ? "named" : "title"] = title || c.title;
      if (goal !== undefined) Object.assign(c, { goal, done });
    }

    /** Several cards as one: every word stays, the newest first; an agent then writes its title, or its Plan's steps. It stands where the first of them stood. */
    function merge(ids, asPlan) {
      keep();
      const from = ids.map(find);
      const notes = from.flatMap((c) => c.notes).sort((a, b) => time(b.written) - time(a.written));
      const { project, topic, placed, later } = from[0];
      const c = { id: `c-new-${++made}`, project, topic, placed, later, at: "inbox", notes, merged: from.length, wantsPlan: asPlan };
      cards = cards.filter((x) => !from.includes(x));
      cards.unshift(c);
      return c;
    }
    const mayMerge = (ids) => ids.length > 1 && new Set(ids.map((id) => find(id).project)).size === 1 && !ids.some((id) => find(id).cards);

    function sendBack(id, words) {
      keep();
      const c = find(id);
      c.at = "work";
      c.back = words;
      delete c.result;
      c.task.doing = "Reads what you sent back";
      const s = sessionOf(c);
      if (s) Object.assign(s, { state: "working", since: 0, closed: false });
    }

    // -------------------------------------------------------------- The agents' part, one step at a time

    const known = (from, c) => Object.entries(from ?? {}).find(([start]) => c.notes[0].text.startsWith(start))?.[1];

    /** The topic that shares the most words with a card: the mockup's stand-in for an agent that reads them. */
    function nearest(c) {
      const own = [...tellingWords([c.named, ...c.notes.map((n) => n.text)].join(" "))];
      const score = (t) => {
        const words = tellingWords([t.name, t.about, ...inColumn("inbox").filter((x) => groupOf(x) === t.id).flatMap((x) => [nameOf(x), ...x.notes.map((n) => n.text)])].join(" "));
        return own.filter((w) => words.has(w)).length;
      };
      const [best] = data.topics.map((t) => ({ t, n: score(t) })).sort((a, b) => b.n - a.n);
      return best?.n >= 2 ? best.t.id : null;
    }

    /** An agent sorts what is new: into the topics that are there, into a new one only where none fits several notes, or alone. What the Operator placed or named is not in New, so it stays. */
    function sort() {
      const going = unsorted();
      if (!going.length) return null;
      const at = sortsAt();
      keep();
      now = at;
      data.now = data.sortedAt = at.toISOString();
      for (const c of going) {
        const told = known(data.sorting, c);
        const topic = told ? told.topic : nearest(c);
        if (told?.mark) Object.assign(c, { title: told.title, mark: told.mark });
        else if (topic) c.topic = topic;
      }
      return { cards: going, alone: going.filter((c) => groupOf(c) === "alone").length };
    }

    /** An agent shapes a raw card, the picked or the newest one: it adds a title, a goal and a Done when, and leaves the words. */
    function shape(id) {
      const c = [find(id), ...inColumn("inbox")].find((x) => x?.at === "inbox" && isRaw(x));
      if (!c) return null;
      keep();
      const told = known(data.shapes, c);
      const name = (c.named ?? firstWords(c.notes[0].text, 48)).replace(/[.…?]+$/, "");
      Object.assign(c, { title: told?.title ?? upper(name), goal: told?.goal ?? "The agent says here what changes, in two or three lines, after a look at the code.", done: told?.done ?? "The agent says here how you will see that it is finished.", shaped: { by: c.project } });
      if (c.named) c.title = c.named; // the Operator's own title stays
      if (c.wantsPlan) c.plan = { path: "docs/plan-new.md", done: 0, steps: told?.steps ?? ["The first step that can be shown", "The next one", "A check by the Operator"] };
      return c;
    }

    /** A worker takes the first card of Ready. */
    function start() {
      const [c] = inColumn("ready");
      if (!c) return null;
      keep();
      if (isRaw(c)) Object.assign(c, { title: upper(nameOf(c)), goal: "The agent wrote the goal when it took the card.", done: "The agent wrote this line before its first change." });
      c.at = "work";
      c.task = { id: c.id.replace(/^(c|p-t)-/, "feat-"), session: `s-${c.id}`, doing: c.cards ? "Writes the Plan" : "Reads the Task", sections: [] };
      data.sessions.push({ id: `s-${c.id}`, agent: c.project, role: "worker", state: "working", title: c.title, project: c.project, branch: c.task.id.replace("feat-", "feat/"), since: 0 });
      data.agents.find((a) => a.name === c.project)?.workers.push(`s-${c.id}`);
      return c;
    }

    // -------------------------------------------------------------- Other days of the same Board

    /** The first day: no card, and the Agents with nothing to do. */
    function clear() {
      cards = [];
      data.sortedAt = null;
      for (const a of data.agents) Object.assign(a, { workers: [], results: 0 });
      data.sessions = data.sessions.filter((s) => s.role === "main");
    }
    /** The Operator went through every topic: only Later is left. */
    function settle() {
      cards = cards.filter((c) => c.at !== "inbox" || c.later);
    }
    /** Notes written after the last sort. */
    function write(notes) {
      for (const { project, written: at, text } of notes) cards.unshift({ id: `c-new-${++made}`, project, at: "inbox", notes: [{ written: at, text, context: "the Board" }] });
    }

    return {
      columns, plural, inColumn, groups, groupOf, topicOf, projectsOf, about, chips, mayGo, mayPlace, fixed, beforeWork, find, sessionOf, nameOf, isRaw, age, dayAndTime, minutes, written,
      move, shift, place, takeBack, rename, topicToReady, confirmMarks, refuseMark, putBack, add, edit, merge, mayMerge, sendBack, undo, sort, shape, start, clear, settle, write,
      forYou: () => cards.filter((c) => c.at === "you").length,
    };
  };
})();
