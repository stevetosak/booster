// The mockup's behaviour: the two rooms, the tool windows, the overlays and
// the keys. Without it the page shows the agents' room as it opens.
(() => {
  const body = document.body;
  const toolOf = { agents: "projects", code: "files" };
  const tools = ["projects", "files", "changes", "board", "notes"];

  const set = (key, value) => { body.dataset[key] = value; sync(); };

  function sync() {
    document.querySelectorAll(".room").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.room === body.dataset.room)));
    document.querySelectorAll(".stripe.left button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tool === body.dataset.tool)));
    document.querySelectorAll('.stripe.right [data-act="ask"]').forEach((b) => b.setAttribute("aria-pressed", String(body.dataset.drawer === "ask")));
    document.querySelectorAll(".mock [data-state]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.state === body.dataset.state)));
    const view = body.dataset.view;
    document.querySelectorAll('.room-view[data-room="code"] .tab').forEach((t) => {
      t.setAttribute("aria-selected", String(t.dataset.act === view));
    });
  }

  function room(r) {
    if (body.dataset.room === r) return;
    toolOf[body.dataset.room] = body.dataset.tool;
    body.dataset.room = r;
    body.dataset.tool = toolOf[r] ?? "";
    sync();
  }

  function tool(t) {
    set("tool", body.dataset.tool === t ? "" : t);
  }

  function session(id) {
    room("agents");
    document.querySelectorAll('.room-view[data-room="agents"] .tab').forEach((t) => t.setAttribute("aria-selected", String(t.dataset.session === id)));
    document.querySelectorAll(".term .session").forEach((p) => p.classList.toggle("shown", p.dataset.session === id));
  }

  function overlay(name) {
    set("overlay", name);
    const input = document.querySelector(`.overlay[data-overlay="${name}"] input`);
    if (input) { input.focus(); input.select(); }
  }

  function act(a) {
    const [verb, arg] = a.split(":");
    switch (verb) {
      case "overlay": return overlay(arg);
      case "tool": room(body.dataset.room); return set("tool", arg);
      case "room": set("overlay", ""); return room(arg);
      case "waiting": set("overlay", ""); return session("test");
      case "session": set("overlay", ""); return session(arg);
      case "review": room("code"); set("tool", "changes"); return set("view", "diff");
      case "diff": set("overlay", ""); room("code"); return set("view", "diff");
      case "editor": set("overlay", ""); room("code"); return set("view", "editor");
      case "ask": room("code"); set("view", "editor"); return set("drawer", body.dataset.drawer === "ask" ? "" : "ask");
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
    if (el.classList.contains("room")) return room(el.dataset.room);
    if (el.dataset.tool) return tool(el.dataset.tool);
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
    if (!(ev.ctrlKey && ev.shiftKey) || ev.altKey || ev.metaKey) return;
    const digit = /^Digit([1-5])$/.exec(ev.code);
    let done = true;
    if (ev.code === "Space") room(body.dataset.room === "agents" ? "code" : "agents");
    else if (digit) tool(tools[Number(digit[1]) - 1]);
    else if (ev.code === "KeyE") overlay("recent");
    else if (ev.code === "KeyY") act("ask");
    else if (ev.code === "KeyJ") act("waiting");
    else if (ev.code === "KeyP") overlay("search");
    else done = false;
    if (done) ev.preventDefault();
  }, true);

  if (window.lucide) window.lucide.createIcons();
  sync();
})();
