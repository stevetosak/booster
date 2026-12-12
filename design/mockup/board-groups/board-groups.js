/* booster, the Board's groups: the window's frame as it is after the Shells panel, the switches above
   it, and what a click does. Plain script, no build; the window draws again after each change. */
(() => {
  "use strict";

  const svg = (name, body) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-${name}" aria-hidden="true">${body}</svg>`;
  // lucide's icons that Part 5's set does not have.
  const ICONS = {
    ...window.P5_ICONS,
    network: svg("network", '<rect x="16" y="16" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="9" y="2" width="6" height="6" rx="1"/><path d="M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3"/><path d="M12 12V8"/>'),
    activity: svg("activity", '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/>'),
    chevronsDownUp: svg("chevrons-down-up", '<path d="m7 20 5-5 5 5"/><path d="m7 4 5 5 5-5"/>'),
    chevronsUpDown: svg("chevrons-up-down", '<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>'),
    eye: svg("eye", '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>'),
  };
  const ic = (name) => ICONS[name] ?? "";
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  const data = window.BoardData;
  const model = window.boardModel(data);
  const { plural } = model;
  const draw = window.boardWays({ esc, ic, plural });
  const frame = document.getElementById("frame");

  // ---------------------------------------------------------------- The switches above the window

  // Pixels are of this data in the usual window, with the Shells folded.
  const WAYS = [
    {
      id: "now", title: "As it is now",
      what: "Agents and Now have a small grey heading, and each Project a hair rule over its name, 4 px under the last line of the Project before it.",
      good: "Nothing to learn again, and the tiles of Now catch the eye.",
      costs: "One even sheet of lines: the rule is faint, the rows are as close as the groups, and the marks stand in the middle of a row, so amber has no place of its own.",
      core: "",
    },
    {
      id: "spine", title: "Spine", chosen: "recommended",
      what: "The tree's metro line. Each group is a line that starts at its name and runs through the marks of its rows: an Agent's sessions, the threads, Now, and each Project's Plans and Tasks. A short branch stands where no session runs, and the ring is the Project you came from.",
      good: "The Board reads as the tree beside it does, and every mark stands at the left edge of its group, so a wait shows at once. No rule, no box and no grey pill is left.",
      costs: "A tenth more height than now (1,538 px, not 1,390), since an Agent's sessions stand one under the other. A mark stands by the Plan, so in a wide window it is far from its Task.",
      core: "Nothing.",
    },
    {
      id: "margin", title: "Margin",
      what: "Each group's name stands in a column of its own at the left, with its deferred items under it and its rows beside it. A name stays at the top while its rows scroll.",
      good: "The names are one list to run down, and nothing else stands there. The shortest of the ways with one column (1,340 px), and a long Project never loses its name.",
      costs: "170 px of every row, so 7 of the 12 Tasks and two threads lose the end of their title here. A narrow window has no room for the column: there the names go back above their rows.",
      core: "Nothing.",
    },
    {
      id: "bars", title: "Bars",
      what: "Each group has a bar over its whole width, with its name, the marks of what runs in it and its count of Tasks. The bar folds the group, and stays at the top while its rows scroll.",
      good: "The strongest edge between two groups. With every group folded, the whole Board is one screen of names and counts.",
      costs: "The most ink: a Project with one line gets a bar as large as the line. A fold is one more thing to keep in order, and it can hide what changed.",
      core: "Nothing. The window has to remember which groups are folded.",
    },
    {
      id: "sides", title: "Two columns",
      what: "The Agents, their threads and Now stand in a column at the left, and the Projects on a lighter sheet at the right. Each side scrolls on its own. A Project's name is larger, with space above it and no rule.",
      good: "The Projects start at the top of the Board, and the Agents stay on the screen while the Projects scroll.",
      costs: "The column repeats the tree that stands beside it, Now falls under its edge, and a third of every row goes, so 11 of the 12 Tasks lose the end of their title here. A narrow window shows one column, with the Projects last.",
      core: "Nothing.",
    },
  ];
  const THEMES = [["tosak-dark", "tosak Dark"], ["tosak-dusk", "tosak Dusk"], ["tosak-contrast", "tosak Contrast"]];
  // A window on half of a 1920 px screen, the size of the earlier mockups, and a whole 1920 px screen.
  const WIDTHS = [["960", "Narrow, 960 px", 1000], ["1400", "Usual, 1400 px", 900], ["1920", "Wide, 1920 px", 1080]];

  const asked = new URLSearchParams(location.search);
  const pick = (name, options, first) => (options.includes(asked.get(name)) ? asked.get(name) : first);
  const S = {
    way: pick("way", WAYS.map((w) => w.id), "spine"),
    theme: pick("theme", THEMES.map(([id]) => id), "tosak-dark"),
    width: pick("width", WIDTHS.map(([id]) => id), "1400"),
    fault: asked.has("fault"),
    query: asked.get("filter") ?? "",
    agents: true, // the Agents view is open
    shells: asked.get("shells") !== "folded",
    notes: false,
    toast: "",
    groups: new Set(["folders"]), // the tree's folded groups
    ui: { open: new Set(), deferred: new Set(), folded: new Set(), rest: "" },
  };

  const pressed = (attr, id, on, title, more = "") => `<button type="button" data-${attr}="${id}" aria-pressed="${on}">${title}${more}</button>`;

  function page() {
    document.documentElement.dataset.theme = S.theme;
    document.getElementById("ways").innerHTML = `<span>The Board</span>${WAYS.map((w, i) => pressed("way", w.id, S.way === w.id, `<b>${i}</b> ${w.title}`, w.chosen ? ` <span class="bg-chosen">${w.chosen}</span>` : "")).join("")}`;
    document.getElementById("themes").innerHTML = `<span>The theme</span>${THEMES.map(([id, title]) => pressed("theme", id, S.theme === id, title)).join("")}`;
    document.getElementById("widths").innerHTML = `<span>The window</span>${WIDTHS.map(([id, title]) => pressed("width", id, S.width === id, title)).join("")}`;
    document.getElementById("extras").innerHTML = `<span>Also</span>${pressed("extra", "fault", S.fault, "A read that failed")}`;
    const w = WAYS.find((x) => x.id === S.way);
    document.getElementById("about").innerHTML = `<h2>${w.title}</h2><p>${w.what}</p><dl><dt>Does well</dt><dd>${w.good}</dd><dt>Costs</dt><dd>${w.costs}</dd>${w.core ? `<dt>From the core</dt><dd>${w.core}</dd>` : ""}</dl>`;
    const [id, , height] = WIDTHS.find(([x]) => x === S.width);
    frame.style.width = `${id}px`;
    frame.style.height = `${height}px`;
  }

  // ---------------------------------------------------------------- The window, with the page's own markup

  const iconButton = (icon, title, attrs) => `<button class="icon-btn" type="button" title="${title}" ${attrs}>${ic(icon)}<span class="visually-hidden">${title}</span></button>`;
  const say = (text) => `data-say="${esc(text)}"`;

  function render() {
    page();
    frame.innerHTML = `<div class="window">
      ${topbar()}
      <div class="middle">
        ${stripe("left", [["agents", "network", "Agents (Ctrl+Shift+1)", S.agents], ["projects", "layers", "Projects", false]])}
        ${S.agents ? `<aside class="side left" style="width:276px"><div class="slot-box">${agentsTree()}</div></aside><div class="edge"></div>` : ""}
        <div class="main-column">
          <main class="main-area">${boardPlace()}</main>
          ${S.shells ? shells() : ""}
        </div>
        ${stripe("right", [["activity", "activity", "Activity (Ctrl+Shift+4)", false]])}
      </div>
      ${statusbar()}
    </div>${S.toast ? `<div class="bg-toast" role="status">${esc(S.toast)}</div>` : ""}`;
    drawBoard();
  }

  /** The Board's own part; a filter draws only this, so its field keeps the keys. */
  function drawBoard() {
    const v = model.view(S.query, S.fault);
    const at = frame.querySelector(".bscroll");
    const nothing = !v.band && v.tiles.length + v.blocks.length + v.rest.deferred.length + v.rest.quiet.length === 0;
    at.className = `bscroll bg-way-${S.way}`;
    at.innerHTML = nothing ? `<p class="board-rest">Nothing on the Board names “${esc(v.query)}”.</p>` : draw[S.way](v, { ...S.ui, folded: v.filtered ? new Set() : S.ui.folded });
  }

  function topbar() {
    return `<header class="topbar"><div class="left"><span class="place-title">${ic("kanban")}<strong>Board</strong><span class="label">every Project</span></span></div>
      <div class="right">
        <button class="tool-btn" type="button" title="Search Everywhere (Shift Shift)" ${say("Opens Search Everywhere.")}>${ic("search")}<span class="label">Search</span><kbd>Shift Shift</kbd></button>
        <button class="tool-btn" type="button" title="Write a note (Ctrl+Shift+N)" ${say("Opens the note box.")}>${ic("notebookPen")}<span class="label">Note</span></button>
        <button class="tool-btn waiting" type="button" title="Go to the next agent that waits" ${say(`Goes to the session “${model.titleOf(model.firstWaiting)}”.`)}>${ic("hand")}<span class="label">${model.waiting} waiting</span><kbd>Ctrl+Shift+J</kbd></button>
        ${iconButton("settings", "Settings (Ctrl+,)", say("Opens Settings."))}
      </div></header>`;
  }

  function stripe(side, views) {
    return `<nav class="stripe ${side}" aria-label="The ${side} views"><div class="group top">${views
      .map(([id, icon, title, on]) => `<button type="button" aria-pressed="${on}" data-tip="${title}" ${id === "agents" ? "data-agents" : say(`The ${title.split(" (")[0]} view is not drawn here.`)}>${ic(icon)}<span class="visually-hidden">${title}</span></button>`)
      .join("")}</div><div class="group bottom"></div></nav>`;
  }

  function statusbar() {
    const limit = (name, percent) => `<span class="item limit">${name} <span class="use-meter"><i style="width:${percent}%"></i></span> ${percent}%</span>`;
    return `<footer class="statusbar">
      <div class="panel-btns"><button type="button" data-shells aria-pressed="${S.shells}" title="Shells (Ctrl+Shift+\`)">${ic("squareTerminal")}Shells</button></div>
      <span class="item">${plural(model.projects, "Project", "Projects")}, ${plural(model.sessions, "session", "sessions")}</span><span class="fill"></span>
      ${limit("5h", data.feed.limits.fiveHour)}${limit("7d", data.feed.limits.sevenDay)}
      <button class="item" type="button" title="The Board (Ctrl+Shift+B)" ${say("You are on the Board.")}><span class="state working"></span>${model.working} working</button>
      <button class="item waiting" type="button" title="The next agent that waits (Ctrl+Shift+J)" ${say(`Goes to the session “${model.titleOf(model.firstWaiting)}”.`)}><span class="state waiting"></span>${model.waiting} waiting</button>
    </footer>`;
  }

  function boardPlace() {
    return `<section class="allboard" aria-label="The Board of every Project">
      <div class="bar-row">
        <label class="filter">${ic("search")}<span class="visually-hidden">Filter the Board</span><input type="text" value="${esc(S.query)}" placeholder="Type to filter the Board" autocomplete="off" spellcheck="false"></label>
        <span class="hint">Read from kalfa 22 s ago</span>
        ${S.way === "bars" ? `<button class="btn bg-fold-all" type="button" data-fold-all title="Fold or open every group">${ic("chevronsDownUp")}<span class="label">Fold or open every group</span></button>` : ""}
        <button class="btn" type="button" title="Read kalfa again, past the core's minute" ${say("Reads kalfa again.")}>${ic("rotate")}Read again</button>
      </div>
      <div class="bsplit"><div class="bscroll"></div>${notesPane()}</div></section>`;
  }

  function notesPane() {
    const { notes } = data;
    if (!S.notes) return `<aside class="notes-pane folded" aria-label="Notes"><button class="notes-strip" type="button" data-notes aria-expanded="false" title="Open the notes: ${notes.length} open notes">${ic("notebookPen")}<span class="count">${notes.length}</span><span class="label">Notes</span></button></aside>`;
    const note = (n) => `<div class="bnote"><p class="text">${esc(n.text)}</p><span class="meta">${model.dayTime(n.created)}${n.context ? `, with ${n.context} on screen` : ""}</span><span class="acts"><button class="btn sm" type="button" ${say("Opens the sessions that can get the note.")}>${ic("send")}Send to a session</button><button class="btn sm" type="button" ${say("Opens New session with the note.")}>${ic("plus")}New session</button></span></div>`;
    const projects = [...new Set(notes.map((n) => n.project))];
    return `<aside class="notes-pane" aria-label="Notes"><header><h2>Notes</h2><span class="sub">yours, apart from kalfa</span>${iconButton("plus", "Write a note (Ctrl+Shift+N)", say("Opens the note box."))}${iconButton("panelRightClose", "Fold the notes", 'data-notes aria-expanded="true"')}</header>
      <div class="scroll">${projects.map((p) => `<section><h3>${p}</h3>${notes.filter((n) => n.project === p).map(note).join("")}</section>`).join("")}</div></aside>`;
  }

  // ---------------------------------------------------------------- The Agents tree and the shells, as built

  function agentsTree() {
    const { groups, folders, foldersCount } = model.treeView();
    const cls = (...names) => names.filter(Boolean).join(" ");
    const goTo = (title) => say(`Goes to the session “${title}”.`);
    const row = (r, depth, last) =>
      `<button type="button" class="${cls("gr", depth && "d1", last && "last", r.done && "done", r.state === "waiting" && "waits")}" ${goTo(r.name)}><span class="state ${r.state}"></span><span class="name">${esc(r.name)}</span>${r.end ? `<span class="end">${r.end}</span>` : ""}</button>`;
    const branch = (b, last) =>
      `<div class="${cls("gbranch", last && "last")}">${
        b.thread
          ? `<button type="button" class="${cls("gsub thread", b.rows.length === 0 && "alone")}" ${say("Goes to the session on the thread, else to the Agent's main session.")}><span class="t"><b>${b.thread.from.agent}</b> ${esc(b.thread.summary)}</span>${b.thread.waits ? `<span class="end held">waits</span>` : ""}</button>`
          : `<div class="gsub"><span class="t">Yours</span></div>`
      }${b.rows.map((r, i) => row(r, 1, i === b.rows.length - 1)).join("")}</div>`;
    const header = (key, open, count, main) =>
      `<div class="${cls("gh", !main && "single")}"><button type="button" class="to-main" aria-expanded="${open}" ${main?.name ? goTo(main.name) : `data-group="${key}"`}><span class="gname">${key === "folders" ? "Folders" : key}</span>${count ? `<span class="${count.waits ? "gwaits" : "gsum"}">${count.text}</span>` : ""}${main ? `<span class="state ${main.state}"></span><span class="gtopic${main.name ? "" : " off"}">${esc(main.name || main.none)}</span>` : ""}</button>
        <button type="button" class="gfold" data-group="${key}" title="${open ? "Fold" : "Open"} ${key}">${ic(open ? "chevronDown" : "chevronRight")}</button></div>`;
    const group = (g) => {
      const open = !S.groups.has(g.name);
      const repos = `<div class="grepos">${ic("folderGit")}<span class="rps">${g.repositories.slice(0, g.repositories.length > 4 ? 3 : 4).map((r) => `<button class="rp" type="button" ${say(`Opens ${r} in the code room.`)}>${r}</button>`).join("")}${g.repositories.length > 4 ? `<button class="rp" type="button" ${say("Names the other repositories.")}>${g.repositories.length - 3} more</button>` : ""}</span></div>`;
      const body = g.line.map((r, i) => row(r, 0, g.branches.length === 0 && i === g.line.length - 1)).join("") + g.branches.map((b, i) => branch(b, i === g.branches.length - 1)).join("") + repos;
      return `<section class="${cls("ag-group", open ? "open" : "folded", g.line.length + g.branches.length === 0 && "bare")}">${header(g.name, open, g.count, g.main ?? { state: "off", none: "no store, so no main session" })}${open ? `<div class="grows">${body}</div>` : ""}</section>`;
    };
    const open = !S.groups.has("folders");
    const last = `<section class="${cls("ag-group folders", open ? "open" : "folded")}">${header("folders", open, foldersCount)}${open ? `<div class="grows">${folders.map((r) => row(r, 0, false)).join("")}</div>` : ""}</section>`;
    return `<section class="slot-view agents-tool" aria-label="Agents"><header><h2>Agents</h2><span class="acts">${iconButton("chevronsDownUp", "Fold or open every group", "data-groups")}${iconButton("ellipsis", "Move the view", say("Opens the menu that moves the view."))}${iconButton("panelLeftClose", "Fold Agents (Ctrl+Shift+1)", "data-agents")}</span></header>
      <div class="scroll atree"><ul class="rail"><li><button class="row" type="button" aria-current="true" ${say("You are on the Board.")}>${ic("kanban")}<span class="name">Board</span><kbd class="end">Ctrl+Shift+B</kbd></button></li></ul><div class="ag-groups">${groups.map(group).join("")}${last}</div></div></section>`;
  }

  function shells() {
    return `<div class="split"></div><div class="slot-box bottom" style="height:200px"><section class="slot-view shells-tool" aria-label="Shells"><header><h2>Shells</h2>
      <div class="shell-tabs" role="tablist">${["booster", "cloud-infra", "~"].map((t) => `<div class="shell-tab" role="tab" aria-selected="${t === "~"}" ${say(`Shows the shell of ${t === "~" ? "your home folder" : t} and keeps it.`)}>${ic("squareTerminal")}<span class="name">${t}</span></div>`).join("")}</div>
      <span class="acts"><button class="follow" type="button" aria-pressed="true" ${say("Pins the shell on the screen.")}>${ic("eye")}<span class="label">Follows the session</span></button>${iconButton("ellipsis", "Move the view", say("Opens the menu that moves the view."))}${iconButton("panelBottomClose", "Fold Shells (Ctrl+Shift+`)", "data-shells")}</span></header>
      <pre class="bg-term"><b>~</b>
<i>❯</i> df -h /
Filesystem      Size  Used Avail Use% Mounted on
/dev/disk1      468G  301G  144G  68% /
<i>❯</i> <i>█</i></pre></section></div>`;
  }

  // ---------------------------------------------------------------- What a click does

  const flip = (set, key) => (set.has(key) ? set.delete(key) : set.add(key));

  /** The groups a fold of every group folds: those of the way or of the tree. */
  const barKeys = () => ["Agents", "Threads", "Now", ...model.view("", S.fault).blocks.map((b) => b.name)];
  const treeKeys = () => [...model.treeView().groups.map((g) => g.name), "folders"];
  const flipAll = (set, keys) => (keys.every((k) => set.has(k)) ? set.clear() : keys.forEach((k) => set.add(k)));

  const actions = {
    say: (text) => (S.toast = text),
    agents: () => (S.agents = !S.agents),
    shells: () => (S.shells = !S.shells),
    notes: () => (S.notes = !S.notes),
    group: (key) => flip(S.groups, key),
    groups: () => flipAll(S.groups, treeKeys()),
    more: (key) => flip(S.ui.open, key),
    deferred: (key) => flip(S.ui.deferred, key),
    fold: (key) => flip(S.ui.folded, key),
    foldAll: () => flipAll(S.ui.folded, barKeys()),
    rest: (key) => (S.ui.rest = S.ui.rest === key ? "" : key),
  };

  const scrollers = ".bscroll, [data-scroll], .atree";
  /** Draws the window again and leaves each part scrolled as it was. */
  function again() {
    const tops = [...frame.querySelectorAll(scrollers)].map((el) => el.scrollTop);
    render();
    frame.querySelectorAll(scrollers).forEach((el, i) => (el.scrollTop = tops[i] ?? 0));
  }

  let quiet;
  frame.addEventListener("click", (ev) => {
    const t = ev.target.closest("button, [role=tab]");
    const name = t && Object.keys(actions).find((k) => k in t.dataset);
    if (!name) return;
    S.toast = "";
    actions[name](t.dataset[name]);
    again();
    clearTimeout(quiet);
    if (S.toast) quiet = setTimeout(() => frame.querySelector(".bg-toast")?.remove(), 4000);
  });

  frame.addEventListener("input", (ev) => {
    S.query = ev.target.value;
    drawBoard();
  });

  document.querySelector(".bg-switches").addEventListener("click", (ev) => {
    const d = ev.target.closest("button")?.dataset;
    if (!d) return;
    if (d.extra) S.fault = !S.fault;
    for (const name of ["way", "theme", "width"]) if (d[name]) S[name] = d[name];
    S.toast = "";
    render();
  });

  document.addEventListener("keydown", (ev) => {
    if (ev.target.matches("input") || ev.ctrlKey || ev.altKey || ev.metaKey || !WAYS[ev.key]) return;
    S.way = WAYS[ev.key].id;
    render();
  });

  if (asked.has("only")) document.body.dataset.only = "";
  render();
})();
