// The mockup's behaviour: the Projects home, the Board, a Project's two rooms,
// the tool windows, the overlays and the keys. Without it the page shows the
// Projects home as the window opens.
(() => {
  const body = document.body;

  // The Projects in the Operator's order: the digit keys on the home open them.
  const projects = {
    booster: { branch: "design/ui-ux", dir: "~/Projects/Active/booster", sessions: ["stop", "test", "shell"] },
    kalfa: { branch: "chore/infra-layer-rules", dir: "~/Projects/Active/kalfa", sessions: ["kpi", "kidle"] },
    "cloud-infra": { branch: "base-layer-chart", dir: "~/Projects/Active/cloud-infra", sessions: ["chart"] },
    "tosak-net": { branch: "main", dir: "~/Projects/Active/tosak-net", sessions: [] },
    Authos: { branch: "main", dir: "~/Projects/Active/Authos", sessions: [] },
    doma: { branch: "main", dir: "~/Projects/Active/doma", sessions: [] },
    pult: { branch: "main", dir: "~/Projects/Active/pult", sessions: [] },
    symbiosis: { branch: "main", dir: "~/Projects/Active/symbiosis", sessions: [] },
    "tosak-docs": { branch: "main", dir: "~/Projects/Active/tosak-docs", sessions: [] },
  };
  const order = Object.keys(projects);
  const projectOf = {};
  for (const [name, p] of Object.entries(projects)) for (const s of p.sessions) projectOf[s] = name;

  const toolOf = { agents: "project", code: "files" };
  const tools = ["project", "files", "changes"];

  const set = (key, value) => { body.dataset[key] = value; sync(); };

  function sync() {
    const place = body.dataset.place;
    document.querySelectorAll(".room[data-room]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.room === body.dataset.room)));
    document.querySelectorAll(".room[data-go]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.go === place)));
    document.querySelectorAll(".stripe.left button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tool === body.dataset.tool)));
    document.querySelectorAll('.stripe.right [data-act="ask"]').forEach((b) => b.setAttribute("aria-pressed", String(body.dataset.drawer === "ask")));
    document.querySelectorAll(".mock [data-state]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.state === body.dataset.state)));
    const view = body.dataset.view;
    document.querySelectorAll('.room-view[data-room="code"] .tab').forEach((t) => t.setAttribute("aria-selected", String(t.dataset.act === view)));
  }

  function bind() {
    const name = body.dataset.project;
    document.querySelectorAll("[data-bind]").forEach((el) => {
      const key = el.dataset.bind;
      el.textContent = key === "name" ? name : projects[name][key];
    });
  }

  function go(place) {
    body.dataset.overlay = "";
    set("place", place);
  }

  function room(r) {
    if (body.dataset.room !== r) {
      toolOf[body.dataset.room] = body.dataset.tool;
      body.dataset.room = r;
      body.dataset.tool = toolOf[r] ?? "";
    }
    sync();
  }

  function session(id) {
    document.querySelectorAll('.room-view[data-room="agents"] .tab').forEach((t) => t.setAttribute("aria-selected", String(t.dataset.session === id)));
    document.querySelectorAll(".term .session").forEach((p) => p.classList.toggle("shown", p.dataset.session === id));
  }

  // open shows a Project's agents' room, at the given session or its first one.
  function open(name, id) {
    body.dataset.project = name;
    body.dataset.overlay = "";
    body.dataset.place = "project";
    bind();
    room("agents");
    session(id ?? projects[name].sessions[0]);
  }

  function overlay(name) {
    set("overlay", name);
    const input = document.querySelector(`.overlay[data-overlay="${name}"] :is(input, textarea)`);
    if (input) { input.focus(); input.select?.(); }
  }

  function act(a) {
    const i = a.indexOf(":");
    const verb = i < 0 ? a : a.slice(0, i);
    const arg = i < 0 ? "" : a.slice(i + 1);
    switch (verb) {
      case "overlay": return overlay(arg);
      case "home": return go("home");
      case "board": return go("board");
      case "open": return open(arg);
      case "panel": open(arg); return set("tool", "project");
      case "tool": room(body.dataset.room); return set("tool", arg);
      case "room": set("overlay", ""); return room(arg);
      case "waiting": return open("booster", "test");
      case "session": return open(projectOf[arg], arg);
      case "review": open("booster"); room("code"); set("tool", "changes"); return set("view", "diff");
      case "diff": open("booster"); room("code"); return set("view", "diff");
      case "editor": open("booster"); room("code"); return set("view", "editor");
      case "ask":
        if (body.dataset.place !== "project") open("booster");
        room("code"); set("view", "editor");
        return set("drawer", body.dataset.drawer === "ask" ? "" : "ask");
      case "fold": {
        const m = document.querySelector(".mock");
        m.classList.toggle("folded");
        document.querySelector(".mock .fold").textContent = m.classList.contains("folded") ? "Mockup" : "Hide";
        return;
      }
    }
  }

  document.addEventListener("click", (ev) => {
    const el = ev.target.closest("[data-act], .room, .stripe.left button, .tab[data-session], .mock [data-state]");
    if (!el) {
      if (ev.target.classList.contains("overlay")) set("overlay", "");
      return;
    }
    if (el.dataset.act) return act(el.dataset.act);
    if (el.dataset.go) return go(el.dataset.go);
    if (el.dataset.room) return room(el.dataset.room);
    if (el.dataset.tool) return set("tool", body.dataset.tool === el.dataset.tool ? "" : el.dataset.tool);
    if (el.dataset.session) return session(el.dataset.session);
    if (el.dataset.state) return set("state", el.dataset.state);
  });

  // Shift pressed twice, with no other key between, opens Search Everywhere.
  let lastShift = 0;
  let clean = false;
  document.addEventListener("keyup", (ev) => {
    if (ev.key !== "Shift") return;
    if (clean && performance.now() - lastShift < 400) { lastShift = 0; overlay("search"); return; }
    lastShift = performance.now();
    clean = true;
  });

  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "Shift") clean = false;
    if (ev.key === "Escape") {
      if (body.dataset.overlay) set("overlay", "");
      else if (body.dataset.drawer) set("drawer", "");
      return;
    }
    const typing = ev.target.closest?.("input, textarea");
    // On the home, a digit opens the Project with that number.
    if (body.dataset.place === "home" && !body.dataset.overlay && !typing && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
      const n = /^Digit([1-9])$/.exec(ev.code);
      if (n && order[Number(n[1]) - 1]) { ev.preventDefault(); return open(order[Number(n[1]) - 1]); }
    }
    if (!(ev.ctrlKey && ev.shiftKey) || ev.altKey || ev.metaKey) return;
    const digit = /^Digit([1-3])$/.exec(ev.code);
    const inProject = body.dataset.place === "project";
    let done = true;
    if (ev.code === "Space") {
      if (inProject) room(body.dataset.room === "agents" ? "code" : "agents");
      else go(body.dataset.place === "home" ? "board" : "home");
    }
    else if (ev.code === "KeyH") go("home");
    else if (ev.code === "KeyB") go(body.dataset.place === "board" ? "home" : "board");
    else if (digit && inProject) set("tool", body.dataset.tool === tools[Number(digit[1]) - 1] ? "" : tools[Number(digit[1]) - 1]);
    else if (ev.code === "KeyE") overlay("recent");
    else if (ev.code === "KeyN") overlay("note");
    else if (ev.code === "KeyY") act("ask");
    else if (ev.code === "KeyJ") act("waiting");
    else if (ev.code === "KeyP") overlay("switch");
    else done = false;
    if (done) ev.preventDefault();
  }, true);

  if (window.lucide) window.lucide.createIcons();
  bind();
  sync();
})();
