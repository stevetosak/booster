/* booster, the Board of cards: what a card is, which column it stands in, and who may move it. No DOM here.

   The rule of the moves: the Operator moves a card only before its work starts (Inbox, Ready) and takes a result into
   Done. From In work to For you the place comes from kalfa and the session, so nothing here lets a hand set it. */
(() => {
  "use strict";

  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const columns = [
    { id: "inbox", title: "Inbox", fills: "Your notes land here, the newest first, and an agent gives each a title, a goal and a Done when. Ctrl+Shift+N writes one from anywhere." },
    { id: "ready", title: "Ready", fills: "What you said yes to. Agents start only these, from the top." },
    { id: "work", title: "In work", fills: "What an agent works on now, with what its session does." },
    { id: "you", title: "For you", fills: "A question that waits for your answer, or a result to accept." },
    { id: "done", title: "Done", fills: "What became of each card, for fourteen days." },
  ];
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  const upper = (text) => text.charAt(0).toUpperCase() + text.slice(1);

  /** The start of a raw note, as its name: the first sentence, cut at a word. */
  function firstWords(text, most = 60) {
    const line = text.trim().split("\n")[0];
    if (line.length <= most) return line;
    return `${line.slice(0, line.lastIndexOf(" ", most))}…`;
  }

  window.cardsModel = (data) => {
    const now = new Date(data.now);
    const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const daysAgo = (iso) => Math.round((midnight(now) - midnight(new Date(iso))) / 86400000);
    const minutes = (iso) => Math.max(0, Math.round((now - new Date(iso)) / 60000));

    let cards = structuredClone(data.cards);
    const past = [];
    let made = 0;

    const find = (id) => cards.find((c) => c.id === id);
    const sessionOf = (c) => data.sessions.find((s) => s.id === c.task?.session);
    const written = (c) => c.notes[0].written;
    const nameOf = (c) => c.title || c.named || firstWords(c.notes[0].text);
    const isRaw = (c) => !c.title;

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
      inbox: (a, b) => written(b).localeCompare(written(a)),
      you: (a, b) => Number(!!b.ask) - Number(!!a.ask),
      done: (a, b) => b.ended.at.localeCompare(a.ended.at),
    };

    function inColumn(id, { project = "", query = "" } = {}) {
      const q = query.trim().toLowerCase();
      const names = (c) => !q || [c.title, c.named, c.goal, c.project, ...c.notes.map((n) => n.text)].some((t) => t?.toLowerCase().includes(q));
      const list = cards.filter((c) => c.at === id && (!project || c.project === project) && names(c));
      return order[id] ? list.sort(order[id]) : list;
    }

    /** What stands under a column's title. */
    function about(id, list) {
      const count = (is, one, many) => (list.filter(is).length ? plural(list.filter(is).length, one, many) : "");
      const words = {
        inbox: [count((c) => isRaw(c), "raw", "raw"), count((c) => !isRaw(c) && !c.mark, "shaped", "shaped"), count((c) => c.mark, "to close", "to close")],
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
      return { all: open.length, each: names.map((name) => ({ name, count: open.filter((c) => c.project === name).length })).filter((c) => c.count) };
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
    /** Why a hand cannot move the card; "" when it can. */
    function fixed(c) {
      if (c.at === "work") return "Its session says where it stands: it moves when the agent asks or ends.";
      if (c.ask) return "The agent waits for an answer: the card goes back to In work with it.";
      return "";
    }

    const keep = () => past.push(structuredClone({ cards, sessions: data.sessions, agents: data.agents }));
    function undo() {
      if (!past.length) return;
      const before = past.pop();
      cards = before.cards;
      Object.assign(data, { sessions: before.sessions, agents: before.agents });
    }

    /** Puts cards in a column; in Ready the place counts, since agents start from the top. */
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
      const at = before ? cards.findIndex((c) => c.id === before) : -1;
      cards.splice(at < 0 ? cards.length : at, 0, ...going);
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

    /** The Operator confirms what an agent found: the card closes as a duplicate, or as built. */
    function confirmMark(id) {
      keep();
      const c = find(id);
      const twin = c.mark.of && find(c.mark.of);
      if (twin) twin.notes.push(...c.notes); // the words go on with the card that stays
      Object.assign(c, { at: "done", ended: { at: data.now, how: c.mark.kind, text: twin ? `Same as “${nameOf(twin)}”` : c.mark.proof } });
      delete c.mark;
    }
    /** The agent was wrong: the card is a note again, and no agent marks it a second time. */
    function refuseMark(id) {
      keep();
      const c = find(id);
      for (const key of ["mark", "title", "goal", "done", "shaped"]) delete c[key];
      c.kept = true;
    }

    function putBack(id) {
      keep();
      const c = find(id);
      c.at = "inbox";
      delete c.ended;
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

    /** Several cards as one: every word stays, the newest first; an agent then writes its title, or its Plan's steps. */
    function merge(ids, asPlan) {
      keep();
      const from = ids.map(find);
      const notes = from.flatMap((c) => c.notes).sort((a, b) => b.written.localeCompare(a.written));
      const c = { id: `c-new-${++made}`, project: from[0].project, at: "inbox", notes, merged: from.length, wantsPlan: asPlan };
      cards = cards.filter((x) => !from.includes(x));
      cards.unshift(c);
      return c;
    }
    const mayMerge = (ids) => ids.length > 1 && new Set(ids.map((id) => find(id).project)).size === 1;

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

    /** An agent shapes a raw card, the picked or the newest one: it adds a title, a goal and a Done when, and leaves the words. */
    function shape(id) {
      const c = [find(id), ...inColumn("inbox")].find((x) => x?.at === "inbox" && isRaw(x));
      if (!c) return null;
      keep();
      const words = c.notes[0].text;
      const known = Object.entries(data.shapes ?? {}).find(([start]) => words.startsWith(start))?.[1];
      const name = (c.named ?? firstWords(words, 48)).replace(/[.…?]+$/, "");
      Object.assign(c, { title: known?.title ?? upper(name), goal: known?.goal ?? "The agent says here what changes, in two or three lines, after a look at the code.", done: known?.done ?? "The agent says here how you will see that it is finished.", shaped: { by: `${c.project}, main` } });
      if (c.named) c.title = c.named; // the Operator's own title stays
      if (c.wantsPlan) c.plan = { path: "docs/plan-new.md", done: 0, steps: known?.steps ?? ["The first step that can be shown", "The next one", "A check by the Operator"] };
      return c;
    }

    /** A worker takes the first card of Ready. */
    function start() {
      const [c] = inColumn("ready");
      if (!c) return null;
      keep();
      if (isRaw(c)) Object.assign(c, { title: upper(nameOf(c)), goal: "The agent wrote the goal when it took the card.", done: "The agent wrote this line before its first change." });
      c.at = "work";
      c.task = { id: c.id.replace(/^c-/, "feat-"), session: `s-${c.id}`, doing: "Reads the Task", sections: [] };
      data.sessions.push({ id: `s-${c.id}`, agent: c.project, role: "worker", state: "working", title: c.title, project: c.project, branch: c.task.id.replace("feat-", "feat/"), since: 0 });
      data.agents.find((a) => a.name === c.project)?.workers.push(`s-${c.id}`);
      return c;
    }

    /** The first day: no card, and the Agents with nothing to do. */
    function clear() {
      keep();
      cards = [];
      for (const a of data.agents) Object.assign(a, { workers: [], results: 0 });
      data.sessions = data.sessions.filter((s) => s.role === "main");
    }

    return {
      columns, plural, inColumn, about, chips, mayGo, fixed, beforeWork, find, sessionOf, nameOf, isRaw, age, dayAndTime, minutes, written,
      move, shift, confirmMark, refuseMark, putBack, add, edit, merge, mayMerge, sendBack, undo, shape, start, clear,
      forYou: () => cards.filter((c) => c.at === "you").length,
    };
  };
})();
