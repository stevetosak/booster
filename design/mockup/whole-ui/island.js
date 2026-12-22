(() => {
  "use strict";

  const B = window.B;
  const { h, s: v, icon, $, $$, clamp } = B;
  const win = $("#win");

  const TINTS = ["#6ea8ff", "#ff9d76", "#4fd1b5", "#b794ff", "#b2d65e", "#f08bd0"];
  const mark = (a) => h("span", { class: "mark", vars: { t: TINTS[a.colour % 6] } }, a.letters);
  const setLamp = (node, state) => {
    const was = node.dataset.state;
    if (was === state) return node;
    node.dataset.state = state;
    node.className = `lamp ${state}`;
    if (was) B.play(node, [{ transform: "scale(0.2)" }, { transform: "scale(1)" }], { duration: 560, easing: B.ease.spring });
    return node;
  };
  const lamp = (state) => setLamp(h("i"), state);

  const groups = h("div");
  const placeRow = (id, name, ic, end) => h("button", { class: "place", type: "button", "data-place": id, onclick: () => B.place(id) }, icon(ic), h("span", null, name), h("span", { class: "end" }, end));
  const tree = h("div", { class: "tree" }, placeRow("board", "Board", "square-kanban", ""), placeRow("overview", "Overview", "chart-gantt", "6 Plans"), groups,
    h("div", { class: "quiet" }, [...B.world.agents.filter((a) => !a.main), ...B.world.apart].map((a) => h("div", { title: a.about ?? "A Project with no Agent" }, mark(a), a.id))));
  const ring = (r, use, cls) => v("circle", { class: cls, cx: 14, cy: 14, r, pathLength: 100, "stroke-dasharray": use == null ? null : `${use} 100` });
  const { hours, days } = B.world.limits;
  const dockKey = (name, tip, on, fn) => h("button", { class: "key", type: "button", title: tip, "aria-pressed": on == null ? null : String(on), onclick: fn }, icon(name));
  const shellKey = dockKey("square-terminal", "Shells", false, () => shellsOpen(shells.hidden));
  const dock = h("div", { class: "dock" }, dockKey("network", "Agents", true), dockKey("layers", "Projects (not in this mockup)"), dockKey("folder-tree", "Files", null, () => B.face("code")), dockKey("git-compare", "Changes", null, () => B.face("code")), shellKey,
    v("svg", { class: "rings", viewBox: "0 0 28 28" }, v("title", null, `5 hours: ${hours} %, 7 days: ${days} %`), ring(12, null, ""), ring(12, hours, "use"), ring(7.5, null, ""), ring(7.5, days, "use days")));
  const left = h("aside", { class: "left" },
    h("header", null, B.lights(), h("button", { class: "unfold", type: "button", title: "Every Agent and its sessions at once (Cmd Shift M)", onclick: () => B.place(B.at.place === "flow" ? "room" : "flow") }, icon("waypoints"), "Unfold")),
    tree, dock);

  const term = B.terminal();
  const shells = h("div", { class: "shells", hidden: true }, h("pre", { html: "<i>~/code/harbor</i> main\n<em>❯</em> npm run dev\n  ready in 312 ms, http://localhost:5173\n<em>❯</em> " }));
  const boardView = B.boardView({ mark, lamp });
  const panes = {
    term: h("div", { class: "pane termpane" }, term.view, shells),
    code: Object.assign(B.codeView(), { hidden: true }),
    board: h("div", { class: "pane page", hidden: true }, boardView.node),
    overview: h("div", { class: "pane page", hidden: true }, B.overview(mark)),
  };
  panes.code.classList.add("pane");
  const stage = h("main", { class: "stage" }, Object.values(panes));

  const chg = h("button", { class: "chg num", type: "button", onclick: () => B.face("code") });
  const feed = h("div", { class: "feed" });
  const sideCards = h("div", { class: "sidecards", hidden: true });
  const askView = Object.assign(B.askView(), { hidden: true });
  const body = h("div", { class: "body" }, chg, feed, sideCards, askView);
  const right = h("aside", { class: "right" }, body);
  let view = "activity";
  const viewKey = (id, name, ic) => h("button", { class: "key", type: "button", title: name, "data-view": id, "aria-pressed": String(id === view), onclick: () => {
    view = id;
    $$("[data-view]", views).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === id)));
    drawSide();
    B.play(body, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 320 });
  } }, icon(ic));
  const views = h("div", { class: "views" }, h("span", { class: "of" }, viewKey("activity", "Activity", "activity"), viewKey("cards", "Cards", "square-kanban"), viewKey("ask", "Ask about code", "message-circle-question-mark"), h("span", { class: "gap" })), h("button", { class: "key", type: "button", title: "Write a note (Cmd Shift N)", onclick: () => B.tell("note") }, icon("notebook-pen")), h("button", { class: "key", type: "button", title: "New session", onclick: () => begin() }, icon("plus")), h("button", { class: "key", type: "button", title: "Settings (not in this mockup)" }, icon("settings")));

  const restLamp = lamp("working");
  const restName = h("b");
  const restWhat = h("span", { class: "cut" });
  const seg = h("span", { class: "seg" }, h("i"), h("button", { type: "button", title: "The agent (Cmd Shift Space)", "data-face": "agents", onclick: () => B.face("agents") }, icon("terminal")), h("button", { type: "button", title: "The code (Cmd Shift Space)", "data-face": "code", onclick: () => B.face("code") }, icon("code-xml")));
  const act = (label, fn, cls = "") => h("button", { class: `act ${cls}`, type: "button", onclick: fn }, label);
  const field = h("input", { type: "text", placeholder: "Search sessions, cards, files and actions", spellcheck: "false", "aria-label": "Search everything" });
  const hits = h("div", { class: "hits" });
  const noteText = h("textarea", { rows: 3, placeholder: "What should not get lost?", spellcheck: "false" });
  const beginText = h("textarea", { rows: 3, placeholder: "What should it do?", spellcheck: "false" });
  const faces = {
    rest: h("div", { class: "face rest" }, h("button", { class: "who", type: "button", title: "What this session does", onclick: () => B.at.place === "room" && show(mode === "facts" ? "rest" : "facts") }, restLamp, restName, restWhat), seg),
    ask: h("div", { class: "face ask" }),
    facts: h("div", { class: "face facts" }),
    done: h("div", { class: "face done" }),
    note: h("div", { class: "face note" }, h("h2", null, "Write a note"), noteText, h("footer", null, "It goes to the Inbox of the Board.", h("span", { class: "push" }), act("Keep the note", () => keepNote(), "first"))),
    begin: h("div", { class: "face begin" }, h("h2"), beginText, h("footer", null, h("span"), h("span", { class: "push" }), act("Start the session", () => start(), "first"))),
    search: h("div", { class: "face search" }, field, hits),
    hello: h("div", { class: "face hello" }, h("img", { src: "logo-island.svg", alt: "" }), "booster"),
  };
  const isle = h("div", { class: "isle", role: "status" }, Object.values(faces));
  const bead = h("button", { class: "bead num", type: "button", title: "Go to the next agent that waits for you (Cmd Shift J)", onclick: B.next });
  const scrim = h("div", { class: "scrim", onclick: () => show("rest") });

  const map = h("section", { class: "map", hidden: true, "aria-label": "Every Agent and its sessions" });
  const wires = v("svg", { class: "wires" });
  const lights = v("g");
  const threadName = v("text", null, B.world.threads[0].what);
  const cloud = h("div");
  map.append(wires, cloud);

  win.append(left, stage, right, views, map, scrim, bead, isle);

  const size = { w: 300, h: 36, r: 18 };
  const beadAt = { x: 0, s: 0 };
  const placeBead = () => (bead.style.transform = `translateX(${beadAt.x + size.w / 2 + 26 * beadAt.s}px) scale(${Math.max(0.01, beadAt.s)})`);
  const frame = (z) => {
    isle.style.width = `${z.w}px`;
    isle.style.height = `${z.h}px`;
    isle.style.borderRadius = `${Math.min(z.r, z.h / 2)}px`;
    placeBead();
  };
  let mode = "rest";
  let timer = 0;
  const shape = (id) => ({ w: faces[id].offsetWidth, h: faces[id].offsetHeight, r: { rest: 18, done: 24, hello: 32 }[id] ?? 28 });
  const fit = () => B.springTo(size, shape(mode), frame, { stiffness: 290, damping: 27 });
  const show = (next, hold = 0) => {
    clearTimeout(timer);
    if (mode === "search") field.blur();
    mode = next;
    isle.dataset.mode = next;
    for (const [id, face] of Object.entries(faces)) {
      face.classList.toggle("on", id === next);
      face.inert = id !== next;
    }
    scrim.classList.toggle("on", ["search", "note", "begin"].includes(next));
    if (next === "facts") drawFacts();
    fit();
    if (!hold) return;
    const leave = () => (isle.matches(":hover") ? (timer = setTimeout(leave, 1200)) : show("rest"));
    timer = setTimeout(leave, hold);
  };
  const setBead = () => {
    const n = B.waiting().length;
    if (n) B.count(bead, n);
    bead.inert = !n;
    B.springTo(beadAt, { x: 0, s: n && mode !== "hello" ? 1 : 0 }, placeBead, { stiffness: 260, damping: 19 });
  };
  const drawRest = () => {
    const s = B.here();
    const a = B.agent(s.agent);
    const names = { board: ["Board", `${B.cards().you.length} for you`], overview: ["Overview", "every Project"], flow: ["Every Agent", `${B.working().length} at work`] };
    const [name, what] = names[B.at.place] ?? [a.id, s.title];
    B.text(restName, name);
    B.text(restWhat, what);
    setLamp(restLamp, names[B.at.place] ? "idle" : s.state);
    restLamp.hidden = Boolean(names[B.at.place]);
    seg.hidden = B.at.place !== "room";
    faces.rest.style.paddingRight = seg.hidden ? "16px" : "";
    seg.dataset.on = B.at.face;
    $$("button", seg).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.face === B.at.face)));
    if (mode === "rest") fit();
    if (mode === "facts") drawFacts();
  };
  const drawFacts = () => {
    const s = B.here();
    const by = B.session(s.parent);
    const row = (k, x) => (x ? [h("dt", null, k), h("dd", null, x)] : []);
    faces.facts.replaceChildren(h("h2", null, lamp(s.state), s.title), h("dl", null,
      row("Does", B.doing(s)),
      row("Started by", s.role === "main" || s.role === "yours" ? "you" : by ? (by.role === "main" ? `${by.agent}, main` : by.title) : "a request of harbor"),
      row("Runs for", B.since(s.start)), row("Branch", s.branch), row("Changes", s.files && `${s.files} files, +${s.added} −${s.removed}`),
      row("Last Section", s.marks.filter((m) => m.kind === "section").at(-1)?.text), row("Context", `${s.context} %`)),
      h("footer", null, act("Look at the changes", () => {
        show("rest");
        B.face("code");
      }), act("Close", () => show("rest"))));
    if (mode === "facts") fit();
  };
  const drawAsk = (s) => {
    const command = s.asks?.command;
    faces.ask.replaceChildren(h("h2", null, lamp("waiting"), s.title, h("span", null, B.agent(s.agent).id)), h("p", { class: "q" }, s.asks.text), command ? h("code", null, command) : h("p", { class: "about" }, s.asks.about),
      h("footer", null, act("Go to it", () => {
        show("rest");
        B.go(s.id);
      }, "amber"), act("Later", () => show("rest")), h("span", { class: "push" }), h("kbd", null, "⌘⇧J")));
  };

  let found = [];
  let picked = 0;
  const pick = (i) => {
    picked = i;
    $$(".hit", hits).forEach((n) => n.classList.toggle("on", Number(n.dataset.i) === i));
    const on = $(".hit.on", hits);
    $(".sel", hits).style.cssText = on ? `transform: translateY(${on.offsetTop}px)` : "opacity: 0";
  };
  const open = (r) => {
    show("rest");
    if (r.s) B.go(r.s.id);
    else if (r.go) r.go();
    else if (r.group === "Files") B.face("code");
  };
  const drawHits = () => {
    found = B.matches(field.value).slice(0, 9);
    picked = clamp(picked, 0, Math.max(0, found.length - 1));
    const out = [$(".sel", hits) ?? h("div", { class: "sel" })];
    let group = "";
    found.forEach((r, i) => {
      if (r.group !== group) out.push(h("p", { class: "sec" }, (group = r.group)));
      out.push(h("div", { class: "hit", "data-i": i, onmousemove: () => pick(i), onclick: () => open(r) }, r.s ? lamp(r.s.state) : icon(r.icon), h("span", { class: "cut" }, r.title), h("span", { class: "s" }, r.sub)));
    });
    if (!found.length) out.push(h("p", { class: "sec" }, "Nothing has this name. Try a part of a word."));
    hits.replaceChildren(...out);
    B.oneBreath(hits);
    pick(picked);
    if (mode === "search") fit();
  };
  field.addEventListener("input", () => {
    picked = 0;
    drawHits();
  });
  field.addEventListener("keydown", (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step && found.length) {
      e.preventDefault();
      pick((picked + step + found.length) % found.length);
    }
    if (e.key === "Enter" && found[picked]) open(found[picked]);
  });
  const search = () => {
    if (mode === "search") return show("rest");
    field.value = "";
    picked = 0;
    drawHits();
    show("search");
    field.focus({ preventScroll: true });
  };
  const said = (what, strong, more, ms = 3400) => {
    faces.done.replaceChildren(icon(what), h("b", null, strong), h("span", { class: "cut" }, more));
    show("done", ms);
  };
  const keepNote = () => {
    noteText.blur();
    boardView.more();
    said("inbox", "Kept in the Inbox", "the next tidy gives it a title", 2600);
  };
  const begin = () => {
    const a = B.agent(B.here().agent);
    beginText.value = "";
    B.text($("h2", faces.begin), `New session in ${a.id}`);
    B.text($("footer span", faces.begin), `~/code/${a.id}, or its own checkout`);
    show("begin");
    beginText.focus({ preventScroll: true });
  };
  const start = () => {
    beginText.blur();
    show("rest");
    setTimeout(() => B.story.start() || B.story.tidy(), 300);
  };
  for (const [node, fn] of [[noteText, keepNote], [beginText, start]]) node.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.shiftKey) return;
    e.preventDefault();
    fn();
  });

  const makeRow = (r) => {
    const row = h("div", { class: "row", onclick: () => r.s ? B.go(r.s.id) : r.t && B.go(r.type === "sent" ? "l-year" : r.t.by) });
    if (r.s) {
      row.dataset.session = r.s.id;
      row.append(lamp(r.s.state), h("span", { class: "nm cut" }, r.s.title), h("span", { class: "end num" }));
    } else if (r.type === "yours") row.append(h("span", { class: "nm" }, "Yours"));
    else row.append(icon(r.type === "sent" ? "arrow-up-right" : "corner-down-right"), h("span", { class: "nm cut" }, `${r.type === "sent" ? r.t.to : r.t.from}, ${r.t.what}`));
    return row;
  };
  const fillRow = (row, r) => {
    row.className = `row ${r.type} ${r.depth ? "d1 " : ""}${r.first ? "first " : ""}${r.last ? "last " : ""}${r.s?.state ?? ""} ${r.s?.role === "orchestrator" ? "lead " : ""}${r.s && B.at.place === "room" && r.s.id === B.at.session ? "here" : ""}`;
    if (!r.s) return;
    setLamp(row.firstChild, r.s.state);
    B.text(row.lastChild, r.s.state === "waiting" ? "asks" : r.s.state === "finished" ? B.clock(r.s.end) : r.s.state === "background" ? "1 task" : "");
  };
  const drawTree = () => {
    B.list(groups, B.world.agents.filter((a) => a.main), {
      make: (a) => h("section", { class: "group", "data-agent": a.id }, h("div", { class: "top", "data-session": a.main, onclick: () => B.go(a.main) }, mark(a), h("div", { class: "txt" }, h("b", null, a.id), h("span", { class: "cut" })), h("span", { class: "brings" }), lamp("idle")), h("div", { class: "kids" })),
      update: (node, a) => {
        const m = B.session(a.main);
        const top = $(".top", node);
        top.classList.toggle("here", B.at.place === "room" && B.at.session === a.main);
        B.text($(".txt span", top), m.title);
        setLamp($(".lamp", top), m.state);
        const n = m.brings ?? a.results ?? 0;
        const brings = $(".brings", top);
        if (brings.dataset.n !== String(n)) {
          brings.dataset.n = n;
          brings.replaceChildren(...(n ? [icon("inbox"), n > 1 ? String(n) : ""] : []));
          if (n) B.play(brings, [{ transform: "scale(0.5)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 520, easing: B.ease.spring });
        }
        const rows = B.rows(a);
        const lastTop = rows.findLastIndex((r) => r.depth === 0);
        B.list($(".kids", node), rows.map((r, i) => ({ ...r, first: i === 0, last: r.depth === 0 ? i === lastTop : i > lastTop })), {
          make: makeRow,
          update: fillRow,
          enter: (row) => {
            B.grow(row, { ms: 460 });
            B.play($(".lamp", row) ?? row, [{ transform: "scale(0)" }, { transform: "scale(0)", offset: 0.35 }, { transform: "scale(1)" }], { duration: 900, easing: B.ease.spring });
          },
          leave: (row, done) => B.shrink(row, done),
        });
      },
    });
    $$(".place", tree).forEach((n) => n.classList.toggle("here", n.dataset.place === B.at.place));
    B.text($("[data-place=board] .end", tree), `${B.cards().you.length} for you`);
  };

  const drawSide = () => {
    const s = B.here();
    const a = B.agent(s.agent);
    feed.hidden = view !== "activity";
    sideCards.hidden = view !== "cards";
    askView.hidden = view !== "ask";
    chg.hidden = view !== "activity" || !s.files;
    chg.replaceChildren(icon("git-compare"), `${s.files} files changed`, h("span", { class: "plus" }, `+${s.added}`), h("span", { class: "minus" }, `−${s.removed}`));
    if (view === "cards") sideCards.replaceChildren(...B.agentCards(a.id).flatMap(([name, list]) => [h("p", { class: "sec" }, name, h("span", { class: "num" }, String(list.length))), ...list.map(boardView.one)]));
    if (view !== "activity") return;
    if (feed.dataset.of !== a.id) {
      feed.dataset.of = a.id;
      feed.replaceChildren();
      feed.kept = null;
      B.play(feed, [{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
    }
    const waits = B.of(a.id).filter((x) => x.state === "waiting").map((x) => ({ id: `asks-${x.id}-${x.marks.length}`, asks: x }));
    B.list(feed, [...waits, ...B.events(a.id)], {
      make: (e) => {
        if (e.asks) return h("div", { class: "ev asks", onclick: () => B.go(e.asks.id) }, lamp("waiting"), h("div", null, h("b", null, e.asks.title), h("p", null, e.asks.asks?.command ?? e.asks.asks?.text ?? "")), h("span", { class: "t" }, B.since(e.asks.marks.at(-1).at)));
        const w = B.words(e, a.id);
        return h("div", { class: `ev ${w.tone ?? ""}`, onclick: () => B.go(e.s.id) }, icon(w.icon), h("div", null, h("b", null, w.strong), h("p", null, w.rest)), h("span", { class: "t" }, B.clock(e.at)));
      },
      enter: (node) => B.grow(node, { ms: 480 }),
      leave: (node, done) => B.shrink(node, done),
    });
  };

  const shellsOpen = (on) => {
    shellKey.setAttribute("aria-pressed", String(on));
    if (B.at.place !== "room" || B.at.face !== "agents") B.face("agents");
    if (on) {
      shells.hidden = false;
      B.grow(shells, { ms: 420 });
    } else B.shrink(shells, () => {
      shells.hidden = true;
      shells.getAnimations().forEach((x) => x.cancel());
      shells.style.overflow = shells.style.pointerEvents = "";
    });
  };

  const NH = 56;
  const spread = { p: 0 };
  const nodes = new Map();
  let links = [];
  let nw = 208;
  let folding = false;
  const trees = () => B.world.agents.filter((a) => a.main).map((a) => {
    const all = B.rows(a).filter((r) => r.s).map((r) => r.s);
    const inner = (s) => B.session(s.parent)?.role === "orchestrator";
    const kids = all.filter((s) => !inner(s)).map((s) => ({ s, kids: all.filter((x) => inner(x) && x.parent === s.id) }));
    return { main: a.main, kids, rows: Math.max(1, kids.reduce((n, k) => n + Math.max(1, k.kids.length), 0)) };
  });
  const layout = () => {
    const W = map.clientWidth;
    const H = map.clientHeight;
    nw = Math.round(clamp(W * 0.152, 176, 268));
    const gap = (W - 80 - nw * 5) / 4;
    map.style.setProperty("--nw", `${nw}px`);
    const all = trees();
    const columns = [{ x: 40, list: all.slice(0, 1) }, { x: 40 + 3 * (nw + gap), list: all.slice(1) }];
    const goal = { p: 100 };
    const pairs = [];
    for (const { x, list } of columns) {
      const rows = list.reduce((n, t) => n + t.rows, 0) + (list.length - 1) * 0.45;
      const step = Math.min(88, (H - 16) / rows);
      let y = (H - rows * step) / 2 + (step - NH) / 2;
      const put = (id, level, top) => {
        goal[`x ${id}`] = x + level * (nw + gap);
        goal[`y ${id}`] = top;
      };
      for (const t of list) {
        const tops = [];
        for (const k of t.kids) {
          const n = Math.max(1, k.kids.length);
          const top = y + ((n - 1) / 2) * step;
          k.kids.forEach((s, i) => {
            put(s.id, 2, y + i * step);
            pairs.push([k.s.id, s.id]);
          });
          put(k.s.id, 1, top);
          pairs.push([t.main, k.s.id]);
          tops.push(top);
          y += n * step;
        }
        put(t.main, 0, tops.length ? (tops[0] + tops.at(-1)) / 2 : y);
        if (!tops.length) y += step;
        y += step * 0.45;
      }
    }
    return { goal, pairs, edge: 40 + 3 * (nw + gap) - gap };
  };
  let edge = 0;
  const wayOf = (z, a, b, thread) => {
    const x1 = z[`x ${a}`] + nw;
    const y1 = z[`y ${a}`] + NH / 2;
    const x2 = z[`x ${b}`];
    const y2 = z[`y ${b}`] + NH / 2;
    if (thread) return `M${x1} ${y1}H${edge}C${edge + 40} ${y1} ${edge + 2} ${y2} ${edge + 44} ${y2}H${x2 - 5}M${x2 - 13} ${y2 - 6}L${x2 - 5} ${y2}L${x2 - 13} ${y2 + 6}`;
    const m = (x2 - x1) * 0.52;
    return `M${x1} ${y1}C${x1 + m} ${y1} ${x2 - m} ${y2} ${x2} ${y2}`;
  };
  const drawSpread = (z) => {
    map.style.setProperty("--p", (z.p / 100).toFixed(3));
    for (const [id, node] of nodes) node.style.transform = `translate(${z[`x ${id}`]}px, ${z[`y ${id}`]}px)`;
    for (const w of links) {
      w.path.setAttribute("d", wayOf(z, w.a, w.b, w.thread));
      if (!w.thread) continue;
      threadName.setAttribute("x", edge + 52);
      threadName.setAttribute("y", z[`y ${w.b}`] + NH / 2 - 9);
    }
    if (folding && !z.live) {
      folding = false;
      map.hidden = true;
      win.classList.remove("unfolded");
    }
  };
  const rowAt = (id) => {
    const row = $(`.tree [data-session="${id}"]`);
    if (!row) return null;
    const r = row.getBoundingClientRect();
    const o = map.getBoundingClientRect();
    return { x: r.left - o.left + (row.classList.contains("top") ? -5 : 23), y: r.top - o.top + (r.height - NH) / 2 };
  };
  const syncMap = () => {
    const { goal, pairs, edge: e } = layout();
    edge = e;
    const ids = Object.keys(goal).filter((k) => k.startsWith("x ")).map((k) => k.slice(2));
    for (const [id, node] of nodes) if (!ids.includes(id)) {
      nodes.delete(id);
      B.play(node, [{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: "forwards" }).finished.then(() => node.remove(), () => node.remove());
    }
    for (const id of ids) {
      const s = B.session(id);
      const a = B.agent(s.agent);
      const main = id === a.main;
      let node = nodes.get(id);
      if (!node) {
        node = h("button", { class: "node", type: "button", onclick: () => B.go(id) }, main && mark(a), lamp(s.state), h("span", { class: "txt cut" }, h("b", { class: "cut" }, main ? a.id : s.title), h("span", { class: "sub cut" })));
        nodes.set(id, node);
        cloud.append(node);
        const from = spread[`x ${s.parent}`] != null ? { x: spread[`x ${s.parent}`], y: spread[`y ${s.parent}`] } : rowAt(id) ?? { x: goal[`x ${id}`], y: goal[`y ${id}`] };
        spread[`x ${id}`] = from.x;
        spread[`y ${id}`] = from.y;
        if (spread.p > 50) B.play(node, [{ opacity: 0 }, { opacity: 1 }], { duration: 420 });
      }
      node.className = `node ${s.state}${main ? " main" : ""}${id === B.at.session ? " here" : ""}`;
      setLamp($(".lamp", node), s.state);
      B.swap($(".sub", node), main ? s.title : s.state === "waiting" ? s.asks?.text ?? "" : B.doing(s));
    }
    const wanted = [...pairs.map(([a, b]) => ({ id: `${a}>${b}`, a, b })), ...B.world.threads.map((t) => ({ id: t.id, a: t.by, b: "l-year", thread: true }))];
    links = wanted.map((w) => ({ ...w, path: links.find((x) => x.id === w.id)?.path ?? v("path", { "data-link": w.id }) }));
    for (const w of links) w.path.setAttribute("class", w.thread ? "thread" : B.session(w.b).state);
    wires.replaceChildren(...links.map((w) => w.path), threadName, lights);
    B.oneBreath(cloud);
    return goal;
  };
  const unfold = () => {
    folding = false;
    map.hidden = false;
    const fresh = spread.p < 1;
    const goal = syncMap();
    if (fresh) for (const id of nodes.keys()) {
      const r = rowAt(id);
      if (r) Object.assign(spread, { [`x ${id}`]: r.x, [`y ${id}`]: r.y });
    }
    win.classList.add("unfolded");
    drawSpread(spread);
    B.springTo(spread, goal, drawSpread, { stiffness: 120, damping: 19 });
  };
  const fold = () => {
    const goal = { p: 0 };
    for (const id of nodes.keys()) {
      const r = rowAt(id) ?? { x: -260, y: 300 };
      Object.assign(goal, { [`x ${id}`]: r.x, [`y ${id}`]: r.y });
    }
    folding = true;
    B.springTo(spread, goal, drawSpread, { stiffness: 190, damping: 28 });
    setTimeout(() => folding && win.classList.remove("unfolded"), 150);
  };
  const shine = (id, back, colour) => {
    const path = links.find((w) => w.b === id)?.path;
    if (!path || map.hidden || B.calm) return;
    const dot = v("circle", { class: "bead-of-light", r: 4, style: `fill:${colour}` });
    lights.append(dot);
    const t0 = performance.now();
    const step = (now) => {
      const t = clamp((now - t0) / 900, 0, 1);
      const e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      const at = path.getPointAtLength(path.getTotalLength() * (back ? 1 - e : e));
      dot.setAttribute("cx", at.x);
      dot.setAttribute("cy", at.y);
      dot.setAttribute("opacity", Math.min(1, 5 * t, 5 * (1 - t)));
      if (t < 1) requestAnimationFrame(step);
      else dot.remove();
    };
    requestAnimationFrame(step);
  };

  const drawPlace = (was) => {
    const { place, face, session } = B.at;
    const isMap = place === "flow";
    const from = was?.place === "flow" && place === "room" && nodes.get(session)?.getBoundingClientRect();
    if (isMap) unfold();
    else if (was?.place === "flow") fold();
    const on = isMap ? null : place === "room" ? (face === "code" ? "code" : "term") : place;
    if (on) for (const [id, node] of Object.entries(panes)) {
      if (id === on && node.hidden) {
        node.hidden = false;
        if (was) B.play(node, [{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }], { duration: 440 });
      } else if (id !== on) node.hidden = true;
    }
    if (from) {
      const to = stage.getBoundingClientRect();
      B.play(stage, [{ transformOrigin: "0 0", transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`, opacity: 0.1 }, { transformOrigin: "0 0", transform: "none", opacity: 1 }], { duration: 620, easing: B.ease.glide });
    }
    if (!isMap) win.dataset.side = on === "term" ? "on" : "off";
    if (term.shown !== B.here()) {
      term.show(B.here());
      if (was) B.play(term.view, [{ opacity: 0 }, { opacity: 1 }], { duration: 320 });
    }
    if (place === "board") boardView.draw();
  };
  const draw = () => {
    drawTree();
    drawSide();
    drawRest();
    setBead();
    if (B.at.place === "board") boardView.draw();
    if (B.at.place === "flow") B.springTo(spread, syncMap(), drawSpread, { stiffness: 120, damping: 19 });
    B.oneBreath(win);
  };

  B.on("move", (was) => {
    if (["facts", "ask", "done"].includes(mode)) show("rest");
    drawPlace(was);
  });
  B.on("change", draw);
  B.on("doing", ({ s }) => {
    if (B.at.place === "board") boardView.draw();
    if (B.at.place === "flow" && nodes.has(s.id) && s.role !== "main") B.swap($(".sub", nodes.get(s.id)), B.doing(s));
    if (s.id === B.at.session) drawSide();
  });
  B.on("start", ({ s }) => setTimeout(() => shine(s.id, false, "#67d3ff"), 420));
  B.on("ask", ({ s }) => {
    shine(s.id, true, "#ffb84d");
    if (["search", "note", "begin"].includes(mode) || B.at.session === s.id) return;
    drawAsk(s);
    show("ask", 8000);
  });
  B.on("answer", () => mode === "ask" && show("rest"));
  B.on("finish", ({ s }) => {
    shine(s.id, true, "#6fdba0");
    if (!["search", "note", "begin"].includes(mode)) said("circle-check", s.title, `is done, ${s.pr} is merged`);
  });
  B.on("search", search);
  B.on("note", () => {
    noteText.value = "";
    show("note");
    noteText.focus({ preventScroll: true });
  });
  B.on("typeprompt", async () => {
    B.go("h-main");
    if (B.at.face === "code") B.face("agents");
    const text = "How far is the calendar?";
    await term.type(text);
    B.story.prompt(text);
  });
  B.on("escape", () => {
    if (mode !== "rest") return show("rest");
    if (B.at.place !== "room") return B.place("room");
    if (B.at.face === "code") return B.face("agents");
    B.go(B.agent(B.here().agent).main);
  });

  const opening = async () => {
    if (B.calm) return;
    const parts = [left, stage, right, views];
    clearTimeout(timer);
    show("hello");
    beadAt.s = 0;
    placeBead();
    Object.assign(size, { w: 64, h: 64, r: 32, live: false });
    frame(size);
    const middle = win.clientHeight / 2 - 60;
    const hold = parts.map((n) => B.play(n, [{ opacity: 0 }, { opacity: 0 }], { duration: 1500, fill: "both" }));
    await B.play(isle, [{ transform: `translateY(${middle}px) scale(0.4)`, opacity: 0 }, { transform: `translateY(${middle}px) scale(1)`, opacity: 1 }], { duration: 560, easing: B.ease.spring, fill: "forwards" }).finished;
    fit();
    await new Promise((r) => setTimeout(r, 780));
    show("rest");
    hold.forEach((x) => x.cancel());
    isle.getAnimations().forEach((x) => x.cancel());
    B.play(isle, [{ transform: `translateY(${middle}px)` }, { transform: "none" }], { duration: 760, easing: B.ease.glide });
    const arrive = (n, from, delay) => B.play(n, [{ opacity: 0, transform: from }, { opacity: 1, transform: "none" }], { duration: 760, delay, easing: B.ease.glide, fill: "backwards" });
    arrive(left, "translateX(-26px)", 120);
    arrive(stage, "translateY(36px) scale(0.965)", 60);
    arrive(right, "translateX(26px)", 160);
    arrive(views, "none", 260);
    setTimeout(setBead, 620);
  };
  B.on("open", opening);

  const first = new URLSearchParams(location.search);
  B.still = true;
  faces.rest.classList.add("on");
  drawPlace();
  draw();
  B.still = false;
  if (first.get("at")) B.go(first.get("at"));
  if (first.get("place")) B.place(first.get("place"));
  if (first.get("face")) B.face(first.get("face"));
  document.fonts.ready.then(() => mode === "rest" && fit());
  new ResizeObserver(() => {
    if (B.at.place === "flow") B.springTo(spread, syncMap(), drawSpread, { stiffness: 120, damping: 19 });
  }).observe(win);
  B.boot("island");
  if (!B.small && !first.has("still")) opening();
})();
