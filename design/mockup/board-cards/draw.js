/* booster, the Board of cards: the HTML of the Board, of a group and a card in its column, and of the card that opens. */
(() => {
  "use strict";

  window.cardsDraw = ({ esc, ic, model, marks }) => {
    const cls = (...names) => names.filter(Boolean).join(" ");
    const { plural } = model;

    /** A Project's mark, the same wherever the Project shows; its name is on hover. */
    function tile(project) {
      if (!marks[project]) return ""; // an Agent with no Project here
      const { letters, colour } = marks[project];
      const { tone, h, c } = window.cardsColours[colour];
      return `<span class="cb-tile ${tone}" style="--h:${h};--c:${c}" title="${esc(project)}" role="img" aria-label="${esc(project)}">${esc(letters)}</span>`;
    }
    /** The marks of several Projects, the first two and a number. */
    const tiles = (names) => `<span class="cb-tiles">${names.slice(0, 2).map(tile).join("")}${names.length > 2 ? `<span class="cb-age" title="${esc(names.slice(2).join(", "))}">+${names.length - 2}</span>` : ""}</span>`;

    const button = (act, text, title, kind = "btn sm", icon = "") => `<button class="${kind}" type="button" data-act="${act}" title="${esc(title)}">${icon && ic(icon)}${text}</button>`;
    const iconButton = (act, icon, title) => `<button class="icon-btn" type="button" data-act="${act}" title="${esc(title)}">${ic(icon)}<span class="visually-hidden">${esc(title)}</span></button>`;

    // -------------------------------------------------------------- What a session does, in words

    const span = (min) => (min < 1 ? "now" : min < 60 ? `${min} min` : min < 2880 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} days`);
    function doingOf(c) {
      const s = model.sessionOf(c);
      if (!s) return { state: "off", text: "No session runs" };
      if (s.state === "idle") return { state: "idle", text: `Stopped, ${s.since < 1 ? "just now" : `${span(s.since)} ago`}`, title: "Its turn ended with no question and no result" };
      return { state: s.state, text: c.task.doing, age: span(s.since) };
    }

    // -------------------------------------------------------------- A card in its column

    /** Whose it is, by the Project's mark; with one Project on the Board no card says it again. */
    const ownerOf = (c, ui) => (ui.project ? "" : tiles(model.projectsOf([c])));
    const side = (c, ui, when) => `<span class="cb-side">${ownerOf(c, ui)}${when}</span>`;
    const age = (when) => (when ? `<span class="cb-age">${when}</span>` : "");
    /** The last line of a card; none where it would be empty. */
    const foot = (c, ui, when, more = "") => (ownerOf(c, ui) || when || more ? `<div class="cb-foot">${ownerOf(c, ui)}${age(when)}${more}</div>` : "");
    const steps = (plan) => `<span class="use-meter"><i style="width:${(100 * plan.done) / plan.steps.length}%"></i></span>${plan.done} of ${plural(plan.steps.length, "step", "steps")}`;
    const notesOf = (c) => plural(c.notes.length, "note", "notes");

    /** The second line of a card that says more than its name: what an agent found, or how many notes it holds. Then the name has one line, so every card of Inbox is as high as the next. */
    function aside(c) {
      const line = (icon, text, kind = "") => `<p class="cb-aside ${kind}">${ic(icon)}<span>${esc(text)}</span></p>`;
      if (c.mark) return c.mark.kind === "built" ? line("built", `Built: ${c.mark.proof}`, "found") : line("copy", `Same as “${model.nameOf(model.find(c.mark.of))}”`, "found");
      if (c.plan) return line("plan", `Plan, ${plural(c.plan.steps.length, "step", "steps")}${c.notes.length > 1 ? `, from ${notesOf(c)}` : ""}`);
      if (c.merged) return line("merge", `${c.merged} cards as one${c.wantsPlan ? " Plan" : ""}`);
      return "";
    }

    /** A topic's Plan in Ready: how much it is, and its first steps by name. */
    function planBody(c) {
      const [shown, more] = [c.plan.steps.slice(0, 3), c.plan.steps.length - 3];
      return `<p class="cb-aside">${ic("plan")}<span>Plan, ${plural(c.plan.steps.length, "step", "steps")}, ${notesOf(c)}</span></p><ol class="cb-first">${shown.map((s) => `<li><span>${esc(s)}</span></li>`).join("")}</ol>${more > 0 ? `<p class="cb-more">and ${more} more</p>` : ""}`;
    }

    const body = {
      inbox: (c, ui) => {
        const text = model.isRaw(c) ? (c.named ? `<b>${esc(c.named)}</b> ${esc(c.notes[0].text)}` : esc(c.notes[0].text)) : esc(c.title);
        const more = aside(c);
        const end = c.mark ? `<button class="cb-close" type="button" data-act="confirm" title="Yes: it goes to Done, and its words stay. Open the card to keep it.">Close it</button>` : age(model.age(model.written(c)));
        return `<div class="cb-top ${more && "short"}"><div class="cb-text"><p class="cb-name">${text}</p>${more}</div>${side(c, ui, end)}</div>`;
      },
      ready: (c, ui, i) => `<div class="cb-top"><span class="cb-turn">${i + 1}</span><p class="cb-name">${esc(model.nameOf(c))}</p></div>${c.cards ? planBody(c) : `<p class="cb-more">${c.done ? esc(c.done) : "Raw: an agent gives it a goal and a Done when before it starts."}</p>`}${foot(c, ui, c.plan && !c.cards ? `Plan, ${plural(c.plan.steps.length, "step", "steps")}` : "")}`,
      work: (c, ui) => {
        const now = doingOf(c);
        return `<p class="cb-name">${esc(c.title)}</p><p class="cb-now" title="${esc(now.title ?? "")}"><span class="state ${now.state}"></span><span class="t">${esc(now.text)}</span></p>
          ${c.plan ? `<p class="cb-more steps">${steps(c.plan)}</p>` : ""}${foot(c, ui, now.age ? `for ${now.age}`.replace("for now", "just now") : "", now.state === "off" ? "" : iconButton("session", "squareTerminal", "Go to its session (Ctrl+Enter)"))}`;
      },
      you: (c, ui) => {
        const at = (c.ask ?? c.result).at;
        const what = c.ask ? `<p class="cb-says">${esc(c.ask.text)}</p>${c.ask.code ? `<code class="cb-code">${esc(c.ask.code)}</code>` : ""}` : `<p class="cb-says">${c.result.holds ? "" : '<b class="unmet">Its Done when does not hold yet.</b> '}${esc(c.result.text)}</p>`;
        const acts = c.ask ? button("answer", "Answer", "Goes to its session, where the question is open (Ctrl+Enter)") : `${button("accept", "Accept", "The card goes to Done (Alt+Shift+Right)")}${button("back", "Send back", "Say what is missing; the agent gets it as its next prompt")}`;
        return `<div class="cb-top">${c.ask ? '<span class="state waiting"></span>' : ic("inbox")}<p class="cb-name">${esc(c.title)}</p></div>${what}<div class="cb-acts">${acts}<span class="cb-from">${ownerOf(c, ui)}${age(model.age(at))}</span></div>`;
      },
      done: (c, ui) => `<div class="cb-top"><p class="cb-name">${esc(c.title ?? model.nameOf(c))}</p>${ownerOf(c, ui)}</div><p class="cb-end" title="${esc(c.ended.text)}">${ic({ duplicate: "copy", built: "built" }[c.ended.how] ?? "check")}<span>${esc(c.ended.text)}</span><span class="cb-age">${model.age(c.ended.at)}</span></p>`,
    };

    function card(c, ui, i) {
      const picked = ui.picked.includes(c.id);
      return `<div class="${cls("cb-card", c.at, model.isRaw(c) ? "raw" : "shaped", c.merged > 1 && "stack", picked && "picked", (ui.open === c.id || ui.menu?.id === c.id) && "open", ui.landed.includes(c.id) && "landed", model.mayGo(c).length === 0 && "fixed")}" data-id="${c.id}" role="option" aria-selected="${picked}" tabindex="${ui.focus === c.id ? 0 : -1}" aria-label="${esc(`${c.project}: ${model.nameOf(c)}`)}">${body[c.at](c, ui, i)}</div>`;
    }

    // -------------------------------------------------------------- A group of Inbox: one row, and its cards when it is open

    const narrowed = (ui) => !!(ui.project || ui.query.trim());
    /** With a filter each group with a hit is open, or closed where they would not fit; a click turns one over. */
    const isOpen = (g, ui) => (narrowed(ui) ? ui.hitsOpen !== ui.flipped.includes(g.id) : ui.groups.includes(g.id));

    const rowTitles = {
      topic: (g) => (g.yours ? "You gave it this name, so the agent keeps it" : "A topic that the agent made; rename it with F2, and the agent keeps your name"),
      new: () => "What you wrote since the last sort. An agent sorts it some minutes after your last note, and starts nothing",
      close: () => "An agent found that these are done already. They close when you say so",
      later: () => "Not for now: an agent puts a card here only where its words or the Project's Plan say so",
    };
    function rowEnd(g, ui) {
      if (g.kind === "close") return `<button class="cb-close" type="button" data-act="closeall" title="Yes to each: they go to Done, and their words stay">${g.cards.length < g.all ? `Close ${g.cards.length}` : "Close all"}</button>`;
      return `<span class="cb-side">${g.kind === "topic" && !ui.project ? tiles(model.projectsOf(g.cards)) : ""}${g.kind === "topic" ? age(model.age(new Date(g.newest))) : ""}</span>`;
    }
    function group(g, ui) {
      const open = isOpen(g, ui);
      const name = ui.renames === g.id ? `<input class="name-field" type="text" data-field="topic" value="${esc(g.name)}" maxlength="60" spellcheck="false" autocomplete="off" aria-label="The topic's name">` : `<b>${esc(g.name)}</b>`;
      const n = g.cards.length < g.all ? `${g.cards.length} of ${g.all}` : g.all;
      return `<section class="${cls("cb-group", g.kind, open && "open", ui.opened === g.id && "opening")}" data-group="${g.id}" aria-label="${esc(g.name)}">
        <div class="${cls("cb-row", ui.menu?.row === g.id && "lit", ui.landed.includes(g.id) && "landed")}" data-row="${g.id}" role="button" aria-expanded="${open}" tabindex="${ui.focus === `row:${g.id}` ? 0 : -1}" title="${esc(rowTitles[g.kind](g))}">${ic("chevronRight")}<div class="cb-text"><p class="cb-gname">${name}<span class="n">${n}</span></p>${g.about ? `<p class="cb-about">${esc(g.about)}</p>` : ""}</div>${rowEnd(g, ui)}</div>
        ${open ? `<div class="cb-in" role="listbox" aria-label="${esc(g.name)}">${g.cards.map((c) => card(c, ui)).join("")}</div>` : ""}</section>`;
    }

    // -------------------------------------------------------------- The columns

    const head = (col, list) =>
      `<header class="cb-head"><h3>${col.title}<span class="n">${list.length || ""}</span></h3>${col.id === "inbox" ? iconButton("new", "plus", "Write a note (Ctrl+Shift+N)") : ""}<span class="sub">${model.about(col.id, list) || "&nbsp;"}</span></header>`;
    const none = (col, ui) => `<p class="cb-none">${narrowed(ui) ? "No card names it." : col.fills}</p>`;

    function inboxList(col, ui) {
      const groups = model.groups(ui);
      const settled = !narrowed(ui) && groups.every((g) => g.kind === "later") && model.about("inbox", []);
      const said = groups.length && !settled ? "" : settled ? `<p class="cb-none">Nothing to sort, and nothing to choose from. A new note lands here, and an agent finds its topic some minutes later.</p>` : none(col, ui);
      return `<div class="cb-list" data-drop="inbox" role="group" aria-label="${col.title}">${said}${groups.map((g) => (g.kind === "card" ? card(g.cards[0], ui) : group(g, ui))).join("")}</div>`;
    }
    const listOf = (col, list, ui) => `<div class="cb-list" data-drop="${col.id}" role="listbox" aria-label="${col.title}">${list.length ? list.map((c, i) => card(c, ui, i)).join("") : none(col, ui)}</div>`;

    function column(col, ui) {
      const list = model.inColumn(col.id, ui);
      return `<section class="cb-col ${col.id}" data-col="${col.id}" aria-label="${col.title}">${head(col, list)}${col.id === "inbox" ? inboxList(col, ui) : listOf(col, list, ui)}</section>`;
    }

    function board(ui) {
      const [inbox, ...rest] = model.columns.map((col) => column(col, ui));
      return `<div class="cb-cols">${inbox}<div class="cb-rest">${rest.join("")}</div></div>`;
    }

    // -------------------------------------------------------------- The card that opens

    const part = (title, html) => (html ? `<h4>${title}</h4>${html}` : "");
    const quote = (n, kind = "") => `<blockquote class="cb-words ${kind}"><p>${esc(n.text)}</p><footer>${model.dayAndTime(n.written)}${n.context ? `, with ${esc(n.context)} on the screen` : ""}</footer></blockquote>`;
    const words = (c) => part(c.notes.length > 1 ? `Your words, ${c.notes.length} notes` : "Your words", c.notes.map((n) => quote(n)).join(""));
    const list = (items, from = 0) => `<ol class="cb-steps">${items.map((s, i) => `<li class="${i < from ? "past" : ""}">${esc(s)}</li>`).join("")}</ol>`;
    /** The steps of a topic's Plan: each is a card, with what says that it is finished and the words it came from. */
    function stepCard(s, plan) {
      const other = s.project === plan.project ? "" : tile(s.project);
      const says = [s.done && `Done when: ${s.done}`, s.plan && `${plural(s.plan.steps.length, "step", "steps")} of its own.`, !s.done && !s.plan && "Raw: an agent writes its Done when before it starts."].filter(Boolean);
      const name = model.isRaw(s) && !s.named && s.notes.length === 1 ? other : `<p class="cb-step">${esc(model.nameOf(s))}${other}</p>`; // a raw note is its own name
      return `${name}${s.notes.map((n) => quote(n)).join("")}${says.map((text) => `<p class="dim">${esc(text)}</p>`).join("")}`;
    }
    const stepCards = (c) => `<ol class="cb-steps whole">${c.cards.map((s, i) => `<li class="${i < c.plan.done ? "past" : ""}">${stepCard(s, c)}</li>`).join("")}</ol>`;

    /** What stands over the goal: what the card needs from the Operator now, or where its work is. */
    function lead(c) {
      if (c.mark) return `<div class="cb-lead">${ic(c.mark.kind === "built" ? "built" : "copy")}<p>${esc(c.mark.text)}${c.mark.proof ? ` <span class="dim">${esc(c.mark.proof)}</span>` : ""}${c.mark.of ? ` <button class="cb-link" type="button" data-act="twin">Show that card</button>` : ""}</p></div>`;
      if (c.ask) return `<div class="cb-lead asks"><span class="state waiting"></span><div><p>${esc(c.ask.text)}</p>${c.ask.code ? `<code class="cb-code">${esc(c.ask.code)}</code>` : ""}${c.ask.options ? `<ul>${c.ask.options.map((o) => `<li>${esc(o)}</li>`).join("")}</ul>` : ""}</div></div>`;
      if (c.result) return `<div class="cb-lead">${ic("inbox")}<div><p>${esc(c.result.text)}</p><p class="${c.result.holds ? "met" : "unmet"}">${c.result.holds ? "Its Done when holds." : "Its Done when does not hold yet."} <span class="dim">${esc(c.result.proof)}</span></p></div></div>`;
      if (c.ended) return `<div class="cb-lead">${ic({ duplicate: "copy", built: "built" }[c.ended.how] ?? "check")}<p>${esc(c.ended.text)} <span class="dim">${model.dayAndTime(c.ended.at)}</span></p></div>`;
      if (c.at === "work") {
        const now = doingOf(c);
        return `<div class="cb-lead"><span class="state ${now.state}"></span><div><p>${esc(now.text)}${now.age ? ` <span class="dim">for ${now.age}</span>` : ""}</p>${now.title ? `<p class="dim">${now.title}.</p>` : ""}${c.back ? `<p class="dim">You sent it back: ${esc(c.back)}</p>` : ""}</div></div>`;
      }
      if (c.cards) return `<div class="cb-lead">${ic("plan")}<p>The whole topic is one Plan. An agent puts its steps in order and writes the Plan before it starts the first.</p></div>`;
      return "";
    }

    /** The ways out of a card, the first one in the accent. */
    function ways(c) {
      const main = (act, text, title, icon) => button(act, text, title, "btn primary", icon);
      const plain = (act, text, title, icon) => button(act, text, title, "btn", icon);
      if (c.mark) return main("confirm", c.mark.kind === "built" ? "Close it, it is built" : "Close it as a duplicate", "The card goes to Done", "check") + plain("refuse", "Keep it", "It stays in Inbox as your note", "undo");
      if (c.at === "inbox") return main("ready", "Move to Ready", "Agents may start it (Alt+Shift+Right)", "arrowRight") + plain("edit", "Edit", "Change the title, the goal or the Done when", "pencil") + (c.later ? plain("now", "Out of Later", "Back to its topic (L)", "undo") : plain("later", "Later", "Not for now: it goes to the foot of Inbox (L)", "hourglass")) + plain("hand", "Done by hand", "No agent does it: the card goes to Done", "circleCheck");
      if (c.at === "ready") return main("inbox", c.cards ? "Back to Inbox as a topic" : "Back to Inbox", "No agent starts it (Alt+Shift+Left)", "undo") + (c.cards ? "" : plain("edit", "Edit", "Change the title, the goal or the Done when", "pencil"));
      if (c.ask) return main("answer", "Answer in its session", "The question is open there (Ctrl+Enter)", "squareTerminal");
      if (c.result) return main("accept", "Accept", "The card goes to Done (Alt+Shift+Right)", "check") + plain("back", "Send back", "Say what is missing", "reply") + (c.task.session ? plain("session", "Its session", "Go to its session (Ctrl+Enter)", "squareTerminal") : "");
      if (c.at === "work") return model.sessionOf(c) ? main("session", "Go to its session", "Ctrl+Enter", "squareTerminal") : main("session", "Start a session", "A new session in the Task's checkout", "squarePlus");
      return plain("putback", "Put it back in Inbox", "The card is open again", "undo");
    }

    function editor(c) {
      const field = (name, label, value, rows) => `<label><span>${label}</span><textarea data-field="${name}" rows="${rows}">${esc(value)}</textarea></label>`;
      if (model.isRaw(c)) return `<div class="cb-edit">${field("title", "Title", c.named ?? "", 1)}${c.notes.length === 1 ? field("text", "Your words", c.notes[0].text, 6) : ""}</div>${c.notes.length > 1 ? words(c) : ""}`;
      return `<div class="cb-edit">${field("title", "Title", c.title ?? c.named ?? "", 1)}${field("goal", "Goal", c.goal ?? "", 3)}${field("done", "Done when", c.done ?? "", 3)}</div>${words(c)}`;
    }

    /** The Project of a card by its mark and its name, as a button where it may change. */
    const projectOf = (project, asButton) => (asButton ? `<button class="cb-project" type="button" data-act="project" title="Change the Project">${tile(project)}${esc(project)}${ic("chevronDown")}</button>` : `<span class="cb-project">${tile(project)}${esc(project)}</span>`);

    /** Where a card stands: its column, and in Inbox its group, which the hand may change. */
    function standsIn(c, keeps) {
      if (c.at !== "inbox") return `<span class="dim">${model.columns.find((col) => col.id === c.at).title}</span>`;
      const name = { new: "New", close: "To close", later: "Later", alone: "On its own" }[model.groupOf(c)] ?? model.topicOf(c).name;
      return keeps && model.mayPlace(c) ? `<button class="cb-project cb-topic" type="button" data-act="topic" title="Move it to another topic (T)"><span>${esc(name)}</span>${ic("chevronDown")}</button>` : `<span class="dim cb-topic"><span>${esc(name)}</span></span>`;
    }

    /** The card whole; `keeps` is false while it only shows on hover, when it takes no click. */
    function full(c, { mode, keeps }) {
      const told = model.isRaw(c)
        ? c.notes.length > 1 ? words(c) : quote(c.notes[0], "whole")
        : `${lead(c)}${part("Goal", c.goal && `<p>${esc(c.goal)}</p>`)}${part("Done when", c.done && `<p>${esc(c.done)}</p>`)}${c.cards ? part(`The steps, ${c.plan.done} of ${c.plan.steps.length} done`, stepCards(c)) : c.plan ? part(`The Plan’s steps, ${c.plan.done} of ${c.plan.steps.length} done`, list(c.plan.steps, c.plan.done)) : ""}${c.task?.sections.length ? part("What was done", list(c.task.sections, 99)) : ""}${c.cards ? "" : words(c)}`;
      const back = `<div class="cb-edit"><label><span>What is missing? The agent gets it as its next prompt.</span><textarea data-field="back" rows="3"></textarea></label></div>`;
      const acts = mode === "edit" ? button("save", "Save", "Ctrl+Enter", "btn primary") + button("read", "Cancel", "Esc", "btn") : mode === "back" ? button("sendback", "Send it back", "Ctrl+Enter", "btn primary") + button("read", "Cancel", "Esc", "btn") : ways(c);
      const yours = c.placed && model.mayPlace(c) ? `<p class="cb-yours">You put it here, so the agent leaves it here.</p>` : "";
      return `<header><span class="cb-where">${projectOf(c.project, model.beforeWork(c) && !c.cards && keeps)}${standsIn(c, keeps)}${c.task ? `<span class="dim cb-task">Task ${esc(c.task.id)}</span>` : ""}</span>${keeps ? iconButton("close", "x", "Close (Esc)") : ""}</header>
        ${model.isRaw(c) && !c.named ? "" : `<h3>${esc(model.nameOf(c))}</h3>`}
        <div class="cb-body">${mode === "edit" ? editor(c) : `${told}${c.shaped && c.goal && c.at === "inbox" ? `<p class="dim">The Agent ${esc(c.shaped.by)} wrote the title, the goal and the Done when.</p>` : ""}${yours}`}${mode === "back" ? back : ""}</div>
        ${keeps ? `<div class="cb-ways">${acts}</div>` : `<p class="cb-hint">Click, or Enter, keeps it open</p>`}`;
    }

    // -------------------------------------------------------------- What a right click and a choice of several offer

    function menuOf(c) {
      const may = model.mayGo(c);
      const entries = [["open", "Open", "Enter"]];
      if (c.mark) entries.push(["confirm", c.mark.kind === "built" ? "Close it, it is built" : "Close it as a duplicate", ""], ["refuse", "Keep it", ""]);
      else if (may.includes("ready") && c.at !== "ready") entries.push(["ready", "Move to Ready", "Alt+Shift+Right"]);
      if (model.mayPlace(c)) entries.push(["topic", "Move to a topic", "T"], c.later ? ["now", "Out of Later", "L"] : ["later", "Later", "L"]);
      if (c.at === "ready") entries.push(["up", "Start it sooner", "Alt+Shift+Up"], ["down", "Start it later", "Alt+Shift+Down"], ["inbox", c.cards ? "Back to Inbox as a topic" : "Back to Inbox", "Alt+Shift+Left"]);
      if (c.result) entries.push(["accept", "Accept", "Alt+Shift+Right"], ["back", "Send back", ""]);
      if (c.task?.session) entries.push(["session", c.ask ? "Answer in its session" : "Go to its session", "Ctrl+Enter"]);
      if (model.beforeWork(c) && !c.cards) entries.push(["edit", "Edit", ""], ["pick", "Pick it with others", "Space"], ["hand", "Done by hand", ""]);
      if (c.at === "done") entries.push(["putback", "Put it back in Inbox", ""]);
      return entries;
    }

    /** The menu of a group's row. */
    function rowMenuOf(g, ui) {
      const entries = [["flip", isOpen(g, ui) ? "Close the group" : "Open it", "Enter"]];
      if (g.kind === "topic") entries.push(["planready", "Move to Ready as one Plan", "Alt+Shift+Right"], ["rename", "Rename", "F2"], ["topic", "Move its cards to another topic", "T"], ["later", "Later, all of it", "L"]);
      if (g.kind === "new") entries.push(["sortnow", "Sort them now", ""]);
      if (g.kind === "close") entries.push(["closeall", "Close all of them", ""]);
      return entries;
    }

    function pickBar(ids) {
      const may = model.mayMerge(ids);
      const why = ids.length < 2 ? "Pick a second card first" : "One card has one Project, and these are of several";
      const marked = ids.every((id) => model.find(id).mark);
      const wide = (act, text, title, icon, off) => `<button class="btn ${act === "merge" && !marked ? "primary" : ""}" type="button" data-act="${act}" title="${esc(off ? why : title)}" ${off ? "disabled" : ""}>${ic(icon)}${text}</button>`;
      const others = [wide("merge", "Merge into one card", "Every note stays, and an agent gives the card one title and goal", "merge", !may), wide("plan", "Make one Plan", "One card; an agent writes the Plan and its steps", "plan", !may), ids.every((id) => model.mayPlace(model.find(id))) && wide("topicall", "Move to a topic", "They stand together in Inbox (T)", "folder"), wide("readyall", "Move to Ready", "Agents may start them (Alt+Shift+Right)", "arrowRight")];
      return `<div class="cb-picked" role="status"><strong>${plural(ids.length, "card", "cards")} picked</strong>
        ${marked ? wide("confirmall", "Close them", "Each goes to Done as what the agent found", "check") : others.filter(Boolean).join("")}
        <button class="btn" type="button" data-act="unpick">Clear <kbd>Esc</kbd></button></div>`;
    }

    return { board, full, menuOf, rowMenuOf, pickBar, doingOf, tile, tiles, isOpen, projectOf };
  };
})();
