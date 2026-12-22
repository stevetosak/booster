(() => {
  "use strict";

  const B = window.B;
  const { h, s: v, icon, $, $$, clamp } = B;
  const win = $("#win");
  const root = document.documentElement;

  const COS = Math.cos(Math.PI / 6);
  const from = (U, ox, oy) => (x, y, z = 0) => [ox + (x - y) * COS * U, oy + (x + y) * 0.5 * U - z * U];
  const line = (points) => `M${points.map(([a, b]) => `${a.toFixed(2)} ${b.toFixed(2)}`).join("L")}Z`;
  const solid = (cls) => {
    const [l, r, t] = ["fl", "fr", "ft"].map((c) => v("path", { class: c }));
    const g = v("g", { class: cls }, l, r, t);
    return {
      g,
      set(P, x, y, z, w, d, tall) {
        const top = z + tall;
        l.setAttribute("d", line([P(x, y + d, top), P(x + w, y + d, top), P(x + w, y + d, z), P(x, y + d, z)]));
        r.setAttribute("d", line([P(x + w, y, top), P(x + w, y + d, top), P(x + w, y + d, z), P(x + w, y, z)]));
        t.setAttribute("d", line([P(x, y, top), P(x + w, y, top), P(x + w, y + d, top), P(x, y + d, top)]));
      },
    };
  };
  const roofOf = (P, x, y, z, inset) => line([P(x + inset, y + inset, z), P(x + 1 - inset, y + inset, z), P(x + 1 - inset, y + 1 - inset, z), P(x + inset, y + 1 - inset, z)]);

  const TALL = { main: 1.6, orchestrator: 1.24, worker: 0.95, yours: 0.55 };
  const KIND = { main: "main", orchestrator: "leads", worker: "", yours: "" };

  const cube = (s) => {
    const U = 8.4;
    const tall = { main: 1.75, orchestrator: 1.2 }[s.role] ?? 0.92;
    const width = 2 * COS * U;
    const height = (1 + tall) * U;
    const P = from(U, width / 2, tall * U);
    const body = solid("");
    body.set(P, 0, 0, 0, 1, 1, tall);
    const [l, r, t] = body.g.childNodes;
    t.setAttribute("class", "under");
    const lit = v("path", { class: "lit", d: t.getAttribute("d") });
    const node = v("svg", { viewBox: `0 0 ${width.toFixed(1)} ${height.toFixed(1)}` }, l, r, t, lit);
    node.style.height = `${height.toFixed(1)}px`;
    return setCube(node, s);
  };
  const setCube = (node, s) => {
    if (node.dataset.state === s.state) return node;
    const had = node.dataset.state;
    node.dataset.state = s.state;
    node.setAttribute("class", `cube ${KIND[s.role]} ${s.state}`);
    $(".lit", node).setAttribute("class", `lit ${s.state}`);
    if (had) B.play(node, [{ transform: "translateY(-6px)" }, { transform: "none" }], { duration: 560, easing: B.ease.spring });
    return node;
  };

  const PITCH = 1.3;
  const PAD = 0.3;
  const DEPTH = PAD + 2 * PITCH;
  const BASE = 0.34;
  const PLINTH = 0.15;
  const plot = (a) => {
    if (!a.main) return { a, cells: [], pads: [], w: 1.35, d: 1.35 };
    const live = B.rows(a).filter((r) => r.s && B.live(r.s)).map((r) => r.s);
    const inner = (s) => B.session(s.parent)?.role === "orchestrator";
    const cells = [];
    const pads = [];
    let i = 0;
    const put = (s, raised) => {
      cells.push({ s, x: PAD + (i >> 1) * PITCH, y: PAD + (i & 1) * PITCH, raised });
      i++;
    };
    put(B.session(a.main));
    live.filter((s) => !inner(s) && s.role !== "orchestrator").forEach((s) => put(s));
    for (const lead of live.filter((s) => s.role === "orchestrator")) {
      if (i & 1) i++;
      const first = i >> 1;
      put(lead, true);
      live.filter((s) => s.parent === lead.id).forEach((s) => put(s, true));
      if (i & 1) i++;
      pads.push({ id: lead.id, x: PAD / 2 + first * PITCH, w: ((i >> 1) - first) * PITCH });
    }
    return { a, cells, pads, w: PAD + Math.max(2, Math.ceil(i / 2)) * PITCH, d: DEPTH };
  };

  const scene = ({ svg, agents, measure, labels, hover, drawn }) => {
    const now = {};
    const sites = new Map();
    const air = v("g");
    const ground = v("g");
    const halo = (id, colour) => v("radialGradient", { id: `${labels ? "f" : "s"}-${id}` }, v("stop", { offset: 0, "stop-color": colour, "stop-opacity": 0.56 }), v("stop", { offset: 0.3, "stop-color": colour, "stop-opacity": 0.19 }), v("stop", { offset: 1, "stop-color": colour, "stop-opacity": 0 }));
    const things = v("g");
    svg.append(v("defs", null, halo("working", "oklch(0.8 0.18 152)"), halo("background", "oklch(0.8 0.18 152)"), halo("waiting", "oklch(0.84 0.16 78)"), halo("news", "oklch(0.74 0.2 354)")), ground, things, air);
    let plots = [];
    const makeBlock = (s) => {
      const body = solid("body");
      const shade = v("path", { class: "shade" });
      const lamp = v("path", { class: "lamp" });
      const news = solid("news");
      const glow = v("circle", { class: "halo" });
      const g = v("g", { "data-block": s.id }, shade, body.g, lamp, news.g, glow);
      g.addEventListener("click", () => B.go(s.id));
      g.addEventListener("mouseenter", () => hover?.(B.session(s.id)));
      g.addEventListener("mouseleave", () => hover?.(null));
      return { g, body, shade, lamp, news, glow, id: s.id };
    };
    const makeSite = (a) => {
      const site = { shade: v("path", { class: "shade" }), plate: solid(`plate${a.main ? "" : " quiet-plate"}`), padsG: v("g"), blocksG: v("g"), pads: new Map(), blocks: new Map(), name: v("text", { class: "name" }), about: v("text") };
      site.g = v("g", { "data-site": a.id }, site.shade, site.plate.g, site.padsG, site.blocksG, labels && site.name, labels && site.about);
      B.text(site.name, a.id);
      return site;
    };
    const P = (id) => from(now.U, now[`ox ${id}`], now[`oy ${id}`]);
    const frame = (z) => {
      for (const p of plots) {
        const { a, d } = p;
        const site = sites.get(a.id);
        const Q = P(a.id);
        const w = z[`w ${a.id}`];
        site.shade.setAttribute("d", line([Q(0.32, 0.04), Q(w + 0.32, 0.04), Q(w + 0.32, d + 0.04), Q(0.32, d + 0.04)]));
        site.plate.set(Q, 0, 0, 0, w, d, BASE);
        for (const [id, pad] of site.pads) pad.set(Q, z[`px ${id}`], PAD / 2, BASE, Math.max(0.01, z[`pw ${id}`]), DEPTH - PAD, PLINTH);
        for (const b of site.blocks.values()) {
          const [x, y, base, tall] = ["x", "y", "z", "h"].map((k) => z[`${k} ${b.id}`]);
          if (b.leaving && tall < 0.04) {
            b.g.remove();
            site.blocks.delete(b.id);
            continue;
          }
          const lift = Math.max(0, base - b.floor);
          b.shade.setAttribute("d", lift > 0.02 ? roofOf(Q, x + 0.3 * lift, y + 0.1 * lift, b.floor, 0) : "");
          b.body.set(Q, x, y, base, 1, 1, Math.max(0.01, tall));
          b.lamp.setAttribute("d", roofOf(Q, x, y, base + tall, 0.3));
          const [cx, cy] = Q(x + 0.5, y + 0.5, base + tall);
          b.glow.setAttribute("cx", cx.toFixed(1));
          b.glow.setAttribute("cy", cy.toFixed(1));
          b.glow.setAttribute("r", (z.U * 1.55).toFixed(1));
          b.news.g.style.display = b.brings ? "" : "none";
          if (b.brings) b.news.set(Q, x + 0.18, y + 0.18, base + tall, 0.64, 0.64, 0.2);
        }
        if (!labels) continue;
        const middle = (Q(0, d)[0] + Q(w, 0)[0]) / 2;
        const low = Q(w, d)[1];
        for (const [node, dy] of [[site.name, 28], [site.about, 48]]) {
          node.setAttribute("x", middle.toFixed(1));
          node.setAttribute("y", (low + dy).toFixed(1));
        }
      }
      drawn?.(z);
    };
    const roof = (id) => {
      const s = B.session(id);
      if (!s || now[`x ${id}`] == null) return null;
      return P(s.agent)(now[`x ${id}`] + 0.5, now[`y ${id}`] + 0.5, now[`z ${id}`] + now[`h ${id}`]);
    };
    const sync = ({ rise } = {}) => {
      const W = svg.clientWidth;
      const H = svg.clientHeight;
      if (!W) return;
      plots = agents().map(plot);
      const { U, spots } = measure(plots, W, H);
      const goal = { U };
      const fresh = now.U == null;
      for (const [id, site] of sites) if (!plots.some((p) => p.a.id === id)) {
        sites.delete(id);
        site.g.remove();
      }
      plots.forEach((p, i) => {
        const { a } = p;
        let site = sites.get(a.id);
        const isNew = !site;
        if (isNew) sites.set(a.id, (site = makeSite(a)));
        goal[`ox ${a.id}`] = spots[i][0] - ((p.w - p.d) / 2) * COS * U;
        goal[`oy ${a.id}`] = spots[i][1] - ((p.w + p.d) / 4) * U;
        goal[`w ${a.id}`] = p.w;
        if (isNew) Object.assign(now, { [`ox ${a.id}`]: goal[`ox ${a.id}`], [`oy ${a.id}`]: goal[`oy ${a.id}`], [`w ${a.id}`]: p.w });
        for (const [id, pad] of site.pads) if (!p.pads.some((x) => x.id === id)) {
          pad.g.remove();
          site.pads.delete(id);
        }
        for (const x of p.pads) {
          goal[`px ${x.id}`] = x.x;
          goal[`pw ${x.id}`] = x.w;
          if (site.pads.has(x.id)) continue;
          const pad = solid("pad");
          site.pads.set(x.id, pad);
          site.padsG.append(pad.g);
          now[`px ${x.id}`] = x.x;
          now[`pw ${x.id}`] = x.w;
        }
        for (const c of p.cells) {
          const { s } = c;
          let b = site.blocks.get(s.id);
          const first = !b || b.leaving;
          if (!b) site.blocks.set(s.id, (b = makeBlock(s)));
          b.leaving = false;
          b.floor = BASE + (c.raised ? PLINTH : 0);
          b.brings = s.role === "main" ? (s.brings ?? a.results ?? 0) : 0;
          const here = B.at.place !== "board" && B.at.session === s.id;
          b.g.setAttribute("class", `bl ${KIND[s.role]}${here ? " here" : ""}`);
          b.lamp.setAttribute("class", `lamp ${s.state}`);
          b.lamp.style.display = b.brings ? "none" : "";
          b.glow.setAttribute("class", `halo ${b.brings ? "news" : s.state}`);
          b.glow.setAttribute("fill", `url(#${labels ? "f" : "s"}-${b.brings ? "news" : s.state})`);
          const to = { x: c.x, y: c.y, z: b.floor + (s.state === "waiting" ? 0.42 : 0), h: TALL[s.role] };
          for (const [k, n] of Object.entries(to)) goal[`${k} ${s.id}`] = n;
          if (!first) continue;
          for (const [k, n] of Object.entries(to)) now[`${k} ${s.id}`] = n;
          if (!fresh || rise) now[`h ${s.id}`] = 0.05;
          if (now.speed) for (const k of ["x", "y", "z", "h"]) now.speed[`${k} ${s.id}`] = 0;
        }
        for (const b of site.blocks.values()) {
          if (p.cells.some((c) => c.s.id === b.id)) continue;
          if (isNew || B.calm) {
            b.g.remove();
            site.blocks.delete(b.id);
            continue;
          }
          b.leaving = true;
          Object.assign(goal, { [`x ${b.id}`]: now[`x ${b.id}`], [`y ${b.id}`]: now[`y ${b.id}`], [`z ${b.id}`]: b.floor, [`h ${b.id}`]: 0 });
        }
        if (rise) for (const c of p.cells) now[`h ${c.s.id}`] = 0.05;
        const order = [...site.blocks.values()].sort((m, n) => (goal[`x ${m.id}`] + goal[`y ${m.id}`]) - (goal[`x ${n.id}`] + goal[`y ${n.id}`]));
        order.forEach((b, k) => site.blocksG.childNodes[k] !== b.g && site.blocksG.insertBefore(b.g, site.blocksG.childNodes[k] ?? null));
        const own = B.of(a.id);
        const n = own.filter((s) => s.state === "working" || s.state === "background").length;
        const asks = own.filter((s) => s.state === "waiting").length;
        B.text(site.about, a.main ? [n && `${n} at work`, asks && `${asks} ${asks === 1 ? "asks" : "ask"} you`].filter(Boolean).join(", ") || "nobody at work" : "");
      });
      const depth = [...sites.values()].sort((m, n) => goal[`oy ${m.g.dataset.site}`] - goal[`oy ${n.g.dataset.site}`]);
      depth.forEach((site, k) => things.childNodes[k] !== site.g && things.insertBefore(site.g, things.childNodes[k] ?? null));
      now.U ??= U;
      frame(now);
      B.springTo(now, goal, frame, { stiffness: 150, damping: 17 });
      B.oneBreath(svg);
    };
    const send = (a, b, news) => {
      const p = roof(a);
      const q = roof(b);
      if (!p || !q || B.calm || !svg.clientWidth) return;
      const ball = v("circle", { class: "ball", r: now.U * 0.13, fill: news ? "var(--accent)" : "var(--ink)" });
      const shade = v("ellipse", { class: "ballshade", rx: now.U * 0.15, ry: now.U * 0.08 });
      air.append(shade, ball);
      const t0 = performance.now();
      const far = Math.hypot(p[0] - q[0], p[1] - q[1]);
      const ms = clamp(520 + far * 1.4, 640, 1200);
      const step = (time) => {
        const t = clamp((time - t0) / ms, 0, 1);
        const x = p[0] + (q[0] - p[0]) * t;
        const y = p[1] + (q[1] - p[1]) * t;
        const up = (28 + far * 0.24) * 4 * t * (1 - t);
        ball.setAttribute("cx", x);
        ball.setAttribute("cy", y - up);
        shade.setAttribute("cx", x + up * 0.24);
        shade.setAttribute("cy", y + now.U * 0.4);
        if (t < 1) return requestAnimationFrame(step);
        ball.remove();
        shade.remove();
      };
      requestAnimationFrame(step);
    };
    const near = (id) => $$("[data-block]", svg).forEach((g) => g.classList.toggle("near", g.dataset.block === id));
    return { sync, send, roof, near, P, now, ground };
  };

  const waitPill = h("button", { class: "pillbtn waits", type: "button", title: "Go to the next agent that waits for you", onclick: B.next }, h("i"), h("span"), h("kbd", null, "⌘⇧J"));
  const navKey = (id, name) => h("button", { type: "button", "data-place": id, onclick: () => B.place(id) }, name, h("span", { class: "n num" }));
  const nav = h("nav", { class: "nav" }, navKey("board", "Board"), navKey("overview", "Overview"), navKey("flow", "Flow"));
  const key = (name, tip, fn) => h("button", { class: "key", type: "button", title: tip, onclick: fn }, icon(name));
  const lightKey = key("moon", "Day and night", () => light(root.dataset.light === "day" ? "night" : "day"));
  const light = (to) => {
    root.dataset.light = to;
    lightKey.replaceChildren(icon(to === "day" ? "moon" : "sun"));
    B.play(lightKey.firstChild, [{ transform: "rotate(-70deg) scale(0.5)" }, { transform: "none" }], { duration: 620, easing: B.ease.spring });
  };
  const bar = h("header", { class: "bar" }, h("div", { class: "lead" }, B.lights(), h("span", { class: "word" }, "booster")), nav,
    h("div", { class: "tail" }, waitPill, key("search", "Search everything (Shift twice)", () => B.tell("search")), key("notebook-pen", "Write a note (Cmd Shift N)", () => B.tell("note")), key("plus", "New session", () => write("session")), lightKey, key("settings", "Settings (not in this mockup)")));

  const groups = h("div");
  const tree = h("div", { class: "tree" }, groups, h("div", { class: "quiet" }, [...B.world.agents.filter((a) => !a.main), ...B.world.apart].map((a) => h("div", { title: a.about ?? "A Project with no Agent" }, cube({ role: "worker", state: "finished" }), a.id))));
  const left = h("aside", { class: "left" }, tree);

  const term = B.terminal();
  const code = B.codeView();
  const slab = h("div", { class: "slab" }, term.view, code);
  const title = h("h1", { class: "cut" });
  const sub = h("span", { class: "sub cut" });
  const chg = h("button", { class: "chg num", type: "button", title: "Look at the changes", onclick: () => B.face("code") });
  const faces = h("div", { class: "faces" }, [["agents", "Agent"], ["code", "Code"]].map(([id, name]) => h("button", { type: "button", "data-face": id, title: "Cmd Shift Space changes the side", onclick: () => B.face(id) }, name)));
  const room = h("section", { class: "pane termpane" }, h("div", { class: "head" }, title, sub, h("span", { class: "push" }), chg, faces), slab);

  const boardView = B.boardView({ mark: (a) => h("span", { class: "tag" }, a.id), lamp: (state) => cube({ role: "worker", state }) });
  const board = h("section", { class: "pane page", hidden: true }, boardView.node);
  const overview = h("section", { class: "pane page", hidden: true }, B.overview(() => h("span", { class: "tag" })));
  const floorSvg = v("svg", { class: "iso" });
  const poles = v("svg", { class: "poles" });
  const flags = h("div");
  const tagged = h("div", { class: "tagged" }, h("b", { class: "cut" }), h("span", { class: "cut" }));
  const floor = h("section", { class: "pane floor", hidden: true }, floorSvg, poles, flags, tagged);
  const stage = h("main", { class: "stage" }, room, board, overview, floor);

  const sideSvg = v("svg", { class: "iso" });
  const says = h("p", { class: "telling cut" });
  const feed = h("div");
  const sideCards = h("div", { class: "sidecards", hidden: true });
  const askView = Object.assign(B.askView(), { hidden: true });
  const sideBody = h("div", { class: "sidebody" }, feed, sideCards, askView);
  let view = "activity";
  const tabs = h("div", { class: "tabs" }, [["activity", "Activity"], ["cards", "Cards"], ["ask", "Ask about code"]].map(([id, name]) => h("button", { type: "button", "data-view": id, "aria-pressed": String(id === view), onclick: () => {
    view = id;
    $$("button", tabs).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === id)));
    drawSide();
    B.play(sideBody, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 300 });
  } }, name)));
  const right = h("aside", { class: "right" }, h("div", { class: "sidemodel" }, sideSvg), says, tabs, sideBody);

  const use = (name, n, tip) => h("span", { class: "use num", title: tip }, name, h("span", null, Array.from({ length: 5 }, (_, i) => h("i", { class: i < Math.round(n / 20) ? "on" : null }))), `${n} %`);
  const folder = h("span", { class: "cut" });
  const busy = h("span");
  win.append(bar, left, stage, right,
    h("footer", { class: "foot" }, use("5 h", B.world.limits.hours, "The 5-hour limit of the Claude account"), use("7 d", B.world.limits.days, "The 7-day limit of the Claude account")),
    h("footer", { class: "foot" }, h("button", { type: "button", title: "Shells (not in this mockup)" }, "Shells"), folder, h("span", { class: "push" }), busy),
    h("footer", { class: "foot" }));

  const tellSide = (s) => {
    const a = B.agent((s ?? B.here()).agent);
    const own = B.of(a.id);
    const n = own.filter((x) => x.state === "working" || x.state === "background").length;
    const asks = own.filter((x) => x.state === "waiting").length;
    says.replaceChildren(...(s ? [h("b", null, s.role === "main" ? "main" : s.title), `, ${B.doing(s).toLowerCase()}`] : [h("b", null, a.id), ` has ${n} at work${asks ? `, and ${asks} ${asks === 1 ? "asks" : "ask"} you` : ""}`]));
  };
  const side = scene({
    svg: sideSvg,
    agents: () => [B.agent(B.here().agent)],
    hover: tellSide,
    measure: ([p], W, H) => {
      const wide = p.w + p.d;
      const U = Math.min((W - 24) / (wide * COS), (H - 12) / (wide / 2 + 1.75), 52);
      return { U, spots: [[W / 2 - 6, H / 2 + 0.82 * U]] };
    },
  });
  const drawFlags = () => {
    B.list(flags, B.waiting().map((s) => ({ id: s.id, s })), {
      make: ({ s }) => h("button", { class: "flag", type: "button", onclick: () => B.go(s.id) }, h("b", null, h("i"), h("span", { class: "cut" }, s.title)), h("span", null, s.asks?.text)),
      enter: (node) => B.play(node, [{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 260, fill: "backwards" }),
      leave: (node, done) => B.play(node, [{ opacity: 1 }, { opacity: 0 }], { duration: 180 }).finished.then(done, done),
    });
  };
  const track = v("path", { class: "track" });
  const trackName = v("text", null, B.world.threads[0].what);
  const all = scene({
    svg: floorSvg,
    labels: true,
    agents: () => B.world.agents,
    hover: (s) => point(s),
    measure: (plots, W, H) => {
      const U = Math.min(W / 22.2, H / 14.4);
      const seats = [[-6.7, -0.7], [2.7, -2.7], [8.3, -2.7], [2.7, 3.2], [8.3, 3.2], [-9.4, 5.1], [-6.7, 5.1], [-4, 5.1]];
      return { U, spots: plots.map((_, i) => [W / 2 + seats[i][0] * U, H / 2 + seats[i][1] * U]) };
    },
    drawn: (z) => {
      const lines = [];
      for (const [id, node] of flags.kept ?? []) {
        const at = all.roof(id);
        if (!at) continue;
        const tall = node.offsetHeight;
        const tower = all.roof(B.agent(B.session(id).agent).main);
        const top = Math.max(6, Math.min(at[1] - z.U * 0.7, tower[1] - z.U * 0.72) - tall);
        const x = clamp(at[0] - 30, 8, floor.clientWidth - 262);
        node.style.transform = `translate(${x.toFixed(1)}px, ${top.toFixed(1)}px)`;
        if (at[1] - top - tall > 6) lines.push(v("path", { d: `M${at[0].toFixed(1)} ${at[1].toFixed(1)}V${(top + tall).toFixed(1)}` }));
      }
      poles.replaceChildren(...lines);
      const a = all.P("harbor")(z["w harbor"], 0.6);
      const b = all.P("ledger")(0, 2.2);
      track.setAttribute("d", `M${a[0]} ${a[1]}C${a[0] + 70} ${a[1] - 30} ${b[0] - 90} ${b[1] + 46} ${b[0]} ${b[1]}`);
      trackName.setAttribute("x", (a[0] + b[0]) / 2 + 34);
      trackName.setAttribute("y", (a[1] + b[1]) / 2 + 58);
    },
  });
  all.ground.append(track, trackName);
  const point = (s) => {
    all.near(s?.id);
    const at = s && B.at.place === "flow" && s.state !== "waiting" && all.roof(s.id);
    tagged.classList.toggle("on", Boolean(at));
    if (!at) return;
    B.text(tagged.firstChild, s.title);
    B.text(tagged.lastChild, B.doing(s));
    const x = clamp(at[0] - tagged.offsetWidth / 2, 8, floor.clientWidth - tagged.offsetWidth - 8);
    tagged.style.transform = `translate(${x.toFixed(1)}px, ${(at[1] - tagged.offsetHeight - 22).toFixed(1)}px)`;
  };

  const makeRow = (r) => {
    const row = h("div", { class: "row", onclick: () => r.s ? B.go(r.s.id) : r.t && B.go(r.type === "sent" ? "l-year" : r.t.by) });
    if (r.s) {
      row.dataset.session = r.s.id;
      row.append(cube(r.s), h("span", { class: "nm cut" }, r.s.title), h("span", { class: "end" }));
    } else if (r.type === "yours") row.append(h("span", { class: "nm" }, "Yours"));
    else row.append(icon(r.type === "sent" ? "arrow-up-right" : "corner-down-right"), h("span", { class: "nm cut" }, `${r.type === "sent" ? r.t.to : r.t.from}, ${r.t.what}`));
    return row;
  };
  const drawTree = () => {
    B.list(groups, B.world.agents.filter((a) => a.main), {
      make: (a) => h("section", { class: "group" }, h("div", { class: "top", "data-session": a.main, onclick: () => B.go(a.main) }, cube(B.session(a.main)), h("b", { class: "cut" }, a.id), h("span", { class: "brings" }), h("span", { class: "what cut" })), h("div", { class: "kids" })),
      update: (node, a) => {
        const m = B.session(a.main);
        const top = $(".top", node);
        top.classList.toggle("here", B.at.place === "room" && B.at.session === a.main);
        setCube($(".cube", top), m);
        B.text($(".what", top), m.title);
        const n = m.brings ?? a.results ?? 0;
        const brings = $(".brings", top);
        if (brings.dataset.n !== String(n)) {
          brings.dataset.n = n;
          brings.replaceChildren(...(n ? [h("i"), `${n} new`] : []));
          if (n) B.play(brings, [{ transform: "scale(0.6)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 520, easing: B.ease.spring });
        }
        B.list($(".kids", node), B.rows(a), {
          make: makeRow,
          update: (row, r) => {
            row.className = `row ${r.type} ${r.depth ? "d1 " : ""}${r.s?.state ?? ""} ${r.s?.role === "orchestrator" ? "lead " : ""}${r.s && B.at.place === "room" && r.s.id === B.at.session ? "here" : ""}`;
            if (!r.s) return;
            setCube(row.firstChild, r.s);
            B.text(row.lastChild, r.s.state === "waiting" ? "asks" : r.s.state === "finished" ? B.clock(r.s.end) : r.s.state === "background" ? "1 task" : "");
          },
          enter: (row) => {
            B.grow(row, { ms: 440 });
            B.play(row.firstChild, [{ transform: "translateY(-16px)", opacity: 0 }, { transform: "translateY(-16px)", opacity: 0, offset: 0.3 }, { transform: "none", opacity: 1 }], { duration: 860, easing: B.ease.spring });
          },
          leave: (row, done) => B.shrink(row, done),
        });
      },
    });
    const waits = B.waiting().length;
    waitPill.hidden = !waits;
    B.text($("span", waitPill), waits === 1 ? "1 waits" : `${waits} wait`);
    B.text($("[data-place=board] .n", nav), String(B.cards().you.length));
    $$("button", nav).forEach((b) => b.dataset.place === B.at.place ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
    B.text(busy, `${B.working().length} at work, ${waits} ${waits === 1 ? "waits" : "wait"} for you`);
  };
  tree.addEventListener("mouseover", (e) => {
    const id = e.target.closest("[data-session]")?.dataset.session;
    side.near(id);
    const s = id && B.session(id);
    point(s && B.live(s) ? s : null);
    tellSide(s && s.agent === B.here().agent && B.live(s) ? s : null);
  });
  tree.addEventListener("mouseleave", () => {
    side.near();
    point();
    tellSide();
  });

  const drawHead = () => {
    const s = B.here();
    B.text(title, s.role === "main" ? s.agent : s.title);
    B.text(sub, s.role === "main" ? s.title : s.branch === "main" ? s.agent : s.branch);
    chg.hidden = !s.files;
    chg.replaceChildren(`${s.files} files`, h("span", { class: "plus" }, `+${s.added}`), h("span", { class: "minus" }, `−${s.removed}`));
    $$("button", faces).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.face === B.at.face)));
    B.text(folder, s.branch === "main" ? `~/code/${s.agent}` : `~/code/${s.agent}.worktrees/${s.branch.replace("/", "-")}`);
    if (term.shown !== s) term.show(s);
  };
  const drawSide = () => {
    const a = B.agent(B.here().agent);
    feed.hidden = view !== "activity";
    sideCards.hidden = view !== "cards";
    askView.hidden = view !== "ask";
    if (view === "cards") sideCards.replaceChildren(...B.agentCards(a.id).flatMap(([name, list]) => [h("p", { class: "sec" }, name, h("span", null, String(list.length))), ...list.map(boardView.one)]));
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
        if (e.asks) return h("div", { class: "ev asks", onclick: () => B.go(e.asks.id) }, cube(e.asks), h("div", null, h("b", null, e.asks.title), h("p", null, e.asks.asks?.command ?? e.asks.asks?.text ?? "")), h("span", { class: "t" }, B.since(e.asks.marks.at(-1).at)));
        const w = B.words(e, a.id);
        return h("div", { class: "ev", onclick: () => B.go(e.s.id) }, h("span", { class: "t" }, B.clock(e.at)), h("div", null, h("b", null, w.strong), h("p", null, w.rest)));
      },
      enter: (node) => B.grow(node, { ms: 480 }),
      leave: (node, done) => B.shrink(node, done),
    });
  };

  const drawPlace = (was) => {
    const { place, face } = B.at;
    for (const [id, node] of Object.entries({ room, board, overview, flow: floor })) {
      if (id === place && node.hidden) {
        node.hidden = false;
        if (was) B.play(node, [{ opacity: 0, transform: "translate(-5px, -14px)" }, { opacity: 1, transform: "none" }], { duration: 480, easing: B.ease.glide });
      } else if (id !== place) node.hidden = true;
    }
    win.dataset.side = place === "room" && face === "agents" ? "on" : "off";
    term.view.hidden = face === "code";
    code.hidden = face !== "code";
    if (was && place === "room" && (was.session !== B.at.session || was.face !== face)) {
      B.play(face === "code" ? code : term.view, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 340 });
      if (was.session !== B.at.session) B.play(title, [{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none" }], { duration: 420, easing: B.ease.glide });
    }
  };
  let agentWas = null;
  const draw = () => {
    drawTree();
    if (B.at.place === "room") {
      drawHead();
      drawSide();
      tellSide();
      if (B.at.face === "agents") {
        const agent = B.here().agent;
        if (agentWas && agentWas !== agent) for (const k of Object.keys(side.now)) delete side.now[k];
        side.sync({ rise: agentWas !== agent && !B.still });
        agentWas = agent;
      }
    }
    if (B.at.place === "flow") {
      drawFlags();
      all.sync();
    }
    if (B.at.place === "board") boardView.draw();
    B.oneBreath(win);
  };

  const field = h("input", { type: "text", placeholder: "Search sessions, cards, files and actions", spellcheck: "false", "aria-label": "Search everything" });
  const hits = h("div", { class: "hits" });
  const searchSheet = h("div", { class: "sheet search", role: "dialog", "aria-label": "Search everything" }, field, hits);
  const writeName = h("h2");
  const writeText = h("textarea", { rows: 3, spellcheck: "false" });
  const writeHint = h("span");
  const writeDo = h("button", { class: "pillbtn", type: "button", onclick: () => written() });
  const writeSheet = h("div", { class: "sheet write", role: "dialog" }, writeName, writeText, h("footer", null, writeHint, h("span", { class: "push" }), writeDo));
  const scrim = h("div", { class: "scrim", onclick: () => shut() });
  win.append(scrim, searchSheet, writeSheet);
  let sheet = null;
  let writing = "note";
  const show = (node, field_) => {
    if (sheet) shut();
    sheet = node;
    node.classList.add("on");
    scrim.classList.add("on");
    field_.focus({ preventScroll: true });
  };
  const shut = () => {
    if (!sheet) return;
    sheet.classList.remove("on");
    scrim.classList.remove("on");
    document.activeElement?.blur();
    sheet = null;
  };
  const write = (what) => {
    writing = what;
    writeText.value = "";
    const id = B.here().agent;
    B.text(writeName, what === "note" ? "Write a note" : `New session in ${id}`);
    writeText.placeholder = what === "note" ? "What should not get lost?" : "What should it do?";
    B.text(writeHint, what === "note" ? "It goes to the Inbox of the Board." : `~/code/${id}, or its own checkout`);
    B.text(writeDo, what === "note" ? "Keep the note" : "Start the session");
    show(writeSheet, writeText);
  };
  const written = () => {
    shut();
    if (writing === "note") return boardView.more();
    setTimeout(() => B.story.start() || B.story.tidy(), 240);
  };
  writeText.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.shiftKey) return;
    e.preventDefault();
    written();
  });
  let found = [];
  let picked = 0;
  const pick = (i) => {
    picked = i;
    $$(".hit", hits).forEach((n) => n.classList.toggle("on", Number(n.dataset.i) === i));
    const on = $(".hit.on", hits);
    $(".sel", hits).style.cssText = on ? `transform: translateY(${on.offsetTop}px)` : "opacity: 0";
  };
  const open = (r) => {
    shut();
    if (r.s) B.go(r.s.id);
    else if (r.go) r.go();
    else if (r.group === "Files") B.face("code");
  };
  const drawHits = () => {
    found = B.matches(field.value);
    picked = clamp(picked, 0, Math.max(0, found.length - 1));
    const out = [$(".sel", hits) ?? h("div", { class: "sel" })];
    let group = "";
    found.forEach((r, i) => {
      if (r.group !== group) out.push(h("p", { class: "sec" }, (group = r.group)));
      out.push(h("div", { class: "hit", "data-i": i, onmousemove: () => pick(i), onclick: () => open(r) }, r.s ? cube(r.s) : icon(r.icon), h("span", { class: "cut" }, r.title), h("span", { class: "s" }, r.sub)));
    });
    if (!found.length) out.push(h("p", { class: "sec" }, "Nothing has this name. Try a part of a word."));
    hits.replaceChildren(...out);
    B.oneBreath(hits);
    pick(picked);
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

  B.on("move", drawPlace);
  B.on("change", draw);
  B.on("doing", ({ s }) => {
    if (B.at.place === "board") boardView.draw();
    if (s.id === B.at.session && B.at.place === "room") drawHead();
  });
  const send = (a, b, news) => {
    if (B.at.place === "flow") all.send(a, b, news);
    else if (B.at.place === "room" && B.session(a)?.agent === B.here().agent) side.send(a, b, news);
  };
  B.on("start", ({ s, from: by }) => setTimeout(() => send(by, s.id), 60));
  B.on("finish", ({ s, to }) => send(s.id, to, true));
  B.on("ask", () => B.play(waitPill, [{ transform: "translateY(-7px)" }, { transform: "none" }], { duration: 620, easing: B.ease.spring }));
  B.on("search", () => {
    if (sheet === searchSheet) return shut();
    field.value = "";
    picked = 0;
    drawHits();
    show(searchSheet, field);
  });
  B.on("note", () => write("note"));
  B.on("typeprompt", async () => {
    B.go("h-main");
    if (B.at.face === "code") B.face("agents");
    const text = "How far is the calendar?";
    await term.type(text);
    B.story.prompt(text);
  });
  B.on("escape", () => {
    if (sheet) return shut();
    if (B.at.place !== "room") return B.place("room");
    if (B.at.face === "code") return B.face("agents");
    B.go(B.agent(B.here().agent).main);
  });

  const opening = async () => {
    if (B.calm) return;
    const Q = from(50, 92, 88);
    const tower = solid("main");
    const block = solid("news");
    const shade = v("path", { class: "shade" });
    const mark = v("svg", { class: "iso", viewBox: "0 0 210 190" }, shade, tower.g, block.g);
    const words = h("div", { style: "text-align:center" }, h("div", { class: "word" }, "booster"), h("p", null, "made by ", h("b", null, "tosak")));
    const cover = h("div", { class: "opening" }, mark, words);
    win.append(cover);
    const z = { t: 0.02, x: 2.6, o: 0 };
    const paint = (k) => {
      shade.setAttribute("d", line([Q(0.3, 0.04), Q(k.x + 1.3, 0.04), Q(k.x + 1.3, 1.04), Q(0.3, 1.04)]));
      tower.set(Q, 0, 0, 0, 1, 1, Math.max(0.02, k.t));
      block.set(Q, k.x, 0, 0, 1, 1, 0.92);
      block.g.style.opacity = clamp(k.o, 0, 1);
    };
    paint(z);
    B.springTo(z, { t: 1.62, x: 2.6, o: 0 }, paint, { stiffness: 210, damping: 19 });
    B.play(words, [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 460, delay: 420, fill: "backwards" });
    await new Promise((r) => setTimeout(r, 330));
    B.springTo(z, { t: 1.62, x: 1, o: 1 }, paint, { stiffness: 210, damping: 19 });
    await new Promise((r) => setTimeout(r, 950));
    B.play(cover, [{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: "forwards" }).finished.then(() => cover.remove(), () => cover.remove());
    const drop = (node, delay, frames = [{ opacity: 0, transform: "translate(-10px, -30px)" }, { opacity: 1, transform: "none" }]) => B.play(node, frames, { duration: 680, delay, easing: B.ease.spring, fill: "backwards" });
    drop(slab, 120);
    drop($(".head", room), 60);
    $$(".group", tree).forEach((n, i) => drop(n, 60 + i * 55));
    side.sync({ rise: true });
  };
  B.on("open", opening);

  const first = new URLSearchParams(location.search);
  if (first.has("night")) light("night");
  B.still = true;
  drawPlace();
  draw();
  B.still = false;
  if (first.get("at")) B.go(first.get("at"));
  if (first.get("place")) B.place(first.get("place"));
  if (first.get("face")) B.face(first.get("face"));
  new ResizeObserver(() => {
    if (B.at.place === "flow") all.sync();
    else if (B.at.place === "room" && B.at.face === "agents") side.sync();
  }).observe(stage);
  B.boot("model");
  if (!B.small && !first.has("still")) opening();
})();
