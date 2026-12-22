(() => {
  "use strict";

  const B = window.B;
  const { h, s: v, icon, $, $$, clamp } = B;
  const win = $("#win");
  const desk = $("#desk");
  const root = document.documentElement;
  const asked = new URLSearchParams(location.search);

  const SCHEMES = [["smoke", "Smoke", "linear-gradient(135deg, #8b9096, #2b2e33)"], ["agent", "Agent light", "conic-gradient(from 210deg, #6ea8ff, #b794ff, #f08bd0, #ff9d76, #b2d65e, #4fd1b5, #6ea8ff)"], ["deep", "Deep water", "linear-gradient(135deg, #37b9d6, #1b2b66)"], ["plum", "Plum", "linear-gradient(135deg, #d56bc4, #43247d)"], ["ember", "Ember", "linear-gradient(135deg, #f39a6b, #5c2233)"], ["frost", "Frost", "linear-gradient(135deg, #ffffff, #bcd2ea)"]];
  const DESKS = ["hills", "sand", "night", "silk"];
  const HUES = [257, 45, 178, 300, 124, 345];
  const look = { scheme: "agent", desk: "hills", system: /Mac/.test(navigator.platform) ? "mac" : "linux", x: 0, y: 0 };
  const back = h("i", { class: "back" });
  const glass = h("div", { class: "glass" }, back, h("i", { class: "tone" }), h("i", { class: "grain" }));
  const layBack = () => {
    const [W, H] = [innerWidth, innerHeight];
    const k = Math.max(W / 1920, H / 1200);
    const r = win.getBoundingClientRect();
    back.style.backgroundSize = `${1920 * k}px ${1200 * k}px`;
    back.style.backgroundPosition = `${(W - 1920 * k) / 2 - r.left}px ${(H - 1200 * k) / 2 - r.top}px`;
  };
  const agentLight = () => {
    const roles = ["--tint", "--light-a", "--light-b", "--accent", "--well", "--page"];
    if (look.scheme !== "agent" || B.at.place !== "room") return roles.forEach((r) => root.style.removeProperty(r));
    const hue = HUES[B.agent(B.here().agent).colour % 6];
    const well = `oklch(0.16 0.02 ${hue} / 0.9)`;
    [`oklch(0.255 0.078 ${hue} / 0.64)`, `oklch(0.66 0.16 ${hue} / 0.28)`, `oklch(0.52 0.16 ${hue + 38} / 0.3)`, `oklch(0.86 0.1 ${hue})`, well, well].forEach((c, i) => root.style.setProperty(roles[i], c));
  };
  const drawLook = () => {
    root.dataset.scheme = look.scheme;
    const other = root.dataset.system !== look.system;
    root.dataset.system = look.system;
    if (other) requestAnimationFrame(() => B.oneBreath());
    document.body.style.backgroundImage = `url("desk/${look.desk}.jpg")`;
    back.style.backgroundImage = `url("desk/${look.desk}-${look.scheme === "frost" ? "light" : "dark"}.jpg")`;
    layBack();
    agentLight();
    $$("[data-look]").forEach((b) => {
      const [k, id] = b.dataset.look.split(" ");
      b.setAttribute("aria-pressed", String(look[k] === id));
    });
    const name = $(".strip .name");
    if (name) B.text(name, SCHEMES.find(([id]) => id === look.scheme)[1]);
  };
  const setLook = (k, id) => {
    look[k] = id;
    drawLook();
  };
  for (const [k, all] of [["scheme", SCHEMES.map(([id]) => id)], ["desk", DESKS], ["system", ["mac", "linux"]]]) {
    if (all.includes(asked.get(k))) look[k] = asked.get(k);
    for (const id of all) B.acts[`${k} ${id}`] = () => setLook(k, id);
  }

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
  const plate = h("i", { class: "plate" });
  const tree = h("div", { class: "tree" }, plate, placeRow("board", "Board", "square-kanban", ""), placeRow("overview", "Overview", "chart-gantt", "6 Plans"), groups,
    h("div", { class: "quiet" }, [...B.world.agents.filter((a) => !a.main), ...B.world.apart].map((a) => h("div", { title: a.about ?? "A Project with no Agent" }, mark(a), a.id))));
  const ring = (r, use, cls) => v("circle", { class: cls, cx: 14, cy: 14, r, pathLength: 100, "stroke-dasharray": use == null ? null : `${use} 100` });
  const { hours, days } = B.world.limits;
  const dockKey = (name, tip, on, fn) => h("button", { class: "key", type: "button", title: tip, "aria-pressed": on == null ? null : String(on), onclick: fn }, icon(name));
  const shellKey = dockKey("square-terminal", "Shells", false, () => shellsOpen(shells.hidden));
  const dock = h("div", { class: "dock" }, dockKey("network", "Agents", true), dockKey("layers", "Projects (not in this mockup)"), dockKey("folder-tree", "Files", null, () => B.face("code")), dockKey("git-compare", "Changes", null, () => B.face("code")), shellKey,
    v("svg", { class: "rings", viewBox: "0 0 28 28" }, v("title", null, `5 hours: ${hours} %, 7 days: ${days} %`), ring(12, null, ""), ring(12, hours, "use"), ring(7.5, null, ""), ring(7.5, days, "use days")));
  const left = h("aside", { class: "left" },
    h("header", null, B.lights(), h("span", { class: "home" }, v("svg", { viewBox: "0 0 20 22" }, v("circle", { cx: 12.6, cy: 14.2, r: 6.3 }), v("rect", { x: 2.4, y: 1, width: 6.4, height: 20, rx: 3.2 })), "booster"), h("button", { class: "unfold", type: "button", title: "Every Agent and its sessions at once (Cmd Shift M)", onclick: () => B.place(B.at.place === "flow" ? "room" : "flow") }, icon("waypoints"), "Unfold")),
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
    hello: h("div", { class: "face hello" }, h("b", null, "booster"), h("span", null, "made by tosak")),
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

  const winKey = (d) => h("i", null, v("svg", { class: "ic", viewBox: "0 0 24 24" }, v("path", { d })));
  const keysOf = h("div", { class: "keys-of" }, winKey("M5 12h14"), winKey("M6 6h12v12H6z"), winKey("M6 6l12 12M18 6L6 18"));
  const edgeRect = v("rect", { class: "edge" });
  const haloRect = v("rect", { class: "halo" });
  const runs = v("g");
  const beam = v("radialGradient", { id: "beam", gradientUnits: "userSpaceOnUse", r: 760 }, v("stop", { offset: 0, "stop-opacity": 1 }), v("stop", { offset: 0.42, "stop-opacity": 0.42 }), v("stop", { offset: 1, "stop-opacity": 0.1 }));
  const light = v("svg", { class: "light" }, v("defs", null, beam), haloRect, edgeRect, runs);
  win.append(glass, left, stage, right, views, keysOf, map, scrim, bead, isle, light);

  const size = { w: 300, h: 36, r: 18 };
  const beadAt = { x: 0, s: 0 };
  const lift = { y: 0 };
  const placeBead = () => {
    const { x, s, y = 0, b = 0 } = beadAt;
    bead.style.transform = `translate(${(x + size.w / 2 + 26 * s) * (1 - b) + 42 * b}px, ${lift.y + y * (1 - b) + 61.5 * b}px) scale(${Math.max(0.01, s) * (1 - b) + 2.12 * b})`;
  };
  const frame = (z) => {
    isle.style.width = `${z.w}px`;
    isle.style.height = `${z.h}px`;
    isle.style.borderRadius = `${Math.min(z.r, z.h / 2, z.w / 2)}px`;
    isle.style.transform = lift.y ? `translateY(${lift.y}px)` : "";
    placeBead();
    drawLight();
  };
  const inWin = (node) => {
    const r = node.getBoundingClientRect();
    const o = win.getBoundingClientRect();
    return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height };
  };
  const keysTo = { m: 0 };
  const drawLight = () => {
    const m = keysTo.m;
    const a = { x: stage.offsetLeft, y: stage.offsetTop, w: stage.offsetWidth, h: stage.offsetHeight, r: 18 };
    const b = { x: win.clientWidth / 2 - size.w / 2, y: 9 + lift.y, w: size.w, h: size.h, r: Math.min(size.r, size.h / 2) };
    const mix = (k) => a[k] + (b[k] - a[k]) * m;
    for (const rect of [edgeRect, haloRect]) {
      const out = 0.25 + m * 0.75;
      rect.setAttribute("x", mix("x") - out);
      rect.setAttribute("y", mix("y") - out);
      rect.setAttribute("width", Math.max(0, mix("w") + out * 2));
      rect.setAttribute("height", Math.max(0, mix("h") + out * 2));
      rect.setAttribute("rx", mix("r") + out);
    }
    const row = plateNow ? plateNow.y - tree.scrollTop + tree.offsetTop + (plateNow.e - plateNow.y) / 2 : a.y;
    beam.setAttribute("cx", a.x + (b.x + b.w / 2 - a.x) * m);
    beam.setAttribute("cy", row + (b.y - row) * m);
  };
  const keysGo = (toIsle) => B.springTo(keysTo, { m: toIsle ? 1 : 0 }, drawLight, { stiffness: 190, damping: 25, near: 0.002 });

  let plateNow = null;
  const lead = { v: 0 };
  const tail = { v: 0 };
  const rowHere = () => {
    const row = B.at.place === "room" ? $(`.tree [data-session="${B.at.session}"]`) : $(`.place[data-place="${B.at.place}"]`);
    if (!row || !row.offsetHeight) return null;
    const y = row.getBoundingClientRect().top - tree.getBoundingClientRect().top + tree.scrollTop;
    return { y, e: y + row.getBoundingClientRect().height };
  };
  const drawPlate = () => {
    const at = rowHere();
    plate.style.opacity = at ? "" : "0";
    if (!at) return (plateNow = null);
    plateNow = { y: at.y + lead.v, e: at.e + tail.v };
    plate.style.transform = `translateY(${plateNow.y.toFixed(2)}px)`;
    plate.style.height = `${Math.max(8, plateNow.e - plateNow.y).toFixed(2)}px`;
    drawLight();
  };
  let still = 0;
  let drawing = false;
  const settle = (ms) => {
    still = Math.max(still, performance.now() + ms);
    if (drawing) return;
    drawing = true;
    const step = () => {
      drawPlate();
      if (performance.now() < still) requestAnimationFrame(step);
      else drawing = false;
    };
    requestAnimationFrame(step);
  };
  const glidePlate = () => {
    const was = plateNow;
    const at = rowHere();
    if (was && at && !B.calm) {
      const down = at.y > was.y;
      for (const [state, k, first] of [[lead, "y", !down], [tail, "e", down]]) {
        state.v = was[k] - at[k];
        if (state.speed) state.speed.v = 0;
        B.springTo(state, { v: 0 }, () => {}, first ? { stiffness: 340, damping: 30 } : { stiffness: 170, damping: 24 });
      }
    }
    settle(760);
    drawPlate();
  };

  const run = (d, colour, ms) => {
    const probe = v("path", { d });
    const length = probe.getTotalLength();
    if (B.calm || !length) return Promise.resolve();
    const g = v("g");
    runs.append(g);
    const all = [[Math.min(170, length * 0.6), 0.2, 6], [Math.min(90, length * 0.4), 0.5, 3.5], [Math.min(30, length * 0.2), 1, 2.5]].map(([long, opacity, wide]) => {
      const p = v("path", { class: "run", d, stroke: colour, opacity, "stroke-width": wide, "stroke-dasharray": `${long} ${length + 400}` });
      g.append(p);
      return B.play(p, [{ strokeDashoffset: `${long}px` }, { strokeDashoffset: `${-length}px` }], { duration: ms ?? clamp(380 + length * 1.1, 460, 980), easing: "cubic-bezier(0.45, 0.05, 0.35, 1)", fill: "both" }).finished;
    });
    return Promise.all(all).then(() => g.remove(), () => g.remove());
  };
  const lampAt = (id) => {
    const row = $(`.tree [data-session="${id}"]`);
    if (!row || B.at.place === "flow") return null;
    const box = inWin(row);
    const rim = inWin(tree);
    if (!box.h || box.y + box.h / 2 < rim.y || box.y + box.h / 2 > rim.y + rim.h - 12) return null;
    const top = row.classList.contains("top");
    const l = inWin($(top ? ".mark" : ".lamp", row));
    return { x: l.x, y: box.y + box.h / 2, top, low: l.y + l.h, line: box.x + (row.classList.contains("d1") ? 42.75 : 21.75), end: box.x + box.w + 3 };
  };
  const branch = (id, by, up) => {
    const k = lampAt(id);
    const p = lampAt(by);
    if (!k) return null;
    const from = p ? p.low + 2 : inWin(tree).y;
    if (from > k.y - 10) return null;
    return up ? `M${k.x - 3} ${k.y}H${k.line + 8}Q${k.line} ${k.y} ${k.line} ${k.y - 8}V${from}` : `M${k.line} ${from}V${k.y - 8}Q${k.line} ${k.y} ${k.line + 8} ${k.y}H${k.x - 3}`;
  };
  const ripple = (id, colour) => {
    const k = lampAt(id);
    if (!k || B.calm) return;
    const o = inWin($(k.top ? ".mark" : ".lamp", $(`.tree [data-session="${id}"]`)));
    const ring = v("rect", { x: o.x, y: o.y, width: o.w, height: o.h, rx: k.top ? 9 : 4, fill: "none", stroke: colour, "stroke-width": 1.75, style: "transform-box: fill-box; transform-origin: center" });
    runs.append(ring);
    B.play(ring, [{ transform: "scale(1)", opacity: 1 }, { transform: `scale(${k.top ? 1.75 : 3.6})`, opacity: 0 }], { duration: 680 }).finished.then(() => ring.remove(), () => ring.remove());
  };
  const toIsle = (id) => {
    const k = lampAt(id);
    if (!k) return null;
    const s = inWin(stage);
    const cx = win.clientWidth / 2 - size.w / 2 + 40;
    return `M${k.end} ${k.y}H${s.x - 6}Q${s.x} ${k.y} ${s.x} ${k.y - 10}V${s.y + 18}A18 18 0 0 1 ${s.x + 18} ${s.y}H${cx - 9}Q${cx} ${s.y} ${cx} ${s.y - 9}`;
  };
  const fromPrompt = () => {
    const k = lampAt(B.at.session);
    if (!k || B.at.place !== "room") return null;
    const s = inWin(stage);
    const end = s.y + s.h;
    return `M${s.x + 190} ${end}H${s.x + 18}A18 18 0 0 1 ${s.x} ${end - 18}V${k.y + 10}Q${s.x} ${k.y} ${s.x - 6} ${k.y}H${k.end}`;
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
    keysGo(["search", "note", "begin", "hello"].includes(next));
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
    win.classList.toggle("asked", n > 0);
    if (mode === "hello") return;
    B.springTo(beadAt, { x: 0, y: 0, s: n ? 1 : 0, b: 0 }, placeBead, { stiffness: 260, damping: 19, near: 0.004 });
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
    if (!isMap) win.dataset.on = place === "room" ? "dark" : "page";
    agentLight();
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
    settle(620);
    if (B.at.place === "board") boardView.draw();
    if (B.at.place === "flow") B.springTo(spread, syncMap(), drawSpread, { stiffness: 120, damping: 19 });
    B.oneBreath(win);
  };

  B.on("move", (was) => {
    if (["facts", "ask", "done"].includes(mode)) show("rest");
    drawPlace(was);
    glidePlate();
  });
  B.on("change", draw);
  B.on("doing", ({ s }) => {
    if (B.at.place === "board") boardView.draw();
    if (B.at.place === "flow" && nodes.has(s.id) && s.role !== "main") B.swap($(".sub", nodes.get(s.id)), B.doing(s));
    if (s.id === B.at.session) drawSide();
  });
  B.on("start", ({ s, from }) => setTimeout(() => {
    shine(s.id, false, "#67d3ff");
    const d = branch(s.id, from);
    if (d) run(d, "var(--accent)").then(() => ripple(s.id, "var(--work)"));
  }, 330));
  B.on("ask", async ({ s }) => {
    shine(s.id, true, "#ffb84d");
    if (["search", "note", "begin"].includes(mode) || B.at.session === s.id) return;
    ripple(s.id, "var(--ask)");
    const d = toIsle(s.id);
    if (d) await run(d, "var(--ask)", 760);
    if (s.state !== "waiting" || B.at.session === s.id || ["search", "note", "begin"].includes(mode)) return;
    drawAsk(s);
    show("ask", 8000);
  });
  B.on("answer", () => mode === "ask" && show("rest"));
  B.on("finish", async ({ s, to }) => {
    shine(s.id, true, "#6fdba0");
    const d = branch(s.id, to, true);
    if (d) {
      await run(d, "var(--good)");
      ripple(to, "var(--good)");
    }
    if (!["search", "note", "begin", "ask"].includes(mode)) said("circle-check", s.title, `is done, ${s.pr} is merged`);
  });
  B.on("prompt", ({ s }) => {
    const d = B.at.session === s.id && fromPrompt();
    if (d) run(d, "var(--accent)", 860).then(() => ripple(s.id, "var(--accent)"));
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

  const LETTER = { w: 38, h: 125, r: 19 };
  const put = (state, at) => {
    for (const k in at) if (state.speed) state.speed[k] = 0;
    Object.assign(state, at, { goal: { ...state.goal, ...at } });
  };
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  let opened = 0;
  const opening = async () => {
    if (B.calm) return;
    const turn = ++opened;
    const late = () => turn !== opened;
    clearTimeout(timer);
    show("hello");
    faces.hello.classList.remove("on");
    bead.classList.add("letter");
    put(size, LETTER);
    put(beadAt, { x: 0, y: 14, s: 1, b: 1 });
    put(lift, { y: win.clientHeight / 2 - 72 });
    put(keysTo, { m: 1 });
    frame(size);
    const hidden = [left, stage, right, views, keysOf, light].map((n) => B.play(n, [{ opacity: 0 }, { opacity: 0 }], { duration: 9000, fill: "both" }));
    const y = lift.y;
    B.play(isle, [{ transform: `translateY(${y}px) scale(1, 0.3)`, opacity: 0 }, { transform: `translateY(${y}px)`, opacity: 1 }], { duration: 620, easing: B.ease.spring, fill: "backwards" });
    B.play(bead, [{ transform: `translate(0px, ${y + 61.5}px) scale(0.7)`, opacity: 0 }, { transform: `translate(42px, ${y + 61.5}px) scale(2.12)`, opacity: 1 }], { duration: 640, delay: 140, easing: B.ease.spring, fill: "backwards" });
    await wait(980);
    if (late()) return hidden.forEach((x) => x.cancel());
    faces.hello.classList.add("on");
    fit();
    B.springTo(beadAt, { b: 0 }, placeBead, { stiffness: 210, damping: 22, near: 0.004 });
    await wait(1050);
    hidden.forEach((x) => x.cancel());
    if (late()) return;
    show("rest");
    bead.classList.remove("letter");
    setBead();
    B.springTo(lift, { y: 0 }, () => frame(size), { stiffness: 125, damping: 23 });
    keysGo(false);
    const arrive = (n, from, delay) => B.play(n, [{ opacity: 0, transform: from }, { opacity: 1, transform: "none" }], { duration: 760, delay, easing: B.ease.glide, fill: "backwards" });
    arrive(left, "translateX(-26px)", 160);
    arrive(stage, "translateY(44px) scale(0.965)", 90);
    arrive(right, "translateX(26px)", 200);
    arrive(views, "none", 300);
    arrive(keysOf, "none", 300);
    B.play(light, [{ opacity: 0 }, { opacity: 1 }], { duration: 260, fill: "backwards" });
    settle(1100);
  };
  B.on("open", opening);

  let grip = null;
  win.addEventListener("pointerdown", (e) => {
    if (e.button || !e.target.closest(".left > header, .views, #win") || e.target.closest("button, .tree, .stage, .right .body, .isle, .dock, .map") || e.clientY - win.getBoundingClientRect().top > 54) return;
    grip = { x: e.clientX - look.x, y: e.clientY - look.y };
    win.setPointerCapture(e.pointerId);
  });
  win.addEventListener("pointermove", (e) => {
    if (!grip) return;
    look.x = e.clientX - grip.x;
    look.y = e.clientY - grip.y;
    win.style.transform = `translate(${look.x}px, ${look.y}px)`;
    layBack();
  });
  win.addEventListener("pointerup", () => (grip = null));
  win.addEventListener("dblclick", (e) => {
    if (e.target.closest("button, .tree, .stage, .right .body, .isle, .dock, .map")) return;
    const at = { x: look.x, y: look.y };
    B.springTo(at, { x: 0, y: 0 }, (z) => {
      Object.assign(look, { x: z.x, y: z.y });
      win.style.transform = `translate(${z.x}px, ${z.y}px)`;
      layBack();
    }, { stiffness: 170, damping: 22 });
  });

  const lookKey = (k, id, title, cls, c) => h("button", { type: "button", class: cls, title, "data-look": `${k} ${id}`, vars: c && { c }, onclick: () => setLook(k, id) }, cls ? null : title);
  const looks = [
    h("span", { class: "group-of" }, SCHEMES.map(([id, name, c], i) => lookKey("scheme", id, `${name}, key ${i + 1}`, "sw", c)), h("span", { class: "name" })),
    h("span", { class: "group-of" }, DESKS.map((id) => lookKey("desk", id, `Another desktop picture: ${id}`, "pic", `url("desk/${id}.jpg")`))),
    h("span", { class: "group-of" }, lookKey("system", "mac", "Mac", ""), lookKey("system", "linux", "Linux", "")),
  ];
  addEventListener("keydown", (e) => {
    const pickOne = SCHEMES[Number(e.key) - 1];
    if (pickOne && !e.metaKey && !e.ctrlKey && !e.altKey && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) setLook("scheme", pickOne[0]);
  });

  const first = asked;
  B.still = true;
  faces.rest.classList.add("on");
  drawPlace();
  draw();
  B.still = false;
  if (first.get("at")) B.go(first.get("at"));
  if (first.get("place")) B.place(first.get("place"));
  if (first.get("face")) B.face(first.get("face"));
  document.fonts.ready.then(() => mode === "rest" && fit());
  tree.addEventListener("scroll", drawLight, { passive: true });
  new ResizeObserver(() => {
    layBack();
    drawPlate();
    drawLight();
    if (B.at.place === "flow") B.springTo(spread, syncMap(), drawSpread, { stiffness: 120, damping: 19 });
  }).observe(win);
  B.boot("island", looks);
  drawLook();
  if (!B.small && !first.has("still")) opening();
})();
