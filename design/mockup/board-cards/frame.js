/* booster, the Board of cards: the window round the Board, with the page's own markup (TopBar, AgentsTool,
   PlaceRows, StatusBar, RoomBar) and the Cards view, which takes the place of the Notes view in its slot. */
(() => {
  "use strict";

  window.cardsFrame = ({ esc, ic, data, model, draw }) => {
    const cls = (...names) => names.filter(Boolean).join(" ");
    const { plural } = model;
    const iconButton = (icon, title, attrs) => `<button class="icon-btn" type="button" title="${esc(title)}" ${attrs}>${ic(icon)}<span class="visually-hidden">${esc(title)}</span></button>`;
    const say = (text) => `data-say="${esc(text)}"`;
    const sessionOf = (id) => data.sessions.find((s) => s.id === id);
    const count = (state) => data.sessions.filter((s) => s.state === state).length;
    const firstWaiting = () => data.sessions.find((s) => s.state === "waiting");

    function topbar(S) {
      const s = S.place === "room" && sessionOf(S.session);
      const places = { board: ["kanban", "Board"], overview: ["overview", "Overview"] };
      const place = s
        ? `<button class="widget" type="button" title="Switch Project (Ctrl+Shift+P)" ${say("Opens Switch Project.")}><strong>${esc(s.project)}</strong><span class="chev">${ic("chevronDown")}</span></button><span class="widget" title="The branch of the checkout on the screen">${ic("gitBranch")}<span class="label">${esc(s.branch)}</span></span>`
        : `<span class="place-title">${ic(places[S.place][0])}<strong>${places[S.place][1]}</strong><span class="label">${S.place === "board" && S.project ? esc(S.project) : "every Project"}</span></span>`;
      const waiting = count("waiting");
      const rooms = s && `<div class="rooms"><div class="track" role="group" aria-label="Room"><button class="room" type="button" aria-pressed="true">${ic("bot")}<span class="label">Agents</span></button><button class="room" type="button" aria-pressed="false" title="The code room (Ctrl+Shift+Space)" ${say("Opens the code room.")}>${ic("codeXml")}<span class="label">Code</span></button></div><kbd>Ctrl+Shift+Space</kbd></div>`;
      return `<header class="topbar"><div class="left">${place}</div>${rooms || ""}<div class="right">
        <button class="tool-btn" type="button" title="Search Everywhere (Shift Shift)" ${say("Opens Search Everywhere, which finds cards too.")}>${ic("search")}<span class="label">Search</span><kbd>Shift Shift</kbd></button>
        <button class="tool-btn" type="button" title="Write a note (Ctrl+Shift+N)" data-act="new">${ic("notebookPen")}<span class="label">Note</span></button>
        ${waiting ? `<button class="tool-btn waiting" type="button" title="Go to the next agent that waits" data-session="${firstWaiting().id}">${ic("hand")}<span class="label">${waiting} waiting</span><kbd>Ctrl+Shift+J</kbd></button>` : ""}
        ${iconButton("settings", "Settings (Ctrl+,)", say("Opens Settings."))}</div></header>`;
    }

    // -------------------------------------------------------------- The Agents tree: two places, then a group per Agent

    function placeRows(S) {
      const forYou = model.forYou();
      const row = (id, icon, name, end, title) => `<li><button class="row" type="button" data-place="${id}" aria-current="${S.place === id}" title="${title}">${ic(icon)}<span class="name">${name}</span>${end}</button></li>`;
      return `<ul class="rail">${row("board", "kanban", "Board", forYou ? `<span class="end">${forYou} for you</span>` : "", "The Board (Ctrl+Shift+B)")}${row("overview", "overview", "Overview", "", "The Overview (Ctrl+Shift+O)")}</ul>`;
    }

    function tree(S) {
      const here = (id) => S.place === "room" && S.session === id;
      const row = (id, last) => {
        const s = sessionOf(id);
        return `<button type="button" class="${cls("gr", last && "last", s.state === "waiting" && "waits", here(id) && "here", s.closed && "done")}" data-session="${id}" aria-current="${here(id)}"><span class="state ${s.state}"></span><span class="name">${esc(s.title)}</span></button>`;
      };
      const group = (a) => {
        const main = a.main && sessionOf(a.main);
        const live = [a.main, ...a.workers].filter(Boolean).map(sessionOf);
        const n = (state) => live.filter((s) => s.state === state).length;
        const sum = n("waiting") ? `<span class="gwaits">${plural(n("waiting"), "waits", "wait")}</span>` : n("working") ? `<span class="gsum">${n("working")} working</span>` : "";
        const result = a.results ? `<span class="gresult" title="${plural(a.results, "result waits", "results wait")}">${ic("inbox")}</span>` : "";
        return `<section class="${cls("ag-group open", !a.workers.length && "bare")}" aria-label="The Agent ${a.name}"><div class="${cls("gh", here(a.main) && "here")}"><button type="button" class="to-main" ${main ? `data-session="${a.main}"` : say(`Starts ${a.name}'s main session.`)}>${draw.tile(a.project ?? a.name)}<span class="gname">${a.name}</span>${sum || result ? `<span class="gside">${result}${sum}</span>` : ""}<span class="state ${main ? main.state : "off"}"></span><span class="${cls("gtopic", !main && "off")}"><span class="name">${main ? esc(main.title) : "no main session runs"}</span></span></button><button type="button" class="gfold" tabindex="-1" title="Fold ${a.name}" ${say(`Folds ${a.name}, as today.`)}>${ic("chevronDown")}</button></div>
          <div class="grows">${a.workers.map((id, i) => row(id, i === a.workers.length - 1)).join("")}<div class="grepos">${ic("folderGit")}<span class="rps"><button class="rp" type="button" ${say(`Opens ${a.name} in the code room.`)}>${a.name}</button></span></div></div></section>`;
      };
      const outside = `<section class="ag-group folders folded"><div class="gh single"><button type="button" class="to-main" ${say("Opens Folders.")}><span class="gname">Folders</span><span class="gside"><span class="gsum">${data.folders.length} idle</span></span></button></div></section>`;
      return `<aside class="side left cb-tree" style="width:276px"><div class="slot-box"><section class="slot-view agents-tool" aria-label="Agents"><header><h2>Agents</h2><span class="acts">${iconButton("foldAll", "Fold or open every group", say("Folds every group."))}${iconButton("ellipsis", "Move the view", say("Opens the menu that moves the view."))}${iconButton("panelLeftClose", "Fold Agents (Ctrl+Shift+1)", "data-fold-agents")}</span></header>
        <div class="scroll atree">${placeRows(S)}<div class="ag-groups">${data.agents.map(group).join("")}${data.folders.length ? outside : ""}</div></div></section></div></aside><div class="edge"></div>`;
    }

    // -------------------------------------------------------------- The stripes and the status bar

    function stripe(side, views) {
      const button = ([icon, title, on, attrs, badge]) => `<button type="button" aria-pressed="${on}" data-tip="${title}" ${attrs}>${ic(icon)}${badge ? `<span class="badge">${badge}</span>` : ""}<span class="visually-hidden">${title}</span></button>`;
      return `<nav class="stripe ${side}" aria-label="The ${side} views"><div class="group top">${views.map(button).join("")}</div><div class="group bottom"></div></nav>`;
    }
    const left = (S) => stripe("left", [["network", "Agents  Ctrl+Shift+1", S.agents, "data-fold-agents"], ["layers", "Projects", false, say("Opens the Projects view.")]]);
    const right = (S) => stripe("right", [["activity", "Activity  Ctrl+Shift+4", false, say("Opens the Activity feed.")], ["cards", "Cards  Ctrl+Shift+5", S.view, "data-fold-cards"]]);

    function statusbar() {
      const limit = (name, percent) => `<span class="item limit">${name} <span class="use-meter"><i style="width:${percent}%"></i></span> ${percent}%</span>`;
      const waiting = count("waiting");
      return `<footer class="statusbar"><div class="panel-btns"><button type="button" aria-pressed="false" ${say("Opens the Shells panel.")}>${ic("squareTerminal")}Shells</button></div>
        <span class="item">${plural(data.projects.length, "Project", "Projects")}, ${plural(data.sessions.length + data.folders.length, "session", "sessions")}</span><span class="fill"></span>
        ${data.limits ? limit("5h", data.limits.fiveHour) + limit("7d", data.limits.sevenDay) : ""}
        <button class="item" type="button" data-place="board" title="The Board (Ctrl+Shift+B)"><span class="state working"></span>${count("working")} working</button>
        ${waiting ? `<button class="item waiting" type="button" data-session="${firstWaiting().id}" title="The next agent that waits (Ctrl+Shift+J)"><span class="state waiting"></span>${waiting} waiting</button>` : ""}</footer>`;
    }

    // -------------------------------------------------------------- The agents' room, and the Cards view beside it

    /** The room of the session that a card led to, with a few lines of its terminal. */
    function room(S) {
      const s = sessionOf(S.session);
      const agent = data.agents.find((a) => a.name === s.agent);
      const isMain = agent?.main === s.id;
      const bar = isMain
        ? `<span class="state ${s.state}"></span><strong>${esc(s.agent)} · main</strong><span class="sub">${esc(s.title)}</span><span class="fill"></span><kbd>Alt+1</kbd>`
        : `${agent?.main ? `<button class="back" type="button" data-session="${agent.main}" title="Back to ${esc(s.agent)}'s main session (Alt+1)">${ic("arrowLeft")}main<kbd>Alt+1</kbd></button>` : ""}<span class="state ${s.state}"></span><strong>${esc(s.title)}</strong><span class="sub">${esc(s.project)} · ${esc(s.branch)}</span><span class="fill"></span>`;
      const c = cardOf(s.id);
      const asks = c?.ask
        ? `<i>${esc(c.ask.text)}</i>\n${c.ask.code ? `\n    ${esc(c.ask.code)}\n` : ""}\n${(c.ask.options ?? ["Yes", "No, and say what to do instead"]).map((o, i) => `${i === 0 ? "<b>❯</b>" : " "} ${i + 1}. ${esc(o)}`).join("\n")}`
        : c?.task ? `<b>●</b> ${esc(draw.doingOf(c).text)}` : `<b>❯</b> <i>█</i>`;
      return `<div class="session-bar">${bar}</div><div class="stage"><pre class="bg-term cb-term">${c?.task ? `<b>❯</b> ${esc(`Work on the Task ${c.task.id}`)}\n\n${(c.task.sections ?? []).map((t) => `<b>●</b> Section closed: ${esc(t)}`).join("\n")}\n\n` : ""}${asks}</pre></div>`;
    }
    const cardOf = (session) => model.columns.flatMap((col) => model.inColumn(col.id)).find((c) => c.task?.session === session && c.at !== "done");

    /** The Cards view: the Board's cards of one Project in one list, what waits for the Operator first; Inbox has its groups here too. */
    function cardsView(S, ui) {
      const project = S.place === "room" ? sessionOf(S.session).project : S.project;
      const line = (c, i) => {
        const state = c.ask ? "waiting" : c.at === "work" ? draw.doingOf(c).state : "";
        const when = c.at === "ready" ? "" : c.at === "inbox" ? model.age(model.written(c)) : c.at === "you" ? model.age((c.ask ?? c.result).at) : draw.doingOf(c).age ?? "";
        return `<div class="${cls("cb-line", model.isRaw(c) && "raw", ui.open === c.id && "open")}" data-id="${c.id}" role="option" tabindex="-1" aria-current="${S.place === "room" && c.task?.session === S.session}">${c.at === "inbox" ? "" : `<span class="lead">${state ? `<span class="state ${state}"></span>` : c.result ? ic("inbox") : i + 1}</span>`}<span class="t">${esc(model.nameOf(c))}</span>${c.mark ? ic(c.mark.kind === "duplicate" ? "copy" : "built") : ""}${project ? "" : draw.tiles(model.projectsOf([c]))}<span class="cb-age">${when}</span></div>`;
      };
      const groupLine = (g) => {
        if (g.kind === "card") return line(g.cards[0]);
        const open = ui.viewGroups.includes(g.id);
        return `<div class="${cls("cb-line", "of-group", open && "unfolded")}" data-viewrow="${g.id}" role="button" aria-expanded="${open}" tabindex="-1" title="${esc(g.about)}">${ic("chevronRight")}<span class="t">${esc(g.name)}</span><span class="cb-age">${g.cards.length}</span></div>${open ? `<div class="cb-lines">${g.cards.map(line).join("")}</div>` : ""}`;
      };
      const section = (id) => {
        const list = model.inColumn(id, { project });
        const title = model.columns.find((col) => col.id === id).title;
        return list.length ? `<section aria-label="${title}"><h3>${title}<span class="n">${list.length}</span></h3>${id === "inbox" ? model.groups({ project }).map(groupLine).join("") : list.map(line).join("")}</section>` : "";
      };
      return `<div class="edge"></div><aside class="side right" style="width:320px"><div class="slot-box"><section class="slot-view cards-view" aria-label="Cards"><header><h2>Cards<span class="of">${esc(project || "every Project")}</span></h2><span class="acts">${iconButton("plus", "Write a note (Ctrl+Shift+N)", 'data-act="new"')}${iconButton("kanban", "Open the Board (Ctrl+Shift+B)", 'data-place="board"')}${iconButton("ellipsis", "Move the view", say("Opens the menu that moves the view."))}${iconButton("panelRightClose", "Fold Cards (Ctrl+Shift+5)", "data-fold-cards")}</span></header>
        <div class="scroll">${["you", "work", "ready", "inbox"].map(section).join("")}</div></section></div></aside>`;
    }

    return { topbar, tree, left, right, statusbar, room, cardsView, sessionOf, cardOf, firstWaiting };
  };
})();
