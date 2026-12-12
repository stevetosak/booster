/* booster, the Board as the big picture: the HTML of the Board's scrolling part, from the view of model.js. */
(() => {
  "use strict";

  window.boardDraw = ({ esc, ic, plural, limits }) => {
    const cls = (...names) => names.filter(Boolean).join(" ");
    const toggle = (key, open, text, title = "") => `<button class="ov-more" type="button" data-more="${esc(key)}" aria-expanded="${open}" ${title && `title="${esc(title)}"`}>${text}</button>`;
    const taskButton = (project, t, body) => `<button class="ov-line" type="button" data-card="${esc(`${project}/${t.id}`)}" title="What this Task is about">${body}</button>`;
    const mark = (state) => (state === "none" ? '<span class="ov-dot"></span>' : `<span class="state ${state}"></span>`);

    function headings(v) {
      const head = (name, title, note) => `<div class="ov-head ${name}"><h3>${title}</h3><span>${note}</span></div>`;
      const { done, tasks, plans, later, deferred } = v.totals;
      return `<div class="ov-cols ov-heads"><div class="ov-head name"></div>${head("done", "Done", `${plural(done, "Task", "Tasks")} since ${v.from}`)}${head("now", "Now", `${plural(plans, "Plan", "Plans")} under way, ${plural(tasks, "open Task", "open Tasks")}`)}${head("next", "Next", `${plural(later, "Plan", "Plans")} not begun, ${deferred} deferred`)}</div>`;
    }

    // -------------------------------------------------------------- Done

    /** Fourteen days, one bar each, on one scale for every Project, so a stop and a push both show. */
    const pace = (r, v) =>
      `<div class="ov-pace"><div role="img" aria-label="${plural(r.done.tasks.length, "Task", "Tasks")} closed since ${v.from}">${r.done.perDay
        .map((n, i) => `<i class="${cls(n === 0 && "none")}" style="--h:${n / v.most}" title="${v.dayName(i)}: ${plural(n, "Task", "Tasks")}"></i>`)
        .join("")}</div><span class="d">${r.done.tasks.length} done</span></div>`;

    function done(r, v, ui, full) {
      if (r.done.tasks.length === 0) return `<div class="ov-done"><p class="ov-none">Nothing since ${v.from}</p></div>`;
      const key = `done ${r.name}`;
      const all = v.filtered || ui.open.has(key);
      const plans = full ? r.done.plans : r.done.plans.slice(0, 1);
      const room = full ? limits.full.done : limits.short.done - plans.length;
      let day = "";
      const line = (t) => {
        const label = t.day === day ? "" : t.day;
        day = t.day;
        return `<li>${taskButton(r.name, t, `<span class="t">${esc(t.name)}</span>`)}<span class="d">${label}</span></li>`;
      };
      const hidden = r.done.tasks.length - room;
      return `<div class="ov-done">${pace(r, v)}${plans.map((p) => `<p class="ov-plan-done">${ic("check")}<span class="t">${esc(p)}</span><span class="d">Plan finished</span></p>`).join("")}<ul>${(all ? r.done.tasks : r.done.tasks.slice(0, room)).map(line).join("")}</ul>${full && !v.filtered && hidden > 0 ? toggle(key, all, all ? "Show the last ones" : `${hidden} more`) : ""}</div>`;
    }

    // -------------------------------------------------------------- Now, and beside each of its lines what comes next

    const meter = (p) => `<span class="mini" style="--p:${Math.round((100 * p.done) / p.total)}%"><i></i></span><span class="n">${p.done}/${p.total}</span>`;
    const step = (text, tip, small) => (text ? `<p class="${cls("ov-step", small && "small")}" title="${esc(tip)}">${esc(text)}</p>` : "");
    const pair = (now, next, more = "") => `<div class="ov-now ${more}">${now}</div><div class="ov-next ${more}">${next}</div>`;
    /** A Plan stands in bold while one of its Tasks moves. */
    const planClass = (e) => cls("ov-plan", e.tasks.some((t) => !t.still) && "moves");
    const taskLine = (r, t) => taskButton(r.name, t, `${mark(t.state)}<span class="t">${esc(t.name)}</span><span class="${cls("d", t.state === "waiting" && "waits", t.still && "still")}">${t.when}</span>`);

    /** One line per Plan; an agent's mark takes the place of the Task's own line. */
    function shortLines(r) {
      return r.entries.slice(0, limits.short.now).map((e) => {
        if (!e.plan) return pair(taskLine(r, e.tasks[0]), step(e.tasks[0].next, e.tasks[0].tip));
        const state = ["waiting", "working"].find((s) => e.tasks.some((t) => t.state === s));
        const names = e.tasks.map((t) => `${t.name}: ${t.when}`);
        const line = `<button class="ov-line ${planClass(e)}" type="button" data-full="${esc(r.name)}" title="${esc([e.plan.title, ...names].join("\n"))}">${state ? mark(state) : ""}<span class="t">${esc(e.plan.name)}</span>${e.tasks.length && e.tasks.every((t) => t.still) ? `<span class="d still">${e.tasks[0].last}</span>` : ""}${meter(e.plan)}</button>`;
        return pair(line, step(e.next || e.tasks[0]?.next, e.tip || e.tasks[0]?.tip));
      });
    }

    /** A Plan's line with its next step, then a line per Task with the Task's own next step. */
    function fullLines(r) {
      return r.entries.flatMap((e) => {
        const plan = e.plan ? [pair(`<p class="${planClass(e)}" title="${esc(e.plan.title)}"><span class="t">${esc(e.plan.name)}</span>${meter(e.plan)}</p>`, step(e.next, e.tip), "first")] : [];
        const same = (t) => e.next && t.next.slice(0, 24) === e.next.slice(0, 24);
        return [...plan, ...e.tasks.map((t, i) => pair(taskLine(r, t), same(t) ? "" : step(t.next, t.tip, e.plan), !e.plan && i === 0 ? "first" : ""))];
      });
    }

    function ahead(r, v, ui, full) {
      const lines = full ? fullLines(r) : shortLines(r);
      const hidden = full ? 0 : r.entries.length - limits.short.now;
      const names = r.later.map((p) => `<span title="${esc(p.title)}">${esc(p.name)}</span>`).join(", ");
      const later = r.later.length ? `<p class="ov-later"><span class="d">Not begun</span> <span class="t">${names}</span></p>` : "";
      const key = `deferred ${r.name}`;
      const deferred = r.deferred.length ? deferredOf(key, r.deferred, ui, v) : "";
      const now = lines.length === 0 ? '<p class="ov-none">Nothing open</p>' : hidden > 0 ? `<button class="ov-more" type="button" data-full="${esc(r.name)}">${plural(hidden, "more Plan", "more Plans")} under way</button>` : "";
      if (now || later || deferred) lines.push(pair(now, `${later}${deferred}`, "rest"));
      return { count: lines.length, html: lines.join("") };
    }

    function deferredOf(key, items, ui, v) {
      const open = ui.open.has(key) || v.filtered;
      return `<div class="ov-deferred">${toggle(key, open, `${items.length} deferred`, "Deferred: kept for later, on no Plan")}${open ? `<ul>${items.map((d) => `<li>${esc(d.summary)}${d.condition ? ` <span>when ${esc(d.condition)}</span>` : ""}</li>`).join("")}</ul>` : ""}</div>`;
    }

    // -------------------------------------------------------------- The Board

    function row(r, v, ui) {
      const full = v.filtered || ui.full.has(r.name);
      const { count, html } = ahead(r, v, ui, full);
      const fold = `<button class="ov-fold" type="button" data-full="${esc(r.name)}" aria-expanded="${full}" title="${full ? "Show less of" : "Show all of"} ${esc(r.name)}">${ic(full ? "chevronDown" : "chevronRight")}</button>`;
      return `<section class="${cls("ov-cols ov-row", full && "full")}" style="--lines:${count}" aria-label="${esc(r.name)}" ${r.current ? 'aria-current="true"' : ""}>
        <div class="ov-name">${fold}<div><button type="button" title="Open the Project" data-say="${esc(`Opens the Project ${r.name}.`)}">${esc(r.name)}</button>${r.last ? `<span title="When a Task was last worked on">${r.last}</span>` : ""}</div></div>
        ${done(r, v, ui, full)}${html}${r.faults.map((f) => `<p class="ov-fault">${esc(f)}</p>`).join("")}</section>`;
    }

    const personal = (v, ui) =>
      v.personal.length === 0 ? "" : `<section class="ov-cols ov-row" style="--lines:1" aria-label="Personal"><div class="ov-name"><div><b>Personal</b></div></div><div class="ov-done"></div>${pair("", deferredOf("deferred personal", v.personal, ui, v), "rest")}</section>`;

    const board = (v, ui) =>
      `<div class="ov">${headings(v)}${v.rows.map((r) => row(r, v, ui)).join("")}${personal(v, ui)}${v.quiet.length ? `<p class="ov-quiet">Nothing done, open or planned in ${v.quiet.map(esc).join(", ")}</p>` : ""}</div>`;

    const card = (c) => `<article class="ov-card" role="dialog" aria-label="${esc(c.name)}"><header><h3>${esc(c.name)}</h3><button class="icon-btn" type="button" data-close title="Close (Esc)">${ic("x")}<span class="visually-hidden">Close</span></button></header>
      <p class="meta">${esc([c.when, c.plan].filter(Boolean).join(", "))}</p>
      ${c.sections.length ? `<h4>What was done</h4><ol>${c.sections.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}
      ${c.next ? `<h4>Next</h4><p>${esc(c.next)}</p>` : ""}
      <h4>Goal</h4><p class="goal">${esc(c.goal)}</p></article>`;

    return { board, card };
  };
})();
