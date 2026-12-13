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
  // The open points. The first of each is the recommended one.
  const FORMS = [["hover", "Hover, and a click keeps it"], ["popup", "Popup"], ["panel", "Side panel"]];
  const MARKS = [["name", "Name"], ["colour", "Colour mark"], ["lanes", "Lanes"]];
  const LINES = [["two", "Two lines"], ["one", "One line"]];

  const asked = new URLSearchParams(location.search);
  const pick = (name, options, first = options[0]) => (options.map(([id]) => id).includes(asked.get(name)) ? asked.get(name) : first[0]);
  const sources = Object.keys(SOURCES).map((id) => [id]);
  const S = { source: pick("data", sources), theme: pick("theme", THEMES), width: pick("width", WIDTHS, WIDTHS[1]), form: pick("card", FORMS), mark: pick("projects", MARKS), lines: pick("lines", LINES), state: "full" };
  /** What the window shows; every state of the mockup starts from this. */
  const fresh = () => ({ place: "board", session: null, agents: true, view: false, project: "", query: "", picked: [], focus: null, open: null, mode: "read", hover: null, menu: null, box: null, choose: null, toast: null, landed: null });

  const frame = document.getElementById("frame");
  let data, model, draw, win;
  function load() {
    data = structuredClone(SOURCES[S.source]);
    model = window.cardsModel(data);
    draw = window.cardsDraw({ esc, ic, model, projects: data.projects });
    win = window.cardsFrame({ esc, ic, data, model, draw });
    Object.assign(S, fresh());
  }

  // ---------------------------------------------------------------- The states to look at

  const inbox = (is) => model.inColumn("inbox").find(is);
  const first = (column, is = () => true) => model.inColumn(column).find(is);
  const openCard = (c, mode = "read") => c && Object.assign(S, { focus: c.id, open: c.id, mode });
  /** Raw notes that say parts of one thing; any three of one Project where the cards are not the invented ones. */
  const together = () => data.together ?? model.inColumn("inbox").filter((c) => model.isRaw(c) && c.project === data.current).slice(0, 3).map((c) => c.id);
  const STATES = {
    full: ["The full Board", "Every Project's cards, the newest first in Inbox. Rest the pointer on a card to read it whole; a click keeps it open. A raw note has an outline, and a card that an agent shaped is solid with a bold title.", () => {}],
    one: ["One Project", "A chip narrows the Board to one Project, and the name leaves the cards. The list in the New note box then starts with this Project.", () => (S.project = data.current)],
    empty: ["An empty Board", "The first day: each column says what fills it.", () => model.clear()],
    write: ["A note, as it is written", "Ctrl+Shift+N from any place, or Note in the top bar. The box opens on the text, with the Project of the screen; Shift+Tab goes to the title, then to the Project.", () => (S.box = { project: data.current, title: "", text: "a guest with a trailer asked where to leave it, we never say it on the page" })],
    project: ["Its Project", "The Project is a button of the box, and its list takes what you type, as the code room's checkout picker does.", () => Object.assign(S, { box: { project: data.current, title: "Where a trailer can stay", text: "a guest asked where to leave it, we never say it on the page" }, choose: { of: "box", query: "", at: 0 } })],
    landed: ["It lands in Inbox", "The note is the first card of Inbox, in your words. The line at the foot takes it back.", () => land({ project: data.current, title: "", text: "a guest with a trailer asked where to leave it, we never say it on the page" })],
    shaped: ["A shaped card", "The agent added a title, a goal and a Done when; your words stay under them.", () => openCard(inbox((c) => c.shaped && !c.mark && !c.plan))],
    approve: ["Say yes to it", "Three ways from Inbox to Ready. Drag the card to Ready; or right click it and choose Move to Ready; or press Alt+Shift+Right on it (arrow keys go from card to card). Only Ready takes the card: In work and For you stay dim while you drag.", () => {
      const c = inbox((x) => x.shaped && !x.mark && !x.plan);
      if (c) Object.assign(S, { focus: c.id, menu: { id: c.id, at: 1 } });
    }],
    work: ["In work", "What each agent does now, on the card; the button at its foot, or Ctrl+Enter, goes to the session. A card here does not move by hand: try to drag one.", () => openCard(first("work"))],
    question: ["A question waits", "The question stands on the card in For you. Answer goes to the session, where the question is open.", () => openCard(first("you", (c) => c.ask?.options) ?? first("you", (c) => c.ask))],
    result: ["A result waits", "Accept takes the card to Done. Send back asks what is missing, and the agent gets it as its next prompt.", () => openCard(first("you", (c) => c.result))],
    picked: ["Several picked", "Ctrl+click, or Space on a card, picks it. Merge into one card keeps every note; Make one Plan does the same for work with steps.", () => {
      Object.assign(S, { picked: together(), focus: together().at(-1) });
    }],
    merged: ["Merged into one", "One card with all the notes; an agent gives it a title and a goal next (the button above plays that).", () => {
      if (together().length > 1) openCard(model.merge(together(), false));
    }],
    found: ["A duplicate, or built", "An agent found that the work exists. Nothing closes before you say so: Close it, or Keep it.", () => openCard(inbox((c) => c.mark?.kind === "duplicate"))],
    overview: ["The Overview", "Today's Board, as it is, under its new name in the tree and in the top bar (Ctrl+Shift+O).", () => (S.place = "overview")],
    room: ["Beside a session", "The Notes view becomes the Cards view: the Project's cards in one list, what waits for you first. The card of the session on the screen is marked.", () => {
      const s = win.sessionOf("h-calendar") ?? data.sessions[0];
      if (s) Object.assign(S, { place: "room", session: s.id, view: true });
    }],
  };

  function show(state) {
    load();
    S.state = state;
    STATES[state][2]();
    render();
    // In a narrow window the columns stand under one another: the card that the state is about comes into view.
    const about = S.focus && frame.querySelector(`.cb-card[data-id="${S.focus}"]`);
    if (about) about.scrollIntoView({ block: "nearest" }), render();
  }

  // ---------------------------------------------------------------- The page round the window

  const pressed = (attr, id, on, title) => `<button type="button" data-${attr}="${id}" aria-pressed="${on}">${title}</button>`;
  function page() {
    document.documentElement.dataset.theme = S.theme;
    const choice = (id, label, name, options) => (document.getElementById(id).innerHTML = `<span>${label}</span>${options.map(([value, title]) => pressed("set", `${name}:${value}`, S[name] === value, title)).join("")}`);
    document.getElementById("states").innerHTML = `<span>Show</span>${Object.entries(STATES).map(([id, [title]]) => pressed("show", id, S.state === id, title)).join("")}`;
    document.getElementById("caption").textContent = STATES[S.state][1];
    const best = (options) => options.map(([id, title], i) => [id, i === 0 ? `${title} <small>recommended</small>` : title]);
    choice("forms", "How a card opens", "form", best(FORMS));
    choice("marks", "Its Project", "mark", best(MARKS));
    choice("lines", "A card in Inbox", "lines", best(LINES));
    choice("widths", "The window", "width", WIDTHS);
    choice("themes", "The theme", "theme", THEMES);
    if (sources.length > 1) choice("sources", "The cards", "source", sources.map(([id]) => [id, id === "yours" ? "Yours" : "Invented"]));
    document.getElementById("sources").hidden = sources.length < 2;
    document.getElementById("agents-part").innerHTML = `<span>Play an agent</span><button type="button" data-play="shape">Shape a note</button><button type="button" data-play="start">Start the first Ready card</button>`;
    const [id, , height] = WIDTHS.find(([x]) => x === S.width);
    Object.assign(frame.style, { width: `${id}px`, height: `${height}px` });
  }

  // ---------------------------------------------------------------- The window

  function boardPlace() {
    const { all, each } = model.chips();
    const chip = (name, title, n) => `<button type="button" data-project="${esc(name)}" aria-pressed="${S.project === name}">${name && S.mark === "colour" ? draw.tile(name) : ""}${esc(title)} <span class="count">${n}</span></button>`;
    return `<section class="cb-place" aria-label="The Board">
      <div class="cb-bar"><label class="filter">${ic("search")}<span class="visually-hidden">Filter the cards</span><input type="text" data-field="filter" value="${esc(S.query)}" placeholder="Type to filter the cards" autocomplete="off" spellcheck="false"></label>
        <div class="cb-chips" role="group" aria-label="Show the cards of">${all ? chip("", "All", all) : ""}${each.map((c) => chip(c.name, c.name, c.count)).join("")}<button type="button" class="rest" data-act="chips" hidden></button></div></div>
      <div class="cb-split"><div class="cb-board">${draw.board(S)}</div>${S.form === "panel" && S.open ? `<aside class="cb-full panel" tabindex="-1" role="dialog" aria-label="The card" data-of="${S.open}">${draw.full(model.find(S.open), { mode: S.mode, keeps: true })}</aside>` : ""}</div>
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
    frame.querySelectorAll(scrollers).forEach((el, i) => (el.scrollTop = tops.get(el.className + (el.ariaLabel ?? i)) ?? 0));
    fitChips();
    layer(held);
    S.landed = null;
  }

  /** What has the keys, in words that outlive a drawing. */
  function keyHolder() {
    const el = document.activeElement;
    if (!frame.contains(el)) return null;
    if (el.dataset.field) return { field: el.dataset.field, from: el.selectionStart, to: el.selectionEnd };
    return el.dataset.id ? { card: el.dataset.id } : null;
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
  /** The row or the card of an id on the screen; the Board's own before the Cards view's. */
  const onScreen = (id) => [...frame.querySelectorAll(`.window [data-id="${CSS.escape(id)}"]`)].find((el) => el.offsetParent);

  function layer(held) {
    if (S.open && S.toast?.undo) S.toast = null; // a word never lies over an open card's buttons; Ctrl+Z still undoes
    const shown = S.open && !(S.form === "panel" && S.place === "board") ? S.open : !S.open && S.form === "hover" && !S.menu && !S.box ? S.hover : null;
    const c = shown && model.find(shown);
    const keeps = !!S.open;
    const popup = keeps && S.form === "popup";
    const whole = c ? `<article class="cb-full ${popup ? "middle-card" : "float"} ${keeps ? "" : "passing"}" ${keeps ? 'tabindex="-1" role="dialog"' : 'role="tooltip"'} aria-label="The card" data-of="${c.id}">${draw.full(c, { mode: S.mode, keeps })}</article>` : "";
    layerOf().innerHTML = `${popup ? `<div class="modal-overlay" data-dismiss>${whole}</div>` : whole}${S.menu ? menu() : ""}${S.box ? noteBox() : ""}${S.choose ? chooser() : ""}${S.toast ? `<div class="cb-toast" role="status"><span>${esc(S.toast.text)}</span>${S.toast.undo ? `<button class="btn sm" type="button" data-act="undo" title="Ctrl+Z">${ic("undo")}Undo</button>` : ""}</div>` : ""}`;
    place(c, popup);
    giveKeys(held);
  }

  const keepIn = (at, size, room) => Math.max(8, Math.min(at, room - size - 8));
  /** Puts each part of the layer beside what it belongs to, whole inside the window. */
  function place(c, popup) {
    const origin = frame.getBoundingClientRect();
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left - origin.left, right: r.right - origin.left, top: r.top - origin.top, bottom: r.bottom - origin.top };
    };
    const put = (el, x, y) => Object.assign(el.style, { left: `${keepIn(x, el.offsetWidth, frame.clientWidth)}px`, top: `${keepIn(y, el.offsetHeight, frame.clientHeight)}px` });
    const float = layerOf().querySelector(".cb-full.float");
    const from = c && onScreen(c.id);
    if (float && !popup) {
      const r = from ? box(from) : { left: 400, right: 400, top: 120 };
      const right = r.right + 8;
      put(float, right + float.offsetWidth + 8 <= frame.clientWidth ? right : r.left - float.offsetWidth - 8 >= 8 ? r.left - float.offsetWidth - 8 : right, r.top);
    }
    const list = layerOf().querySelector(".cb-menu");
    if (list) {
      const r = onScreen(S.menu.id) && box(onScreen(S.menu.id));
      put(list, S.menu.x ?? (r ? r.left + 24 : 400), S.menu.y ?? (r ? r.bottom - 8 : 200));
    }
    const choose = layerOf().querySelector(".cb-choose");
    const by = choose && frame.querySelector({ box: ".cb-box .cb-project", card: ".cb-full .cb-project", chips: ".cb-chips .rest" }[S.choose.of]);
    if (by) put(choose, box(by).left, box(by).bottom + 4);
  }

  /** The keys go to what lies on top; with nothing there, to the card that had them. */
  function giveKeys(held) {
    const field = (name, root = frame) => root.querySelector(`[data-field="${name}"]`);
    const el = S.choose ? field("choose") : S.menu ? layerOf().querySelector(".cb-menu") : S.box ? field(held?.field && ["title", "text"].includes(held.field) ? held.field : "text", layerOf())
      : S.open ? (held?.field && S.mode !== "read" ? field(held.field, frame.querySelector(".cb-full")) : S.mode === "edit" ? field("title") : S.mode === "back" ? field("back") : frame.querySelector(".cb-full"))
      : held?.field ? field(held.field) : S.focus && (held?.card || S.keys) ? onScreen(S.focus) : null;
    if (!el) return;
    el.focus({ preventScroll: !el.dataset.id });
    if (held?.field && held.from !== null && el.dataset.field === held.field) el.setSelectionRange?.(held.from, held.to);
    else if (el.value) el.setSelectionRange?.(el.value.length, el.value.length);
  }

  function menu() {
    const entries = draw.menuOf(model.find(S.menu.id));
    return `<div class="menu-overlay" data-dismiss></div><div class="anchored menu cb-menu" role="menu" tabindex="-1">${entries.map(([act, title, keys], i) => `<div role="menuitem" class="${[i === S.menu.at && "selected", i === 1 && "rule"].filter(Boolean).join(" ")}" data-act="${act}" data-i="${i}">${title}${keys ? `<kbd>${keys}</kbd>` : ""}</div>`).join("")}</div>`;
  }

  function noteBox() {
    const { project, title, text } = S.box;
    return `<div class="modal-overlay" data-dismiss><div class="dialog cb-box" role="dialog" aria-label="New note">
      <h3>New note for <button class="cb-project" type="button" data-act="project" title="Change the Project">${esc(project)}${ic("chevronDown")}</button></h3>
      <input type="text" data-field="title" value="${esc(title)}" placeholder="Title, if you have one: an agent writes it otherwise" autocomplete="off">
      <textarea class="note-input" data-field="text" placeholder="Write the idea as it comes.">${esc(text)}</textarea>
      <div class="note-line"><span class="hint">It lands in Inbox. Ctrl+Enter saves; Esc closes, and the draft stays.</span><button class="btn primary" type="button" data-act="savenote" ${text.trim() || title.trim() ? "" : "disabled"}>Save</button></div></div></div>`;
  }

  const choices = () => {
    const names = S.choose.of === "chips" ? S.hiddenChips : [...new Set([data.current, ...data.projects])];
    return names.filter((p) => p.includes(S.choose.query.trim().toLowerCase()));
  };
  function chooser() {
    const now = S.choose.of === "box" ? S.box.project : S.choose.of === "card" ? model.find(S.open)?.project : S.project;
    const each = Object.fromEntries(model.chips().each.map((c) => [c.name, c.count]));
    const rows = choices().map((p, i) => `<div class="row ${i === S.choose.at ? "selected" : ""}" data-choose="${esc(p)}" role="option" aria-selected="${i === S.choose.at}"><span class="name">${esc(p)}</span><span class="end">${p === now ? ic("check") : each[p] ? model.plural(each[p], "card", "cards") : ""}</span></div>`);
    return `<div class="menu-overlay" data-dismiss></div><div class="anchored cb-choose" role="listbox"><div class="field small">${ic("search")}<input type="text" data-field="choose" value="${esc(S.choose.query)}" placeholder="A Project" autocomplete="off" spellcheck="false"></div><div class="results">${rows.join("") || '<p class="nothing">No Project has this name.</p>'}</div></div>`;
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

  /** The card that gets the keys when this one leaves its column: the next one, so that several can be judged in a row. */
  function nextTo(id) {
    const c = model.find(id);
    const list = model.inColumn(c.at, S).map((x) => x.id);
    const at = list.indexOf(id);
    return list[at + 1] ?? list[at - 1] ?? null;
  }

  function moveTo(ids, to, before) {
    const next = nextTo(ids[0]);
    const gone = model.move(ids, to, before);
    if (!gone.length) return;
    const [c] = gone;
    const word = {
      ready: gone.length > 1 ? `${gone.length} cards are Ready: agents may start them.` : `${named(c)} is Ready: the Agent ${c.project} may start it.`,
      inbox: `${named(c)} is back in Inbox: no agent starts it.`,
      done: gone.length > 1 ? `${gone.length} cards are done.` : `${named(c)} is done.`,
    }[to];
    Object.assign(S, { open: null, mode: "read", picked: [], landed: c.id, focus: S.keys && next ? next : c.id });
    tell(word, true);
  }

  function land(draft) {
    const c = model.add(draft);
    Object.assign(S, { box: null, choose: null, draft: null, focus: c.id, landed: c.id });
    tell(`Your note is in the Inbox of ${c.project}.`, true);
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
    session: (c) => goTo(c.task?.session),
    answer: (c) => goTo(c.task?.session),
    putback: (c) => {
      model.putBack(c.id);
      Object.assign(S, { open: null, focus: c.id, landed: c.id });
      tell(`${named(c)} is back in Inbox.`, true);
    },
    twin: (c) => Object.assign(S, { open: c.mark.of, focus: c.mark.of }),
    confirm: (c) => {
      const [name, next] = [named(c), nextTo(c.id)];
      const kind = c.mark.kind;
      model.confirmMark(c.id);
      Object.assign(S, { open: null, landed: c.id, focus: S.keys && next ? next : c.id });
      tell(kind === "built" ? `${name} is done: it was built.` : `${name} is done: its words went to the card that stays.`, true);
    },
    refuse: (c) => {
      model.refuseMark(c.id);
      Object.assign(S, { open: null, landed: c.id });
      tell("It stays in Inbox as your note, and no agent marks it again.", true);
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
      Object.assign(S, { open: null, mode: "read", landed: c.id, focus: c.id });
      tell(`${named(c)} is In work again, with your words as the next prompt.`, true);
    },
  };

  const acts = {
    new: () => (S.box = S.draft ?? { project: S.place === "room" ? win.sessionOf(S.session).project : S.project || data.current, title: "", text: "" }),
    savenote: () => (S.box.text.trim() || S.box.title.trim()) && land(S.box),
    project: () => (S.choose = { of: S.box ? "box" : "card", query: "", at: 0 }),
    chips: () => (S.choose = { of: "chips", query: "", at: 0 }),
    close: () => close(),
    undo: () => {
      model.undo();
      Object.assign(S, { toast: null, open: null, picked: S.picked.filter(model.find) });
    },
    unpick: () => (S.picked = []),
    merge: () => merged(false),
    plan: () => merged(true),
    readyall: () => moveTo(S.picked, "ready"),
    confirmall: () => {
      const n = S.picked.length;
      for (const id of S.picked) model.confirmMark(id);
      S.picked = [];
      tell(`${n} cards are done.`);
    },
  };

  function merged(asPlan) {
    const n = S.picked.length;
    const c = model.merge(S.picked, asPlan);
    Object.assign(S, { picked: [], focus: c.id, landed: c.id });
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

  /** Closes what lies on top. */
  function close() {
    if (S.choose) S.choose = null;
    else if (S.menu) S.menu = null;
    else if (S.box) [S.draft, S.box] = [S.box, null];
    else if (S.open && S.mode !== "read") S.mode = "read";
    else if (S.open) Object.assign(S, { open: null, hover: null });
    else if (S.picked.length) S.picked = [];
    else return false;
    return true;
  }

  function choose(project) {
    const { of } = S.choose;
    S.choose = null;
    if (of === "box") S.box.project = project;
    else if (of === "chips") S.project = project;
    else model.edit(S.open, { project });
    render();
  }

  // ---------------------------------------------------------------- The mouse

  let drag = null; // a press on a card, and then its drag
  let dragged = false;
  let rest; // the pointer rests on a card for this long before it shows, as in the Agents tree

  frame.addEventListener("click", (ev) => {
    if (dragged) return (dragged = false);
    const t = ev.target;
    const on = (attr) => t.closest(`[data-${attr}]`);
    S.keys = false;
    S.hover = null;
    if (on("choose")) return choose(on("choose").dataset.choose);
    if (on("act")) return on("act").disabled || act(on("act").dataset.act, (on("id") ?? on("of"))?.dataset[on("id") ? "id" : "of"]);
    if (t.matches("[data-dismiss]")) return close(), render();
    if (on("say")) return tell(on("say").dataset.say), layer();
    if (on("place")) return go(on("place").dataset.place);
    if (on("session")) return goTo(on("session").dataset.session), render();
    if (on("project")) return (S.project = on("project").dataset.project), (S.open = null), render();
    if (t.closest("[data-fold-agents]")) return (S.agents = !S.agents), render();
    if (t.closest("[data-fold-cards]")) return (S.view = !S.view), render();
    const card = on("id");
    if (card && (ev.ctrlKey || ev.metaKey)) return (S.focus = card.dataset.id), flip(card.dataset.id), render();
    if (card) return Object.assign(S, { focus: card.dataset.id, open: S.open === card.dataset.id ? null : card.dataset.id, mode: "read" }), render();
    if (S.open && !t.closest(".cb-full")) return (S.open = null), render();
  });

  frame.addEventListener("contextmenu", (ev) => {
    const card = ev.target.closest(".window [data-id]");
    if (!card) return;
    ev.preventDefault();
    const o = frame.getBoundingClientRect();
    Object.assign(S, { focus: card.dataset.id, open: null, hover: null, menu: { id: card.dataset.id, at: 0, x: ev.clientX - o.left, y: ev.clientY - o.top } });
    render();
  });

  frame.addEventListener("pointerover", (ev) => {
    const item = ev.target.closest("[role=menuitem]");
    if (item && S.menu) {
      S.menu.at = Number(item.dataset.i);
      item.parentElement.querySelectorAll("[role=menuitem]").forEach((el) => el.classList.toggle("selected", el === item));
    }
    const id = ev.target.closest(".window [data-id]")?.dataset.id ?? null;
    if (id === S.over || S.form !== "hover") return;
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
    const card = ev.target.closest(".cb-card");
    clearTimeout(rest);
    if (S.hover) (S.hover = null), layer();
    if (card && ev.button === 0 && !ev.target.closest("button")) drag = { id: card.dataset.id, x: ev.clientX, y: ev.clientY };
  });

  const columnAt = (x, y) => document.elementFromPoint(x, y)?.closest("[data-col], [data-drop]");
  window.addEventListener("pointermove", (ev) => {
    if (!drag || drag.off) return;
    if (!drag.ghost) {
      if (Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < 5) return;
      const c = model.find(drag.id);
      if (model.fixed(c)) {
        drag.off = dragged = true;
        tell(`${named(c)} does not move by hand. ${model.fixed(c)}`);
        return layer();
      }
      beginDrag(c);
    }
    const o = frame.getBoundingClientRect();
    Object.assign(drag.ghost.style, { left: `${ev.clientX - o.left - drag.dx}px`, top: `${ev.clientY - o.top - drag.dy}px` });
    const col = columnAt(ev.clientX, ev.clientY);
    const to = col && (col.dataset.col ?? col.dataset.drop);
    drag.to = drag.may.includes(to) ? to : null;
    frame.querySelectorAll(".drop").forEach((el) => el.classList.remove("drop"));
    frame.querySelectorAll(".cb-gap").forEach((el) => el.remove());
    drag.before = null;
    if (!drag.to) return;
    col.classList.add("drop");
    if (drag.to !== "ready") return;
    const list = col.matches("[data-drop]") ? col : col.querySelector("[data-drop]");
    const next = [...list.querySelectorAll(".cb-card")].find((el) => el.dataset.id !== drag.id && ev.clientY < el.getBoundingClientRect().top + el.offsetHeight / 2);
    drag.before = next?.dataset.id ?? null;
    const gap = Object.assign(document.createElement("i"), { className: "cb-gap" });
    next ? next.before(gap) : list.append(gap);
  });

  function beginDrag(c) {
    const el = frame.querySelector(`.cb-card[data-id="${CSS.escape(c.id)}"]`);
    const r = el.getBoundingClientRect();
    S.open = null;
    layer();
    drag.ids = S.picked.includes(c.id) ? [...S.picked] : [c.id];
    drag.may = model.mayGo(c);
    Object.assign(drag, { dx: drag.x - r.left, dy: drag.y - r.top, ghost: el.cloneNode(true) });
    drag.ghost.classList.add("cb-ghost");
    drag.ghost.style.width = `${r.width}px`;
    if (drag.ids.length > 1) drag.ghost.insertAdjacentHTML("beforeend", `<span class="cb-many">${drag.ids.length}</span>`);
    layerOf().append(drag.ghost);
    el.classList.add("dragging");
    frame.classList.add("in-drag");
    frame.querySelectorAll("[data-col], .in-lanes [data-drop]").forEach((col) => col.classList.toggle("may", drag.may.includes(col.dataset.col ?? col.dataset.drop)));
  }

  window.addEventListener("pointerup", () => {
    const d = drag;
    drag = null;
    if (!d?.ghost) return d?.off && setTimeout(() => (dragged = false), 0);
    dragged = true;
    setTimeout(() => (dragged = false), 0);
    frame.classList.remove("in-drag");
    S.keys = false;
    const c = model.find(d.id);
    if (d.to && c.mark) cardActs.confirm(c);
    else if (d.to) moveTo(d.ids, d.to, d.before);
    render();
  });

  // ---------------------------------------------------------------- The fields

  frame.addEventListener("input", (ev) => {
    const { field } = ev.target.dataset;
    const value = ev.target.value;
    if (field === "filter") {
      S.query = value;
      frame.querySelector(".cb-board").innerHTML = draw.board(S);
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
    const others = [...frame.querySelectorAll(".cb-board .cb-card")].filter((el) => el !== from).map((el) => ({ el, r: el.getBoundingClientRect() }));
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
    S.focus = el.dataset.id;
    S.keys = true;
    if (S.open) return (S.open = S.focus), (S.mode = "read"), render();
    frame.querySelectorAll('.cb-card[tabindex="0"]').forEach((x) => (x.tabIndex = -1));
    el.tabIndex = 0;
    el.focus();
    el.scrollIntoView({ block: "nearest" });
    S.hover = S.focus;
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

  function onKey(ev) {
    if (ev.ctrlKey && ev.shiftKey && commands[ev.code]) return commands[ev.code](), true;
    if (ev.key === "Escape") {
      const field = document.activeElement?.dataset.field;
      if (field === "filter" && !S.choose) return (S.query = ""), (S.keys = true), render({ card: S.focus }), true;
      const had = close();
      S.keys = true;
      S.hover = null;
      render({ card: S.focus });
      return had;
    }
    if (S.choose) return keysOfList(ev, choices().length, (i) => choose(choices()[i]));
    if (S.menu) {
      const entries = draw.menuOf(model.find(S.menu.id));
      return keysOfList(ev, entries.length, (i) => ((S.keys = true), act(entries[i][0], S.menu.id)));
    }
    if (S.box) return ev.ctrlKey && ev.key === "Enter" ? (act("savenote"), true) : false;
    if (S.place !== "board") return false;

    const inField = document.activeElement?.matches("input, textarea");
    const c = model.find(S.open ?? S.focus);
    if (ev.ctrlKey && ev.key === "Enter" && c) return act(S.mode === "edit" ? "save" : S.mode === "back" ? "sendback" : "session", c.id), true;
    if (inField) return ev.key === "ArrowDown" && document.activeElement.dataset.field === "filter" ? (focusCard(frame.querySelector(".cb-card")), true) : false;
    if (ev.ctrlKey && ev.code === "KeyZ") return act("undo"), true;
    const arrow = ev.key.startsWith("Arrow");
    if (arrow && ev.altKey && ev.shiftKey && c) return moveByKeys(ev.key, c), true;
    if (arrow) {
      const from = c && onScreen(c.id);
      if (S.open && (ev.key === "ArrowLeft" || ev.key === "ArrowRight")) return false;
      focusCard(from ? beside(from, ev.key) : frame.querySelector(".cb-card"));
      return true;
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
    S.hover = null;
    render();
  });

  /** The agents' part, one step for each press. */
  function play(step) {
    const c = model[step](S.open ?? S.focus);
    Object.assign(S, { place: "board", open: null, menu: null, hover: null, landed: c?.id, focus: c?.id ?? S.focus });
    if (step === "shape") tell(c ? `An agent shaped ${named(c)}: it has a title, a goal and a Done when now.` : "Every note in Inbox is shaped.", !!c);
    else tell(c ? `A worker took ${named(c)}: it is In work, with its session in the Agents tree.` : "Ready is empty, so no agent starts anything.", !!c);
    render();
  }

  if (asked.has("only")) document.body.dataset.only = "";
  show(pick("state", Object.keys(STATES).map((id) => [id])));
})();
