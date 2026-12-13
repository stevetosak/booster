/* booster, the Board of cards: the switches above the window, and what the mouse and the keys do in it.
   Plain script, no build; the window draws again after each change. */
(() => {
  "use strict";

  const ic = (name) => window.P5_ICONS[name] ?? "";
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  // The Operator's own cards, where real-data.mjs wrote them; only the invented ones are in git.
  const SOURCES = { ...(window.CardsReal && { yours: window.CardsReal }), invented: { ...window.CardsData, overview: window.CardsOverview } };
  const THEMES = [["tosak-dark", "tosak Dark"], ["tosak-dusk", "tosak Dusk"], ["tosak-contrast", "tosak Contrast"]];
  // A window on half of a 1920 px screen, the size of the earlier mockups, and a whole 1920 px screen.
  const WIDTHS = [["960", "Narrow, 960 px", 1000], ["1400", "Usual, 1400 px", 900], ["1920", "Wide, 1920 px", 1080]];
  // The open points of this round. The first of each is the recommended one.
  const OPENING = [["one", "One group at a time"], ["many", "Each stays open"]];
  const HITS = [["fit", "Opens what fits with no scroll"], ["all", "Opens every group with a hit"]];

  const asked = new URLSearchParams(location.search);
  const pick = (name, options, first = options[0]) => (options.map(([id]) => id).includes(asked.get(name)) ? asked.get(name) : first[0]);
  const sources = Object.keys(SOURCES).map((id) => [id]);
  const S = { source: pick("data", sources), theme: pick("theme", THEMES), width: pick("width", WIDTHS, WIDTHS[1]), opening: pick("opening", OPENING), hits: pick("hits", HITS), state: "full" };
  /** What the window shows; every state of the mockup starts from this. */
  const fresh = () => ({ place: "board", session: null, agents: true, view: false, project: "", query: "", groups: [], viewGroups: [], flipped: [], hitsOpen: true, opened: null, renames: null, picked: [], focus: null, open: null, mode: "read", hover: null, menu: null, box: null, choose: null, toast: null, landed: [] });

  const frame = document.getElementById("frame");
  let data, model, draw, win;
  function load() {
    data = structuredClone(SOURCES[S.source]);
    model = window.cardsModel(data);
    draw = window.cardsDraw({ esc, ic, model, marks: window.cardsMarks([...data.projects, ...data.cards.map((c) => c.project)], data.marks) });
    win = window.cardsFrame({ esc, ic, data, model, draw });
    Object.assign(S, fresh());
  }

  // ---------------------------------------------------------------- The states to look at

  const inbox = (is) => model.inColumn("inbox").find(is);
  const first = (column, is = () => true) => model.inColumn(column).find(is);
  const openCard = (c, mode = "read") => c && (reveal(c.id), Object.assign(S, { focus: c.id, open: c.id, mode }));
  const topics = () => model.groups().filter((g) => g.kind === "topic");
  /** A topic by its id in the invented data; the one at that place where the cards are not the invented ones. */
  const topic = (id, at = 0) => topics().find((g) => g.id === id) ?? topics()[at];
  /** Raw notes that say parts of one thing; some of one topic and Project where the cards are not the invented ones. */
  function together() {
    const same = (g) => g.cards.filter((c) => model.isRaw(c) && c.project === data.current).slice(0, 3).map((c) => c.id);
    return data.together ?? topics().map(same).sort((a, b) => b.length - a.length)[0] ?? [];
  }
  const draft = (more = {}) => ({ project: data.current, title: "", text: "a guest with a trailer asked where to leave it, we never say it on the page", ...more });
  const STATES = {
    full: ["Sorted, every group closed", "The whole Inbox on one screen: a row per topic with its name, its count and what it is about, the topic with the newest note first. A card that fits no topic stands alone among them; To close and Later are at the foot. The line under Inbox says when an agent sorted last.", () => {}],
    topic: ["A topic open", "A click on the row, or Enter, opens its cards in place. Rest the pointer on a card to read it whole; a click keeps it open.", () => openGroup(topic("t-mail", 1)?.id)],
    new: ["Three new notes", "What you wrote since the last sort stands in New, in your words. An agent sorts it by itself five minutes after your last note; it starts nothing.", () => (model.write(data.fresh ?? []), openGroup("new"))],
    sorted: ["The same, sorted", "Two of the notes went into topics that were there, and the one that fits none stands alone. An agent makes a new topic only when several notes fit no other. No place and no name that you gave changes.", () => (model.write(data.fresh ?? []), sortNow())],
    moving: ["Move a card: the list", "Three ways. Drag the card on the row of another topic; or right click it and choose Move to a topic; or press T on it. The list takes what you type, and a name that is not there makes a new topic. L puts a card in Later, and takes it back.", () => {
      const c = topic("t-finding", 1)?.cards[0];
      if (c) reveal(c.id), Object.assign(S, { focus: c.id, choose: { of: "topic", ids: [c.id], query: "", at: 0 } });
    }],
    placed: ["A card moved by hand", "The card stands in the topic that you chose, and its line says so: the agent leaves it there at each later sort.", () => {
      const [from, to] = [topic("t-finding", 1), topic("t-booking", 0)];
      if (!from || from.id === to.id) return;
      const { id } = from.cards.find((c) => c.id === "c-photo-size") ?? from.cards[0];
      placeIn([id], to.id);
      openCard(model.find(id));
    }],
    rename: ["A topic gets your name", "F2 on the row, or Rename in its menu. Enter or a click beside it keeps the name, Esc the old one. The agent keeps a name that you gave.", () => (S.renames = topic("t-mail", 1)?.id)],
    plan: ["A whole topic is Ready", "Drag the row to Ready, or choose Move to Ready as one Plan, or press Alt+Shift+Right on it. One card stands in Ready: one Plan whose steps are the topic's cards, each with every note it came from. Back to Inbox makes it the topic again.", () => topicReady(topic("t-mail", 1)?.id)],
    planopen: ["That Plan, open", "Each step has its Done when, and your words under it. A step that is still raw gets its Done when from an agent before it starts.", () => (topicReady(topic("t-mail", 1)?.id), openCard(first("ready", (c) => c.cards)))],
    close: ["To close, open", "Duplicates and what is built already, each with what the agent found. Close them one by one, or keep one that the agent got wrong.", () => openGroup("close")],
    closed: ["To close, all at once", "Close all on the row takes each card to Done, and Undo (Ctrl+Z) brings all of them back.", () => closeAll(model.groups().find((g) => g.id === "close")?.cards ?? [])],
    later: ["Later, open", "Ideas, not for now. An agent puts a card here only where its words or the Project's Plan say so; the others are yours. Out of Later, or L, takes a card back to its topic.", () => openGroup("later")],
    nothing: ["Nothing to sort", "You went through every topic, and nothing is new.", () => model.settle()],
    filter: ["A filter, with hits in closed groups", "Type, and each group with a hit opens and says how many of its cards have one; the others leave until the filter is empty. Then every group is as it was.", () => narrow({ query: data.current === "harbor" ? "photo" : "session" })],
    one: ["One Project", "A chip narrows the Board to one Project, and the mark leaves the cards. This one has a hit in nearly every group. Where all of them fit with no scroll, as in the wide window, the groups open; else the rows stay closed and say how many each has.", () => narrow({ project: data.current })],
    small: ["A small Project", "The same with a Project of a few cards: every group with a hit is open.", () => narrow({ project: model.chips().each.filter((c) => c.count < 8).sort((a, b) => b.count - a.count)[0]?.name ?? "" })],
    empty: ["An empty Board", "The first day: each column says what fills it.", () => model.clear()],
    write: ["A note, as it is written", "Ctrl+Shift+N from any place, or Note in the top bar. The box opens on the text, with the Project of the screen; Shift+Tab goes to the title, then to the Project.", () => (S.box = draft())],
    project: ["Its Project", "The Project is a button of the box, and its list takes what you type. Each Project has the same mark here, on the cards, on the chips and in the Agents tree: two letters that no other Project has, on a colour that it keeps.", () => Object.assign(S, { box: draft({ title: "Where a trailer can stay", text: "a guest asked where to leave it, we never say it on the page" }), choose: { of: "box", query: "", at: 0 } })],
    landed: ["It lands in New", "The note is the first card of New, in your words. The line at the foot takes it back.", () => land(draft())],
    shaped: ["A shaped card", "The agent added a title, a goal and a Done when; your words stay under them.", () => openCard(inbox((c) => c.shaped && !c.mark && !c.plan) ?? inbox((c) => !c.mark))],
    approve: ["Say yes to it", "Three ways from Inbox to Ready. Drag the card to Ready; or right click it and choose Move to Ready; or press Alt+Shift+Right on it (arrow keys go from card to card). Only Ready takes the card: In work and For you stay dim while you drag.", () => {
      const c = inbox((x) => x.shaped && !x.mark && !x.plan) ?? inbox((x) => !x.mark);
      if (c) reveal(c.id), Object.assign(S, { focus: c.id, menu: { id: c.id, at: 1 } });
    }],
    work: ["In work", "What each agent does now, on the card; the button at its foot, or Ctrl+Enter, goes to the session. A card here does not move by hand: try to drag one.", () => openCard(first("work"))],
    question: ["A question waits", "The question stands on the card in For you. Answer goes to the session, where the question is open.", () => openCard(first("you", (c) => c.ask?.options) ?? first("you", (c) => c.ask))],
    result: ["A result waits", "Accept takes the card to Done. Send back asks what is missing, and the agent gets it as its next prompt.", () => openCard(first("you", (c) => c.result))],
    picked: ["Several picked", "Ctrl+click, or Space on a card, picks it. Merge into one card keeps every note; Make one Plan does the same for work with steps; Move to a topic takes all of them.", () => {
      const ids = together();
      if (ids.length) reveal(ids[0]), Object.assign(S, { picked: ids, focus: ids.at(-1) });
    }],
    merged: ["Merged into one", "One card with all the notes; an agent gives it a title and a goal next (the button above plays that).", () => {
      if (together().length > 1) openCard(model.merge(together(), false));
    }],
    found: ["A duplicate, or built", "An agent found that the work exists. Nothing closes before you say so: Close it, or Keep it.", () => openCard(inbox((c) => c.mark?.kind === "duplicate") ?? inbox((c) => c.mark))],
    overview: ["The Overview", "Today's Board, as it is, under its new name in the tree and in the top bar (Ctrl+Shift+O).", () => (S.place = "overview")],
    room: ["Beside a session", "The Notes view becomes the Cards view: the Project's cards in one list, what waits for you first, and Inbox with the same groups. The card of the session on the screen is marked.", () => {
      const s = win.sessionOf("h-calendar") ?? data.sessions[0];
      if (s) Object.assign(S, { place: "room", session: s.id, view: true });
    }],
  };
  /** The states of this round's Inbox; the others are the first round's, as they stand with it. */
  const ROUND = Object.keys(STATES).slice(0, Object.keys(STATES).indexOf("empty"));

  function show(state) {
    load();
    S.state = state;
    STATES[state][2]();
    render();
    // In a narrow window the columns stand under one another: the card that the state is about comes into view.
    const about = onScreen(S.focus);
    if (about) about.scrollIntoView({ block: "nearest" }), render();
  }

  // ---------------------------------------------------------------- The page round the window

  const pressed = (attr, id, on, title) => `<button type="button" data-${attr}="${id}" aria-pressed="${on}">${title}</button>`;
  function page() {
    document.documentElement.dataset.theme = S.theme;
    const choice = (id, label, name, options) => (document.getElementById(id).innerHTML = `<span>${label}</span>${options.map(([value, title]) => pressed("set", `${name}:${value}`, S[name] === value, title)).join("")}`);
    const states = (id, label, ids) => (document.getElementById(id).innerHTML = `<span>${label}</span>${ids.map((x) => pressed("show", x, S.state === x, STATES[x][0])).join("")}`);
    states("round", "Inbox", ROUND);
    states("states", "The rest", Object.keys(STATES).filter((id) => !ROUND.includes(id)));
    document.getElementById("caption").textContent = STATES[S.state][1];
    const best = (options) => options.map(([id, title], i) => [id, i === 0 ? `${title} <small>recommended</small>` : title]);
    choice("openings", "A click on a group", "opening", best(OPENING));
    choice("hitforms", "A chip or a filter", "hits", best(HITS));
    choice("widths", "The window", "width", WIDTHS);
    choice("themes", "The theme", "theme", THEMES);
    if (sources.length > 1) choice("sources", "The cards", "source", sources.map(([id]) => [id, id === "yours" ? "Yours" : "Invented"]));
    document.getElementById("sources").hidden = sources.length < 2;
    document.getElementById("agents-part").innerHTML = `<span>Play an agent</span><button type="button" data-play="sort">Sort the new notes</button><button type="button" data-play="shape">Shape a note</button><button type="button" data-play="start">Start the first Ready card</button>`;
    const [id, , height] = WIDTHS.find(([x]) => x === S.width);
    Object.assign(frame.style, { width: `${id}px`, height: `${height}px` });
  }

  // ---------------------------------------------------------------- The window

  function boardPlace() {
    const { all, each } = model.chips();
    const chip = (name, title, n) => `<button type="button" data-project="${esc(name)}" aria-pressed="${S.project === name}">${name ? draw.tile(name) : ""}${esc(title)} <span class="count">${n}</span></button>`;
    return `<section class="cb-place" aria-label="The Board">
      <div class="cb-bar"><label class="filter">${ic("search")}<span class="visually-hidden">Filter the cards</span><input type="text" data-field="filter" value="${esc(S.query)}" placeholder="Type to filter the cards" autocomplete="off" spellcheck="false"></label>
        <div class="cb-chips" role="group" aria-label="Show the cards of">${all ? chip("", "All", all) : ""}${each.map((c) => chip(c.name, c.name, c.count)).join("")}<button type="button" class="rest" data-act="chips" hidden></button></div></div>
      <div class="cb-board">${draw.board(S)}</div>
      ${S.picked.length ? draw.pickBar(S.picked) : ""}</section>`;
  }

  const overviewPlace = () => data.overview ?? `<p class="cb-none">node design/mockup/board-cards/overview.mjs writes this place.</p>`;
  const PLACES = { board: boardPlace, overview: overviewPlace, room: () => win.room(S) };

  const scrollers = ".cb-list, .cb-rest, .cb-board, .atree, .cards-view .scroll";
  /** Draws the window again, and leaves the scroll and the keys where they were. */
  function render(focus) {
    page();
    const tops = new Map([...frame.querySelectorAll(scrollers)].map((el, i) => [el.className + (el.ariaLabel ?? i), el.scrollTop]));
    const held = focus ?? keyHolder();
    frame.innerHTML = `<div class="window">${win.topbar(S)}<div class="middle">${win.left(S)}${S.agents ? win.tree(S) : ""}<div class="main-column"><main class="main-area">${PLACES[S.place]()}</main></div>${S.view ? win.cardsView(S, S) : ""}${win.right(S)}</div>${win.statusbar()}</div><div class="cb-layer"></div>`;
    fitHits();
    frame.querySelectorAll(scrollers).forEach((el, i) => (el.scrollTop = tops.get(el.className + (el.ariaLabel ?? i)) ?? 0));
    fitChips();
    layer(held);
    Object.assign(S, { landed: [], opened: null });
  }

  /** With a filter each group with a hit is open, as long as Inbox then needs no scroll; else the rows say how many each has, and a click opens one. */
  function fitHits() {
    const list = () => frame.querySelector(".inbox .cb-list");
    if (!list() || !S.hitsOpen || S.hits === "all" || !(S.project || S.query.trim()) || S.flipped.length) return;
    if (list().scrollHeight <= list().clientHeight + 1) return;
    S.hitsOpen = false;
    frame.querySelector(".cb-board").innerHTML = draw.board(S);
  }

  /** What has the keys, in words that outlive a drawing. */
  function keyHolder() {
    const el = document.activeElement;
    if (!frame.contains(el)) return null;
    if (el.dataset.field) return { field: el.dataset.field, from: el.selectionStart, to: el.selectionEnd };
    return el.dataset.id ? { card: el.dataset.id } : el.dataset.row ? { card: `row:${el.dataset.row}` } : null;
  }

  /** The chips that do not fit their line go behind one button. */
  function fitChips() {
    const box = frame.querySelector(".cb-chips");
    if (!box) return;
    const rest = box.querySelector(".rest");
    const chips = [...box.querySelectorAll("[data-project]")];
    const hidden = [];
    const over = () => box.scrollWidth > box.clientWidth;
    while (over() && chips.length > 2) {
      const last = chips.pop();
      if (last.getAttribute("aria-pressed") === "true") continue;
      last.hidden = true;
      hidden.unshift(last.dataset.project);
      rest.hidden = false;
      rest.innerHTML = `${hidden.length} more ${ic("chevronDown")}`;
    }
    S.hiddenChips = hidden;
  }

  // ---------------------------------------------------------------- What lies over the window: the card, a menu, the note box, a word

  const layerOf = () => frame.querySelector(".cb-layer");
  /** What an id is on the screen: a card, the Board's own before the Cards view's, or a group's row ("row:" and its id). */
  const onScreen = (id) => id && [...frame.querySelectorAll(id.startsWith("row:") ? `.window [data-row="${CSS.escape(id.slice(4))}"]` : `.window [data-id="${CSS.escape(id)}"]`)].find((el) => el.offsetParent);

  function layer(held) {
    if (S.open && S.toast?.undo) S.toast = null; // a word never lies over an open card's buttons; Ctrl+Z still undoes
    const shown = S.open ?? (S.menu || S.box || S.choose || S.renames ? null : S.hover);
    const c = shown && model.find(shown);
    const keeps = !!S.open;
    const whole = c ? `<article class="cb-full float ${keeps ? "" : "passing"}" ${keeps ? 'tabindex="-1" role="dialog"' : 'role="tooltip"'} aria-label="The card" data-of="${c.id}">${draw.full(c, { mode: S.mode, keeps })}</article>` : "";
    layerOf().innerHTML = `${whole}${S.menu ? menu() : ""}${S.box ? noteBox() : ""}${S.choose ? chooser() : ""}${S.toast ? `<div class="cb-toast" role="status"><span>${esc(S.toast.text)}</span>${S.toast.undo ? `<button class="btn sm" type="button" data-act="undo" title="Ctrl+Z">${ic("undo")}Undo</button>` : ""}</div>` : ""}`;
    place(c);
    giveKeys(held);
  }

  const keepIn = (at, size, room) => Math.max(8, Math.min(at, room - size - 8));
  /** Puts each part of the layer beside what it belongs to, whole inside the window. */
  function place(c) {
    const origin = frame.getBoundingClientRect();
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left - origin.left, right: r.right - origin.left, top: r.top - origin.top, bottom: r.bottom - origin.top };
    };
    const put = (el, x, y) => Object.assign(el.style, { left: `${keepIn(x, el.offsetWidth, frame.clientWidth)}px`, top: `${keepIn(y, el.offsetHeight, frame.clientHeight)}px` });
    const float = layerOf().querySelector(".cb-full.float");
    const from = c && onScreen(c.id);
    if (float) {
      const r = from ? box(from) : { left: 400, right: 400, top: 120 };
      const right = r.right + 8;
      put(float, right + float.offsetWidth + 8 <= frame.clientWidth ? right : r.left - float.offsetWidth - 8 >= 8 ? r.left - float.offsetWidth - 8 : right, r.top);
    }
    const list = layerOf().querySelector(".cb-menu");
    if (list) {
      const of = onScreen(S.menu.row ? `row:${S.menu.row}` : S.menu.id);
      const r = of && box(of);
      put(list, S.menu.x ?? (r ? r.left + 24 : 400), S.menu.y ?? (r ? r.bottom - 8 : 200));
    }
    const choose = layerOf().querySelector(".cb-choose");
    const by = choose && (S.choose.of === "topic" ? frame.querySelector(".cb-full .cb-topic") ?? onScreen(S.choose.row ? `row:${S.choose.row}` : S.choose.ids[0]) ?? frame.querySelector(".cb-picked") : frame.querySelector({ box: ".cb-box .cb-project", card: ".cb-full .cb-project", chips: ".cb-chips .rest" }[S.choose.of]));
    if (by) put(choose, box(by).left + (by.dataset.id || by.dataset.row ? 24 : 0), box(by).bottom + 4);
  }

  /** The keys go to what lies on top; with nothing there, to the card that had them. */
  function giveKeys(held) {
    const field = (name, root = frame) => root.querySelector(`[data-field="${name}"]`);
    const el = S.choose ? field("choose") : S.menu ? layerOf().querySelector(".cb-menu") : S.box ? field(held?.field && ["title", "text"].includes(held.field) ? held.field : "text", layerOf())
      : S.open ? (held?.field && S.mode !== "read" ? field(held.field, frame.querySelector(".cb-full")) : S.mode === "edit" ? field("title") : S.mode === "back" ? field("back") : frame.querySelector(".cb-full"))
      : S.renames ? field("topic") : (held?.field && field(held.field)) || (S.focus && (held?.card || S.keys) ? onScreen(S.focus) : null);
    if (!el) return;
    if (S.renames && held?.field !== "topic" && el.dataset.field === "topic") return el.focus(), el.select();
    el.focus({ preventScroll: !el.dataset.id && !el.dataset.row });
    if (held?.field && held.from !== null && el.dataset.field === held.field) el.setSelectionRange?.(held.from, held.to);
    else if (el.value) el.setSelectionRange?.(el.value.length, el.value.length);
  }

  const groupOfId = (id) => model.groups(S).find((g) => g.id === id);
  const menuEntries = () => (S.menu.row ? draw.rowMenuOf(groupOfId(S.menu.row), S) : draw.menuOf(model.find(S.menu.id)));
  function menu() {
    const entries = menuEntries();
    return `<div class="menu-overlay" data-dismiss></div><div class="anchored menu cb-menu" role="menu" tabindex="-1">${entries.map(([act, title, keys], i) => `<div role="menuitem" class="${[i === S.menu.at && "selected", i === 1 && "rule"].filter(Boolean).join(" ")}" data-act="${act}" data-i="${i}">${title}${keys ? `<kbd>${keys}</kbd>` : ""}</div>`).join("")}</div>`;
  }

  function noteBox() {
    const { project, title, text } = S.box;
    return `<div class="modal-overlay" data-dismiss><div class="dialog cb-box" role="dialog" aria-label="New note">
      <h3>New note for <button class="cb-project" type="button" data-act="project" title="Change the Project">${draw.tile(project)}${esc(project)}${ic("chevronDown")}</button></h3>
      <input type="text" data-field="title" value="${esc(title)}" placeholder="Title, if you have one: an agent writes it otherwise" autocomplete="off">
      <textarea class="note-input" data-field="text" placeholder="Write the idea as it comes.">${esc(text)}</textarea>
      <div class="note-line"><span class="hint">It lands in Inbox. Ctrl+Enter saves; Esc closes, and the draft stays.</span><button class="btn primary" type="button" data-act="savenote" ${text.trim() || title.trim() ? "" : "disabled"}>Save</button></div></div></div>`;
  }

  /** What the open list offers for what was typed: Projects, or the places in Inbox and a new topic of that name. */
  function choices() {
    const { of, query } = S.choose;
    const q = query.trim().toLowerCase();
    const named = (list) => list.filter((x) => x.name.toLowerCase().includes(q));
    if (of === "topic") {
      const cards = S.choose.ids.map(model.find);
      const here = (id) => cards.every((c) => model.groupOf(c) === id);
      const count = (g) => model.plural(g.all, "card", "cards");
      const places = [...topics().map((g) => ({ value: g.id, name: g.name, end: count(g), now: here(g.id) })), { value: "alone", name: "On its own", end: "", now: here("alone") }, { value: "later", name: "Later", end: "L", now: here("later") }];
      const made = query.trim() && !places.some((x) => x.name.toLowerCase() === q) ? [{ value: "", made: query.trim(), name: `New topic “${query.trim()}”`, end: "" }] : [];
      return [...named(places.filter((x) => !x.now)), ...made];
    }
    const now = of === "box" ? S.box.project : of === "card" ? model.find(S.open)?.project : S.project;
    const each = Object.fromEntries(model.chips().each.map((c) => [c.name, c.count]));
    const names = of === "chips" ? S.hiddenChips : [...new Set([data.current, ...data.projects])];
    return named(names.map((name) => ({ value: name, name, project: name, now: name === now, end: each[name] ? model.plural(each[name], "card", "cards") : "" })));
  }
  function chooser() {
    const rows = choices().map((x, i) => `<div class="row ${i === S.choose.at ? "selected" : ""}" data-choose="${i}" role="option" aria-selected="${i === S.choose.at}">${x.project ? draw.tile(x.project) : x.made ? ic("plus") : ""}<span class="name">${esc(x.name)}</span><span class="end">${x.now ? ic("check") : x.end}</span></div>`);
    const inInbox = S.choose.of === "topic";
    return `<div class="menu-overlay" data-dismiss></div><div class="anchored cb-choose" role="listbox" aria-label="${inInbox ? "Move to" : "The Project"}"><div class="field small">${ic("search")}<input type="text" data-field="choose" value="${esc(S.choose.query)}" placeholder="${inInbox ? "A topic, or a new name" : "A Project"}" autocomplete="off" spellcheck="false"></div><div class="results">${rows.join("") || '<p class="nothing">No Project has this name.</p>'}</div></div>`;
  }

  // ---------------------------------------------------------------- What a command does

  let quiet;
  function tell(text, undo = false) {
    S.toast = { text, undo };
    clearTimeout(quiet);
    quiet = setTimeout(() => {
      S.toast = null;
      layerOf()?.querySelector(".cb-toast")?.remove();
    }, undo ? 9000 : 5000);
  }
  const named = (c) => `“${model.nameOf(c)}”`;

  /** Opens a group of Inbox; with one at a time the others close. */
  function openGroup(id) {
    if (!id) return;
    S.groups = S.opening === "one" ? [id] : [...new Set([...S.groups, id])];
    S.opened = id;
  }
  /** Opens the group that a card of Inbox stands in, so that the card is on the screen. */
  function reveal(id) {
    const c = model.find(id);
    const g = c?.at === "inbox" && groupOfId(model.groupOf(c));
    if (g && !draw.isOpen(g, S)) flipGroup(g.id);
  }
  function flipGroup(id) {
    if (S.project || S.query.trim()) S.flipped = S.flipped.includes(id) ? S.flipped.filter((x) => x !== id) : S.opening === "one" && !S.hitsOpen ? [id] : [...S.flipped, id];
    else if (S.groups.includes(id)) S.groups = S.groups.filter((x) => x !== id);
    else openGroup(id);
    if (draw.isOpen({ id }, S)) S.opened = id;
  }
  /** Another filter or Project: its groups open by themselves again. */
  const narrow = (to) => Object.assign(S, to, { flipped: [], hitsOpen: true });

  /** What flashes when cards came to a place of Inbox: the cards that are on the screen, and the rows of the closed groups that took the others. */
  function showLanded(ids) {
    const of = ids.map(model.find).filter((c) => c?.at === "inbox").map((c) => model.groupOf(c));
    S.landed = [...ids, ...of.filter((id) => id !== "alone" && !draw.isOpen({ id }, S))];
  }

  /** What gets the keys when these cards leave their place: the next one there, so that several can be judged in a row; with none, what stands next in Inbox. */
  function nextTo(ids) {
    const c = model.find(ids[0]);
    const beside = (list) => {
      const at = list.findIndex((x) => x.id === c.id);
      return [...list.slice(at + 1), ...list.slice(0, at).reverse()].find((x) => !ids.includes(x.id))?.id;
    };
    if (c.at !== "inbox") return beside(model.inColumn(c.at, S)) ?? null;
    const groups = model.groups(S);
    const at = groups.findIndex((g) => g.cards.includes(c));
    const near = groups[at + 1] ?? groups[at - 1];
    return beside(groups[at]?.cards ?? []) ?? (near ? (near.kind === "card" ? near.id : `row:${near.id}`) : null);
  }

  function moveTo(ids, to, before) {
    const next = nextTo(ids);
    const gone = model.move(ids, to, before);
    if (!gone.length) return;
    const [c] = gone;
    const word = {
      ready: gone.length > 1 ? `${gone.length} cards are Ready: agents may start them.` : `${named(c)} is Ready: the Agent ${c.project} may start it.`,
      inbox: c.cards ? `${named(c)} is a topic of Inbox again, with its ${c.cards.length} cards.` : `${named(c)} is back in Inbox: no agent starts it.`,
      done: gone.length > 1 ? `${gone.length} cards are done.` : `${named(c)} is done.`,
    }[to];
    Object.assign(S, { open: null, mode: "read", picked: [], focus: S.keys && next ? next : c.cards && to === "inbox" ? `row:${c.topic}` : c.id });
    if (to === "inbox" && !c.cards) reveal(c.id);
    showLanded(to === "inbox" && c.cards ? c.cards.map((x) => x.id) : [c.id]);
    tell(word, true);
  }

  // ---------------------------------------------------------------- The Operator's hand in Inbox

  const placeName = (to) => ({ later: "Later", alone: "on its own" })[to] ?? `“${topics().find((g) => g.id === to)?.name}”`;
  /** Puts cards in a topic, in Later or alone; `made` is the name of a new topic. */
  function placeIn(ids, to, made = "") {
    const next = nextTo(ids);
    const [c] = model.place(ids, to === "alone" ? null : to, made);
    if (!c) return;
    const where = placeName(made ? c.topic : to);
    const what = ids.length > 1 ? `${ids.length} cards are` : `${named(c)} is`;
    Object.assign(S, { open: null, picked: [], focus: S.keys && next ? next : c.id });
    showLanded(ids);
    tell(`${what} ${to === "alone" ? where : `in ${where}`} now. The agent leaves ${ids.length > 1 ? "them" : "it"} there.`, true);
  }
  function takeBack(ids) {
    const next = nextTo(ids);
    model.takeBack(ids);
    const c = model.find(ids[0]);
    Object.assign(S, { open: null, picked: [], focus: S.keys && next ? next : c.id });
    showLanded(ids);
    tell(`${named(c)} is ${model.topicOf(c) ? `back in “${model.topicOf(c).name}”` : "out of Later, on its own"}.`, true);
  }
  function topicReady(id, before) {
    if (!id) return;
    const c = model.topicToReady(id, before);
    Object.assign(S, { open: null, focus: c.id, landed: [c.id], groups: S.groups.filter((x) => x !== id) });
    tell(`${named(c)} is Ready as one Plan of ${model.plural(c.cards.length, "step", "steps")}. Every note is kept.`, true);
  }
  function closeAll(list) {
    if (!list.length) return;
    const n = (kind) => list.filter((c) => c.mark.kind === kind).length;
    const says = [n("duplicate") && model.plural(n("duplicate"), "duplicate", "duplicates"), n("built") && `${n("built")} already built`].filter(Boolean).join(", ");
    const ids = list.map((c) => c.id);
    model.confirmMarks(ids);
    Object.assign(S, { open: null, picked: [], groups: S.groups.filter((x) => x !== "close"), landed: ids });
    tell(`${model.plural(ids.length, "card is", "cards are")} done: ${says}.`, true);
  }
  function sortNow() {
    const told = model.sort();
    if (!told) return tell("Nothing is new since the last sort.");
    Object.assign(S, { open: null, hover: null, groups: S.groups.filter((x) => x !== "new") });
    showLanded(told.cards.map((c) => c.id));
    const into = told.cards.length - told.alone - told.cards.filter((c) => c.mark).length;
    tell(`An agent sorted ${model.plural(told.cards.length, "note", "notes")}: ${[into && `${into} into topics that were there`, told.alone && `${told.alone} on ${told.alone > 1 ? "their" : "its"} own`].filter(Boolean).join(", ")}.`, true);
  }
  function endRename(keep) {
    const id = S.renames;
    const name = frame.querySelector('[data-field="topic"]')?.value.trim();
    Object.assign(S, { renames: null, focus: `row:${id}` });
    if (keep) model.rename(id, name);
  }

  function land(draft) {
    const c = model.add(draft);
    Object.assign(S, { box: null, choose: null, draft: null, focus: c.id, landed: [c.id] });
    reveal(c.id);
    tell(`Your note is in Inbox. An agent sorts it some minutes after your last one.`, true);
  }

  function goTo(session) {
    if (!win.sessionOf(session)) return tell("Its session has ended: a new one starts in the Task's checkout.");
    Object.assign(S, { place: "room", session, view: true, open: null, hover: null, menu: null });
  }

  /** The commands of a card; each gets the card it is for. */
  const cardActs = {
    open: (c) => Object.assign(S, { open: c.id, mode: "read" }),
    ready: (c) => moveTo([c.id], "ready"),
    inbox: (c) => moveTo([c.id], "inbox"),
    hand: (c) => moveTo([c.id], "done"),
    accept: (c) => moveTo([c.id], "done"),
    up: (c) => model.shift(c.id, -1),
    down: (c) => model.shift(c.id, 1),
    edit: (c) => Object.assign(S, { open: c.id, mode: "edit" }),
    back: (c) => Object.assign(S, { open: c.id, mode: "back" }),
    read: () => (S.mode = "read"),
    pick: (c) => flip(c.id),
    topic: (c) => (S.choose = { of: "topic", ids: [c.id], query: "", at: 0 }),
    later: (c) => placeIn([c.id], "later"),
    now: (c) => takeBack([c.id]),
    session: (c) => goTo(c.task?.session),
    answer: (c) => goTo(c.task?.session),
    putback: (c) => {
      model.putBack(c.id);
      Object.assign(S, { open: null, focus: c.id });
      reveal(c.id);
      showLanded([c.id]);
      tell(`${named(c)} is back in Inbox.`, true);
    },
    twin: (c) => Object.assign(S, { open: c.mark.of, focus: c.mark.of }),
    confirm: (c) => {
      const [name, next] = [named(c), nextTo([c.id])];
      const kind = c.mark.kind;
      model.confirmMarks([c.id]);
      Object.assign(S, { open: null, landed: [c.id], focus: S.keys && next ? next : c.id });
      tell(kind === "built" ? `${name} is done: it was built.` : `${name} is done: its words went to the card that stays.`, true);
    },
    refuse: (c) => {
      model.refuseMark(c.id);
      S.open = null;
      showLanded([c.id]);
      tell(`It stays in Inbox as your note${model.topicOf(c) ? `, in “${model.topicOf(c).name}”` : ", on its own"}, and no agent marks it again.`, true);
    },
    save: (c) => {
      const value = (name) => frame.querySelector(`.cb-full [data-field="${name}"]`)?.value.trim();
      model.edit(c.id, { title: value("title"), text: value("text"), goal: value("goal"), done: value("done") });
      S.mode = "read";
    },
    sendback: (c) => {
      const words = frame.querySelector('.cb-full [data-field="back"]').value.trim();
      if (!words) return; // the field keeps the keys until it says something
      model.sendBack(c.id, words);
      Object.assign(S, { open: null, mode: "read", landed: [c.id], focus: c.id });
      tell(`${named(c)} is In work again, with your words as the next prompt.`, true);
    },
  };

  /** The commands of a group's row; each gets the group. */
  const rowActs = {
    flip: (g) => flipGroup(g.id),
    planready: (g) => topicReady(g.id),
    rename: (g) => (S.renames = g.id),
    topic: (g) => (S.choose = { of: "topic", ids: g.cards.map((c) => c.id), row: g.id, query: "", at: 0 }),
    later: (g) => placeIn(g.cards.map((c) => c.id), "later"),
    closeall: (g) => closeAll(g.cards),
    sortnow: () => sortNow(),
  };

  const acts = {
    new: () => (S.box = S.draft ?? { project: S.place === "room" ? win.sessionOf(S.session).project : S.project || data.current, title: "", text: "" }),
    savenote: () => (S.box.text.trim() || S.box.title.trim()) && land(S.box),
    project: () => (S.choose = { of: S.box ? "box" : "card", query: "", at: 0 }),
    chips: () => (S.choose = { of: "chips", query: "", at: 0 }),
    close: () => close(),
    undo: () => {
      model.undo();
      Object.assign(S, { toast: null, open: null, renames: null, picked: S.picked.filter(model.find) });
    },
    unpick: () => (S.picked = []),
    merge: () => merged(false),
    plan: () => merged(true),
    readyall: () => moveTo(S.picked, "ready"),
    topicall: () => (S.choose = { of: "topic", ids: [...S.picked], query: "", at: 0 }),
    confirmall: () => closeAll(S.picked.map(model.find)),
  };

  function merged(asPlan) {
    const n = S.picked.length;
    const c = model.merge(S.picked, asPlan);
    Object.assign(S, { picked: [], focus: c.id, landed: [c.id] });
    tell(`${n} cards are one ${asPlan ? "Plan" : "card"}: an agent shapes it next.`, true);
  }

  function flip(id) {
    const c = model.find(id);
    if (!model.beforeWork(c)) return tell("Only cards of Inbox and Ready go together: work has not started on them.");
    S.picked = S.picked.includes(id) ? S.picked.filter((x) => x !== id) : [...S.picked, id];
  }

  /** Runs a command, for the card it was pressed on, else for the open one. */
  function act(name, id) {
    const c = model.find(id ?? S.menu?.id ?? S.open ?? S.focus);
    S.menu = null;
    if (acts[name]) acts[name]();
    else if (c) {
      S.focus = c.id;
      cardActs[name](c);
    }
    render();
  }
  /** Runs a command of a group's row. */
  function rowAct(name, id) {
    const g = groupOfId(id);
    Object.assign(S, { menu: null, open: null, hover: null, focus: `row:${id}` });
    if (g) rowActs[name](g);
    render();
    if (name === "flip") onScreen(S.focus)?.closest(".cb-group").scrollIntoView({ block: "nearest" }), onScreen(S.focus)?.scrollIntoView({ block: "nearest" });
  }

  /** Closes what lies on top. */
  function close() {
    if (S.choose) S.choose = null;
    else if (S.renames) endRename(false);
    else if (S.menu) S.menu = null;
    else if (S.box) [S.draft, S.box] = [S.box, null];
    else if (S.open && S.mode !== "read") S.mode = "read";
    else if (S.open) Object.assign(S, { open: null, hover: null });
    else if (S.picked.length) S.picked = [];
    else return false;
    return true;
  }

  function choose(at) {
    const picked = choices()[at];
    const { of, ids } = S.choose;
    S.choose = null;
    if (of === "topic") placeIn(ids, picked.value, picked.made);
    else if (of === "box") S.box.project = picked.value;
    else if (of === "chips") narrow({ project: picked.value });
    else model.edit(S.open, { project: picked.value });
    render();
  }

  // ---------------------------------------------------------------- The mouse

  let drag = null; // a press on a card or on a topic's row, and then its drag
  let dragged = false;
  let rest; // the pointer rests on a card for this long before it shows, as in the Agents tree

  frame.addEventListener("click", (ev) => {
    if (dragged) return (dragged = false);
    const t = ev.target;
    const on = (attr) => t.closest(`[data-${attr}]`);
    S.keys = false;
    S.hover = null;
    if (S.renames) {
      if (on("field")) return;
      endRename(true); // a click beside the field keeps the name, and does nothing else
      return render();
    }
    if (on("choose")) return choose(Number(on("choose").dataset.choose));
    const row = on("row")?.dataset.row;
    if (row && on("act")) return rowAct(on("act").dataset.act, row);
    if (S.menu?.row && on("act")) return rowAct(on("act").dataset.act, S.menu.row);
    if (row) return rowAct("flip", row);
    if (on("viewrow")) return (S.viewGroups = S.viewGroups.includes(on("viewrow").dataset.viewrow) ? S.viewGroups.filter((x) => x !== on("viewrow").dataset.viewrow) : [...S.viewGroups, on("viewrow").dataset.viewrow]), render();
    if (on("act")) return on("act").disabled || act(on("act").dataset.act, (on("id") ?? on("of"))?.dataset[on("id") ? "id" : "of"]);
    if (t.matches("[data-dismiss]")) return close(), render();
    if (on("say")) return tell(on("say").dataset.say), layer();
    if (on("place")) return go(on("place").dataset.place);
    if (on("session")) return goTo(on("session").dataset.session), render();
    if (on("project")) return narrow({ project: on("project").dataset.project, open: null }), render();
    if (t.closest("[data-fold-agents]")) return (S.agents = !S.agents), render();
    if (t.closest("[data-fold-cards]")) return (S.view = !S.view), render();
    const card = on("id");
    if (card && (ev.ctrlKey || ev.metaKey)) return (S.focus = card.dataset.id), flip(card.dataset.id), render();
    if (card) return Object.assign(S, { focus: card.dataset.id, open: S.open === card.dataset.id ? null : card.dataset.id, mode: "read" }), render();
    if (S.open && !t.closest(".cb-full")) return (S.open = null), render();
  });

  frame.addEventListener("contextmenu", (ev) => {
    const el = ev.target.closest(".window [data-id], .window [data-row]");
    if (!el || ev.target.closest("input")) return;
    ev.preventDefault();
    const o = frame.getBoundingClientRect();
    const { id, row } = el.dataset;
    Object.assign(S, { focus: id ?? `row:${row}`, open: null, hover: null, menu: { ...(id ? { id } : { row }), at: 0, x: ev.clientX - o.left, y: ev.clientY - o.top } });
    render();
  });

  frame.addEventListener("pointerover", (ev) => {
    const item = ev.target.closest("[role=menuitem]");
    if (item && S.menu) {
      S.menu.at = Number(item.dataset.i);
      item.parentElement.querySelectorAll("[role=menuitem]").forEach((el) => el.classList.toggle("selected", el === item));
    }
    const id = ev.target.closest(".window [data-id]")?.dataset.id ?? null;
    if (id === S.over) return;
    S.over = id;
    clearTimeout(rest);
    if (S.open || drag?.ghost) return;
    const showIt = () => ((S.hover = id), layer(keyHolder()));
    if (!id || S.hover) showIt();
    else rest = setTimeout(showIt, 350);
  });
  frame.addEventListener("pointerleave", () => {
    clearTimeout(rest);
    S.over = null;
    if (S.hover) (S.hover = null), layer(keyHolder());
  });

  frame.addEventListener("pointerdown", (ev) => {
    const el = ev.target.closest(".cb-card, .cb-group.topic .cb-row");
    clearTimeout(rest);
    if (S.hover) (S.hover = null), layer();
    if (el && ev.button === 0 && !ev.target.closest("button, input")) drag = { el, id: el.dataset.id, row: el.dataset.row, x: ev.clientX, y: ev.clientY };
  });

  /** Where a drop would go: a group of Inbox that takes the card, else a column that takes what is dragged. */
  function dropAt(x, y) {
    const under = document.elementFromPoint(x, y);
    const group = under?.closest(".cb-group:is(.topic, .later)");
    if (group && drag.places && !drag.ids.every((id) => model.groupOf(model.find(id)) === group.dataset.group)) return { el: group, group: group.dataset.group };
    const el = under?.closest("[data-col]");
    return el && drag.may.includes(el.dataset.col) ? { el, col: el.dataset.col } : null;
  }
  window.addEventListener("pointermove", (ev) => {
    if (!drag || drag.off) return;
    if (!drag.ghost) {
      if (Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < 5) return;
      const c = drag.id && model.find(drag.id);
      if (c && model.fixed(c)) {
        drag.off = dragged = true;
        tell(`${named(c)} does not move by hand. ${model.fixed(c)}`);
        return layer();
      }
      beginDrag(c);
    }
    const o = frame.getBoundingClientRect();
    Object.assign(drag.ghost.style, { left: `${ev.clientX - o.left - drag.dx}px`, top: `${ev.clientY - o.top - drag.dy}px` });
    drag.to = dropAt(ev.clientX, ev.clientY);
    frame.querySelectorAll(".drop").forEach((el) => el.classList.remove("drop"));
    frame.querySelectorAll(".cb-gap").forEach((el) => el.remove());
    drag.before = null;
    if (!drag.to) return;
    drag.to.el.classList.add("drop");
    if (drag.to.col !== "ready") return;
    const list = drag.to.el.querySelector("[data-drop]");
    const next = [...list.querySelectorAll(".cb-card")].find((el) => el.dataset.id !== drag.id && ev.clientY < el.getBoundingClientRect().top + el.offsetHeight / 2);
    drag.before = next?.dataset.id ?? null;
    const gap = Object.assign(document.createElement("i"), { className: "cb-gap" });
    next ? next.before(gap) : list.append(gap);
  });

  function beginDrag(c) {
    const { el } = drag;
    const r = el.getBoundingClientRect();
    S.open = null;
    layer();
    drag.ids = !c ? [] : S.picked.includes(c.id) ? [...S.picked] : [c.id];
    drag.may = c ? model.mayGo(c) : ["ready"];
    drag.places = c && drag.ids.every((id) => model.mayPlace(model.find(id)));
    Object.assign(drag, { dx: drag.x - r.left, dy: drag.y - r.top, ghost: el.cloneNode(true) });
    drag.ghost.classList.add("cb-ghost");
    drag.ghost.style.width = `${r.width}px`;
    const many = c ? drag.ids.length : groupOfId(drag.row).cards.length;
    if (many > 1) drag.ghost.insertAdjacentHTML("beforeend", `<span class="cb-many">${many}</span>`);
    layerOf().append(drag.ghost);
    el.classList.add("dragging");
    frame.classList.add("in-drag");
    frame.querySelectorAll("[data-col]").forEach((col) => col.classList.toggle("may", drag.may.includes(col.dataset.col)));
  }

  window.addEventListener("pointerup", () => {
    const d = drag;
    drag = null;
    if (!d?.ghost) return d?.off && setTimeout(() => (dragged = false), 0);
    dragged = true;
    setTimeout(() => (dragged = false), 0);
    frame.classList.remove("in-drag");
    S.keys = false;
    const c = d.id && model.find(d.id);
    if (d.to?.group) placeIn(d.ids, d.to.group);
    else if (d.to && d.row) topicReady(d.row, d.before);
    else if (d.to && c.mark) cardActs.confirm(c);
    else if (d.to) moveTo(d.ids, d.to.col, d.before);
    render();
  });

  // ---------------------------------------------------------------- The fields

  frame.addEventListener("input", (ev) => {
    const { field } = ev.target.dataset;
    const value = ev.target.value;
    if (field === "filter") {
      narrow({ query: value });
      frame.querySelector(".cb-board").innerHTML = draw.board(S);
      fitHits();
    } else if (field === "choose") {
      Object.assign(S.choose, { query: value, at: 0 });
      layer({ field, from: ev.target.selectionStart, to: ev.target.selectionEnd });
    } else if (S.box && field in S.box) {
      S.box[field] = value;
      layerOf().querySelector('[data-act="savenote"]').disabled = !(S.box.text.trim() || S.box.title.trim());
    }
  });

  // ---------------------------------------------------------------- The keys

  function go(to) {
    Object.assign(S, { place: to, open: null, hover: null, menu: null });
    render();
  }

  /** booster's own commands, by the physical key, so that they hold with a Cyrillic layout. */
  const commands = {
    KeyN: () => act("new"),
    KeyB: () => go("board"),
    KeyO: () => go("overview"),
    KeyJ: () => win.firstWaiting() && (goTo(win.firstWaiting().id), render()),
    Digit1: () => ((S.agents = !S.agents), render()),
    Digit5: () => ((S.view = !S.view), render()),
  };

  /** The card next to this one in a direction, as the eye finds it: in the column first, then in the one beside it. */
  function beside(from, key) {
    const a = from.getBoundingClientRect();
    const others = [...frame.querySelectorAll(".cb-board :is(.cb-card, .cb-row)")].filter((el) => el !== from).map((el) => ({ el, r: el.getBoundingClientRect() }));
    const mid = (r) => r.top + r.height / 2;
    if (key === "ArrowUp" || key === "ArrowDown") {
      const down = key === "ArrowDown";
      const line = others.filter(({ r }) => r.left < a.right - 4 && r.right > a.left + 4 && (down ? r.top >= a.bottom - 2 : r.bottom <= a.top + 2));
      return line.sort((x, y) => (down ? x.r.top - y.r.top : y.r.bottom - x.r.bottom))[0]?.el;
    }
    const right = key === "ArrowRight";
    const ahead = others.filter(({ r }) => (right ? r.left >= a.right - 4 : r.right <= a.left + 4));
    const edge = right ? Math.min(...ahead.map(({ r }) => r.left)) : Math.max(...ahead.map(({ r }) => r.left));
    return ahead.filter(({ r }) => Math.abs(r.left - edge) < 8).sort((x, y) => Math.abs(mid(x.r) - mid(a)) - Math.abs(mid(y.r) - mid(a)))[0]?.el;
  }

  function focusCard(el) {
    if (!el) return;
    S.focus = el.dataset.id ?? `row:${el.dataset.row}`;
    S.keys = true;
    if (S.open) return Object.assign(S, { open: el.dataset.id ?? null, mode: "read" }), render({ card: S.focus });
    frame.querySelectorAll('.cb-board [tabindex="0"]').forEach((x) => (x.tabIndex = -1));
    el.tabIndex = 0;
    el.focus();
    el.scrollIntoView({ block: "nearest" });
    S.hover = el.dataset.id ?? null;
    layer({ card: S.focus });
  }

  /** Alt+Shift and an arrow moves the card, as it moves a row of the Projects view. */
  function moveByKeys(key, c) {
    S.keys = true;
    const ids = S.picked.length ? S.picked : [c.id];
    if (model.fixed(c)) tell(`${named(c)} does not move by hand. ${model.fixed(c)}`);
    else if (c.at === "ready" && key === "ArrowUp") model.shift(c.id, -1);
    else if (c.at === "ready" && key === "ArrowDown") model.shift(c.id, 1);
    else if (c.mark && key === "ArrowRight") return act("open", c.id); // it has no yes yet: the card asks what the agent found
    else if (c.at === "inbox" && key === "ArrowRight") moveTo(ids, "ready");
    else if (c.at === "ready" && key === "ArrowLeft") moveTo(ids, "inbox");
    else if (c.result && key === "ArrowRight") moveTo([c.id], "done");
    S.hover = null;
    render();
  }

  function keysOfList(ev, count, enter) {
    const list = S.choose ?? S.menu;
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") list.at = (list.at + (ev.key === "ArrowDown" ? 1 : count - 1)) % count;
    else if (ev.key === "Enter" && count) return enter(list.at), true;
    else return false;
    layer(keyHolder());
    return true;
  }

  /** What the keys go to first: the top of Inbox. */
  const FIRST = ".cb-board :is(.cb-row, .cb-card)";
  /** The command of a key on a group's row. */
  function keysOfRow(ev) {
    if (ev.key === "Enter" || ev.key === " ") return "flip";
    if (ev.altKey && ev.shiftKey && ev.key === "ArrowRight") return "planready";
    return { F2: "rename", KeyT: "topic", KeyL: "later" }[ev.code];
  }

  function onKey(ev) {
    if (ev.ctrlKey && ev.shiftKey && commands[ev.code]) return commands[ev.code](), true;
    if (ev.key === "Escape") {
      const field = document.activeElement?.dataset.field;
      if (field === "filter" && !S.choose) return narrow({ query: "" }), (S.keys = true), render({ card: S.focus }), true;
      const had = close();
      S.keys = true;
      S.hover = null;
      render({ card: S.focus });
      return had;
    }
    if (S.choose) return keysOfList(ev, choices().length, choose);
    if (S.menu) {
      const entries = menuEntries();
      return keysOfList(ev, entries.length, (i) => ((S.keys = true), S.menu.row ? rowAct(entries[i][0], S.menu.row) : act(entries[i][0], S.menu.id)));
    }
    if (S.renames) return ev.key === "Enter" ? (endRename(true), (S.keys = true), render({ card: S.focus }), true) : false;
    if (S.box) return ev.ctrlKey && ev.key === "Enter" ? (act("savenote"), true) : false;
    if (S.place !== "board") return false;

    const inField = document.activeElement?.matches("input, textarea");
    const c = model.find(S.open ?? S.focus);
    if (ev.ctrlKey && ev.key === "Enter" && c) return act(S.mode === "edit" ? "save" : S.mode === "back" ? "sendback" : "session", c.id), true;
    if (inField) return ev.key === "ArrowDown" && document.activeElement.dataset.field === "filter" ? (focusCard(frame.querySelector(FIRST)), true) : false;
    if (ev.ctrlKey && ev.code === "KeyZ") return act("undo"), true;
    const row = !S.open && S.focus?.startsWith("row:") && onScreen(S.focus) ? S.focus.slice(4) : null;
    if (row && !ev.ctrlKey) {
      const name = keysOfRow(ev);
      if (name && draw.rowMenuOf(groupOfId(row), S).some(([act]) => act === name)) return (S.keys = true), rowAct(name, row), true;
      if (ev.key === "ContextMenu" || (ev.shiftKey && ev.key === "F10")) return (S.menu = { row, at: 0 }), render(), true;
    }
    const arrow = ev.key.startsWith("Arrow");
    if (arrow && ev.altKey && ev.shiftKey && c) return moveByKeys(ev.key, c), true;
    if (arrow) {
      const from = onScreen(S.open ?? S.focus);
      if (S.open && (ev.key === "ArrowLeft" || ev.key === "ArrowRight")) return false;
      focusCard(from ? beside(from, ev.key) : frame.querySelector(FIRST));
      return true;
    }
    const places = S.picked.length ? S.picked : c ? [c.id] : [];
    if (places.length && places.every((id) => model.mayPlace(model.find(id))) && !ev.ctrlKey && !ev.altKey && (ev.code === "KeyT" || ev.code === "KeyL")) {
      Object.assign(S, { keys: true, hover: null });
      if (ev.code === "KeyT") S.choose = { of: "topic", ids: places, query: "", at: 0 };
      else places.every((id) => model.find(id).later) ? takeBack(places) : placeIn(places, "later");
      return render({ card: S.focus }), true;
    }
    const onCard = document.activeElement?.matches(".cb-card");
    if (onCard && ev.key === "Enter") return act("open", S.focus), true;
    if (onCard && ev.key === " ") return (S.hover = null), flip(S.focus), render({ card: S.focus }), true;
    if (onCard && (ev.key === "ContextMenu" || (ev.shiftKey && ev.key === "F10"))) return Object.assign(S, { hover: null, menu: { id: S.focus, at: 0 } }), render(), true;
    return false;
  }
  document.addEventListener("keydown", (ev) => onKey(ev) && ev.preventDefault());

  // ---------------------------------------------------------------- The switches above the window

  document.querySelector(".bg-switches").addEventListener("click", (ev) => {
    const d = ev.target.closest("button")?.dataset;
    if (!d) return;
    if (d.show) return show(d.show);
    if (d.play) return play(d.play);
    const [name, value] = d.set.split(":");
    S[name] = value;
    if (name === "source") return show("full");
    if (name === "opening" && value === "one") S.groups = S.groups.slice(-1);
    narrow({ hover: null });
    render();
  });

  /** The agents' part, one step for each press. */
  function play(step) {
    Object.assign(S, { place: "board", menu: null, hover: null, renames: null });
    if (step === "sort") return sortNow(), render();
    const c = model[step](S.open ?? S.focus);
    Object.assign(S, { open: null, focus: c?.id ?? S.focus });
    if (c) reveal(c.id), (S.landed = [c.id]);
    if (step === "shape") tell(c ? `An agent shaped ${named(c)}: it has a title, a goal and a Done when now.` : "Every note in Inbox is shaped.", !!c);
    else tell(c ? `A worker took ${named(c)}: it is In work, with its session in the Agents tree.` : "Ready is empty, so no agent starts anything.", !!c);
    render();
  }

  if (asked.has("only")) document.body.dataset.only = "";
  show(pick("state", Object.keys(STATES).map((id) => [id])));
})();
