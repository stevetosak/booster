/* booster, the Board's groups: the Board as it is now, and the ways to set its groups apart. Each way
   takes the same view (model.js) and gives the HTML of the Board's scrolling part. The Board as it is
   now has the page's own markup (frontend/src/BoardPage.tsx and AgentsBand.tsx), so the page's styles draw it. */
(() => {
  "use strict";

  window.boardWays = ({ esc, ic, plural }) => {
    const mark = (state) => `<span class="state ${state}"></span>`;
    const say = (text) => `data-say="${esc(text)}"`;
    const toggle = (kind, key, open) => `type="button" data-${kind}="${esc(key)}" aria-expanded="${open}"`;
    const button = (cls, attrs, body) => `<button class="${cls}" type="button" ${attrs}>${body}</button>`;

    // -------------------------------------------------------------- What every way shows the same

    const deferredList = (items) =>
      `<ul class="items">${items.map((d) => `<li><span>${esc(d.summary)}</span>${d.condition ? `<span class="cond">when: ${esc(d.condition)}</span>` : ""}<span class="when">${d.created}</span></li>`).join("")}</ul>`;

    const deferredButton = (b, ui, cls = "more meta") =>
      b.deferred.length ? `<button class="${cls}" ${toggle("deferred", b.name, ui.deferred.has(b.name))}>${plural(b.deferred.length, "deferred item", "deferred items")}</button>` : "";

    const faultsOf = (b) => b.faults.map((f) => `<p class="fault">${esc(f)}</p>`).join("");
    const opened = (b, ui) => (ui.open.has(b.name) ? b.all : b.lines);
    const moreButton = (b, ui) => (b.more ? `<button class="more" ${toggle("more", b.name, ui.open.has(b.name))}>${ui.open.has(b.name) ? "Fold" : b.more}</button>` : "");
    const nameButton = (b, cls = "proj") => button(cls, `title="Open the Project" ${say(`Opens the Project ${b.name}.`)}`, esc(b.name));

    const meter = (l) => (l.steps ? `<span class="mini" style="--p:${Math.round((100 * l.steps.done) / l.steps.total)}%"><i></i></span>` : "<span></span>");
    const steps = (l) => `<span class="num">${l.steps ? `${l.steps.done} of ${l.steps.total}` : ""}</span>`;
    const planTitle = (l) => `<span class="pt${l.plan ? "" : " none"}">${esc(l.title)}</span>`;

    /** A line of a Project, as today: the Plan, its meter and steps, then the Task with its mark. */
    const projectLine = (l) =>
      button("prow", `title="${esc(l.tip)}" ${say(l.goes)}`,
        planTitle(l) + meter(l) + steps(l) +
          (l.task ? `<span class="ptask">${mark(l.state)}<span class="tt">${esc(l.task.goal)}</span><span class="when">${l.when}</span></span>` : `<span class="ptask none">no Task</span>`));

    const projectLines = (b, ui) => `<ul>${opened(b, ui).map((l) => `<li>${projectLine(l)}</li>`).join("")}</ul>`;

    const tile = (t) =>
      button(`ntile ${t.state}`, `title="Go to the session" ${say(`Goes to the session “${t.session}”.`)}`,
        `<span class="np">${esc(t.place)}</span><span class="nt">${mark(t.state)}<span class="tt">${esc(t.title)}</span></span>${t.line ? `<span class="last">${esc(t.line)}</span>` : ""}`);

    const tilesOf = (v) => (v.tiles.length ? `<div class="now-strip">${v.tiles.map(tile).join("")}</div>` : `<p class="now-none">No agent works or waits now.</p>`);

    const sessionMark = (m) =>
      button("mk", `title="${esc(m.tip)}\nGo to the session" ${say(`Goes to the session “${m.title}”.`)}`, `${mark(m.state)}${m.role ? `<b>${m.role}</b>` : ""}${esc(m.place)}`);
    const sessionMarks = (h) => `<div class="marks">${h.marks.map(sessionMark).join("") || `<span class="ag-none">no session</span>`}</div>`;

    const threadAttrs = (t) => `title="${esc(`${t.summary}\n${t.id}`)}" ${say(t.target ? `Goes to the session whose move it is: “${t.target}”.` : "No live session has the move.")}`;
    const route = (t) => `<span class="route">${t.from}<i>→</i>${t.to}</span>`;

    const restOf = (v, ui) => {
      const lists = [
        ...v.rest.deferred.map((d) => ({ key: d.project, label: `${d.project} has ${plural(d.items.length, "deferred item", "deferred items")}.`, items: d.items })),
        ...(v.rest.personal.length ? [{ key: " personal", label: `${plural(v.rest.personal.length, "personal deferred item", "personal deferred items")}.`, items: v.rest.personal }] : []),
      ];
      const { quiet } = v.rest;
      if (lists.length + quiet.length === 0) return "";
      const shown = lists.find((l) => l.key === ui.rest);
      const names = quiet.length > 1 ? `${quiet.slice(0, -1).join(", ")} and ${quiet.at(-1)}` : quiet[0];
      return `<p class="board-rest">${lists.map((l) => `<button class="more" ${toggle("rest", l.key, l === shown)}>${esc(l.label)}</button>`).join("")}${quiet.length ? `Nothing open in ${names}.` : ""}</p>${shown ? deferredList(shown.items) : ""}`;
    };

    // -------------------------------------------------------------- The Board as it is now

    const todayThread = (t) =>
      button(`ag-row thr${t.yours ? " yours" : ""}`, threadAttrs(t),
        `${route(t)}<span class="tt">${esc(t.summary)}</span><span class="ag-pill${t.yours ? " yours" : ""}">${t.status}</span><span class="last">${esc(t.last)}</span><span class="when">${t.age}</span>`);

    const todayHead = (h) =>
      `<section class="ag-head${h.waits ? " yours" : ""}"><div class="top"><span class="ag-name">${h.name}</span><span class="ag-meta">${plural(h.threads, "thread", "threads")}</span></div><span class="ag-meta">${esc(h.meta)}</span>${sessionMarks(h)}</section>`;

    const threadsNone = `<p class="ag-none">No live request thread.</p>`;

    const now = (v, ui) =>
      (v.band
        ? `<h3>Agents</h3><div class="agents-band"><div class="ag-strip">${v.band.heads.map(todayHead).join("")}</div><div class="ag-threads"><p class="ag-sub">Threads</p>${v.band.lines.map(todayThread).join("") || threadsNone}</div></div>`
        : "") +
      `<h3>Now</h3>${tilesOf(v)}` +
      (v.blocks.length
        ? `<div class="plists">${v.blocks
            .map((b) => `<section class="plist" aria-current="${b.current}"><header>${nameButton(b)}${deferredButton(b, ui)}</header>${faultsOf(b)}${ui.deferred.has(b.name) ? deferredList(b.deferred) : ""}${projectLines(b, ui)}${moreButton(b, ui)}</section>`)
            .join("")}</div>`
        : "") +
      restOf(v, ui);

    // -------------------------------------------------------------- What the ways share: one trailing word, no pill but the amber one

    const headEnd = (h) => `${h.waits ? `<span class="bg-waits">waits</span>` : ""}<span class="bg-end">${plural(h.threads, "thread", "threads")}</span>`;
    const status = (t) => (t.yours ? `<span class="bg-waits">waits for you</span>` : `<span class="bg-status">${t.status}</span>`);
    const thread = (t, lead = "") => button(`bg-thread${t.yours ? " waits" : ""}`, threadAttrs(t), `${lead}${route(t)}<span class="tt">${esc(t.summary)}</span>${status(t)}<span class="last">${esc(t.last)}</span><span class="when">${t.age}</span>`);

    // -------------------------------------------------------------- 1, Spine

    /** A station: a session's mark on the line, or a short branch where nothing runs. */
    const station = (state) => (state === "none" ? `<span class="bg-stub"></span>` : mark(state));
    const line = (cls, head, body) => `<section class="bg-line ${cls}"><header>${head}</header><div class="bg-stops">${body}</div></section>`;

    const spineHead = (h) =>
      line("head", `<span class="bg-name">${h.name}</span>${headEnd(h)}`,
        `<p class="bg-owns">${esc(h.meta)}</p>` +
          (h.marks.map((m) => button("bg-stop", `title="${esc(m.tip)}\nGo to the session" ${say(`Goes to the session “${m.title}”.`)}`, `${station(m.state)}<span class="tt">${m.role ? `<b>${m.role}</b> ` : ""}${esc(m.place)}</span>`)).join("") || `<p class="bg-owns none">${station("none")}no session</p>`));

    const spineNow = (t) =>
      button(`bg-stop now ${t.state}`, `title="Go to the session" ${say(`Goes to the session “${t.session}”.`)}`, `${station(t.state)}<span class="place">${esc(t.place)}</span><span class="tt">${esc(t.title)}</span><span class="last">${esc(t.line)}</span>`);

    const spineLine = (l) =>
      button("bg-stop plan", `title="${esc(l.tip)}" ${say(l.goes)}`,
        `${station(l.state)}${l.first ? planTitle(l) : `<span class="pt none">same Plan</span>`}${meter(l)}${steps(l)}${l.task ? `<span class="bg-task"><span class="tt">${esc(l.task.goal)}</span><span class="when">${l.when}</span></span>` : `<span class="tt none">no Task</span>`}`);

    const zone = (body) => `<section class="bg-zone">${body}</section>`;

    const spine = (v, ui) =>
      `<div class="bg-spine">` +
      (v.band ? zone(`<h3>Agents</h3><div class="bg-heads">${v.band.heads.map(spineHead).join("")}</div>`) : "") +
      // Side by side in a wide window, as the Agents are.
      `<div class="bg-pair">` +
      (v.band ? zone(line("threads", `<span class="bg-name">Threads</span>`, v.band.lines.map((t) => thread(t, station("none"))).join("") || `<p class="bg-owns none">${station("none")}No live request thread.</p>`)) : "") +
      zone(line("", `<span class="bg-name">Now</span>`, v.tiles.map(spineNow).join("") || `<p class="bg-owns none">${station("none")}No agent works or waits now.</p>`)) +
      `</div>` +
      (v.blocks.length
        ? `<section class="bg-zone">${v.blocks
            .map((b) =>
              line(b.current ? "current" : "", `${nameButton(b, "bg-name")}${deferredButton(b, ui, "bg-end")}`,
                `${faultsOf(b)}${ui.deferred.has(b.name) ? deferredList(b.deferred) : ""}${opened(b, ui).map(spineLine).join("")}`) + moreButton(b, ui))
            .join("")}</section>`
        : "") +
      `${restOf(v, ui)}</div>`;

    // -------------------------------------------------------------- 2, Margin

    const beside = (name, under, body, cls = "") => `<section class="bg-beside ${cls}"><header>${name}${under}</header><div class="bg-body">${body}</div></section>`;
    const plainName = (text) => `<h3 class="bg-name">${text}</h3>`;
    const plainHead = (h) => `<section class="bg-head"><div class="top"><span class="bg-agent">${h.name}</span>${headEnd(h)}</div><span class="ag-meta">${esc(h.meta)}</span>${sessionMarks(h)}</section>`;

    const margin = (v, ui) =>
      `<div class="bg-margin">` +
      (v.band
        ? beside(plainName("Agents"), "", `<div class="bg-heads">${v.band.heads.map(plainHead).join("")}</div>`) +
          beside(plainName("Threads"), "", v.band.lines.map((t) => thread(t)).join("") || threadsNone, "same")
        : "") +
      beside(plainName("Now"), "", tilesOf(v)) +
      v.blocks
        .map((b) => beside(nameButton(b, "bg-name"), deferredButton(b, ui, "bg-end"), `${faultsOf(b)}${ui.deferred.has(b.name) ? deferredList(b.deferred) : ""}${projectLines(b, ui)}${moreButton(b, ui)}`, b.current ? "current" : ""))
        .join("") +
      `${restOf(v, ui)}</div>`;

    // -------------------------------------------------------------- 3, Bars

    const counts = (states) =>
      ["waiting", "working", "idle"]
        .map((s) => [s, states.filter((x) => x === s).length])
        .filter(([, n]) => n)
        .map(([s, n]) => `<span class="bg-count">${mark(s)}${n}</span>`)
        .join("");

    function bar(key, name, sum, end, body, ui, cls = "") {
      const open = !ui.folded.has(key);
      return `<section class="bg-group ${cls}"><header><button class="bg-fold" ${toggle("fold", key, open)} title="${open ? "Fold" : "Open"} ${esc(key)}">${ic(open ? "chevronDown" : "chevronRight")}<span class="visually-hidden">${open ? "Fold" : "Open"} ${esc(key)}</span></button>${name}<span class="bg-sum">${sum}</span>${end}</header>${open ? `<div class="bg-body">${body}</div>` : ""}</section>`;
    }

    const bars = (v, ui) => {
      const states = v.band?.heads.flatMap((h) => h.marks.map((m) => m.state)) ?? [];
      const held = v.band?.lines.filter((t) => t.yours).length ?? 0;
      return (
        `<div class="bg-bars">` +
        (v.band
          ? bar("Agents", plainName("Agents"), counts(states), "", `<div class="bg-heads">${v.band.heads.map(plainHead).join("")}</div>`, ui) +
            bar("Threads", plainName("Threads"), `<span>${v.band.lines.length} live</span>`, held ? `<span class="bg-waits">${plural(held, "waits", "wait")}</span>` : "", v.band.lines.map((t) => thread(t)).join("") || threadsNone, ui)
          : "") +
        bar("Now", plainName("Now"), counts(v.tiles.map((t) => t.state)), "", tilesOf(v), ui) +
        v.blocks
          .map((b) => {
            const tasks = b.all.filter((l) => l.task).length;
            const sum = `${counts(b.all.map((l) => l.state))}<span>${tasks ? plural(tasks, "Task", "Tasks") : "no Task"}</span>`;
            return bar(b.name, nameButton(b, "bg-name"), sum, deferredButton(b, ui, "bg-end"), `${faultsOf(b)}${ui.deferred.has(b.name) ? deferredList(b.deferred) : ""}${projectLines(b, ui)}${moreButton(b, ui)}`, ui, b.current ? "current" : "");
          })
          .join("") +
        `${restOf(v, ui)}</div>`
      );
    };

    // -------------------------------------------------------------- 4, Two columns

    const sides = (v, ui) =>
      `<div class="bg-sides"><div class="bg-who" data-scroll="who">` +
      (v.band
        ? `<section><h3>Agents</h3>${v.band.heads.map(plainHead).join("")}</section><section><h3>Threads</h3>${v.band.lines.map((t) => thread(t)).join("") || threadsNone}</section>`
        : "") +
      `<section><h3>Now</h3>${v.tiles.map(tile).join("") || `<p class="now-none">No agent works or waits now.</p>`}</section></div>` +
      `<div class="bg-where" data-scroll="where">${v.blocks
        .map((b) => `<section class="bg-block${b.current ? " current" : ""}"><header>${nameButton(b, "bg-name")}${deferredButton(b, ui, "bg-end")}</header>${faultsOf(b)}${ui.deferred.has(b.name) ? deferredList(b.deferred) : ""}${projectLines(b, ui)}${moreButton(b, ui)}</section>`)
        .join("")}${restOf(v, ui)}</div></div>`;

    return { now, spine, margin, bars, sides };
  };
})();
