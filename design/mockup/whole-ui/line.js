(() => {
  "use strict";

  const B = window.B;
  const { h, s: v, icon, $, $$, clamp } = B;

  const HUES = [
    { line: "oklch(0.72 0.15 252)", lit: "oklch(0.86 0.09 245)", mark: "oklch(0.68 0.155 254)" },
    { line: "oklch(0.70 0.12 45)", lit: "oklch(0.85 0.08 50)", mark: "oklch(0.67 0.13 45)" },
    { line: "oklch(0.76 0.115 178)", lit: "oklch(0.89 0.07 178)", mark: "oklch(0.72 0.115 178)" },
    { line: "oklch(0.71 0.155 296)", lit: "oklch(0.86 0.09 296)", mark: "oklch(0.68 0.16 296)" },
    { line: "oklch(0.77 0.14 122)", lit: "oklch(0.90 0.10 120)", mark: "oklch(0.74 0.14 122)" },
    { line: "oklch(0.73 0.14 326)", lit: "oklch(0.87 0.08 326)", mark: "oklch(0.70 0.15 326)" },
  ];
  const BRAND = "oklch(0.70 0.205 354)";
  const hue = (colour) => HUES[colour % HUES.length];
  const paint = (node, colour) => {
    const c = hue(colour);
    for (const [k, x] of Object.entries({ line: c.line, l: c.line, lit: c.lit, mark: c.mark, "mark-ink": "oklch(0.17 0.03 260)" })) node.style.setProperty(`--${k}`, x);
    return node;
  };
  const bullet = (a, small) => paint(h("span", { class: `bullet${small ? " s" : ""}`, title: a.id }, a.letters), a.colour);

  const LOOP = "M6.4 5.2C6.4 8.4 8.4 8.8 11.6 8.8C15.4 8.8 18 11.1 18 14.2S15.4 19.6 11.6 19.6C8.4 19.6 6.4 19.6 6.4 22.4";
  const logo = () => v("svg", { class: "logo", viewBox: "0 0 24 24", "aria-hidden": "true" },
    v("path", { class: "loop", d: LOOP, pathLength: 1 }),
    v("path", { class: "stem", d: "M6.4 1.6V22.4", pathLength: 1 }));

  const station = (g, state, x, y, scale = 1) => {
    g.setAttribute("class", `st ${state}`);
    g.setAttribute("transform", `translate(${x} ${y}) scale(${scale})`);
    if (g.dataset.state === state) return g;
    const had = g.dataset.state != null;
    g.dataset.state = state;
    const c = (cls, r) => v("circle", { class: cls, r });
    const parts = {
      working: () => [c("ground", 6), c("ring", 4.9), c("core", 2.9)],
      background: () => [c("ground", 6), c("ring", 4.4)],
      idle: () => [c("ground", 5.6), c("ring", 3.8)],
      waiting: () => [c("ground", 8), c("ring", 6.6), c("core", 4.9)],
      finished: () => [c("ground", 7.5), c("ring", 6.4), v("path", { d: "M-2.7 0.2L-0.8 2.1L2.8 -1.9" })],
    }[state] ?? (() => [c("ground", 5.6), c("ring", 3.8)]);
    g.replaceChildren(...parts());
    if (had) {
      const pop = v("g");
      pop.append(...g.childNodes);
      g.append(pop);
      B.play(pop, [{ transform: "scale(0.3)" }, { transform: "scale(1)" }], { duration: 520, easing: B.ease.spring });
      if (state === "waiting") ripple(g);
    }
    return g;
  };
  const ripple = (g) => {
    for (const delay of [0, 260]) {
      const ring = v("circle", { r: 6, fill: "none", stroke: "var(--ask)", "stroke-width": 1.5, opacity: 0 });
      g.append(ring);
      B.play(ring, [{ r: "6px", opacity: 0.9 }, { r: "19px", opacity: 0 }], { duration: 900, delay }).finished.then(() => ring.remove(), () => ring.remove());
    }
  };
  const dot = (state) => v("svg", { class: "st-dot", viewBox: "-8 -8 16 16" }, station(v("g"), state, 0, 0));

  const win = $("#win");

  const under = v("svg", { class: "wire under" }, v("path", { class: "ground" }));
  const beam = v("radialGradient", { id: "beam", gradientUnits: "userSpaceOnUse", r: 980 },
    v("stop", { offset: 0, "stop-opacity": 1 }), v("stop", { offset: 0.16, "stop-opacity": 0.92 }), v("stop", { offset: 0.62, "stop-opacity": 0.3 }), v("stop", { offset: 1, "stop-opacity": 0.13 }));
  const over = v("svg", { class: "wire over" }, v("defs", null, beam), v("path", { class: "halo" }), v("path", { class: "beam" }), v("g", { class: "runs" }));

  const waitPill = h("button", { class: "waits", type: "button", title: "Go to the next agent that waits for you", onclick: B.next }, h("i"), h("span"), h("kbd", null, "⌘⇧J"));
  const bar = h("header", { class: "bar" },
    h("div", { class: "lead" }, B.lights(), logo(), h("span", { class: "word" }, "booster")),
    h("button", { class: "find", type: "button", onclick: () => B.tell("search") }, icon("search"), h("span", null, "Search everything"), h("span", { class: "push" }), h("kbd", null, "⇧ ⇧")),
    h("div", { class: "tail" }, waitPill,
      h("button", { class: "key", type: "button", title: "Write a note", onclick: () => B.tell("note") }, icon("notebook-pen")),
      h("button", { class: "key", type: "button", title: "Settings (not in this mockup)" }, icon("settings"))));

  const tabKey = (name, tip, on, fn) => h("button", { class: "key", type: "button", title: tip, "aria-pressed": on ? "true" : null, onclick: fn }, icon(name));
  const placeRow = (id, name, ic, end) => h("button", { class: "place", type: "button", "data-place": id, onclick: () => B.place(id) }, icon(ic), h("span", null, name), h("span", { class: "end" }, end));
  const places = h("nav", { class: "places" }, placeRow("board", "Board", "square-kanban", ""), placeRow("overview", "Overview", "chart-gantt", "6 Plans"), placeRow("flow", "Flow", "waypoints", ""));
  const groups = h("div");
  const apart = h("div");
  const tree = h("div", { class: "tree", onscroll: () => {
    wire();
    drawFlow();
  } }, groups, apart);
  const left = h("aside", { class: "left" },
    h("div", { class: "tabs" }, tabKey("network", "Agents", true), tabKey("layers", "Projects (not in this mockup)"), tabKey("folder-tree", "Files", false, () => B.face("code")), tabKey("git-compare", "Changes", false, () => B.face("code")), h("span", { class: "push" }), h("button", { class: "key", type: "button", title: "New session", onclick: () => ask("session") }, icon("plus"))),
    places, tree);

  const term = B.terminal();
  const code = h("div", { class: "codeface" },
    h("div", { class: "files" }, h("p", { class: "hint" }, "Since main, by this session"), B.changes.map((c, i) => h("div", { class: `fl${i ? "" : " on"}` }, icon("file-code"), h("span", { class: "cut" }, c.path.split("/").pop()), h("span", { class: "c num" }, h("span", { class: "plus" }, `+${c.added}`), c.removed ? h("span", { class: "minus" }, ` −${c.removed}`) : "")))),
    h("div", { class: "diffbox" }, h("div", { class: "crumb" }, "src", icon("chevron-right"), "calendar", icon("chevron-right"), h("b", null, "Month.tsx")), B.code()));
  const thumb = h("span", { class: "thumb" });
  const faceKey = (id, name, ic) => h("button", { type: "button", "data-face": id, title: "Cmd Shift Space changes the side", onclick: () => B.face(id) }, icon(ic), name);
  const faces = h("div", { class: "faces" }, thumb, faceKey("agents", "Agent", "terminal"), faceKey("code", "Code", "code-xml"));
  const title = h("h1", { class: "cut" });
  const sub = h("span", { class: "sub cut" });
  const chg = h("button", { class: "chg num", type: "button", title: "Look at the changes", onclick: () => B.face("code") });
  const headBullet = h("span");
  const asksText = h("span", { class: "cut" });
  const asksBar = h("div", { class: "asks-bar", role: "status" }, h("i"), asksText, h("button", { type: "button", onclick: () => B.story.answer(B.at.session) }, "Needs no answer"));
  const shellIn = h("div", { class: "in" }, h("div", { class: "hd" }, h("b", null, "Shells"), h("button", { type: "button", "aria-pressed": "true" }, "harbor"), h("button", { type: "button" }, "ledger, feat/year-report"), h("button", { type: "button" }, "~")),
    h("pre", { html: "<i>~/code/harbor</i> main\n<em>❯</em> npm run dev\n  ready in 312 ms, http://localhost:5173\n<em>❯</em> " }));
  const shells = h("div", { class: "shells", hidden: true }, shellIn);
  const faceview = h("div", { class: "faceview" }, term.view, code);
  const room = h("section", { class: "room" }, h("div", { class: "head" }, headBullet, title, sub, h("span", { class: "push" }), chg, faces), h("div", null, asksBar), faceview, shells);

  const tickText = h("span", { class: "sub cut" }, "The last three hours. A line that leaves is work that an Agent gave away; it comes back with the result.");
  const canvas = h("div", { class: "canvas" });
  const flow = h("section", { class: "flow", hidden: true }, h("header", null, h("h1", null, "Flow"), tickText), canvas);
  const cols = h("div", { class: "cols" });
  const board = h("section", { class: "board", hidden: true }, h("header", null, h("h1", null, "Board"), h("span", { class: "sub" }, "every Project"), h("span", { class: "push" }), tabKey("list-filter", "Filter the cards (not in this mockup)"), h("button", { class: "key", type: "button", title: "Write a note", onclick: () => B.tell("note") }, icon("plus"))), cols);
  const overview = h("section", { class: "overview", hidden: true }, h("header", null, h("h1", null, "Overview"), h("span", { class: "sub" }, "what was done, what is under way and what comes next")), B.overview((a) => bullet(a)));
  const stage = h("main", { class: "stage" }, room, flow, board, overview);

  let filter = "all";
  const chip = (id, name) => h("button", { type: "button", "aria-pressed": String(id === filter), onclick: (e) => {
    filter = id;
    $$(".chips button").forEach((b) => b.setAttribute("aria-pressed", String(b === e.currentTarget)));
    drawGraph();
  } }, name);
  const graph = h("div", { class: "graph" });
  const cardsView = h("div", { class: "cardsview", hidden: true });
  const askView = h("div", { class: "askview", hidden: true },
    h("div", { class: "talk" }, B.asked.map((m) => m.you ? h("p", { class: "you" }, m.you) : h("div", { class: "say" }, h("p", null, m.say), m.files.map((f) => h("button", { type: "button", onclick: () => B.face("code") }, icon("file-code"), f))))),
    h("label", { class: "askfield" }, h("input", { type: "text", placeholder: "Ask about the code of harbor", spellcheck: "false" }), h("span", null, "Haiku 5.5")));
  const chips = h("div", { class: "chips" }, chip("all", "All"), chip("ask", "For you"), chip("section", "Sections"), chip("end", "Done"));
  let view = "activity";
  const viewKey = (id, name, ic) => h("button", { class: "key", type: "button", title: name, "data-view": id, "aria-pressed": String(id === view), onclick: () => showView(id) }, icon(ic));
  const right = h("aside", { class: "right" }, h("header", null, viewKey("activity", "Activity", "activity"), viewKey("cards", "Cards", "square-kanban"), viewKey("ask", "Ask about code", "message-circle-question-mark"), h("span", { class: "push" }), chips), graph, cardsView, askView);
  const showView = (id) => {
    if (id === view) return;
    const order = ["activity", "cards", "ask"];
    const dir = Math.sign(order.indexOf(id) - order.indexOf(view));
    view = id;
    $$("[data-view]", right).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === id)));
    chips.hidden = id !== "activity";
    for (const [k, node] of Object.entries({ activity: graph, cards: cardsView, ask: askView })) node.hidden = k !== id;
    if (id === "activity") drawGraph();
    if (id === "cards") drawCards();
    B.play({ activity: graph, cards: cardsView, ask: askView }[id], [{ opacity: 0, transform: `translateX(${dir * 18}px)` }, { opacity: 1, transform: "none" }], { duration: 340 });
  };

  const meter = (name, use, tip) => h("span", { class: "meter num", title: tip }, name, h("u", { vars: { use: `${use}%` } }), `${use} %`);
  const shellKey = h("button", { type: "button", "aria-pressed": "false", onclick: () => shellsOpen(shells.hidden) }, icon("square-terminal"), "Shells");
  const folder = h("span", { class: "cut" });
  const busy = h("span", { class: "cut" });
  win.append(under, bar, left, stage, right,
    h("footer", { class: "foot" }, meter("5 h", B.world.limits.hours, "The 5-hour limit of the Claude account"), meter("7 d", B.world.limits.days, "The 7-day limit of the Claude account")),
    h("footer", { class: "foot" }, shellKey, folder),
    h("footer", { class: "foot" }, busy),
    over);

  const shut = new Set();
  const railOf = (row) => $(".rail", row);
  const paths = (rail, wanted) => {
    const sig = JSON.stringify(wanted);
    if (rail.dataset.sig === sig) return;
    rail.dataset.sig = sig;
    $$("path.l", rail).forEach((p) => p.remove());
    rail.prepend(...wanted.map((p) => v("path", { class: `l ${p.c ?? ""}`, d: p.d })));
  };

  const X0 = 22;
  const X1 = 40;
  const makeRow = (r) => {
    const row = h("div", { class: "row", "data-row": r.id, onclick: () => r.s ? B.go(r.s.id) : r.t && B.go(r.type === "sent" ? "l-year" : r.t.by) }, v("svg", { class: "rail" }));
    if (r.type === "session") {
      row.append(h("span", { class: "nm cut" }, r.s.title), h("span", { class: "end" }));
      railOf(row).append(v("g"));
      row.dataset.session = r.s.id;
    }
    if (r.type === "got") row.append(bullet(B.agent(r.t.from), true), h("span", { class: "nm cut" }, r.t.what));
    if (r.type === "yours") row.append(h("span", { class: "nm" }, "Yours"));
    if (r.type === "sent") row.append(bullet(B.agent(r.t.to), true), h("span", { class: "nm cut" }, r.t.what));
    return row;
  };
  const fillRow = (row, r, place) => {
    const d1 = r.depth === 1;
    const x = d1 ? X1 : X0;
    row.className = `row ${d1 ? "d1 " : ""}${r.type === "got" || r.type === "yours" ? "head " : ""}${r.type === "sent" ? "sent " : ""}${r.s ? `${r.s.state} ` : ""}${r.s?.role === "orchestrator" ? "lead " : ""}${r.s && B.at.place === "room" && r.s.id === B.at.session ? "here" : ""}`;
    const lines = [];
    if (place.stem) lines.push({ d: `M${X0} 0V26` });
    if (r.type === "session" && !d1) lines.push({ d: place.stem ? "M0 0" : `M${X0} 0V13` });
    if (r.type === "got" || r.type === "yours") lines.push({ d: `${place.stem ? "" : `M${X0} 0V2`}M${X0} 2C${X0} 14 ${X1} 11 ${X1} 24` });
    if (r.type === "session" && d1) {
      lines.push({ d: place.afterLead ? `M${X0} -7C${X0} 5 ${X1} -6 ${X1} 8` : `M${X1} 0V13` });
      if (place.more) lines.push({ d: `M${X1} 13V26` });
    }
    if (r.type === "sent") lines.push({ d: `M${X1} 0C${X1} 9 43 12 51 12`, c: "dash" });
    paths(railOf(row), lines);
    if (r.type === "sent") row.style.setProperty("--to", hue(B.agent(r.t.to).colour).line);
    if (!r.s) return;
    station($("g", railOf(row)), r.s.state, x, 13);
    const end = $(".end", row);
    const word = r.s.state === "waiting" ? "asks" : r.s.state === "finished" ? B.clock(r.s.end) : r.s.state === "background" ? "1 task" : "";
    end.className = `end num ${r.s.state === "waiting" ? "asks" : ""}`;
    B.text(end, word);
  };

  const makeGroup = (a) => {
    const kids = h("div", { class: "kids" });
    const tool = (name, tip, cls, fn) => h("button", { class: `key ${cls}`, type: "button", title: tip, onclick: (e) => {
      e.stopPropagation();
      fn();
    } }, icon(name));
    const tools = h("span", { class: "tools" }, tool("plus", `New session in ${a.id}`, "", () => ask("session", a.id)), tool("chevron-down", "Fold", "fold", () => {
      shut.has(a.id) ? shut.delete(a.id) : shut.add(a.id);
      drawTree();
      settle(200);
    }));
    const top = h("div", { class: "top", "data-row": `top-${a.id}`, onclick: () => a.main && B.session(a.main) && B.go(a.main) },
      v("svg", { class: "rail" }, v("g")), bullet(a), h("span", { class: "nm cut" }, a.id), h("span", { class: "end" }, h("span", { class: "more" })), a.main && h("span", { class: "what cut" }), a.main && tools);
    if (a.main) top.dataset.session = a.main;
    return paint(h("section", { class: `group${a.main ? "" : " quiet"}`, "data-agent": a.id }, top, kids), a.colour);
  };
  const fillGroup = (node, a) => {
    if (!a.main) return;
    const m = B.session(a.main);
    const rows = B.rows(a);
    const top = $(".top", node);
    const isShut = shut.has(a.id);
    node.classList.toggle("shut", isShut);
    top.classList.toggle("here", B.at.place === "room" && B.at.session === a.main);
    B.text($(".what", top), m.title);
    const waits = rows.filter((r) => r.s?.state === "waiting").length;
    const more = $(".more", top);
    const sig = `${isShut && `${waits} ${rows.length}`}|${m.brings ?? a.results ?? 0}`;
    if (more.dataset.sig !== sig) {
      more.dataset.sig = sig;
      const n = m.brings ?? a.results ?? 0;
      more.replaceChildren(...[isShut && !waits ? `${rows.length} more` : null, n ? h("span", { class: "brings", title: "A result that you have not seen" }, icon("inbox"), n > 1 ? String(n) : "") : null, isShut && waits ? h("span", { class: "pill" }, `${waits} waits`) : null].filter(Boolean));
      if (n) B.play(more, [{ transform: "scale(0.6)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 460, easing: B.ease.spring });
    }
    paths(railOf(top), [{ d: `M${X0} 23V31` }, ...(rows.length && !isShut ? [{ d: `M${X0} 40V50` }] : [])]);
    station($("g", railOf(top)), m.state, X0, 36);
    let lastStem = -1;
    rows.forEach((r, i) => (r.depth === 0 ? (lastStem = i) : 0));
    B.list($(".kids", node), rows.map((r, i) => ({ ...r, i })), {
      make: makeRow,
      update: (row, r) => fillRow(row, r, { stem: r.i < lastStem, afterLead: rows[r.i - 1]?.s?.role === "orchestrator", more: rows[r.i + 1]?.depth === 1 }),
      enter: (row) => {
        B.grow(row, { ms: 420 });
        const g = $("g", railOf(row));
        B.play(g.firstChild.parentNode, [{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }], { duration: 620 });
        B.play($(".nm", row), [{ opacity: 0, transform: "translateX(-10px)" }, { opacity: 0, transform: "translateX(-10px)", offset: 0.4 }, { opacity: 1, transform: "none" }], { duration: 760 });
      },
      leave: (row, done) => B.shrink(row, done),
    });
  };
  const drawTree = () => {
    B.list(groups, B.world.agents, { make: makeGroup, update: fillGroup });
    if (!apart.childNodes.length) {
      apart.append(h("p", { class: "part" }, "Projects with no Agent"), ...B.world.apart.map((p) => paint(h("section", { class: "group quiet" }, h("div", { class: "top" }, bullet(p), h("span", { class: "nm" }, p.id))), p.colour)));
    }
    for (const row of $$(".place")) row.classList.toggle("here", row.dataset.place === B.at.place);
    const cards = B.cards();
    B.text($("[data-place=board] .end", places), `${cards.you.length} for you`);
    B.text($("[data-place=flow] .end", places), `${B.working().length} at work`);
    B.text(busy, `${B.working().length} at work, ${B.waiting().length} ${B.waiting().length === 1 ? "waits" : "wait"} for you`);
    const waits = B.waiting().length;
    waitPill.hidden = !waits;
    B.text($("span", waitPill), waits === 1 ? "1 waits" : `${waits} wait`);
  };

  const rectIn = (node) => {
    const r = node.getBoundingClientRect();
    const o = win.getBoundingClientRect();
    return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height };
  };
  const hereRow = () => (B.at.place === "room" ? $(`.tree [data-session="${B.at.session}"]`) : $(`.place[data-place="${B.at.place}"]`));

  const round = ({ x, y, w, h: d }, r) => `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + d - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + d}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + d - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
  const joined = (b, t, reach) => {
    if (!t || reach < 0.02) return round(b, 12);
    const R = b.x + b.w;
    const D = b.y + b.h;
    const lx = b.x - reach * (b.x - t.x);
    const up = t.y - b.y;
    const down = D - (t.y + t.h);
    const cu = clamp(up, 0, 9);
    const cd = clamp(down, 0, 9);
    const rt = clamp(up - cu, 0, 12);
    const rb = clamp(down - cd, 0, 12);
    const k = Math.min(9, (b.x - lx) / 2, t.h / 2);
    const e = t.y + t.h;
    return `M${lx + k} ${t.y}H${b.x - cu}A${cu} ${cu} 0 0 0 ${b.x} ${t.y - cu}V${b.y + rt}A${rt} ${rt} 0 0 1 ${b.x + rt} ${b.y}H${R - 12}A12 12 0 0 1 ${R} ${b.y + 12}V${D - 12}A12 12 0 0 1 ${R - 12} ${D}H${b.x + rb}A${rb} ${rb} 0 0 1 ${b.x} ${D - rb}V${e + cd}A${cd} ${cd} 0 0 0 ${b.x - cd} ${e}H${lx + k}A${k} ${k} 0 0 1 ${lx} ${e - k}V${t.y + k}A${k} ${k} 0 0 1 ${lx + k} ${t.y}Z`;
  };

  const lag = { y: 0, h: 0 };
  const focus = { mix: 0 };
  let focusOn = null;
  let tabWas = null;
  const measure = () => {
    const row = hereRow();
    const box = rectIn(stage);
    if (!row || !row.offsetHeight) return { box, tab: null };
    const t = rectIn(row);
    const clip = B.at.place === "room" ? rectIn(tree) : { y: 0, h: 1e5 };
    const y = t.y + lag.y;
    const e = y + t.h + lag.h;
    if (e < clip.y + 10 || y > clip.y + clip.h - 10) return { box, tab: null };
    const top = Math.max(y, clip.y);
    return { box, tab: { x: t.x, y: top, h: Math.min(e, clip.y + clip.h) - top } };
  };
  const wire = () => {
    const { box, tab } = measure();
    tabWas = tab;
    const shape = joined(box, tab, 1);
    $(".ground", under).setAttribute("d", shape);
    let line = shape;
    let cx = tab ? box.x - 20 : box.x + box.w / 2;
    let cy = tab ? tab.y + tab.h / 2 : box.y;
    if (focusOn && focus.mix > 0.001) {
      const m = focus.mix;
      const to = rectIn(focusOn);
      const mix = (a, b) => a + (b - a) * m;
      const b = { x: mix(box.x, to.x), y: mix(box.y, to.y), w: mix(box.w, to.w), h: mix(box.h, to.h) };
      const reach = clamp(1 - m * 2.2, 0, 1);
      line = m > 0.45 || !tab ? round(b, 13) : joined(b, { ...tab, y: clamp(tab.y, b.y + 20, b.y + b.h - 60) }, reach);
      cx = mix(cx, to.x + to.w / 2);
      cy = mix(cy, to.y);
    }
    for (const p of $$(".halo, .beam", over)) p.setAttribute("d", line);
    beam.setAttribute("cx", cx);
    beam.setAttribute("cy", cy);
    placeThumb();
  };
  let until = 0;
  let running = false;
  const settle = (ms = 480) => {
    until = Math.max(until, performance.now() + ms);
    if (running) return;
    running = true;
    const step = () => {
      wire();
      drawFlow();
      if (performance.now() < until) requestAnimationFrame(step);
      else running = false;
    };
    requestAnimationFrame(step);
  };
  const colourHere = () => (B.at.place === "room" ? hue(B.agent(B.here().agent).colour).line : BRAND);
  const glide = () => {
    const was = tabWas;
    lag.y = lag.h = 0;
    const { tab } = measure();
    if (was && tab) {
      lag.y = was.y - tab.y;
      lag.h = was.h - tab.h;
      Object.assign((lag.speed ??= {}), { y: 0, h: 0 });
      B.springTo(lag, { y: 0, h: 0 }, () => {}, { stiffness: 260, damping: 27 });
    }
    win.style.setProperty("--beam", colourHere());
    settle(620);
  };
  const lead = (node) => {
    focusOn = node ?? focusOn;
    B.springTo(focus, { mix: node ? 1 : 0 }, () => {
      wire();
      if (!node && focus.mix < 0.002) focusOn = null;
    }, { stiffness: 210, damping: 27 });
    if (node) requestAnimationFrame(() => (focus.goal.mix = 1));
  };

  const run = (d, colour, ms = 760, width = 3) => {
    if (B.calm) return Promise.resolve();
    const g = v("g");
    const probe = v("path", { d });
    const length = probe.getTotalLength();
    if (!length) return Promise.resolve();
    $(".runs", over).append(g);
    const tails = [[Math.min(150, length * 0.6), 0.22, 2.2], [Math.min(80, length * 0.4), 0.5, 1], [Math.min(26, length * 0.2), 1, 0.4]];
    const all = tails.map(([tail, opacity, glow]) => {
      const p = v("path", { class: "run", d, stroke: colour, opacity, "stroke-width": width + glow, "stroke-dasharray": `${tail} ${length + 400}` });
      g.append(p);
      return B.play(p, [{ strokeDashoffset: `${tail}px` }, { strokeDashoffset: `${-length}px` }], { duration: ms, easing: "cubic-bezier(0.45, 0.05, 0.35, 1)", fill: "both" }).finished;
    });
    return Promise.all(all).then(() => g.remove(), () => g.remove());
  };
  const stationAt = (id) => {
    const g = $(`.tree [data-session="${id}"] .rail g`);
    if (!g || !g.closest("[data-session]").offsetHeight) return null;
    const row = rectIn(g.closest("[data-session]"));
    const m = g.getAttribute("transform").match(/translate\(([\d.]+) ([\d.]+)/);
    return { x: row.x + Number(m[1]), y: row.y + Number(m[2]) };
  };
  const lineBetween = (a, b) => {
    if (Math.abs(a.x - b.x) < 2) return `M${a.x} ${a.y}V${b.y}`;
    const dir = Math.sign(b.y - a.y) || 1;
    return a.x < b.x ? `M${a.x} ${a.y}V${b.y - dir * 20}C${a.x} ${b.y - dir * 8} ${b.x} ${b.y - dir * 14} ${b.x} ${b.y}` : `M${a.x} ${a.y}C${a.x} ${a.y + dir * 14} ${b.x} ${a.y + dir * 8} ${b.x} ${a.y + dir * 20}V${b.y}`;
  };
  const travel = (from, to, colour) => {
    const a = stationAt(from);
    const b = stationAt(to);
    return a && b ? run(lineBetween(a, b), colour, clamp(360 + Math.abs(a.y - b.y) * 2.4, 460, 1000)) : Promise.resolve();
  };
  const arrive = (id, colour) => {
    const at = stationAt(id);
    if (!at || B.calm) return;
    const ring = v("circle", { cx: at.x, cy: at.y, r: 6, fill: "none", stroke: colour, "stroke-width": 1.75 });
    $(".runs", over).append(ring);
    B.play(ring, [{ r: "5px", opacity: 1 }, { r: "17px", opacity: 0 }], { duration: 620 }).finished.then(() => ring.remove(), () => ring.remove());
  };
  const promptPath = () => {
    const { box, tab } = measure();
    const at = B.at.place === "room" && stationAt(B.at.session);
    if (!tab || !at) return null;
    const e = tab.y + tab.h;
    return { to: `M${box.x + 210} ${box.y + box.h - 1}H${box.x + 12}A12 12 0 0 1 ${box.x} ${box.y + box.h - 12}V${e + 9}A9 9 0 0 0 ${box.x - 9} ${e}H${at.x}V${at.y}` };
  };

  const placeThumb = () => {
    const on = $(`[data-face="${B.at.face}"]`, faces);
    if (!on || !on.offsetWidth) return;
    thumb.style.width = `${on.offsetWidth}px`;
    thumb.style.transform = `translateX(${on.offsetLeft}px)`;
  };
  const drawHead = () => {
    const s = B.here();
    const a = B.agent(s.agent);
    if (headBullet.dataset.a !== a.id) {
      headBullet.dataset.a = a.id;
      headBullet.replaceChildren(bullet(a));
    }
    B.text(title, s.role === "main" ? a.id : s.title);
    const about = s.role === "main" ? s.title : s.branch;
    if (sub.dataset.about !== about) {
      sub.dataset.about = about;
      sub.replaceChildren(...(s.role === "main" ? [about] : [icon("git-branch"), about]));
    }
    chg.hidden = !s.files;
    chg.replaceChildren(icon("git-compare"), `${s.files} files`, h("span", { class: "plus" }, `+${s.added}`), h("span", { class: "minus" }, `−${s.removed}`));
    $$("button", faces).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.face === B.at.face)));
    const asks = s.state === "waiting" && !s.asks?.command ? s.asks.text : "";
    if (asks && asksBar.hidden) {
      asksBar.hidden = false;
      asksText.textContent = asks;
      B.grow(asksBar);
    } else if (!asks) asksBar.hidden = true;
    else asksText.textContent = asks;
    B.text(folder, s.branch === "main" ? `~/code/${s.agent}` : `~/code/${s.agent}.worktrees/${s.branch.replace("/", "-")}`);
    if (term.shown !== s) term.show(s);
  };
  const shellsOpen = (on) => {
    shellKey.setAttribute("aria-pressed", String(on));
    if (on) {
      shells.hidden = false;
      B.grow(shells, { ms: 380 });
    } else B.shrink(shells, () => {
      shells.hidden = true;
      shells.getAnimations().forEach((a) => a.cancel());
      shells.style.overflow = shells.style.pointerEvents = "";
    });
    settle(420);
  };

  const lanesOf = (events, mainId) => {
    const lane = new Map([[mainId, 0]]);
    const alive = new Set([0]);
    const rows = [];
    for (const e of [...events].reverse()) {
      const parentLane = lane.get(e.s?.parent) ?? 0;
      if (e.kind === "start") {
        let n = 1;
        while (alive.has(n)) n++;
        lane.set(e.s.id, n);
        const below = new Set(alive);
        alive.add(n);
        rows.push({ ...e, lane: n, from: parentLane, below, above: new Set(alive) });
      } else if (e.kind === "end") {
        const n = lane.get(e.s.id);
        const below = new Set(alive);
        alive.delete(n);
        rows.push({ ...e, lane: n, from: parentLane, below, above: new Set(alive) });
      } else rows.push({ ...e, lane: lane.get(e.s?.id) ?? 0, from: parentLane, below: new Set(alive), above: new Set(alive) });
    }
    return { rows: rows.reverse(), lane, alive, most: Math.max(0, ...[...lane.values()]) };
  };
  const eventWords = (e, a) => {
    const who = e.s.role === "main" ? "main" : e.s.title;
    if (e.kind === "start") return e.s.role === "orchestrator" ? [h("b", null, who), h("span", { class: "w" }, " leads its workers")] : [h("b", null, who), h("span", { class: "w" }, " started")];
    if (e.kind === "section") return [h("b", null, e.text), h("span", { class: "w" }, e.s.role === "main" ? " is done" : `, in ${who}`)];
    if (e.kind === "pr") return [h("b", null, e.text), h("span", { class: "w" }, `, ${who}`)];
    if (e.kind === "ask") return [h("b", null, who), h("span", { class: "w" }, " asked you")];
    if (e.kind === "thread") return e.t.from === a.id ? [h("b", null, `Asked ${e.t.to}`), h("span", { class: "w" }, ` for ${e.t.what}`)] : [h("b", null, `${e.t.from} asked`), h("span", { class: "w" }, ` for ${e.t.what}`)];
    return [h("b", null, who), h("span", { class: "w" }, " came back")];
  };
  const drawGraph = () => {
    const s = B.here();
    const a = B.agent(s.agent);
    paint(graph, a.colour);
    const { rows, lane, alive, most } = lanesOf(B.events(a.id).filter((e) => e.s), a.main);
    const step = most > 6 ? 10 : 12;
    const gut = 14 + most * step + 8;
    graph.style.setProperty("--gut", `${gut}px`);
    const X = (n) => 14 + n * step;
    const wanted = rows.filter((e) => filter === "all" || (filter === "ask" ? e.kind === "ask" : filter === "end" ? e.kind === "end" || e.kind === "pr" : e.kind === "section"));
    const waits = filter === "all" || filter === "ask" ? B.of(a.id).filter((x) => x.state === "waiting") : [];
    const items = [{ id: "live", live: true }, ...waits.map((w) => ({ id: `asks-${w.id}-${w.marks.length}`, asks: w })), ...wanted];
    if (graph.dataset.of !== a.id + filter) {
      graph.dataset.of = a.id + filter;
      graph.replaceChildren();
      graph.kept = null;
      B.play(graph, [{ opacity: 0 }, { opacity: 1 }], { duration: 260 });
    }
    const make = (e) => {
      if (e.live) return h("div", { class: "ev live" }, v("svg", { class: "rail" }), h("span", { class: "now" }));
      const node = h("div", { class: `ev${e.asks ? " asks" : ""}`, onclick: () => B.go((e.asks ?? e.s).id) }, v("svg", { class: "rail" }));
      if (e.asks) node.append(h("span", { class: "t" }, B.since(e.asks.marks.at(-1).at)), h("b", null, e.asks.title), h("span", { class: "w" }, " asks: "), e.asks.asks?.command ?? e.asks.asks?.text ?? "");
      else node.append(h("span", { class: "t" }, B.clock(e.at)), ...eventWords(e, a));
      return node;
    };
    const update = (node, e) => {
      const H = node.offsetHeight || 26;
      const rail = $(".rail", node);
      const cy = e.live ? 16 : 13;
      const out = [];
      const line = (d, cls = "") => out.push(v("path", { class: `l ${cls}`, d }));
      if (e.live) {
        for (const n of alive) line(`M${X(n)} ${cy}V${H}`);
        for (const [id, n] of lane) if (alive.has(n) && B.live(B.session(id) ?? { state: "finished" })) out.push(station(v("g"), B.session(id).state, X(n), cy, 0.86));
        B.text($(".now", node), `${B.of(a.id).filter((x) => x.state === "working" || x.state === "background").length} at work now`);
      } else if (e.asks) {
        for (const n of alive) line(`M${X(n)} 0V${H}`);
        out.push(station(v("g"), "waiting", X(lane.get(e.asks.id) ?? 0), 16, 0.92));
      } else {
        const own = e.kind === "start" || e.kind === "end";
        const full = filter === "all";
        if (full) for (const n of e.below) if (e.above.has(n) && !(own && n === e.lane)) line(`M${X(n)} 0V${H}`);
        if (full && e.kind === "start") line(`M${X(e.from)} ${H}C${X(e.from)} ${cy + 1} ${X(e.lane)} ${H - 2} ${X(e.lane)} ${Math.min(cy, H - 12)}V0`);
        if (full && e.kind === "end") line(`M${X(e.lane)} ${H}V${cy + 6}C${X(e.lane)} ${cy - 8} ${X(e.from)} ${cy + 4} ${X(e.from)} 0`);
        if (e.kind !== "start" && e.kind !== "end") out.push(v("circle", { cx: X(e.lane), cy, r: 4.6, fill: "var(--body)" }), v("circle", { cx: X(e.lane), cy, r: 3.4, fill: e.kind === "ask" ? "var(--ask)" : e.kind === "pr" ? "var(--good)" : "var(--l)" }));
        if (e.kind === "end") out.push(v("circle", { cx: X(e.from), cy: 0, r: 0 }));
      }
      const sig = `${H}|${out.map((o) => o.getAttribute("d") ?? o.dataset?.state ?? o.getAttribute("cx")).join()}`;
      if (rail.dataset.sig !== sig) {
        rail.dataset.sig = sig;
        rail.replaceChildren(...out);
      }
    };
    B.list(graph, items, { make, update, enter: (node) => B.grow(node, { ms: 420 }), leave: (node, done) => B.shrink(node, done) });
    B.oneBreath(graph);
  };

  const DOING = 236;
  const SPAN = 184;
  const flowSvg = v("svg");
  const flowSlide = v("g", { class: "slide" });
  const flowClip = v("clipPath", { id: "past" }, v("rect"));
  const flowBack = v("g");
  const flowEnds = v("g");
  const doings = h("div");
  canvas.append(flowSvg, doings);
  flowSvg.append(v("defs", null, flowClip), flowBack, v("g", { "clip-path": "url(#past)" }, flowSlide), flowEnds);
  const morning = B.now;
  const laneRows = () => {
    const top = rectIn(canvas).y;
    const found = [];
    for (const row of $$(".tree [data-session]")) {
      const s = B.session(row.dataset.session);
      if (!s || !row.offsetHeight) continue;
      found.push({ s, y: rectIn(row).y - top + (s.role === "main" ? 36 : 13) });
    }
    return found;
  };
  const drawFlow = () => {
    if (B.at.place !== "flow") return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const nowX = width - DOING - 22;
    const k = (nowX - 26) / SPAN;
    const X = (at) => nowX + (at - morning) * k;
    const rows = laneRows();
    const yOf = new Map(rows.map((r) => [r.s.id, r.y]));
    const back = [];
    const out = [];
    const ends = [v("path", { class: "nowline", d: `M${nowX} 30V${height}` })];
    for (const { s, y } of rows) back.push(v("path", { class: "guide", d: `M0 ${y}H${nowX}` }), v("rect", { class: "band", "data-band": s.id, x: 0, y: y - 13, width, height: 26 }));
    for (let t = Math.ceil((B.now - SPAN - 40) / 30) * 30; t <= B.now; t += 30) out.push(v("path", { class: "tick", d: `M${X(t)} 30V${height}` }), v("text", { class: "tm", x: X(t), y: 20 }, B.clock(t)));
    for (const { s, y } of rows) {
      const main = B.agent(s.agent).main;
      const from = yOf.get(s.parent) ?? yOf.get(main) ?? y;
      const x0 = X(s.start);
      const gone = s.end != null;
      const x1 = gone ? X(s.end) : X(B.now) + 4000;
      const back_ = gone ? `C${x1 - 2} ${y} ${x1 - 14} ${from} ${x1} ${from}` : "";
      const d = s.id === main ? `M${x0} ${y}H${x1}` : `M${x0} ${from}C${x0 + 14} ${from} ${x0 + 2} ${y} ${x0 + 18} ${y}H${Math.max(x0 + 18, gone ? x1 - 18 : x1)}${back_}`;
      out.push(paint(v("path", { class: `lane${s.id === main ? " main" : ""}${gone ? " gone" : ""}`, d, "data-lane": s.id }), B.agent(s.agent).colour));
    }
    for (const t of B.world.threads) {
      const y0 = yOf.get(t.by);
      const y1 = yOf.get("l-year");
      if (y0 == null || y1 == null) continue;
      const x = X(t.at);
      out.push(paint(v("g", { class: "thread" }, v("path", { class: "way", d: `M${x} ${y0}C${x + 30} ${y0 + 40} ${x - 20} ${y1 - 60} ${x + 8} ${y1 - 8}` }), v("path", { d: `M${x + 1} ${y1 - 14}L${x + 8.5} ${y1 - 6}L${x + 11} ${y1 - 16}` })), B.agent(t.from).colour));
    }
    for (const { s, y } of rows) {
      const a = B.agent(s.agent);
      for (const m of s.marks) {
        const stop = paint(v("circle", { class: `stop ${m.kind}`, cx: X(m.at), cy: y, r: 4.8 }), a.colour);
        stop.addEventListener("mouseenter", () => tip(stop, [h("h3", null, m.text), h("p", { class: "d" }, `${B.clock(m.at)}, ${s.role === "main" ? a.id : s.title}`)], a, "over"));
        stop.addEventListener("mouseleave", hideTip);
        out.push(stop);
      }
      if (B.live(s)) ends.push(paint(station(v("g"), s.state, nowX, y), a.colour));
    }
    flowSvg.setAttribute("width", width);
    flowSvg.setAttribute("height", height);
    for (const [n, x] of Object.entries({ x: 0, y: 0, width: Math.max(0, nowX), height })) flowClip.firstChild.setAttribute(n, x);
    flowSlide.style.transform = `translateX(${-(B.now - morning) * k}px)`;
    flowBack.replaceChildren(...back);
    flowSlide.replaceChildren(...out);
    flowEnds.replaceChildren(...ends);
    B.list(doings, rows.filter((r) => B.live(r.s)).map((r) => ({ ...r, id: r.s.id })), {
      make: (r) => paint(h("button", { class: "doing", type: "button", onclick: () => B.go(r.id) }, h("span", { class: "cut" })), B.agent(r.s.agent).colour),
      update: (node, r) => {
        node.style.transform = `translate(${nowX + 16}px, ${r.y - 13}px)`;
        node.className = `doing ${r.s.state}`;
        B.swap(node.firstChild, r.s.state === "idle" ? "" : r.s.state === "waiting" ? r.s.asks?.text ?? "" : B.doing(r.s));
      },
    });
    B.oneBreath(flowEnds);
  };
  const band = (id) => $$(".band", flowBack).forEach((n) => n.classList.toggle("on", n.dataset.band === id));

  const COLS = [["inbox", "Inbox", 29], ["ready", "Ready"], ["work", "In work"], ["you", "For you"], ["done", "Done", 12]];
  const colNodes = {};
  for (const [id, name] of COLS) {
    const i = COLS.findIndex((c) => c[0] === id);
    const stack = h("div", { class: "stack" });
    const n = h("span", { class: "n num" });
    colNodes[id] = { stack, n };
    cols.append(h("section", { class: `col ${id}` }, h("header", null, v("svg", { class: "tr" }), h("b", null, name), n), stack));
    colNodes[id].i = i;
  }
  const trackLines = () => {
    for (const [id] of COLS) {
      const { i, stack } = colNodes[id];
      const w = stack.parentNode.clientWidth + 14;
      $(".tr", stack.parentNode).replaceChildren(v("path", { d: `M${i ? 0 : 8} 13H${i === 4 ? 8 : w}` }), v("circle", { cx: 8, cy: 13, r: 5.5 }));
    }
  };
  const cardNode = (c) => {
    const s = c.s;
    const a = B.agent(c.agent);
    const node = paint(h("article", { class: "card", "data-card": c.key, onclick: () => s && B.go(s.id) }), a.colour);
    return node;
  };
  const cardFill = (node, c) => {
    const s = c.s;
    const a = B.agent(c.agent);
    const sig = s ? `${s.state}|${B.doing(s)}` : `${c.col}`;
    if (node.dataset.sig === sig) return;
    const doingOnly = node.dataset.state === (s?.state ?? c.col) && s && s.state !== "waiting";
    node.dataset.sig = sig;
    if (doingOnly) return B.swap($(".now", node), B.doing(s));
    node.dataset.state = s?.state ?? c.col;
    node.className = `card${c.col === "done" ? " done" : ""}${s?.state === "waiting" ? " asks" : ""}`;
    if (c.col === "done") return node.replaceChildren(h("b", null, c.title), h("div", { class: "by" }, bullet(a, true), c.pr, h("span", { class: "push" }), c.age));
    if (!s) return node.replaceChildren(h("b", null, c.title), h("p", null, c.about), h("div", { class: "by" }, bullet(a, true), a.id));
    if (s.state === "waiting") return node.replaceChildren(h("b", null, s.title), h("p", null, s.asks.text), s.asks.command ? h("code", null, s.asks.command) : "", h("button", { class: "go", type: "button" }, "Go and answer"));
    if (s.state === "finished") return node.replaceChildren(h("b", null, s.title), h("p", null, `${s.came}. ${s.pr} is merged.`), h("div", { class: "by" }, bullet(a, true), a.id, h("span", { class: "push" }), B.clock(s.end)));
    const now = h("span", { class: "now cut" });
    node.replaceChildren(h("b", null, s.title), h("div", { class: "by" }, dot(s.state), now));
    B.swap(now, B.doing(s));
    B.oneBreath(node);
  };
  const drawBoard = () => {
    const c = B.cards();
    const nodes = () => $$(".card[data-card]", cols);
    const lists = {
      ready: c.ready.map((x) => ({ ...x, key: x.id, id: x.id, col: "ready" })),
      work: c.work.map((s) => ({ id: s.id, key: s.id, s, agent: s.agent, col: "work" })),
      you: c.you.map((s) => ({ id: s.id, key: s.id, s, agent: s.agent, col: "you" })),
      done: c.done.map((x) => ({ ...x, key: x.id, col: "done" })),
    };
    if (!colNodes.inbox.stack.childNodes.length) {
      colNodes.inbox.stack.append(...B.board.inbox.map((g) => g.raw
        ? h("div", { class: "topic raw" }, g.raw)
        : h("div", { class: "topic" }, icon("chevron-right"), h("b", { class: "cut" }, g.title, h("i", null, g.n)), h("span", { class: "m" }, g.of.map((id) => bullet(B.agent(id), true))), h("p", { class: "cut" }, g.about), h("span", { class: "a" }, g.age))));
    }
    const was = new Map(nodes().map((n) => [n.dataset.card, n.getBoundingClientRect()]));
    const seen = new Set();
    for (const [id, items] of Object.entries(lists)) {
      const stack = colNodes[id].stack;
      B.count(colNodes[id].n, items.length);
      const kept = (stack.kept ??= new Map());
      for (const [k, node] of kept) if (!items.some((x) => x.key === k)) {
        kept.delete(k);
        node.remove();
      }
      items.forEach((x, i) => {
        let node = kept.get(x.key);
        if (!node) {
          node = cardNode(x);
          kept.set(x.key, node);
        }
        if (stack.children[i] !== node) stack.insertBefore(node, stack.children[i] ?? null);
        cardFill(node, x);
        seen.add(x.key);
      });
    }
    B.text(colNodes.inbox.n, String(COLS[0][2]));
    B.text(colNodes.done.n, "12");
    if (board.hidden || !was.size) return;
    const twin = { "w-arrival": "arrival", "w-cancel": "cancel", arrival: "w-arrival", cancel: "w-cancel" };
    for (const node of nodes()) {
      const from = was.get(node.dataset.card) ?? was.get(twin[node.dataset.card]);
      if (!from) continue;
      const to = node.getBoundingClientRect();
      const dx = from.left - to.left;
      const dy = from.top - to.top;
      if (Math.abs(dx) + Math.abs(dy) < 2) continue;
      const far = Math.abs(dx) > 40;
      if (far) node.style.zIndex = 3;
      node.style.position = "relative";
      B.play(node, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: far ? 720 : 460, easing: B.ease.glide }).finished.then(() => (node.style.zIndex = ""), () => {});
    }
  };

  const drawPlace = (was) => {
    const { place, face } = B.at;
    const shown = { room, flow, board, overview };
    for (const [id, node] of Object.entries(shown)) {
      const on = id === place;
      if (on && node.hidden) {
        node.hidden = false;
        B.play(node, [{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none" }], { duration: 380 });
      } else if (!on) node.hidden = true;
    }
    win.dataset.side = place === "room" && face === "agents" ? "on" : "off";
    const isCode = face === "code";
    if (was && was.face !== face) {
      const [incoming, dir] = isCode ? [code, 1] : [term.view, -1];
      B.play(incoming, [{ opacity: 0, transform: `translateX(${dir * 26}px)` }, { opacity: 1, transform: "none" }], { duration: 380 });
    } else if (was && was.session !== B.at.session) B.play(term.view, [{ opacity: 0 }, { opacity: 1 }], { duration: 280 });
    term.view.hidden = isCode;
    code.hidden = !isCode;
    if (place === "board") requestAnimationFrame(trackLines);
  };

  const drawCards = () => {
    if (view !== "cards") return;
    const id = B.here().agent;
    const parts = B.agentCards(id);
    cardsView.replaceChildren(...parts.flatMap(([name, list]) => [h("p", { class: "sec" }, name, h("span", { class: "num" }, String(list.length))), ...list.map((c) => {
      const s = c.state ? c : null;
      const node = cardNode({ key: c.id, s, agent: id });
      cardFill(node, { ...c, s, agent: id, col: "side" });
      node.removeAttribute("data-card");
      return node;
    })]));
    B.oneBreath(cardsView);
  };

  const boxText = h("textarea", { rows: 3, spellcheck: "false" });
  const boxName = h("b");
  const boxHint = h("span", { class: "hint cut" });
  const boxDo = h("button", { class: "do", type: "button", onclick: () => askDone() });
  const box = h("div", { class: "palette box", role: "dialog" }, boxName, boxText, h("footer", null, boxHint, h("span", { class: "push" }), boxDo));
  let asking = null;
  const ask = (what, id = B.here().agent) => {
    if (palette.classList.contains("on")) search(false);
    asking = what;
    boxText.value = "";
    B.text(boxName, what === "note" ? "Write a note" : `New session in ${id}`);
    boxText.placeholder = what === "note" ? "What should not get lost?" : "What should it do?";
    B.text(boxHint, what === "note" ? "It goes to the Inbox. The next tidy gives it a title and a topic." : `~/code/${id}, or its own checkout when the work needs one`);
    B.text(boxDo, what === "note" ? "Keep the note" : "Start the session");
    box.classList.add("on");
    scrim.classList.add("on");
    boxText.focus({ preventScroll: true });
    lead(box);
  };
  const askOff = () => {
    box.classList.remove("on");
    scrim.classList.remove("on");
    boxText.blur();
    lead(null);
  };
  const askDone = () => {
    const what = asking;
    const from = rectIn(box);
    askOff();
    if (what === "session") return setTimeout(() => B.story.start() || B.story.tidy(), 260);
    const to = rectIn(places.children[0]);
    COLS[0][2] += 1;
    B.count(colNodes.inbox.n, COLS[0][2]);
    run(`M${from.x + 40} ${from.y + from.h}C${from.x - 60} ${from.y + from.h} ${to.x + to.w + 80} ${to.y + 15} ${to.x + 30} ${to.y + 15}`, "oklch(0.86 0.1 354)", 760).then(() => B.play($(".ic", places.children[0]), [{ transform: "scale(1.5)" }, { transform: "none" }], { duration: 520, easing: B.ease.spring }));
  };
  boxText.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.shiftKey) return;
    e.preventDefault();
    askDone();
  });

  const scrim = h("div", { class: "scrim", onclick: () => (box.classList.contains("on") ? askOff() : search(false)) });
  const field = h("input", { type: "text", placeholder: "Search sessions, cards, files and actions", spellcheck: "false", "aria-label": "Search everything" });
  const hits = h("div", { class: "hits" });
  const palette = h("div", { class: "palette", role: "dialog", "aria-label": "Search everything" }, field, hits);
  win.append(scrim, palette, box);
  let picked = 0;
  let found = [];
  const drawHits = () => {
    const had = palette.offsetHeight;
    found = B.matches(field.value);
    picked = clamp(picked, 0, Math.max(0, found.length - 1));
    const sel = $(".sel", hits) ?? h("div", { class: "sel" });
    const out = [sel];
    let group = "";
    found.forEach((r, i) => {
      if (r.group !== group) out.push(h("p", { class: "sec" }, (group = r.group)));
      out.push(h("div", { class: `hit${i === picked ? " on" : ""}`, "data-i": i, onmousemove: () => pick(i), onclick: () => open(r) }, r.s ? paint(dot(r.s.state), B.agent(r.s.agent).colour) : icon(r.icon), h("span", { class: "cut" }, r.title), h("span", { class: "s" }, r.sub)));
    });
    if (!found.length) out.push(h("p", { class: "sec" }, "Nothing has this name. Try a part of a word."));
    hits.replaceChildren(...out);
    B.oneBreath(hits);
    pick(picked);
    if (had !== palette.offsetHeight) wire();
  };
  const pick = (i) => {
    picked = i;
    $$(".hit", hits).forEach((n) => n.classList.toggle("on", Number(n.dataset.i) === i));
    const on = $(".hit.on", hits);
    $(".sel", hits).style.cssText = on ? `transform: translateY(${on.offsetTop}px)` : "opacity: 0";
  };
  const open = (r) => {
    search(false);
    if (r.s) B.go(r.s.id);
    else if (r.go) r.go();
    else if (r.group === "Files") B.face("code");
  };
  const search = (on) => {
    if (on === palette.classList.contains("on")) return;
    palette.classList.toggle("on", on);
    scrim.classList.toggle("on", on);
    if (on) {
      field.value = "";
      picked = 0;
      drawHits();
      field.focus({ preventScroll: true });
      lead(palette);
    } else {
      field.blur();
      lead(null);
    }
  };
  field.addEventListener("input", () => {
    picked = 0;
    drawHits();
  });
  field.addEventListener("keydown", (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) {
      e.preventDefault();
      pick((picked + step + found.length) % found.length);
    }
    if (e.key === "Enter" && found[picked]) open(found[picked]);
  });

  const card = h("div", { class: "tip" });
  win.append(card);
  let tipTimer = 0;
  const hideTip = () => {
    clearTimeout(tipTimer);
    card.classList.remove("on");
  };
  const tip = (anchor, content, a, side) => {
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => {
      paint(card, a.colour);
      card.replaceChildren(...content);
      const r = rectIn(anchor);
      const at = side === "over" ? { x: clamp(r.x - 60, 10, win.clientWidth - 360), y: r.y + 18 } : { x: 304, y: r.y - 8 };
      card.style.left = `${at.x}px`;
      card.style.top = `${clamp(at.y, 10, win.clientHeight - card.offsetHeight - 10)}px`;
      card.classList.add("on");
    }, card.classList.contains("on") ? 60 : 380);
  };
  const facts = (s) => {
    const [verb, what] = B.doingParts(s);
    const by = B.session(s.parent);
    const fact = (k, x) => (x ? [h("dt", null, k), h("dd", null, x)] : []);
    return [
      h("h3", null, s.title),
      h("p", { class: "d" }, s.state === "working" ? [verb, " ", h("code", null, what)] : s.asks?.text ?? B.doing(s)),
      h("dl", null, fact("Started by", s.role === "main" ? "you" : by ? (by.role === "main" ? `${by.agent}, main` : by.title) : s.thread ? "a request of harbor" : "you"), fact("Runs for", B.since(s.start)), fact("Branch", s.branch), fact("Changes", s.files && `${s.files} files, +${s.added} −${s.removed}`), fact("Last Section", s.marks.filter((m) => m.kind === "section").at(-1)?.text), fact("Context", h("span", { class: "meter num" }, h("u", { vars: { use: `${s.context}%` } }), `${s.context} %`))),
    ];
  };
  tree.addEventListener("mouseover", (e) => {
    const row = e.target.closest("[data-session]");
    band(row?.dataset.session);
    if (!row) return hideTip();
    const s = B.session(row.dataset.session);
    if (!s || row.contains(e.relatedTarget)) return;
    card.classList.toggle("asks", s.state === "waiting");
    tip(row, facts(s), B.agent(s.agent));
  });
  tree.addEventListener("mouseleave", () => {
    hideTip();
    band();
  });

  const draw = () => {
    drawTree();
    if (B.at.place === "room") {
      drawHead();
      if (view === "activity") drawGraph();
      drawCards();
    }
    if (B.at.place === "flow") drawFlow();
    if (B.at.place === "board") drawBoard();
    B.oneBreath(win);
    settle(460);
  };

  B.on("move", (was) => {
    hideTip();
    drawTree();
    drawPlace(was);
    glide();
  });
  B.on("change", draw);
  B.on("doing", ({ s }) => {
    if (B.at.place === "board") drawBoard();
    if (B.at.place === "flow") drawFlow();
    if (B.at.place === "room" && s.id === B.at.session) drawHead();
  });
  B.on("minute", () => {
    if (B.at.place === "flow") drawFlow();
  });
  B.on("start", ({ s, from }) => {
    const c = hue(B.agent(s.agent).colour);
    setTimeout(() => travel(from, s.id, c.lit).then(() => arrive(s.id, c.lit)), 200);
  });
  B.on("finish", ({ s, to }) => {
    const c = hue(B.agent(s.agent).colour).lit;
    travel(s.id, to, c).then(() => arrive(to, c));
  });
  B.on("ask", ({ s }) => {
    B.play(waitPill, [{ transform: "scale(0.94)" }, { transform: "none" }], { duration: 520, easing: B.ease.spring });
    if (B.at.place === "room" && s.agent === B.here().agent) travel(s.id, B.at.session, "oklch(0.88 0.14 80)");
  });
  B.on("prompt", ({ s }) => {
    if (B.at.session !== s.id || B.at.place !== "room") return;
    const p = promptPath();
    if (p) run(p.to, hue(B.agent(s.agent).colour).lit, 860, 2.5);
  });
  B.on("typeprompt", async () => {
    B.go("h-main");
    if (B.at.face === "code") B.face("agents");
    const text = "How far is the calendar?";
    await term.type(text);
    B.story.prompt(text);
  });
  B.on("search", () => search(!palette.classList.contains("on")));
  B.on("note", () => ask("note"));
  B.on("escape", () => {
    if (box.classList.contains("on")) return askOff();
    if (palette.classList.contains("on")) return search(false);
    if (B.at.place !== "room") return B.place("room");
    if (B.at.face === "code") return B.face("agents");
    B.go(B.agent(B.here().agent).main);
  });

  const opening = async () => {
    if (B.calm) return;
    const mark = logo();
    const names = h("div", { class: "names" }, h("div", { class: "word" }, "booster"), h("div", { class: "maker" }, "made by ", h("b", null, "tosak")));
    const cover = h("div", { class: "opening" }, mark, names);
    win.append(cover);
    const [loop, stem] = $$("path", mark);
    const drawn = (p, delay, duration) => B.play(p, [{ strokeDasharray: "1 1.2", strokeDashoffset: "1.08" }, { strokeDasharray: "1 1.2", strokeDashoffset: "0" }], { duration, delay, easing: B.ease.both, fill: "both" });
    drawn(stem, 40, 320);
    drawn(loop, 250, 520);
    await B.play(names, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 420, delay: 460, fill: "both" }).finished;
    await new Promise((r) => setTimeout(r, 340));
    const small = $(".bar .logo");
    const a = mark.getBoundingClientRect();
    const b = small.getBoundingClientRect();
    small.style.opacity = 0;
    B.play(names, [{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: "forwards" });
    cover.animate([{ backgroundColor: "transparent" }], { duration: 1, fill: "forwards" });
    B.play(cover, [{ background: "var(--body)" }, { background: "transparent" }], { duration: 420, fill: "forwards" });
    cover.style.background = "none";
    const fly = B.play(mark, [{ transform: "none" }, { transform: `translate(${b.left + b.width / 2 - a.left - a.width / 2}px, ${b.top + b.height / 2 - a.top - a.height / 2}px) scale(${b.width / a.width})` }], { duration: 640, easing: B.ease.glide, fill: "forwards" }).finished;
    $$(".group, .part").forEach((n, i) => B.play(n, [{ opacity: 0, clipPath: "inset(0 0 100% 0)" }, { opacity: 1, clipPath: "inset(0 0 0% 0)" }], { duration: 520, delay: 120 + i * 60, fill: "backwards" }));
    for (const n of [room, right, ...$$(".place"), $(".find"), ...$$(".foot > *")]) B.play(n, [{ opacity: 0 }, { opacity: 1 }], { duration: 520, delay: 420, fill: "backwards" });
    const length = $(".beam", over).getTotalLength();
    for (const p of $$(".beam, .halo", over)) B.play(p, [{ strokeDasharray: `0 ${length / 2} 0 ${length / 2 + 2}`, opacity: 0.2 }, { strokeDasharray: `${length / 2} 0 ${length / 2 + 2} 0`, opacity: p.classList.contains("halo") ? 0.16 : 1 }], { duration: 1100, delay: 160, easing: B.ease.both, fill: "backwards" });
    await fly;
    small.style.opacity = "";
    cover.remove();
  };
  B.on("open", opening);

  const first = new URLSearchParams(location.search);
  B.still = true;
  win.dataset.side = "on";
  draw();
  drawPlace();
  win.style.setProperty("--beam", colourHere());
  wire();
  B.still = false;
  if (first.get("place")) B.place(first.get("place"));
  if (first.get("at")) B.go(first.get("at"));
  if (first.get("face")) B.face(first.get("face"));
  document.fonts.ready.then(() => {
    drawGraph();
    settle(80);
  });
  new ResizeObserver(() => {
    if (B.at.place === "board") trackLines();
    drawFlow();
    wire();
  }).observe(stage);
  B.boot("line");
  if (!B.small && !first.has("still")) opening();
})();
