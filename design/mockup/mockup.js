// The mockup's behaviour: the Board of every Project, the Project rail in the
// Operator's own order, a Project's two rooms, the tool windows, the overlays
// and the keys. Without it
// the page shows the Board, as the window opens.
(() => {
  const body = document.body;

  // The Projects and what the mockup draws of each.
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
    // The sessions in folders outside every Project; each tab names its folder.
    Folders: { branch: "", dir: "~", sessions: ["upgrade", "dl"] },
  };
  const projectOf = {};
  for (const [name, p] of Object.entries(projects)) for (const s of p.sessions) projectOf[s] = name;

  const toolOf = { agents: "projects", code: "files" };
  const tools = ["projects", "files", "changes"];
  // What the window showed before the Board, to go back to with the same key.
  let before = { project: "booster", tool: "projects" };

  const set = (key, value) => { body.dataset[key] = value; sync(); };

  function sync() {
    const place = body.dataset.place;
    document.querySelectorAll(".room[data-room]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.room === body.dataset.room)));
    document.querySelectorAll(".rail .row").forEach((r) => {
      const here = r.dataset.row === "board" ? place === "board" : place === "project" && r.dataset.row === body.dataset.project;
      if (here) r.setAttribute("aria-current", "true"); else r.removeAttribute("aria-current");
    });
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

  // The rail is in the Operator's own order; the Board and Switch Project follow it.
  const rail = document.querySelector(".rail[data-order]");
  const railOrder = () => [...rail.querySelectorAll(".row")].map((r) => r.dataset.row);

  function syncSwitch() {
    const list = document.querySelector('.overlay[data-overlay="switch"] .results');
    for (const name of railOrder()) list.append(list.querySelector(`[data-act="open:${name}"]`));
    list.append(list.querySelector(".folders"));
  }

  let dragged = null;
  rail.addEventListener("dragstart", (ev) => {
    dragged = ev.target.closest("li");
    dragged.classList.add("dragging");
    ev.dataTransfer.effectAllowed = "move";
  });
  rail.addEventListener("dragover", (ev) => {
    const li = ev.target.closest("li");
    if (!dragged || !li || li === dragged) return;
    ev.preventDefault();
    rail.querySelectorAll(".drop-before").forEach((x) => x.classList.remove("drop-before"));
    li.classList.add("drop-before");
  });
  rail.addEventListener("drop", (ev) => {
    const li = ev.target.closest("li");
    ev.preventDefault();
    if (dragged && li && li !== dragged) rail.insertBefore(dragged, li);
  });
  rail.addEventListener("dragend", () => {
    dragged?.classList.remove("dragging");
    rail.querySelectorAll(".drop-before").forEach((x) => x.classList.remove("drop-before"));
    dragged = null;
    syncSwitch();
  });

  // move shifts the focused rail row one place up or down, as a drag does.
  function move(li, step) {
    const to = step < 0 ? li.previousElementSibling : li.nextElementSibling?.nextElementSibling;
    if (step < 0 && !to) return;
    rail.insertBefore(li, to ?? null);
    li.querySelector(".row").focus();
    syncSwitch();
  }

  // board shows the Board of every Project, the Project the Operator came from first.
  function board() {
    body.dataset.overlay = "";
    if (body.dataset.place === "project") before = { project: body.dataset.project, tool: body.dataset.tool };
    body.dataset.place = "board";
    body.dataset.tool = "projects";
    body.dataset.drawer = "";
    // The Board keeps the rail's order, with the Project the Operator came from first.
    const tbody = document.querySelector(".btable tbody");
    const order = railOrder();
    [...tbody.querySelectorAll("tr")]
      .sort((a, b) => order.indexOf(a.dataset.row) - order.indexOf(b.dataset.row))
      .forEach((r) => { r.removeAttribute("aria-current"); tbody.append(r); });
    const row = tbody.querySelector(`tr[data-row="${before.project}"]`);
    if (row) { tbody.prepend(row); row.setAttribute("aria-current", "true"); }
    // The other layouts' Project groups keep the same order.
    document.querySelectorAll("[data-rows]").forEach((box) => {
      const items = [...box.querySelectorAll(":scope > [data-row]")];
      const tail = items.length ? items[items.length - 1].nextSibling : null;
      items.sort((a, b) => order.indexOf(a.dataset.row) - order.indexOf(b.dataset.row));
      const first = items.find((x) => x.dataset.row === before.project);
      if (first) items.splice(items.indexOf(first), 1), items.unshift(first);
      for (const x of items) {
        if (x === first) x.setAttribute("aria-current", "true"); else x.removeAttribute("aria-current");
        box.insertBefore(x, tail);
      }
    });
    sync();
  }

  // back returns from the Board to the Project and the tool window shown before it.
  function back() {
    body.dataset.project = before.project;
    body.dataset.place = "project";
    body.dataset.tool = before.tool;
    bind();
    sync();
  }

  function room(r) {
    if (body.dataset.project === "Folders") r = "agents";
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
      case "board": return board();
      case "open": return open(arg);
      case "tool": room(body.dataset.room); return set("tool", arg);
      case "room": set("overlay", ""); return room(arg);
      case "waiting": return open("booster", "test");
      case "session": return open(projectOf[arg], arg);
      case "review": open("booster"); room("code"); set("tool", "changes"); return set("view", "diff");
      case "diff": open("booster"); room("code"); return set("view", "diff");
      case "editor": open("booster"); room("code"); return set("view", "editor");
      case "ask":
        if (body.dataset.place !== "project" || body.dataset.project === "Folders") open("booster");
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
    const lay = ev.target.closest(".layouts [data-board]");
    if (lay) {
      body.dataset.board = lay.dataset.board;
      document.querySelectorAll(".layouts [data-board]").forEach((b) => b.setAttribute("aria-pressed", String(b === lay)));
      return;
    }
    const el = ev.target.closest("[data-act], .room, .stripe.left button, .tab[data-session], .mock [data-state]");
    if (!el) {
      if (ev.target.classList.contains("overlay")) set("overlay", "");
      return;
    }
    if (el.dataset.act) return act(el.dataset.act);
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
    // A focused rail row moves with Alt+Shift+Up and Down.
    const li = document.activeElement?.closest(".rail[data-order] li");
    if (li && ev.altKey && ev.shiftKey && !ev.ctrlKey && (ev.key === "ArrowUp" || ev.key === "ArrowDown")) {
      ev.preventDefault();
      return move(li, ev.key === "ArrowUp" ? -1 : 1);
    }
    // The editor takes JetBrains' editor keys while it has the focus: Ctrl+E is Recent.
    const inEditor = body.dataset.place === "project" && body.dataset.room === "code" && body.dataset.view === "editor" && !body.dataset.overlay;
    if (inEditor && ev.ctrlKey && !ev.shiftKey && !ev.altKey && ev.code === "KeyE") {
      ev.preventDefault();
      return overlay("recent");
    }
    if (ev.key === "Escape") {
      if (body.dataset.overlay) set("overlay", "");
      else if (body.dataset.drawer) set("drawer", "");
      return;
    }
    if (!(ev.ctrlKey && ev.shiftKey) || ev.altKey || ev.metaKey) return;
    const digit = /^Digit([1-3])$/.exec(ev.code);
    const inProject = body.dataset.place === "project";
    let done = true;
    if (ev.code === "Space") { if (inProject) room(body.dataset.room === "agents" ? "code" : "agents"); }
    else if (ev.code === "KeyB") { if (inProject) board(); else back(); }
    else if (digit && (inProject || digit[1] === "1")) set("tool", body.dataset.tool === tools[Number(digit[1]) - 1] ? "" : tools[Number(digit[1]) - 1]);
    else if (ev.code === "KeyE") overlay("recent");
    else if (ev.code === "KeyN") overlay("note");
    else if (ev.code === "KeyY") act("ask");
    else if (ev.code === "KeyJ") act("waiting");
    else if (ev.code === "KeyP") overlay("switch");
    else if (ev.code === "KeyT") { if (inProject) overlay("new"); }
    else done = false;
    if (done) ev.preventDefault();
  }, true);

  if (window.lucide) window.lucide.createIcons();
  bind();
  sync();
})();
