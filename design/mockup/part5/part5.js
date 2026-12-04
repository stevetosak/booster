/* booster Part 5, the mockup's window: views in slots, the agents' section, what the agents wrote,
   the Notes place, Settings with themes, and Search Everywhere's tabs. Plain script, no build;
   the whole window draws again after each change, as a small model of the page. */
(() => {
  "use strict";

  const ICONS = window.P5_ICONS;
  const ic = (name, cls) => {
    const svg = ICONS[name] ?? "";
    return cls ? svg.replace('class="lucide', `class="${cls} lucide`) : svg;
  };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const frame = document.getElementById("frame");

  // ---------------------------------------------------------------- The views

  /** Each view has a home slot, a key, and the places it serves: the Project views only serve a Project's rooms. */
  const VIEWS = {
    projects: { title: "Projects", icon: "layers", key: "Ctrl+Shift+1", slot: "leftTop" },
    files: { title: "Files", icon: "folderTree", key: "Ctrl+Shift+2", slot: "leftTop", project: true },
    changes: { title: "Changes", icon: "gitCompare", key: "Ctrl+Shift+3", slot: "leftTop", project: true },
    agents: { title: "Agents and shells", icon: "bot", key: "Ctrl+Shift+4", slot: "leftBottom" },
    filesystem: { title: "File system", icon: "hardDrive", slot: "leftBottom", later: true },
    notes: { title: "Notes", icon: "notebookPen", key: "Ctrl+Shift+5", slot: "rightTop" },
    ask: { title: "Ask about code", icon: "msgQ", key: "Ctrl+Shift+Y", slot: "rightTop", project: true },
    terminal: { title: "Terminal", icon: "squareTerminal", slot: "bottom", later: true },
  };
  const SLOTS = ["leftTop", "leftBottom", "rightTop", "rightBottom", "bottom"];
  const SLOT_NAMES = { leftTop: "Left, top", leftBottom: "Left, bottom", rightTop: "Right, top", rightBottom: "Right, bottom", bottom: "The bottom panel" };
  const FOLD_ICON = { leftTop: "panelLeftClose", leftBottom: "panelLeftClose", rightTop: "panelRightClose", rightBottom: "panelRightClose", bottom: "panelBottomClose" };

  // ---------------------------------------------------------------- The material

  const PROJECTS = [
    { name: "booster", mark: "waiting", notes: 6 },
    { name: "cloud-infra", mark: "idle", notes: 0 },
    { name: "doma", mark: "none", notes: 0 },
    { name: "kalfa", mark: "working", notes: 1 },
    { name: "pult", mark: "none", notes: 0 },
    { name: "Authos", mark: "none", notes: 0 },
    { name: "symbiosis", mark: "none", notes: 0 },
    { name: "tosak-docs", mark: "none", notes: 1 },
    { name: "tosak-net", mark: "idle", notes: 0 },
  ];

  const SESSIONS = [
    {
      id: "s1", project: "booster", kind: "claude", state: "working", name: "Part 5 design", branch: "design/part5",
      now: "Edit <code>docs/design.md</code>", model: "Opus 5.5", effort: "medium", ctx: 48, ctxOf: "96k of 200k", time: "23 min",
      subs: [{ type: "Explore", what: "reads frontend/src/styles", state: "working" }], subsDone: 2,
      wrote: [
        ["docs/design.md", "now"], ["docs/plan.md", "2 min"], ["design/mockup/part5/part5.js", "6 min"],
        ["design/mockup/part5/part5.css", "9 min"], ["design/mockup/part5/icons.js", "11 min"], ["design/mockup/part5.html", "12 min"],
      ],
    },
    {
      id: "s2", project: "booster", kind: "claude", state: "waiting", name: "Settings file", branch: "core/settings",
      now: "waits: Bash <code>go test ./internal/settings/...</code>", model: "Sonnet 5.5", effort: "high", ctx: 71, ctxOf: "142k of 200k", time: "41 min",
      subs: [], subsDone: 0, wrote: [["internal/settings/schema.go", "3 min"], ["internal/settings/file.go", "8 min"]],
    },
    {
      id: "s3", project: "booster", kind: "pi", state: "idle", name: "Theme presets", branch: "main",
      now: "idle 14 min; last: wrote <code>frontend/src/theme/presets.ts</code>", model: "Sonnet 5.5", ctx: 22, ctxOf: "44k of 200k", time: "",
      subs: [], subsDone: 0, wrote: [["frontend/src/theme/presets.ts", "14 min"]],
    },
    { id: "s4", project: "booster", kind: "shell", state: "idle", name: "shell", branch: "main", now: "runs <code>make check</code>", time: "2 min" },
    {
      id: "k1", project: "kalfa", kind: "claude", state: "working", name: "Board JSON", branch: "main",
      now: "Bash <code>go test ./...</code>", model: "Opus 5.5", effort: "medium", ctx: 35, ctxOf: "70k of 200k", time: "12 min", subs: [], subsDone: 0, wrote: [],
    },
    { id: "c1", project: "cloud-infra", kind: "shell", state: "idle", name: "shell", branch: "main", now: "zsh", time: "" },
  ];

  const NOTES = [
    { id: "n1", project: "booster", at: "2 Dec 16:31", where: "the code room, docs/design.md", text: "Themes: presets, and a theme of my own as a file in the config folder.\n\nThe roles keep their meaning in every theme: amber is waiting, the cool hue is working." },
    { id: "n2", project: "booster", at: "4 Dec 09:49", where: "the Board", text: "A shell on the Board, started in ~.\n\nFor work that belongs to no Project: an upgrade of the laptop, a look into a folder." },
    { id: "n3", project: "booster", at: "4 Dec 10:45", where: "the Board", text: "Where Folders is now, a tree of the file system from ~. Its start folder is a setting." },
    { id: "n4", project: "booster", at: "2 Dec 16:41", where: "the agents' room, Part 5 design", text: "Show what each agent does now: its subagents, its model, how much context it has used.\n\nThe data of my Claude Code status line would do." },
    { id: "n5", project: "booster", at: "2 Dec 16:34", where: "the Board", text: "The Board's pane only lists the notes. A place of their own shows a note whole, and a key opens a Project's notes." },
    { id: "n6", project: "booster", at: "4 Dec 08:29", where: "the Board", text: "Take several notes and let an agent shape them into one Plan, as Part 5 was made from my notes." },
    { id: "n7", project: "kalfa", at: "3 Dec 14:34", where: "the agents' room, Board JSON", text: "Show the number of Sections in kalfa task list." },
    { id: "n8", project: "tosak-docs", at: "3 Dec 11:20", where: "the Board", text: "Link booster's design page from the docs site." },
    { id: "n9", project: "booster", at: "1 Dec 16:41", where: "the agents' room", text: "A test of the notes.", sent: "sent to Part 5 design" },
  ];

  const FILES = [
    ["design/", 0, "dir"], ["design/mockup/", 1, "dir"], ["design/mockup/new-session/", 2, "closed"], ["design/mockup/part5/", 2, "dir"],
    ["design/mockup/part5/icons.js", 3], ["design/mockup/part5/part5.css", 3], ["design/mockup/part5/part5.js", 3],
    ["design/mockup/app.css", 2], ["design/mockup/index.html", 2], ["design/mockup/new-session.html", 2], ["design/mockup/part5.html", 2],
    ["docs/", 0, "dir"], ["docs/design.md", 1], ["docs/plan.md", 1], ["docs/stack.md", 1],
    ["frontend/", 0, "closed"], ["internal/", 0, "closed"],
    [".gitignore", 0], ["CONTEXT.md", 0], ["go.mod", 0], ["Makefile", 0], ["README.md", 0],
  ];

  const CHANGES = [
    ["design/mockup/part5.html", "untracked", "+64", ""], ["design/mockup/part5/icons.js", "untracked", "+2", ""],
    ["design/mockup/part5/part5.css", "untracked", "+214", ""], ["design/mockup/part5/part5.js", "untracked", "+812", ""],
    ["docs/design.md", "modified", "+48", "-12"], ["docs/plan.md", "modified", "+9", "-4"],
  ];

  const SETTINGS = [
    { group: "Appearance", key: "theme", name: "Theme", ds: "The colours of the window, the terminal and the editor. A theme of your own is a file in ~/.config/booster/themes.", kind: "theme" },
    { group: "Appearance", key: "appearance.textSize", name: "Text size", ds: "The size of the interface's text.", kind: "value", value: "13 px" },
    { group: "Layout", key: "layout", name: "Where each view sits", ds: "Drag a view's button to another group, or use its menu; the window writes the slot here.", kind: "map" },
    { group: "Agents", key: "agents.statusLine", name: "Read Claude Code's status line", ds: "booster puts a tap in front of your status line command, to show the model, the context and the limits. Your status line shows as before.", kind: "switch", value: true },
    { group: "Agents", key: "agents.subagents", name: "Show subagents", ds: "The subagents that run, under their agent in Agents and shells.", kind: "switch", value: true },
    { group: "Agents", key: "agents.limits", name: "Show the account's limits", ds: "The 5-hour and 7-day limits in the status bar.", kind: "switch", value: true },
    { group: "Agents", key: "sessions.kind", name: "New session starts", ds: "What runs first in New session's menu.", kind: "value", value: "Claude Code" },
    { group: "Ask about code", key: "ask.model", name: "Model", ds: "The model of the read-only run.", kind: "value", value: "Opus" },
    { group: "Ask about code", key: "ask.effort", name: "Effort", ds: "How long it thinks before it answers.", kind: "value", value: "medium" },
    { group: "Files", key: "files.writtenOrder", name: "Written order at the start", ds: "Files and Changes open with the order of the writes shown.", kind: "switch", value: false },
    { group: "Files", key: "fileSystem.root", name: "File system starts at", ds: "The folder at the top of the File system view.", kind: "path", value: "~", later: true },
    { group: "Editor", key: "editor.autosave", name: "Save on its own", ds: "A file saves a second after the last key, as in JetBrains.", kind: "switch", value: true },
    { group: "Editor", key: "languageServers.idle", name: "Language servers end after", ds: "The time after the last tab of a language closes.", kind: "value", value: "10 min" },
    { group: "Terminal", key: "terminal.fontSize", name: "Font size", ds: "The size of the terminals' text.", kind: "value", value: "14 px" },
    { group: "Terminal", key: "terminal.scrollback", name: "Scrollback", ds: "The lines a terminal keeps above its screen.", kind: "value", value: "10,000 lines" },
  ];
  const SET_GROUPS = ["Appearance", "Layout", "Agents", "Ask about code", "Files", "Editor", "Terminal"];

  const THEMES = [
    { id: "dark", name: "tosak Dark", ds: "Today's theme: a cool ground.", c: ["oklch(0.165 0.012 250)", "oklch(0.225 0.010 250)", "oklch(0.195 0.010 250)", "oklch(0.72 0.19 354)", "oklch(0.78 0.11 215)", "oklch(0.83 0.15 78)"] },
    { id: "dusk", name: "tosak Dusk", ds: "A warm ground, for the evening.", c: ["oklch(0.17 0.012 60)", "oklch(0.23 0.012 60)", "oklch(0.20 0.012 60)", "oklch(0.72 0.17 0)", "oklch(0.78 0.11 215)", "oklch(0.83 0.15 78)"] },
    { id: "contrast", name: "tosak Contrast", ds: "A deeper ground and brighter text.", c: ["oklch(0.11 0.008 250)", "oklch(0.17 0.009 250)", "oklch(0.14 0.008 250)", "oklch(0.77 0.20 354)", "oklch(0.85 0.12 215)", "oklch(0.89 0.16 85)"] },
  ];

  const SYMBOLS = [
    ["Create", "func (r *Registry) Create(dir, name string)", "internal/project/create.go"],
    ["PlanAdd", "func (r *Registry) PlanAdd(dir string)", "internal/project/create.go"],
    ["holdsRepositories", "func (f *registryFile) holdsRepositories(dir string)", "internal/project/create.go"],
    ["AddProject", "function AddProject(…)", "frontend/src/AddProject.tsx"],
  ];

  const ACTIONS = [
    ["Add a Project", ""], ["New session", "Ctrl+Shift+T"], ["Write a note", "Ctrl+Shift+N"], ["Open the Notes", "Ctrl+Shift+M"],
    ["Open Settings", "Ctrl+,"], ["Move a view to another slot", ""], ["Reset the layout", ""], ["Switch the room", "Ctrl+Shift+Space"],
  ];

  /** What the sessions said, from their transcripts: Search Everywhere's Output finds it. */
  const TRANSCRIPTS = {
    s2: [
      { who: "you", text: "Plan step 4: one settings file that the core keeps and the window follows. Start with its schema." },
      { who: "agent", text: "I read the core's server and the page's local storage. The settings file goes in ~/.config/booster/settings.json; the core watches it and sends each change on the events socket, so the window follows a hand edit at once.", tools: ["Read internal/core/server.go", "Read frontend/src/ui.ts", "Write internal/settings/schema.go"] },
      { who: "you", text: "Where does the layout go?" },
      { who: "agent", text: "Into the same settings file, under layout, so one file holds what you chose. The core writes it when a view moves; a hand edit moves the view in the window.", tools: ["Write internal/settings/file.go", "Bash go test ./internal/settings/..."] },
    ],
    s1: [
      { who: "you", text: "Draw Part 5 in the mockup: views in slots, the agents' section, notes, settings and themes." },
      { who: "agent", text: "The mockup links the page's own CSS. Settings is a place built from the settings file's schema; a change writes the file at once.", tools: ["Write design/mockup/part5.html", "Write design/mockup/part5/part5.js"] },
    ],
  };

  // ---------------------------------------------------------------- The state

  const fresh = () => ({
    place: "agents", // board, agents, code, notes, settings
    theme: "dark",
    order: { leftTop: ["projects", "files", "changes"], leftBottom: ["agents", "filesystem"], rightTop: ["notes", "ask"], rightBottom: [], bottom: ["terminal"] },
    open: {
      board: { leftTop: "projects", leftBottom: "filesystem", rightTop: null, rightBottom: null, bottom: "terminal" },
      agents: { leftTop: "projects", leftBottom: "agents", rightTop: null, rightBottom: null, bottom: null },
      code: { leftTop: "files", leftBottom: "agents", rightTop: null, rightBottom: null, bottom: null },
      notes: { leftTop: "projects", leftBottom: null, rightTop: null, rightBottom: null, bottom: null },
      settings: { leftTop: null, leftBottom: null, rightTop: null, rightBottom: null, bottom: null },
    },
    width: { left: 276, right: 280 },
    split: { left: 0.55, right: 0.5 },
    bottomH: 200,
    session: "s1",
    look: "a",
    card: null,
    transcript: null,
    order_on: false,
    note: "n4",
    picked: [],
    noteFilter: "all",
    showSent: false,
    setGroup: "Appearance",
    setQuery: "",
    values: Object.fromEntries(SETTINGS.filter((s) => "value" in s).map((s) => [s.key, s.value])),
    themeFile: false,
    search: null,
    menu: null,
    lastPlace: "agents",
  });
  let S = fresh();

  const inProject = () => S.place === "agents" || S.place === "code";
  const serves = (id) => !VIEWS[id].project || inProject();
  const slotOf = (id) => SLOTS.find((s) => S.order[s].includes(id));
  const openIn = (slot) => {
    const id = S.open[S.place][slot];
    return id && serves(id) && S.order[slot].includes(id) ? id : null;
  };
  const session = (id) => SESSIONS.find((s) => s.id === id);
  const shown = () => session(S.session);

  // ---------------------------------------------------------------- The window

  function render() {
    frame.innerHTML = `<div class="p5win" data-theme="${S.theme}">
      ${topbar()}
      <div class="p5mid">
        ${stripe("left")}
        ${side("left")}
        <div class="p5center">
          <main class="main-area">${main()}</main>
          ${bottom()}
        </div>
        ${side("right")}
        ${stripe("right")}
      </div>
      ${statusbar()}
      ${S.search ? search() : ""}
      ${S.menu ? menu() : ""}
    </div>`;
    placeCard();
    if (S.search) {
      const f = frame.querySelector("#sq");
      f.focus();
      f.setSelectionRange(f.value.length, f.value.length);
    }
  }

  function topbar() {
    let left;
    if (inProject()) {
      left = `<button class="widget" type="button" title="Switch Project (Ctrl+Shift+P)"><strong>booster</strong>${ic("chevronDown", "chev")}</button>
        <span class="widget" title="The branch of the checkout on the screen">${ic("gitBranch")}<span class="label">${esc(shown().branch)}</span></span>`;
    } else {
      const t = { board: ["kanban", "Board", "every Project"], notes: ["notebookPen", "Notes", "every Project"], settings: ["settings", "Settings", "~/.config/booster/settings.json"] }[S.place];
      left = `<span class="place-title">${ic(t[0])}<strong>${t[1]}</strong><span class="label">${t[2]}</span></span>`;
    }
    const rooms = inProject()
      ? `<div class="rooms"><div class="track" role="group" aria-label="Room">
          <button class="room" type="button" data-room="agents" aria-pressed="${S.place === "agents"}" title="The agents' room (Ctrl+Shift+Space)">${ic("bot")}<span class="label">Agents</span>${S.place !== "agents" ? '<span class="held waiting">1</span>' : ""}</button>
          <button class="room" type="button" data-room="code" aria-pressed="${S.place === "code"}" title="The code room (Ctrl+Shift+Space)">${ic("codeXml")}<span class="label">Code</span>${S.place !== "code" ? '<span class="held changes">6</span>' : ""}</button>
        </div><kbd>Ctrl+Shift+Space</kbd></div>`
      : "";
    return `<header class="topbar">
      <div class="left">${left}</div>
      ${rooms}
      <div class="right">
        <button class="tool-btn" type="button" data-go="search-all" title="Search Everywhere (Shift Shift)">${ic("search")}<span class="label">Search</span><kbd>Shift Shift</kbd></button>
        <button class="tool-btn" type="button" title="Write a note (Ctrl+Shift+N)">${ic("notebookPen")}<span class="label">Note</span></button>
        <button class="tool-btn waiting" type="button" data-session="s2" title="Go to the next agent that waits">${ic("hand")}<span class="label">1 waiting</span><kbd>Ctrl+Shift+J</kbd></button>
        <button class="icon-btn" type="button" data-go="settings" title="Settings (Ctrl+,)" aria-pressed="${S.place === "settings"}">${ic("settings")}</button>
      </div>
    </header>`;
  }

  /** A side's stripe: the top slot's buttons at its top, the bottom slot's at its foot. */
  function stripe(which) {
    const [a, b] = which === "left" ? ["leftTop", "leftBottom"] : ["rightTop", "rightBottom"];
    return `<nav class="stripe ${which === "right" ? "right" : ""}" aria-label="The ${which} views">
      <div class="group top" data-drop="${a}">${S.order[a].filter(serves).map((id) => stripeButton(id, a)).join("")}</div>
      <div class="group bottom" data-drop="${b}">${S.order[b].filter(serves).map((id) => stripeButton(id, b)).join("")}</div>
    </nav>`;
  }

  function badge(id) {
    if (id === "changes") return 6;
    if (id === "notes") return NOTES.filter((n) => !n.sent).length;
    return 0;
  }

  function stripeButton(id, slot) {
    const v = VIEWS[id];
    const tip = `${v.title}${v.key ? "  " + v.key : ""}${v.later ? "  (after Part 5)" : ""}`;
    const n = badge(id);
    return `<button type="button" class="${v.later ? "later" : ""}" data-view="${id}" aria-pressed="${openIn(slot) === id}" data-tip="${esc(tip)}">${ic(v.icon)}${n ? `<span class="badge">${n}</span>` : ""}<span class="visually-hidden">${esc(v.title)}</span></button>`;
  }

  function side(which) {
    const [a, b] = which === "left" ? ["leftTop", "leftBottom"] : ["rightTop", "rightBottom"];
    const ta = openIn(a);
    const tb = openIn(b);
    if (!ta && !tb) return "";
    const r = S.split[which];
    const top = ta ? `<section class="p5view" data-slot="${a}" aria-label="${esc(VIEWS[ta].title)}" style="flex-grow:${tb ? r : 1}">${view(ta, a)}</section>` : "";
    const bot = tb ? `<section class="p5view" data-slot="${b}" aria-label="${esc(VIEWS[tb].title)}" style="flex-grow:${ta ? 1 - r : 1}">${view(tb, b)}</section>` : "";
    const split = ta && tb ? `<div class="p5split" data-split="${which}" title="Drag to share the height"></div>` : "";
    const body = `<div class="p5side ${which}" style="width:${S.width[which]}px">${top}${split}${bot}</div>`;
    const edge = `<div class="p5edge" data-edge="${which}" title="Drag to change the width"></div>`;
    return which === "left" ? body + edge : edge + body;
  }

  function bottom() {
    const id = openIn("bottom");
    if (!id) return "";
    return `<div class="p5split" data-split="bottom" title="Drag to change the height"></div><section class="p5view bottom" data-slot="bottom" style="height:${S.bottomH}px">${view(id, "bottom")}</section>`;
  }

  function statusbar() {
    const panel = `<div class="panel-btns" data-drop="bottom" title="The bottom panel's views">${S.order.bottom
      .filter(serves)
      .map((id) => {
        const v = VIEWS[id];
        return `<button type="button" class="${v.later ? "later" : ""}" data-view="${id}" aria-pressed="${openIn("bottom") === id}" title="${esc(v.title)}${v.later ? " (after Part 5)" : ""}">${ic(v.icon)}${esc(v.title)}</button>`;
      })
      .join("")}</div>`;
    let items;
    if (S.place === "board") items = `<span class="item">9 Projects, 6 sessions</span>`;
    else if (inProject()) items = `<span class="item">${ic("gitBranch")}${esc(shown().branch)}</span><span class="item dir">~/Projects/Active/booster</span>`;
    else if (S.place === "notes") items = `<span class="item">8 open notes, 1 sent</span>`;
    else items = `<span class="item">~/.config/booster/settings.json</span>`;
    const code = S.place === "code" ? `<span class="item">Ln 64, Col 2</span><span class="item">Go</span><span class="item">gopls</span>` : "";
    const limits = S.values["agents.limits"] !== false
      ? `<span class="item sb-limits" title="The Claude account's limits, from Claude Code's status line: 31% of the 5 hours, which reset at 17:40; 58% of the 7 days">5h ${meter(31)} 31%<span class="gap"></span>7d ${meter(58)} 58%</span>`
      : "";
    return `<footer class="statusbar">${panel}${items}<span class="fill"></span>${code}${limits}
      <span class="item"><span class="state working"></span>2 working</span>
      <button class="item waiting" type="button" data-session="s2">${ic("hand")}1 waiting</button>
    </footer>`;
  }

  // ---------------------------------------------------------------- A view, its header and its body

  function view(id, slot) {
    const v = VIEWS[id];
    const [sub, tools] = headOf(id);
    return `<header>
        <h2>${esc(v.title)}</h2>${sub ? `<span class="sub">${sub}</span>` : ""}${v.later ? '<span class="later-tag">after Part 5</span>' : ""}
        <span class="acts">${tools}
          <button class="icon-btn" type="button" data-menu="${id}" title="Move the view">${ic("ellipsis")}</button>
          <button class="icon-btn" type="button" data-close="${id}" title="Fold ${esc(v.title)}${v.key ? ` (${v.key})` : ""}">${ic(FOLD_ICON[slot])}</button>
        </span>
      </header>${bodyOf(id)}`;
  }

  function headOf(id) {
    switch (id) {
      case "projects":
        return ["", `<button class="icon-btn" type="button" title="Add a Project">${ic("plus")}</button>`];
      case "files":
        return ["", `<button class="icon-btn" type="button" data-order aria-pressed="${S.order_on}" title="Written order: number the files a session wrote">${ic("listOrdered")}</button><button class="icon-btn" type="button" title="Show the open file">${ic("locate")}</button>`];
      case "changes":
        return ["since main", `<button class="icon-btn" type="button" data-order aria-pressed="${S.order_on}" title="Written order: number the files a session wrote">${ic("listOrdered")}</button>`];
      case "agents":
        return [inProject() ? "booster" : "every Project", ""];
      case "notes":
        return ["", `<button class="icon-btn" type="button" title="Write a note (Ctrl+Shift+N)">${ic("plus")}</button>`];
      case "filesystem":
        return ["~", ""];
      case "terminal":
        return [`<span class="ttabs"><span class="ttab" aria-selected="true">${ic("squareTerminal")}~</span><span class="ttab">${ic("squareTerminal")}~/Downloads</span><button class="icon-btn" type="button" title="A new shell in ~">${ic("plus")}</button></span>`, ""];
      default:
        return ["", ""];
    }
  }

  function bodyOf(id) {
    switch (id) {
      case "projects": return railView();
      case "files": return filesView();
      case "changes": return changesView();
      case "agents": return agentsView();
      case "notes": return notesView();
      case "ask": return askView();
      case "filesystem": return fsView();
      case "terminal": return termView();
    }
    return "";
  }

  function railView() {
    const open = NOTES.filter((n) => !n.sent).length;
    const rows = PROJECTS.map(
      (p) => `<li><button class="row" type="button" data-project="${p.name}" aria-current="${inProject() && p.name === "booster"}" title="~/Projects/Active/${p.name}">
        <span class="grip">${ic("grip")}</span><span class="state ${p.mark}"></span><span class="name">${p.name}</span>
        ${p.notes ? `<span class="end notes" title="${p.notes} open notes">${ic("notebookPen")}${p.notes}</span>` : ""}</button></li>`,
    ).join("");
    return `<div class="scroll">
      <ul class="rail">
        <li><button class="row" type="button" data-go="board" aria-current="${S.place === "board"}">${ic("kanban")}<span class="name">Board</span><kbd class="end">Ctrl+Shift+B</kbd></button></li>
        <li><button class="row" type="button" data-go="notes" aria-current="${S.place === "notes"}">${ic("notebookPen")}<span class="name">Notes</span><span class="end">${open}</span></button></li>
      </ul>
      <ul class="rail">${rows}</ul>
      <ul class="rail"><li><button class="row" type="button" title="Folders stays as it is">${ic("folder")}<span class="name">Folders</span><span class="end">1</span></button></li></ul>
    </div>`;
  }

  /** The written order: the session whose writes are numbered, newest last. */
  const orderOf = () => {
    const s = session("s1");
    const n = s.wrote.length;
    return Object.fromEntries(s.wrote.map(([f], i) => [f, n - i]));
  };
  const lastWritten = "docs/design.md";

  function orderBar() {
    if (!S.order_on) return "";
    return `<div class="order-bar">Order of <button type="button" title="The session whose writes are numbered">${esc(session("s1").name)}${ic("chevronDown")}</button>6 files, 1 the first</div>`;
  }

  function filesView() {
    const order = orderOf();
    const rows = FILES.map(([path, depth, kind]) => {
      const name = path.replace(/\/$/, "").split("/").pop();
      const dir = kind === "dir" || kind === "closed";
      const n = order[path];
      const written = dir ? Object.keys(order).some((f) => f.startsWith(path)) : !!n;
      const mark = path === lastWritten ? '<span class="wmark" title="An agent wrote this file last"></span>' : "";
      const num = S.order_on && n ? `<span class="wnum">${n}</span>` : "";
      const icon = dir ? (kind === "closed" ? ic("chevronRight") : ic("chevronDown")) : ic("file");
      return `<li><button class="row${S.order_on && !written ? " unwritten" : ""}" type="button" style="padding-left:calc(var(--space-xs) + var(--space-md) * ${depth})" aria-current="${path === "internal/project/create.go"}">${icon}<span class="name">${esc(name)}</span>${mark}${num}</button></li>`;
    }).join("");
    return `${orderBar()}<div class="scroll file-tree${S.order_on ? " ordering" : ""}"><ul>${rows}</ul></div>`;
  }

  function changesView() {
    const order = orderOf();
    const rows = CHANGES.map(([path, status, add, del]) => {
      const name = path.split("/").pop();
      const dir = path.slice(0, -name.length - 1);
      const n = order[path];
      const mark = path === lastWritten ? '<span class="wmark" title="An agent wrote this file last"></span>' : "";
      const end = S.order_on && n ? `<span class="wnum">${n}</span>` : `<span class="end"><span class="add">${add}</span>${del ? `<span class="del">${del}</span>` : ""}</span>`;
      return `<li><button class="row change" type="button"><span class="name ${status}">${esc(name)}</span><span class="dir">${esc(dir)}</span>${mark}${end}</button></li>`;
    }).join("");
    return `${orderBar()}<p class="changes-head">Since <strong>main</strong>, by the sessions Part 5 design and Theme presets</p><div class="scroll"><ul>${rows}</ul></div>`;
  }

  // Agents and shells in three looks to compare. A: one row per session, its running subagents under
  // it, a context ring at its end, the details in a card on hover. B: one row per session, the details
  // of the session on the screen at the view's foot. C: two lines per session, like a status line.
  const LOOKS = ["a", "b", "c"];
  const isAgent = (s) => s.kind !== "shell";
  const meter = (p) => `<span class="meter" style="--p:${p}%"><i></i></span>`;
  const ring = (s) =>
    `<span class="ring${s.ctx >= 80 ? " high" : ""}" title="Context ${s.ctx}%, ${s.ctxOf}"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" pathLength="100"/><circle class="v" cx="8" cy="8" r="6" pathLength="100" stroke-dasharray="${s.ctx} 100" transform="rotate(-90 8 8)"/></svg></span>`;

  function agentsView() {
    let body;
    if (inProject()) body = SESSIONS.filter((s) => s.project === "booster").map(agentRow).join("");
    else {
      const groups = [...new Set(SESSIONS.map((s) => s.project))];
      body = groups.map((p) => `<h3>${p}</h3>${SESSIONS.filter((s) => s.project === p).map(agentRow).join("")}`).join("");
    }
    const foot = S.look === "b" && inProject() ? agentFoot(shown()) : "";
    return `<div class="scroll agents look-${S.look}">${body}</div>${foot}`;
  }

  function agentRow(s) {
    const kind = s.kind === "pi" ? ic("pi") : s.kind === "shell" ? ic("squareTerminal") : "";
    const mark = s.kind === "shell" ? "shell" : s.state;
    const current = inProject() && s.id === S.session;
    let end = "";
    let below = "";
    if (S.look === "a") {
      end = isAgent(s) ? ring(s) : "";
      if (S.values["agents.subagents"] !== false)
        below = (s.subs ?? []).map((x) => `<span class="sub"><span class="state ${x.state}"></span><span class="t">${esc(x.type)}</span><span class="w">${esc(x.what)}</span></span>`).join("");
    } else if (S.look === "c" && isAgent(s)) {
      const subs = s.subs.length ? `<span class="n" title="${s.subs.length} subagent running">${ic("bot")}${s.subs.length}</span>` : "";
      below = `<span class="facts"><span class="mo">${esc(s.model)}${s.effort ? `, ${s.effort}` : ""}</span>${subs}<span class="cx" title="Context ${s.ctx}%, ${s.ctxOf}">${meter(s.ctx)}<span>${s.ctx}%</span></span></span>`;
    }
    return `<div class="agent ${s.state}" role="button" tabindex="0" data-session="${s.id}" aria-current="${current}"${S.look === "a" ? " data-card" : ' title="Go to the session"'}>
      <span class="top"><span class="state ${mark}"></span><span class="name">${esc(s.name)}</span>${kind}<span class="br">${esc(s.branch)}</span>${end}</span>${below}
    </div>`;
  }

  // The facts of one session: whole in A's card, short in B's foot, which is as narrow as the side.
  function facts(s, short) {
    if (!isAgent(s)) return `<dt>Shell</dt><dd>zsh in ~/Projects/Active/${esc(s.project)}</dd><dt>Now</dt><dd>${s.now}${s.time ? `<span class="m">, for ${s.time}</span>` : ""}</dd>`;
    const subs = s.subs.length || s.subsDone
      ? `<dt>Subagents</dt><dd>${s.subs.map((x) => `<span class="state ${x.state}"></span>${esc(x.type)}`).join(", ")}${s.subsDone ? `<span class="m">${s.subs.length ? ", " : ""}${s.subsDone} finished</span>` : ""}</dd>`
      : "";
    const n = s.wrote.length;
    const wrote = !n ? "" : short
      ? `<dt>Wrote</dt><dd>${n} ${n === 1 ? "file" : "files"}</dd>`
      : `<dt>Wrote</dt><dd>${n} ${n === 1 ? "file" : "files"}<span class="m">, the last <code>${esc(s.wrote[0][0].split("/").pop())}</code></span></dd>`;
    return `<dt>Now</dt><dd>${s.now}</dd>
      <dt>Model</dt><dd>${esc(s.model)}${s.effort ? `<span class="m">, ${s.effort} effort</span>` : ""}</dd>
      <dt>Context</dt><dd>${meter(s.ctx)} ${s.ctx}%${short ? "" : `<span class="m">, ${s.ctxOf}</span>`}</dd>
      ${subs}${wrote}`;
  }

  function agentFoot(s) {
    return `<div class="agent-foot"><dl>${facts(s, true)}</dl></div>`;
  }

  function card(s) {
    const mark = s.kind === "shell" ? "shell" : s.state;
    return `<div class="hovercard" role="tooltip"><div class="hc-head"><span class="state ${mark}"></span><strong>${esc(s.name)}</strong><span class="br">${esc(s.branch)}</span></div><dl>${facts(s)}</dl></div>`;
  }

  // A's card sits beside the row, outside the side bar, so the list keeps its place.
  function placeCard() {
    frame.querySelector(".hovercard")?.remove();
    if (!S.card || S.look !== "a") return;
    const row = frame.querySelector(`.agent[data-session="${S.card}"]`);
    if (!row) return;
    const win = frame.querySelector(".p5win");
    win.insertAdjacentHTML("beforeend", card(session(S.card)));
    const c = win.lastElementChild;
    const w = win.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    const host = row.closest(".p5side, .p5view.bottom").getBoundingClientRect();
    let x, y;
    if (row.closest(".p5view.bottom")) {
      x = r.left - w.left;
      y = r.top - w.top - c.offsetHeight - 6;
    } else {
      x = row.closest(".p5side.right") ? host.left - w.left - c.offsetWidth - 6 : host.right - w.left + 6;
      y = Math.min(r.top - w.top, w.height - c.offsetHeight - 36);
    }
    c.style.left = `${x}px`;
    c.style.top = `${y}px`;
  }

  function notesView() {
    const open = NOTES.filter((n) => !n.sent);
    const groups = ["booster", ...new Set(open.map((n) => n.project).filter((p) => p !== "booster"))];
    return `<div class="scroll notes-view">${groups
      .map((p) => `<h3>${p}</h3>${open.filter((n) => n.project === p).map((n) => `<button class="nline" type="button" data-open-note="${n.id}" title="Open in Notes"><span class="t">${esc(n.text.split("\n")[0])}</span><span class="when">${n.at.split(" ").slice(0, 2).join(" ")}</span></button>`).join("")}`)
      .join("")}</div>`;
  }

  function askView() {
    return `<div class="scroll ask">
      <figure class="quote"><figcaption>create.go, lines 115 to 118</figcaption><pre>if f.holdsRepositories(dir) {
  return p, fmt.Errorf(…)
}</pre></figure>
      <p class="q">Why does a folder of repositories get refused?</p>
      <div class="a">The field opens on the folder that holds your Projects. A <code>git init</code> there would put every Project inside one repository, so the plan refuses it and names a way out: one of the Projects, or a new folder in it.</div>
    </div>`;
  }

  function fsView() {
    const rows = [
      ["~", 0, "open", "house"], [".config", 1, "closed"], ["Downloads", 1, "closed"], ["Projects", 1, "open"], ["Active", 2, "open"],
      ["booster", 3, "project", "", "waiting"], ["cloud-infra", 3, "project", "", "idle"], ["kalfa", 3, "project", "", "working"], ["scratch", 3, "closed"], ["Archive", 2, "closed"],
    ];
    return `<div class="scroll file-tree fs"><ul>${rows
      .map(([name, depth, kind, icon, mark]) => {
        const i = icon ? ic(icon) : kind === "open" ? ic("chevronDown") : kind === "project" ? ic("folderGit") : ic("chevronRight");
        const tag = kind === "project" ? `<span class="tag"><span class="state ${mark}"></span>Project</span>` : "";
        return `<li><button class="row" type="button" style="padding-left:calc(var(--space-xs) + var(--space-md) * ${depth})">${i}<span class="name">${name}</span>${tag}</button></li>`;
      })
      .join("")}</ul></div>`;
  }

  function termView() {
    return `<div class="p5term"><pre class="fake-term"><span class="ok">~</span> df -h /
Filesystem      Size  Used Avail Use% Mounted on
/dev/nvme0n1p2  468G  301G  144G  68% /
<span class="ok">~</span> sudo apt list --upgradable 2&gt;/dev/null | wc -l
14
<span class="ok">~</span> <span class="acc">█</span></pre></div>`;
  }

  // ---------------------------------------------------------------- The main area of each place

  function main() {
    switch (S.place) {
      case "board": return boardPage();
      case "agents": return agentsRoom();
      case "code": return codeRoom();
      case "notes": return notesPlace();
      case "settings": return settingsPlace();
    }
    return "";
  }

  function boardPage() {
    const tile = (cls, place, title, line) => `<button class="ntile ${cls}" type="button" data-session="${cls === "waiting" ? "s2" : "s1"}"><span class="np">${place}</span><span class="nt"><span class="state ${cls}"></span><span class="tt">${title}</span></span><span class="last">${line}</span></button>`;
    const prow = (plan, done, total, state, task, when) => `<li><button class="prow" type="button"><span class="${plan ? "pt" : "pt none"}">${plan || ""}</span>${plan ? `<span class="mini" style="--p:${Math.round((100 * done) / total)}%"><i></i></span><span class="num">${done} of ${total}</span>` : "<span></span><span></span>"}${task ? `<span class="ptask"><span class="state ${state}"></span><span class="tt">${task}</span><span class="when">${when}</span></span>` : '<span class="ptask none">no Task</span>'}</button></li>`;
    return `<section class="allboard" aria-label="The Board of every Project">
      <div class="bar-row"><label class="filter">${ic("search")}<input type="text" placeholder="Type to filter the Board"></label><span class="hint">Read from kalfa 20 s ago</span><button class="btn" type="button">${ic("rotate")}Read again</button></div>
      <div class="bsplit" style="grid-template-columns:minmax(0,1fr)"><div class="bscroll">
        <h3>Now</h3>
        <div class="now-strip">
          ${tile("waiting", "booster", "Settings file", "waits: Bash go test ./internal/settings/...")}
          ${tile("working", "booster", "Part 5 step 2: the design of Part 5 in the mockup", "Last: The answers of the second group")}
          ${tile("working", "kalfa", "Board JSON: the Section titles of each Task", "Last: The JSON shape")}
        </div>
        <div class="plists">
          <section class="plist" aria-current="true"><header><button class="proj" type="button" data-project="booster">booster</button></header><ul>
            ${prow("booster: an IDE for the agentic workflow (proposed)", 24, 30, "working", "Part 5 step 2: the design of Part 5 in the mockup", "now")}
            ${prow("", 0, 0, "waiting", "Settings file: one file the core keeps", "4 min")}
          </ul></section>
          <section class="plist"><header><button class="proj" type="button">kalfa</button><button class="more meta" type="button">2 deferred items</button></header><ul>
            ${prow("kalfa: the Board's JSON", 2, 5, "working", "Board JSON: the Section titles of each Task", "now")}
          </ul></section>
          <section class="plist"><header><button class="proj" type="button">tosak-net</button></header><ul>
            ${prow("tosak-net: the design system", 3, 8, "", "", "")}
          </ul></section>
        </div>
        <p class="board-rest">Nothing open in cloud-infra, doma, pult, Authos, symbiosis and tosak-docs.</p>
      </div></div>
    </section>`;
  }

  function agentsRoom() {
    const mine = SESSIONS.filter((s) => s.project === "booster");
    const tabs = mine.map((s) => {
      const kind = s.kind === "pi" ? ic("pi") : s.kind === "shell" ? ic("squareTerminal") : "";
      const mark = s.kind === "shell" ? "shell" : s.state;
      const dir = s.branch !== "main" && s.branch !== "design/part5" ? `<span class="dir">${esc(s.branch)}</span>` : "";
      return `<div class="tab" role="tab" data-tab="${s.id}" aria-selected="${s.id === S.session}"><span class="state ${mark}"></span>${kind}<span class="name">${esc(s.name)}</span>${dir}<span class="x">${ic("x")}</span></div>`;
    }).join("");
    const strip = `<div class="tabs" role="tablist">${tabs}<button class="new" type="button" title="New session (Ctrl+Shift+T)">${ic("plus")}</button><span class="fill"></span><button class="handoff" type="button" data-room="code">${ic("gitCompare")}6 files <span class="add">+1149</span><span class="del">-16</span></button></div>`;
    if (S.transcript) return strip + transcriptView();
    return `${strip}<div class="stage">${screen(S.session)}</div>`;
  }

  function screen(id) {
    switch (id) {
      case "s1":
        return `<pre class="fake-term"><span class="dim">●</span> Read(frontend/src/styles/frame.css)
  <span class="dim">⎿  Read 94 lines</span>

<span class="dim">●</span> The side bars hold views in slots now; each slot shows one view.

<span class="dim">●</span> <b>Edit</b>(docs/design.md)
  <span class="dim">⎿  Updated docs/design.md with</span> <span class="ok">48 additions</span> <span class="dim">and</span> <span class="del">12 removals</span>

<span class="dim">●</span> <b>Task</b>(Explore: read the styles of the side panels)
  <span class="dim">⎿  Reading frontend/src/styles…</span>

<span class="wk">✻ Writing the design page… (23m · ↓ 18.2k tokens · esc to interrupt)</span>

<span class="dim">────────────────────────────────────────────────────────────────────────────────────────────</span>
<span class="acc">&gt;</span> <span class="acc">█</span>
<span class="dim">────────────────────────────────────────────────────────────────────────────────────────────</span>
  <span class="dim">[booster]:design/part5 · Opus 5.5 / medium</span>
  <span class="dim">ctx ━━━━━━━━━━────────── 48% · 5h ━━━─────── 31% · 7d ━━━━━━──── 58%</span></pre>`;
      case "s2":
        return `<pre class="fake-term"><span class="dim">●</span> <b>Write</b>(internal/settings/schema.go)
  <span class="dim">⎿  Wrote 86 lines to internal/settings/schema.go</span>

<span class="dim">●</span> <b>Bash</b>(go test ./internal/settings/...)
  <span class="dim">⎿  Running…</span>

<span class="dim">╭──────────────────────────────────────────────────────────────────────────────────────────╮</span>
<span class="dim">│</span> <span class="wt">Bash command</span>
<span class="dim">│</span>
<span class="dim">│</span>   go test ./internal/settings/...
<span class="dim">│</span>   Run the settings tests
<span class="dim">│</span>
<span class="dim">│</span> Do you want to proceed?
<span class="dim">│</span> <span class="acc">❯</span> 1. Yes
<span class="dim">│</span>   2. Yes, and don't ask again for go test commands in this folder
<span class="dim">│</span>   3. No, and tell Claude what to do differently <span class="dim">(esc)</span>
<span class="dim">╰──────────────────────────────────────────────────────────────────────────────────────────╯</span></pre>`;
      case "s3":
        return `<pre class="fake-term"><span class="dim">pi</span>  frontend/src/theme/presets.ts written: tosak Dark, tosak Dusk and tosak Contrast.

<span class="dim">───────────────────────────────────────────────────────────────</span>
<span class="acc">&gt;</span> <span class="acc">█</span>
<span class="dim">───────────────────────────────────────────────────────────────</span>
<span class="dim">~/Projects/Active/booster · main · claude-sonnet-5-5 · 22% of the context</span></pre>`;
      default:
        return `<pre class="fake-term"><span class="ok">~/P/A/booster</span> <span class="dim">main</span> make check
gofmt -l . (nothing)
go vet ./...
go test -race ./...
ok  	github.com/stevetosak/booster/internal/core	4.112s
ok  	github.com/stevetosak/booster/internal/project	1.034s
<span class="dim">…</span></pre>`;
    }
  }

  function transcriptView() {
    const t = S.transcript;
    const s = session(t.session);
    const turns = TRANSCRIPTS[t.session] ?? [];
    const q = t.q.trim();
    const marked = (text) => (q ? esc(text).replace(new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), (m) => `<mark>${m}</mark>`) : esc(text));
    return `<div class="transcript">
      <div class="bar">${ic("scrollText")}<strong>${esc(s.name)}</strong><span>its transcript, read-only, at “${esc(q)}”</span><button class="btn" type="button" data-back>${ic("arrowLeft")}Back to the terminal (Esc)</button></div>
      <div class="turns">${turns
        .map((u, i) => `<div class="turn${i === t.turn ? " at" : ""}"><span class="who">${u.who === "you" ? "You" : "Claude Code"}</span><p class="${u.who === "you" ? "you" : "said"}">${marked(u.text)}</p>${(u.tools ?? []).map((x) => `<span class="tcall">● ${esc(x)}</span>`).join("")}</div>`)
        .join("")}</div>
    </div>`;
  }

  /** A few Go words in the editor's colours. */
  function goLine(line) {
    const re = /(\/\/.*$)|("(?:[^"\\]|\\.)*"|`[^`]*`)|\b(func|return|if|switch|case|default|var|const|type|struct|for|range|nil|package|import)\b|\b(\d+)\b|\b([A-Za-z_]\w*)(?=\()|\b(error|string|bool|int|Project|Plan|Registry|Way)\b/g;
    let out = "";
    let at = 0;
    for (const m of line.matchAll(re)) {
      out += esc(line.slice(at, m.index));
      const cls = m[1] ? "c" : m[2] ? "s" : m[3] ? "k" : m[4] ? "n" : m[5] ? "f" : "ty";
      out += `<span class="${cls}">${esc(m[0])}</span>`;
      at = m.index + m[0].length;
    }
    return out + esc(line.slice(at));
  }

  const CODE = `// Create registers the repository around dir, an absolute path, as Add does;
// when dir is in no repository, it first makes the folder if it is not there
// and a repository in it (git init, with git's own default branch). The name
// and the folder are checked before anything is made. An empty name takes
// the folder's name.
func (r *Registry) Create(dir, name string) (Project, error) {
	if !filepath.IsAbs(dir) {
		return Project{}, fmt.Errorf("%w: %q is not an absolute path", ErrInvalid, dir)
	}
	f, err := r.load()
	if err != nil {
		return Project{}, err
	}
	p, why := f.plan(filepath.Clean(dir))
	if why != nil {
		return Project{}, why
	}
	if p.Way == WayOpen {
		return Project{}, fmt.Errorf("%w: %s is in Project %s", ErrConflict, p.Dir, p.Name)
	}
	if name == "" {
		name = p.Name
	}
	if err := f.admits(Project{Name: name, Dir: p.Dir}); err != nil {
		return Project{}, err
	}
	if p.Way == WayInit || p.Way == WayMake {
		if err := initRepo(p.Dir); err != nil {
			return Project{}, err
		}
	}
	return r.Add(p.Dir, name)
}`;

  function codeRoom() {
    const lines = CODE.split("\n").map((l, i) => `<span class="ln">${59 + i}</span>${goLine(l.replace(/\t/g, "    "))}`).join("\n");
    return `<div class="code-room">
      <div class="tabs"><div class="tab" aria-selected="true">${ic("file")}<span class="name">create.go</span><span class="x">${ic("x")}</span></div><div class="tab">${ic("file")}<span class="name">registry.go</span><span class="x">${ic("x")}</span></div><div class="tab">${ic("file")}<span class="name">design.md</span><span class="x">${ic("x")}</span></div><span class="fill"></span></div>
      <div class="crumbs"><button type="button">booster</button>${ic("chevronRight")}<button type="button">internal</button>${ic("chevronRight")}<button type="button">project</button>${ic("chevronRight")}<span class="here">create.go</span></div>
      <div class="code-host"><pre class="fake-code">${lines}</pre></div>
    </div>`;
  }

  // ---------------------------------------------------------------- The Notes place

  function notesPlace() {
    const all = NOTES.filter((n) => !n.sent);
    const projects = ["booster", ...new Set(all.map((n) => n.project).filter((p) => p !== "booster"))];
    const chips = [["all", "All", all.length], ...projects.map((p) => [p, p, all.filter((n) => n.project === p).length])]
      .map(([k, label, n]) => `<button class="chip" type="button" data-nfilter="${k}" aria-pressed="${S.noteFilter === k}">${esc(label)}<span class="n">${n}</span></button>`)
      .join("");
    const shownProjects = S.noteFilter === "all" ? projects : [S.noteFilter];
    const item = (n) => {
      const [first, ...rest] = n.text.split("\n").filter(Boolean);
      return `<button class="np-item${S.picked.includes(n.id) ? " picked" : ""}" type="button" data-note="${n.id}" aria-current="${S.picked.length < 2 && n.id === S.note}"><span class="t1">${esc(first)}</span>${rest.length ? `<span class="t2">${esc(rest.join(" "))}</span>` : ""}<span class="meta">${n.at}</span></button>`;
    };
    const list = shownProjects.map((p) => `<h3>${p}</h3>${all.filter((n) => n.project === p).map(item).join("")}`).join("");
    const sent = NOTES.filter((n) => n.sent);
    const sentList = `<button class="more" type="button" data-sent aria-expanded="${S.showSent}">${S.showSent ? "Fold the sent notes" : `${sent.length} sent`}</button>${S.showSent ? sent.map(item).join("") : ""}`;
    return `<div class="notes-place">
      <div class="np-list"><div class="filters">${chips}</div><div class="scroll">${list}${sentList}</div></div>
      <div class="np-read">${reader()}</div>
    </div>`;
  }

  function reader() {
    if (S.picked.length >= 2) {
      const picked = NOTES.filter((n) => S.picked.includes(n.id));
      return `<h2>${picked.length} notes picked</h2>
        <ul class="picked-list">${picked.map((n) => `<li>${esc(n.text.split("\n")[0])}</li>`).join("")}</ul>
        <div class="acts"><button class="btn primary" type="button">${ic("squarePlus")}New session with these notes</button><button class="btn" type="button">${ic("send")}Send them to a session</button><button class="btn" type="button" data-unpick>Clear the choice</button></div>
        <p class="meta" style="margin-top:var(--space-sm)">An agent gets them as one first prompt, for example to shape them into a Plan.</p>`;
    }
    const n = NOTES.find((x) => x.id === S.note);
    return `<p class="meta">${n.sent ? esc(n.sent) + ". " : ""}Written ${n.at} in ${n.project}, while the window showed ${esc(n.where)}.</p>
      <div class="text">${esc(n.text)}</div>
      <div class="acts">
        <button class="btn primary" type="button">${ic("send")}Send to a session</button>
        <button class="btn" type="button">${ic("squarePlus")}New session with it</button>
        <button class="btn" type="button">${ic("pencil")}Edit</button>
        <button class="btn" type="button">${ic("circleCheck")}Done</button>
      </div>`;
  }

  // ---------------------------------------------------------------- Settings

  function settingsPlace() {
    const nav = SET_GROUPS.map((g) => `<button class="row" type="button" data-sgroup="${esc(g)}" aria-current="${S.setGroup === g}">${esc(g)}</button>`).join("");
    return `<div class="settings">
      <nav class="set-nav" aria-label="Groups">${nav}</nav>
      <div class="set-main" id="setmain">
        <div class="set-head"><label class="field small">${ic("search")}<input id="setq" type="text" placeholder="Search the settings" value="${esc(S.setQuery)}" autocomplete="off" spellcheck="false"></label>
          <span class="file">~/.config/booster/settings.json</span><button class="btn sm" type="button" title="Open the file in the editor, with completion from its schema">${ic("fileJson")}Open the file</button></div>
        <div id="setgroups">${settingGroups()}</div>
      </div>
    </div>`;
  }

  function settingGroups() {
    const q = S.setQuery.trim().toLowerCase();
    const hit = (s) => !q || `${s.name} ${s.ds} ${s.key} ${s.group}`.toLowerCase().includes(q);
    const groups = SET_GROUPS.map((g) => [g, SETTINGS.filter((s) => s.group === g && hit(s))]).filter(([, l]) => l.length);
    if (!groups.length) return `<p class="empty-state">No setting names “${esc(S.setQuery.trim())}”.</p>`;
    return groups.map(([g, list]) => `<section class="set-group" data-group="${esc(g)}"><h2>${esc(g)}</h2>${list.map(settingRow).join("")}</section>`).join("");
  }

  function settingRow(s) {
    let ctl = "";
    let extra = "";
    if (s.kind === "switch") ctl = `<button class="switch" type="button" role="switch" data-setting="${s.key}" aria-checked="${S.values[s.key]}" aria-label="${esc(s.name)}"></button>`;
    else if (s.kind === "value") ctl = `<span class="val">${esc(S.values[s.key])}${ic("chevronDown")}</span>`;
    else if (s.kind === "path") ctl = `<span class="val path">${esc(S.values[s.key])}</span>`;
    else if (s.kind === "theme") {
      ctl = `<button class="btn sm" type="button" data-make-theme>${ic("palette")}Make a theme from ${esc(THEMES.find((t) => t.id === S.theme).name)}</button>`;
      extra = `<div class="themes">${THEMES.map(themeCard).join("")}</div>${S.themeFile ? `<pre class="theme-file">${esc(themeFile())}</pre>` : ""}`;
    } else if (s.kind === "map") {
      ctl = `<button class="btn sm" type="button" data-go="reset">Reset the layout</button>`;
      extra = `<div class="view-map">${Object.entries(VIEWS).map(([id, v]) => `<span class="vn">${ic(v.icon)}${esc(v.title)}</span><span class="val">${SLOT_NAMES[slotOf(id)]}${ic("chevronDown")}</span>`).join("")}</div>`;
    }
    return `<div class="setting${s.later ? " later" : ""}"><span class="nm">${esc(s.name)}</span><span class="ds">${esc(s.ds)}</span><span class="key">${esc(s.key)}</span><span class="ctl">${ctl}</span>${extra}</div>`;
  }

  function themeCard(t) {
    const [deep, side, main, accent, working, waiting] = t.c;
    return `<button class="theme-card" type="button" data-theme="${t.id}" aria-pressed="${S.theme === t.id}">
      <span class="sw"><i class="bar" style="background:${side}"></i><i style="background:${side}"></i><i style="background:${deep}"></i><i class="main" style="background:${main}"><b style="top:10px;width:40%;background:${accent}"></b><b style="top:22px;width:60%;background:${working}"></b><b style="top:34px;width:30%;background:${waiting}"></b></i></span>
      <span class="nm">${esc(t.name)}</span><span class="ds">${esc(t.ds)}</span></button>`;
  }

  const themeFile = () => `~/.config/booster/themes/my-dark.json
{
  "name": "My dark",
  "from": "${S.theme === "dark" ? "tosak-dark" : S.theme === "dusk" ? "tosak-dusk" : "tosak-contrast"}",
  "colors": {
    "paper-deep": "oklch(0.165 0.012 250)",
    "accent": "oklch(0.72 0.19 354)",
    "working": "oklch(0.78 0.11 215)",
    "waiting": "oklch(0.83 0.15 78)"
  },
  "terminal": { "black": "#1d2027", "red": "#e5737a", "green": "#8fd49c" },
  "syntax": { "keyword": "oklch(0.77 0.13 330)", "string": "oklch(0.80 0.11 145)" }
}
A theme names only what it changes; the rest comes from "from".`;

  // ---------------------------------------------------------------- Search Everywhere

  const TAB_NAMES = { all: "All", projects: "Projects", files: "Files", symbols: "Symbols", sessions: "Sessions", notes: "Notes", settings: "Settings", actions: "Actions", output: "Output" };
  const NEW_TABS = new Set(["settings", "output"]);
  const tabsHere = () => Object.keys(TAB_NAMES).filter((t) => inProject() || (t !== "files" && t !== "symbols"));

  function rowsOf(tab, q) {
    const has = (text) => !q || text.toLowerCase().includes(q.toLowerCase());
    const mk = (text) => (q ? esc(text).replace(new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), (m) => `<mark>${m}</mark>`) : esc(text));
    switch (tab) {
      case "projects":
        return PROJECTS.filter((p) => has(p.name)).map((p) => ({ html: `<span class="state ${p.mark}"></span><span class="name">${mk(p.name)}</span><span class="where end">~/Projects/Active/${p.name}</span>`, go: "project" }));
      case "files":
        return FILES.filter(([p, , k]) => !k && has(p)).map(([p]) => ({ html: `${ic("file")}<span class="name">${mk(p.split("/").pop())}</span><span class="where end path">${esc(p)}</span>`, go: "code" }));
      case "symbols":
        return SYMBOLS.filter(([n]) => has(n)).map(([n, sig, f]) => ({ html: `${ic("codeXml")}<span class="name">${mk(n)}</span><span class="where">${esc(sig)}</span><span class="where end path">${esc(f)}</span>`, go: "code" }));
      case "sessions":
        return SESSIONS.filter((s) => has(s.name + " " + s.project)).map((s) => ({ html: `<span class="state ${s.kind === "shell" ? "shell" : s.state}"></span><span class="name">${mk(s.name)}</span><span class="where end">${s.project}, ${esc(s.branch)}</span>`, go: "session", id: s.id }));
      case "notes":
        return NOTES.filter((n) => !n.sent && has(n.text)).map((n) => ({ html: `${ic("notebookPen")}<span class="name">${mk(n.text.split("\n")[0])}</span><span class="where end">${n.project}</span>`, go: "note", id: n.id }));
      case "settings":
        return SETTINGS.filter((s) => has(`${s.name} ${s.group} ${s.key}`)).map((s) => ({
          html: `${ic("settings")}<span class="name">${mk(s.name)}</span><span class="where">${esc(s.group)}</span>${s.kind === "switch" ? `<span class="switch" role="switch" aria-checked="${S.values[s.key]}"></span>` : s.kind === "value" ? `<span class="where end">${esc(S.values[s.key])}</span>` : s.kind === "theme" ? `<span class="where end">${esc(THEMES.find((t) => t.id === S.theme).name)}</span>` : ""}`,
          go: s.kind === "switch" ? "flip" : "setting", id: s.key,
        }));
      case "actions":
        return ACTIONS.filter(([a]) => has(a)).map(([a, k]) => ({ html: `${ic("chevronRight")}<span class="name">${mk(a)}</span>${k ? `<kbd>${k}</kbd>` : ""}`, go: "action", id: a }));
      case "output": {
        const out = [];
        for (const [sid, turns] of Object.entries(TRANSCRIPTS)) {
          if (!inProject() && session(sid).project !== "booster") continue;
          turns.forEach((u, i) => {
            if (!q || !u.text.toLowerCase().includes(q.toLowerCase())) return;
            const at = q ? u.text.toLowerCase().indexOf(q.toLowerCase()) : 0;
            const from = Math.max(0, at - 36);
            const snip = (from ? "…" : "") + u.text.slice(from, at + q.length + 60) + "…";
            out.push({ html: `<span class="top"><span class="state ${session(sid).state}"></span><span class="name">${esc(session(sid).name)}</span><span class="where">turn ${i + 1}, ${u.who === "you" ? "you" : "Claude Code"}</span></span><span class="snip">${mk(snip)}</span>`, go: "hit", id: sid, turn: i, cls: "hit" });
          });
        }
        return out;
      }
    }
    return [];
  }

  function searchRows() {
    const { tab, q } = S.search;
    if (tab !== "all") return [{ rows: rowsOf(tab, q) }];
    return tabsHere()
      .filter((t) => t !== "all" && (t !== "output" || q))
      .map((t) => ({ title: TAB_NAMES[t], rows: rowsOf(t, q).slice(0, 3) }))
      .filter((g) => g.rows.length);
  }

  function results() {
    const groups = searchRows();
    let i = 0;
    const html = groups
      .map((g) => `${g.title ? `<h3>${g.title}</h3>` : ""}${g.rows.map((r) => `<button class="row ${r.cls ?? ""}" type="button" data-hit="${i}" aria-current="${i++ === S.search.at}">${r.html}</button>`).join("")}`)
      .join("");
    S.search.flat = groups.flatMap((g) => g.rows);
    if (!S.search.flat.length) {
      const why = S.search.tab === "output" && !S.search.q.trim() ? "Type what an agent said or was told: Output searches the transcripts of the sessions here." : `Nothing matches “${esc(S.search.q.trim())}”.`;
      return `<p class="nothing">${why}</p>`;
    }
    return html;
  }

  function search() {
    const tabs = tabsHere()
      .map((t) => `<button type="button" tabindex="-1" data-stab="${t}" aria-pressed="${t === S.search.tab}" class="${NEW_TABS.has(t) ? "new" : ""}" title="${NEW_TABS.has(t) ? "New in Part 5" : ""}">${TAB_NAMES[t]}</button>`)
      .join("");
    const ph = { output: "What an agent said or was told", settings: "A setting's name", all: "Projects, files, sessions, notes, settings, actions" }[S.search.tab] ?? `${TAB_NAMES[S.search.tab]}`;
    return `<div class="overlay" data-dismiss>
      <div class="popup" role="dialog" aria-label="Search Everywhere">
        <div class="seg" role="group" aria-label="Search in">${tabs}<kbd>Shift Shift</kbd></div>
        <label class="field">${ic("search")}<span class="visually-hidden">Search</span><input id="sq" type="text" value="${esc(S.search.q)}" placeholder="${esc(ph)}" autocomplete="off" spellcheck="false"></label>
        <div class="results" id="sres">${results()}</div>
        <footer><span>Tab changes the tab</span><span>Enter ${S.search.tab === "settings" ? "changes a switch, or opens the setting" : "opens"}</span><span>Esc closes</span></footer>
      </div>
    </div>`;
  }

  function openSearch(tab, q = "") {
    S.search = { tab: tabsHere().includes(tab) ? tab : "all", q, at: 0, flat: [] };
    S.menu = null;
    render();
  }

  function choose(r) {
    S.search = null;
    switch (r.go) {
      case "project":
        go("agents");
        return;
      case "code":
        go("code");
        return;
      case "session":
        S.session = r.id;
        S.transcript = null;
        go("agents");
        return;
      case "note":
        S.note = r.id;
        S.picked = [];
        go("notes");
        return;
      case "flip":
        S.values[r.id] = !S.values[r.id];
        S.search = { tab: "settings", q: "", at: 0, flat: [] };
        render();
        return;
      case "setting":
        S.setGroup = SETTINGS.find((s) => s.key === r.id).group;
        go("settings");
        return;
      case "hit":
        S.session = r.id;
        S.transcript = { session: r.id, turn: r.turn, q: lastQuery };
        go("agents");
        return;
      case "action":
        if (r.id === "Open Settings") go("settings");
        else if (r.id === "Open the Notes") go("notes");
        else if (r.id === "Reset the layout") resetLayout();
        else render();
        return;
    }
    render();
  }
  let lastQuery = "";

  // ---------------------------------------------------------------- The menu of a view

  function menu() {
    const { id, x, y } = S.menu;
    const v = VIEWS[id];
    const here = slotOf(id);
    const items = SLOTS.map((s) => `<div role="menuitem" data-move="${s}" tabindex="-1">${SLOT_NAMES[s]}${s === here ? `<span class="tick">${ic("check")}</span>` : ""}</div>`).join("");
    return `<div class="p5menu" style="left:${x}px;top:${y}px"><div class="anchored menu" role="menu" aria-label="Move ${esc(v.title)}" style="position:static"><div class="label">Move ${esc(v.title)} to</div>${items}</div></div>`;
  }

  // ---------------------------------------------------------------- Changes to the state

  function go(place) {
    if (place !== S.place && S.place !== "board") S.lastPlace = S.place;
    S.place = place;
    S.menu = null;
    render();
  }

  function toggle(id) {
    const slot = slotOf(id);
    if (!serves(id)) return;
    const o = S.open[S.place];
    o[slot] = o[slot] === id ? null : id;
    render();
  }

  function moveView(id, to, index) {
    const from = slotOf(id);
    const wasOpen = S.open[S.place][from] === id;
    for (const place of Object.keys(S.open)) if (S.open[place][from] === id) S.open[place][from] = null;
    S.order[from] = S.order[from].filter((x) => x !== id);
    const list = S.order[to];
    list.splice(index ?? list.length, 0, id);
    if (wasOpen || to !== from) S.open[S.place][to] = id;
    S.menu = null;
    render();
  }

  function resetLayout() {
    const keep = { place: S.place, theme: S.theme, session: S.session, look: S.look, note: S.note, values: S.values, setGroup: S.setGroup };
    S = { ...fresh(), ...keep };
    render();
  }

  // ---------------------------------------------------------------- Clicks

  frame.addEventListener("click", (ev) => {
    const t = ev.target.closest("[data-view],[data-close],[data-menu],[data-move],[data-room],[data-go],[data-project],[data-session],[data-tab],[data-stab],[data-hit],[data-note],[data-open-note],[data-nfilter],[data-sent],[data-unpick],[data-sgroup],[data-setting],[data-theme],[data-make-theme],[data-order],[data-back],[data-dismiss]");
    if (S.menu && !ev.target.closest(".p5menu")) {
      S.menu = null;
      if (!t || !t.matches("[data-menu]")) {
        render();
        return;
      }
    }
    if (!t) return;
    const d = t.dataset;
    if (t.matches("[data-dismiss]")) {
      if (ev.target === t) {
        S.search = null;
        render();
      }
      return;
    }
    if (d.view) {
      if (dragJustEnded) return;
      toggle(d.view);
    } else if (d.close) {
      S.open[S.place][slotOf(d.close)] = null;
      render();
    } else if (d.menu) {
      const r = t.getBoundingClientRect();
      S.menu = { id: d.menu, x: Math.min(r.left, window.innerWidth - 260), y: r.bottom + 4 };
      render();
    } else if (d.move) {
      moveView(S.menu.id, d.move);
    } else if (d.room) {
      S.transcript = null;
      go(d.room);
    } else if (d.go) {
      if (d.go === "search-all") openSearch("all");
      else if (d.go === "reset") resetLayout();
      else go(d.go);
    } else if (d.project !== undefined) {
      if (d.project === "booster") {
        S.transcript = null;
        go(S.lastPlace === "code" ? "code" : "agents");
      }
    } else if (d.session) {
      S.session = d.session;
      S.transcript = null;
      go("agents");
    } else if (d.tab) {
      S.session = d.tab;
      S.transcript = null;
      render();
    } else if (d.stab) {
      S.search.tab = d.stab;
      S.search.at = 0;
      render();
    } else if (d.hit !== undefined) {
      choose(S.search.flat[Number(d.hit)]);
    } else if (d.note) {
      if (ev.ctrlKey || ev.metaKey) {
        const was = S.picked.length ? S.picked : [S.note];
        S.picked = was.includes(d.note) ? was.filter((x) => x !== d.note) : [...was, d.note];
        if (S.picked.length === 1) {
          S.note = S.picked[0];
          S.picked = [];
        }
      } else {
        S.note = d.note;
        S.picked = [];
      }
      render();
    } else if (d.openNote) {
      S.note = d.openNote;
      S.picked = [];
      go("notes");
    } else if (d.nfilter) {
      S.noteFilter = d.nfilter;
      render();
    } else if (t.matches("[data-sent]")) {
      S.showSent = !S.showSent;
      render();
    } else if (t.matches("[data-unpick]")) {
      S.picked = [];
      render();
    } else if (d.sgroup) {
      S.setGroup = d.sgroup;
      S.setQuery = "";
      render();
      frame.querySelector(`.set-group[data-group="${CSS.escape(d.sgroup)}"]`)?.scrollIntoView({ block: "start" });
    } else if (d.setting) {
      S.values[d.setting] = !S.values[d.setting];
      render();
    } else if (d.theme && t.matches(".theme-card")) {
      S.theme = d.theme;
      render();
    } else if (t.matches("[data-make-theme]")) {
      S.themeFile = !S.themeFile;
      render();
    } else if (t.matches("[data-order]")) {
      S.order_on = !S.order_on;
      render();
    } else if (t.matches("[data-back]")) {
      S.transcript = null;
      render();
    }
  });

  function cardFor(target) {
    if (S.look !== "a") return;
    const id = target.closest(".agent[data-card]")?.dataset.session ?? null;
    if (id === S.card || (!id && target.closest(".hovercard"))) return;
    S.card = id;
    placeCard();
  }
  frame.addEventListener("mouseover", (ev) => cardFor(ev.target));
  frame.addEventListener("focusin", (ev) => cardFor(ev.target));
  frame.addEventListener("mouseleave", () => {
    S.card = null;
    placeCard();
  });

  frame.addEventListener("contextmenu", (ev) => {
    const b = ev.target.closest("[data-view]");
    if (!b) return;
    ev.preventDefault();
    S.menu = { id: b.dataset.view, x: Math.min(ev.clientX, window.innerWidth - 260), y: ev.clientY };
    render();
  });

  frame.addEventListener("input", (ev) => {
    if (ev.target.id === "sq") {
      S.search.q = ev.target.value;
      lastQuery = S.search.q;
      S.search.at = 0;
      frame.querySelector("#sres").innerHTML = results();
    } else if (ev.target.id === "setq") {
      S.setQuery = ev.target.value;
      frame.querySelector("#setgroups").innerHTML = settingGroups();
    }
  });

  // ---------------------------------------------------------------- Drag: a view's button to another group, an edge, a split

  let drag = null;
  let dragJustEnded = false;

  frame.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    const b = ev.target.closest(".stripe [data-view], .panel-btns [data-view]");
    const edge = ev.target.closest("[data-edge]");
    const split = ev.target.closest("[data-split]");
    if (b) drag = { kind: "view", id: b.dataset.view, x: ev.clientX, y: ev.clientY, moved: false, el: b };
    else if (edge) drag = { kind: "edge", side: edge.dataset.edge, x: ev.clientX, w: S.width[edge.dataset.edge], el: edge };
    else if (split) {
      const box = split.parentElement.getBoundingClientRect();
      drag = { kind: "split", which: split.dataset.split, y: ev.clientY, box, h: S.bottomH, el: split };
    } else return;
    frame.setPointerCapture?.(ev.pointerId);
  });

  frame.addEventListener("pointermove", (ev) => {
    if (!drag) return;
    if (drag.kind === "edge") {
      const dx = ev.clientX - drag.x;
      S.width[drag.side] = Math.max(200, Math.min(520, drag.w + (drag.side === "left" ? dx : -dx)));
      live(".p5side." + drag.side, (el) => (el.style.width = S.width[drag.side] + "px"));
      return;
    }
    if (drag.kind === "split") {
      if (drag.which === "bottom") {
        S.bottomH = Math.max(100, Math.min(520, drag.h - (ev.clientY - drag.y)));
        live(".p5view.bottom", (el) => (el.style.height = S.bottomH + "px"));
      } else {
        const r = Math.max(0.2, Math.min(0.8, (ev.clientY - drag.box.top) / drag.box.height));
        S.split[drag.which] = r;
        const views = frame.querySelectorAll(`.p5side.${drag.which} > .p5view`);
        if (views.length === 2) {
          views[0].style.flexGrow = r;
          views[1].style.flexGrow = 1 - r;
        }
      }
      return;
    }
    if (!drag.moved && Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < 5) return;
    if (!drag.moved) {
      drag.moved = true;
      drag.el.classList.add("dragging");
      drag.ghost = document.createElement("div");
      drag.ghost.className = "ghost";
      drag.ghost.innerHTML = ic(VIEWS[drag.id].icon);
      document.body.append(drag.ghost);
    }
    drag.ghost.style.left = ev.clientX - 16 + "px";
    drag.ghost.style.top = ev.clientY - 16 + "px";
    const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("[data-drop]");
    frame.querySelectorAll("[data-drop]").forEach((g) => g.classList.toggle("drop", g === over));
    drag.over = over?.dataset.drop ?? null;
    if (over) {
      const buttons = [...over.querySelectorAll("[data-view]")].filter((x) => x !== drag.el);
      const vertical = over.closest(".stripe");
      drag.index = buttons.filter((x) => {
        const r = x.getBoundingClientRect();
        return vertical ? r.top + r.height / 2 < ev.clientY : r.left + r.width / 2 < ev.clientX;
      }).length;
    }
  });

  const live = (sel, f) => {
    const el = frame.querySelector(sel);
    if (el) f(el);
  };

  function endDrag() {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.kind !== "view") return;
    d.ghost?.remove();
    if (!d.moved) return;
    dragJustEnded = true;
    setTimeout(() => (dragJustEnded = false), 0);
    if (d.over) {
      const before = S.order[d.over].filter((x) => x !== d.id && serves(x));
      const at = d.index ?? before.length;
      const anchor = before[at];
      const list = S.order[d.over].filter((x) => x !== d.id);
      const index = anchor ? list.indexOf(anchor) : list.length;
      moveView(d.id, d.over, index);
    } else render();
  }
  frame.addEventListener("pointerup", endDrag);
  frame.addEventListener("pointercancel", endDrag);

  // ---------------------------------------------------------------- Keys

  let lastShift = 0;
  document.addEventListener("keydown", (ev) => {
    const typing = ev.target.matches?.("input, textarea");
    if (S.search) {
      const n = S.search.flat.length;
      if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
        ev.preventDefault();
        S.search.at = (S.search.at + (ev.key === "ArrowDown" ? 1 : n - 1)) % Math.max(n, 1);
        frame.querySelector("#sres").innerHTML = results();
        frame.querySelector('#sres [aria-current="true"]')?.scrollIntoView({ block: "nearest" });
        return;
      }
      if (ev.key === "Enter" && n) {
        ev.preventDefault();
        choose(S.search.flat[S.search.at]);
        return;
      }
      if (ev.key === "Tab") {
        ev.preventDefault();
        const tabs = tabsHere();
        const i = tabs.indexOf(S.search.tab);
        S.search.tab = tabs[(i + (ev.shiftKey ? tabs.length - 1 : 1)) % tabs.length];
        S.search.at = 0;
        render();
        return;
      }
    }
    if (ev.key === "Escape") {
      if (S.menu) S.menu = null;
      else if (S.search) S.search = null;
      else if (S.transcript) S.transcript = null;
      else if (S.place === "settings") {
        go(S.lastPlace);
        return;
      } else return;
      render();
      return;
    }
    if (ev.key === "Shift" && !ev.repeat && !ev.ctrlKey && !ev.altKey) {
      const now = performance.now();
      if (now - lastShift < 400) {
        lastShift = 0;
        openSearch("all");
      } else lastShift = now;
      return;
    }
    if (ev.ctrlKey && !ev.shiftKey && ev.code === "Comma") {
      ev.preventDefault();
      go("settings");
      return;
    }
    if (!ev.ctrlKey || !ev.shiftKey || typing) return;
    const digit = /^Digit([1-5])$/.exec(ev.code);
    const byKey = digit ? Object.keys(VIEWS).find((id) => VIEWS[id].key === `Ctrl+Shift+${digit[1]}`) : ev.code === "KeyY" ? "ask" : null;
    if (byKey) {
      ev.preventDefault();
      toggle(byKey);
    } else if (ev.code === "KeyB") {
      ev.preventDefault();
      go(S.place === "board" ? S.lastPlace : "board");
    } else if (ev.code === "Space" && inProject()) {
      ev.preventDefault();
      S.transcript = null;
      go(S.place === "agents" ? "code" : "agents");
    } else if (ev.code === "KeyM") {
      ev.preventDefault();
      go("notes");
    }
  });

  // ---------------------------------------------------------------- The page's own buttons, and ?do= for a shot

  for (const nav of document.querySelectorAll(".jump"))
    nav.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-go]");
      if (!b) return;
      act(b.dataset.go);
      frame.scrollIntoView({ block: "nearest" });
    });

  function showLook() {
    for (const b of document.querySelectorAll("[data-go^='look:']")) b.setAttribute("aria-pressed", String(b.dataset.go === `look:${S.look}`));
  }

  function act(a) {
    const [what, arg] = a.split(":");
    switch (what) {
      case "search":
        S.place = S.place === "board" || inProject() ? S.place : "agents";
        lastQuery = arg ?? "settings file";
        openSearch(arg === "all" ? "all" : "output", arg && arg !== "all" ? arg : "settings file");
        return;
      case "reset":
        resetLayout();
        return;
      case "order":
        S.order_on = true;
        render();
        return;
      case "theme":
        S.theme = arg;
        render();
        return;
      case "themefile":
        S.themeFile = true;
        render();
        return;
      case "pick":
        S.picked = arg.split(/[+. ]/);
        render();
        return;
      case "open":
        S.open[S.place][slotOf(arg)] = arg;
        render();
        return;
      case "move": {
        const [id, slot] = arg.split(">");
        moveView(id, slot);
        return;
      }
      case "hit":
        S.session = "s2";
        S.transcript = { session: "s2", turn: 2, q: "settings file" };
        go("agents");
        return;
      case "menu": {
        render();
        const b = frame.querySelector(`[data-menu="${arg}"]`);
        const r = b.getBoundingClientRect();
        S.menu = { id: arg, x: r.left, y: r.bottom + 4 };
        render();
        return;
      }
      case "session":
        S.session = arg;
        render();
        return;
      case "look":
        S.look = LOOKS.includes(arg) ? arg : "a";
        S.card = null;
        if (S.place !== "board" && !inProject()) S.place = "agents";
        S.open[S.place][slotOf("agents")] = "agents";
        showLook();
        render();
        return;
      case "card":
        S.card = arg;
        render();
        return;
      default:
        S.transcript = null;
        go(what);
    }
  }

  const params = new URLSearchParams(location.search);
  if (params.has("only")) document.body.dataset.only = "1";
  render();
  showLook();
  for (const a of (params.get("do") ?? "").split(",").filter(Boolean)) act(a);
})();
