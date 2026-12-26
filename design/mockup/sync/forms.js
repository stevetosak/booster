/*
 * The sync in the window, in three looks: what stands at rest, what opens when the Operator has to act, and the work of
 * the other machine before and after Continue here. Each look says the same words. A form is a list of parts, and each
 * part names the place in the window that it stands in: sync.html draws them side by side, and a script can lay the same
 * ones over booster's real window. The names are invented.
 */
(() => {
  const I = window.syncIcons;
  const there = "macbook";
  const mark = (t, h) => `<span class="pmark" style="background: oklch(0.5 0.125 ${h}); color: oklch(0.98 0.012 ${h});">${t}</span>`;
  const ha = mark("ha", 255);
  const state = (s) => `<i class="state ${s}"></i>`;
  const act = (words, first, off) => `<button class="act${first ? " first" : ""}" type="button"${off ? " disabled" : ""}>${words}</button>`;

  /* The same words in every look. */
  const words = {
    old: { of: "no sync since 20:01", asks: "kalfa on this machine is too old. Update it?", why: `${there} writes the memory in format 8, and kalfa here reads up to 7. The click gets the new kalfa and builds it, in some seconds. Your open sessions go on.`, yes: "Update kalfa" },
    texts: { of: "no sync since 19:52", asks: "One text was changed on both machines. Join the two?", why: "An agent shows you both and asks which words stay.", file: "tasks/feat-night-colours.md", yes: "Join them" },
    step: { asks: `In step with ${there}`, why: "Last sync 1 min ago" },
    held: { asks: "Code in 2 checkouts stays here", why: `All else is in step with ${there}, 1 min ago.`, list: [["ha", 255, "feat/berth-photos", "the secret scan stopped it: src/mail/key.ts:4 (github)"], ["le", 45, "fix/rounding", "a merge is not finished there"]] },
    far: { asks: `kalfa on ${there} is too old`, why: `What you do here waits for it. booster on ${there} has the click that updates it.` },
    work: { name: "Tide table on a phone", next: "Next: the hour of now stays in view", heard: `${there} was heard of 4 min ago`, rest: "No session was in work on it then", busy: "A session was in work on it then", lost: "What it did after that does not come along", code: "3 commits and 4 changed files come", stays: `2 files that git does not track stay on ${there}`, yes: "Continue here" },
    asks: { of: "Your session here had this work before", asks: "“Does the hour of now scroll too?”", why: "Your session here still asks you this. After your answer the same click goes on in that session.", yes: "Go to it" },
    no: { why: "Another session works in the checkout that takes this code. When it is done, the work can go on here." },
    shut: { asks: "kalfa here is too old, so no work can come over", yes: "Update kalfa" },
    again: { why: "The branch has changes here that macbook does not have. Commit them or take them back, then click again." },
    half: { why: "Your session here is at work. When it is done, the same click finishes this.", code: "3 commits and 4 changed files are here already" },
    parts: { name: "Bookings in winter", next: "Its 3 parts go on here too", list: [["Colours for the snow", "in work there 4 min ago", "working"], ["Prices of the winter", "no session then", "idle"], ["A sign at the gate", "in work there 4 min ago", "working"]], code: "9 commits and 6 changed files come", yes: "Continue all 4 here" },
    came: { asks: "Tide table on a phone goes on here", why: `3 commits and 4 changed files came. 2 files stayed on ${there}.` },
    moved: { name: "Winter prices", asks: `${there} has this work since 19:42`, why: "What you type here is no part of it.", yes: "Continue here" },
  };
  const w = words.work;
  const partsList = `<ul class="facts parts">${words.parts.list.map(([name, said, s]) => `<li>${state(s)}<span><b>${name}</b> ${said}</span></li>`).join("")}<li>${I.GitBranch}<span>${words.parts.code}</span></li></ul>`;
  const refusal = (why, code = w.code, sign = I.GitBranch) => `<ul class="facts"><li class="no">${I.TriangleAlert}<span>${why}</span></li><li>${sign}<span>${code}</span></li><li>${I.Clock}<span>${w.heard}. ${w.rest}.</span></li></ul>`;
  const facts = (busy) => `<ul class="facts">
      <li${busy ? ' class="busy"' : ""}>${busy ? state("working") : I.Clock}<span>${busy ? `${w.heard}. ${w.busy}. ${w.lost}.` : `${w.heard}. ${w.rest}.`}</span></li>
      <li>${I.GitBranch}<span>${w.code}</span></li>
      <li>${I.FileLock}<span>${w.stays}</span></li>
    </ul>`;

  /* A: the line between the machines. The light goes from one to the other, and stops where the sync stops. */
  const { sign, glyph } = window.syncSign;
  const machine = (name, cls = "") => `<span class="machine ${cls}"><i>${I.Laptop}</i>${name}</span>`;
  const span = (stop, knot, body, extra = "") => `<section class="sync-span" data-stop="${stop}"><div class="ends">${machine("this machine", "here")}<span class="line"><i class="knot">${I[knot]}</i></span>${machine(there, "there")}</div>${body}${extra}</section>`;
  const spanSays = (t, more = "") => `<div class="asks"><div><p class="asked">${t.asks}</p><p class="why">${t.why}</p>${more}</div></div>`;
  const heldRows = `<div class="held-rows">${words.held.list.map(([t, h, branch, why]) => `<button type="button">${mark(t, h)}<span class="name">${branch}</span><span class="why">${why}</span></button>`).join("")}</div>`;
  const spanAsks = (t, more = "") => `<div class="asks"><div><p class="asked">${t.asks}</p><p class="why">${t.why}</p>${more}</div><div class="take">${act("Later")}${act(t.yes, true)}</div></div>`;
  const overRow = (t, h, name, { on = false, run = "", cls = "" } = {}) => `<button type="button" class="${cls}" aria-pressed="${on}">${t ? mark(t, h) : ""}<span class="name">${name}</span>${run ? `<span class="run">${state(run)}</span>` : ""}</button>`;
  const overRest = overRow("le", 45, "Mooring fees") + overRow("li", 295, "Lamp at noon");
  /** What refuses every Task here is said once, above the list, with its way out. */
  const shut = `<div class="shut"><i class="knot">${I.ArrowUp}</i><p>${words.shut.asks}</p>${act(words.shut.yes, true)}</div>`;
  const over = (rows, name, next, body, yes, off, above = "") => `<section class="new-session sync-over${above && " is-shut"}">${above}<div class="branches"><svg class="way" data-way></svg>
      <div class="from"><h2><span class="lap">${I.Laptop}</span><span class="name">${there}</span></h2><div class="starts">${rows}</div></div>
      <div class="begins"><i class="dot"></i><p class="given">${name}<small>${next}</small></p>${body}<div class="take">${act("Not now")}${act(yes, true, off)}</div></div></div></section>`;
  const overWork = (run) => overRow("ha", 255, w.name, { on: true, run }) + overRest;
  const overParts = overRow("ha", 255, words.parts.name, { on: true, cls: "lead" }) + words.parts.list.map(([name, , s]) => overRow("", 0, name, { run: s === "working" ? s : "", cls: "part" })).join("") + overRow("le", 45, "Mooring fees");
  const asking = `<p class="here-asks">${words.asks.asks}</p><p class="why">${words.asks.why}</p>`;

  /* B: a call from the other machine, in the form of an agent's question. */
  const bead = (s) => `<button class="sync-bead" type="button" data-sync="${s}">${I.Laptop}<svg class="ring" viewBox="0 0 36 36"><circle cx="18" cy="18" r="15.5" pathLength="100"/></svg></button>`;
  const lap = `<span class="caller lap">${I.Laptop}</span>`;
  const call = (who, name, of, asks, yes, price, off) => `<section class="call">${who}<div class="says"><h2><span class="name">${name}</span><span class="of">${of}</span></h2><p class="asked">${asks}</p></div><div class="take">${act("Later")}${act(yes, true, off)}</div><div class="price">${price}</div></section>`;
  const from = `<span class="caller">${ha}<span class="sign lap">${I.Laptop}</span></span>`;
  const told = (who, asks, why) => `<div class="told">${who}<p><strong><span class="name">${asks}</span></strong><span class="came">${why}</span></p></div>`;

  /* C: the other machine has its place on the glass, at the foot of the tree. The island only says a word. */
  const foot = (s, end, more = "") => `<div class="sync-foot" data-sync="${s}"><div class="line">${I.Laptop}<span class="name">${there}</span><span class="end">${end}</span></div>${more}</div>`;
  const box = (t, extra = "") => `<div class="box"><p>${t.asks}</p><p class="why">${t.why}</p>${extra}${t.yes ? `<button class="btn asks sm" type="button">${t.yes}</button>` : ""}</div>`;
  const row = (name, icon, end, cls = "") => `<div class="gr sync-row ${cls}"><span class="at">${icon}</span><span class="name">${name}</span><span class="end">${end}</span></div>`;
  const button = (yes = w.yes, cls = "primary", off) => `<button class="btn ${cls} sm" type="button"${off ? " disabled" : ""}>${yes}</button>`;
  const card = (body, cls = "", name = w.name) => `<div class="tree-card of-glass on-glass sync-card ${cls}" data-side="right"><p>${name}</p>${body}</div>`;
  const partRows = words.parts.list.map(([name, , s]) => row(name, I.Laptop, "", `d1 ${s === "working" ? "busy" : ""}`)).join("");

  const strip = (icon) => `<section class="ended-strip sync-strip">${icon}<div class="says"><strong>${words.moved.asks}</strong><span>${words.moved.why}</span></div><button class="btn" type="button">Close it</button><button class="btn primary" type="button">${words.moved.yes}</button></section>`;
  const movedRow = row(words.moved.name, I.Laptop, `on ${there}`, "moved");
  const workRow = (end = `on ${there}`, cls = "") => row(w.name, I.Laptop, end, cls);
  const hereRow = row(w.name, state("working"), "", "came here");

  const at = (place, html, light) => ({ place, html, light });
  const file = `<code>${words.texts.file}</code>`;

  window.syncForms = {
    looks: { A: "The line between the machines", B: "A call from the other machine", C: "The other machine in the tree" },
    states: {
      step: "In step", syncing: "Syncing", offline: "Offline", later: "Blocked, after Later",
      stepOpen: "In step, opened by a click on the sign", held: "Code that stays here, at rest: with a number", heldOpen: "Code that stays here, opened by a click on the sign",
      old: "Blocked: kalfa here is too old", texts: "Blocked: two texts", far: "The other machine's kalfa is too old",
      work: "Work of the other machine, before the click", busy: "The same, with a session in work there", asks: "Your session here had it, and still asks", no: "It cannot go on here now", shut: "Nothing can come over now: one line above the list", again: "Refused after the click: nothing came", half: "Refused after the click: the code is here already", parts: "An orchestrator with its parts", came: "After the click", moved: "A session here whose Task went on elsewhere",
    },
    A: {
      step: [at("pill", sign("step"))], syncing: [at("pill", sign("syncing"))], offline: [at("pill", sign("offline"))], later: [at("pill", sign("blocked"))],
      stepOpen: [at("pill", sign("step")), at("island", span("all", "Check", spanSays(words.step)), "sync")],
      held: [at("pill", sign("step", 2))],
      heldOpen: [at("pill", sign("step", 2)), at("island", span("all", "Check", spanSays(words.held), heldRows), "sync")],
      old: [at("pill", sign("blocked")), at("island", span("here", "ArrowUp", spanAsks(words.old)), "waits")],
      texts: [at("pill", sign("blocked")), at("island", span("middle", "Files", spanAsks(words.texts, file)), "waits")],
      far: [at("pill", sign("far")), at("island", span("there", "ArrowUp", `<div class="asks"><div><p class="asked">${words.far.asks}</p><p class="why">${words.far.why}</p></div></div>`), "sync")],
      work: [at("pill", sign("step")), at("island", over(overWork(), w.name, w.next, facts(false), w.yes), "work")],
      busy: [at("pill", sign("step")), at("island", over(overWork("working"), w.name, w.next, facts(true), w.yes), "work")],
      asks: [at("pill", sign("step")), at("island", over(overWork(), w.name, words.asks.of, asking, words.asks.yes), "waits")],
      no: [at("pill", sign("step")), at("island", over(overWork(), w.name, w.next, refusal(words.no.why), w.yes, true), "work")],
      shut: [at("pill", sign("blocked")), at("island", over(overWork(), w.name, w.next, facts(false), w.yes, true, shut), "waits")],
      again: [at("pill", sign("step")), at("island", over(overWork(), w.name, w.next, refusal(words.again.why), w.yes), "work")],
      half: [at("pill", sign("step")), at("island", over(overWork(), w.name, w.next, refusal(words.half.why, words.half.code, I.Check), w.yes), "work")],
      parts: [at("pill", sign("step")), at("island", over(overParts, words.parts.name, words.parts.next, partsList, words.parts.yes), "work")],
      came: [at("pill", sign("step")), at("row", hereRow), at("island", span("none", "Check", `<div class="asks"><div><p class="asked">${words.came.asks}</p><p class="why">${words.came.why}</p></div></div>`), "done")],
      moved: [at("pill", sign("step")), at("row", movedRow), at("strip", strip(glyph()))],
    },
    B: {
      step: [at("pill", bead("step"))], syncing: [at("pill", bead("syncing"))], offline: [at("pill", bead("offline"))], later: [at("pill", bead("blocked"))],
      old: [at("pill", bead("blocked")), at("island", call(lap, there, words.old.of, words.old.asks, words.old.yes, words.old.why), "waits")],
      texts: [at("pill", bead("blocked")), at("island", call(lap, there, words.texts.of, words.texts.asks, words.texts.yes, `${file} ${words.texts.why}`), "waits")],
      far: [at("pill", bead("far")), at("island", told(lap, words.far.asks, words.far.why), "sync")],
      work: [at("pill", bead("step")), at("row", workRow()), at("island", call(from, w.name, `harbor, on ${there}`, w.next, w.yes, facts(false)), "work")],
      busy: [at("pill", bead("step")), at("row", workRow()), at("island", call(from, w.name, `harbor, on ${there}`, w.next, w.yes, facts(true)), "work")],
      asks: [at("pill", bead("step")), at("row", workRow()), at("island", call(from, w.name, `harbor, on ${there}`, words.asks.asks, words.asks.yes, words.asks.why), "waits")],
      no: [at("pill", bead("step")), at("row", workRow()), at("island", call(from, w.name, `harbor, on ${there}`, w.next, w.yes, refusal(words.no.why), true), "work")],
      parts: [at("pill", bead("step")), at("island", call(from, words.parts.name, `on ${there}`, words.parts.next, words.parts.yes, partsList), "work")],
      came: [at("pill", bead("step")), at("row", hereRow), at("island", told(`<span class="caller">${ha}<span class="sign">${I.Check}</span></span>`, words.came.asks, words.came.why), "done")],
      moved: [at("pill", bead("step")), at("row", movedRow), at("strip", strip(I.Laptop))],
    },
    C: {
      step: [at("foot", foot("step", "in step"))], syncing: [at("foot", foot("syncing", "syncing"))], offline: [at("foot", foot("offline", "offline since 19:58"))], later: [at("foot", foot("blocked", "waits for you"))],
      old: [at("foot", foot("blocked", "since 20:01", box(words.old))), at("island", told(lap, "The sync stands still", "kalfa on this machine is too old"), "waits")],
      texts: [at("foot", foot("blocked", "since 19:52", box(words.texts, file))), at("island", told(lap, "The sync stands still", "One text has two versions"), "waits")],
      far: [at("foot", foot("far", "", box(words.far)))],
      work: [at("foot", foot("step", "in step")), at("row", workRow(button(), "chosen")), at("card", card(facts(false)))],
      busy: [at("foot", foot("step", "in step")), at("row", workRow(button(), "chosen busy")), at("card", card(facts(true), "working"))],
      asks: [at("foot", foot("step", "in step")), at("row", workRow(button(words.asks.yes, "asks"), "chosen")), at("card", card(`<p class="here-asks">${words.asks.asks}</p><p class="why">${words.asks.why}</p>`, "waiting"))],
      no: [at("foot", foot("step", "in step")), at("row", workRow(button(w.yes, "", true), "chosen")), at("card", card(refusal(words.no.why)))],
      parts: [at("foot", foot("step", "in step")), at("row", row(words.parts.name, I.Laptop, button("Continue all 4"), "lead chosen") + partRows), at("card", card(partsList, "working", words.parts.name))],
      came: [at("foot", foot("step", "in step")), at("row", hereRow)],
      moved: [at("foot", foot("step", "in step")), at("row", movedRow)],
    },
  };

  /* The lit line of a New session, from the machine through the chosen work to the dot here. */
  window.laySyncWay = (root) => {
    const svg = root.querySelector("[data-way]");
    if (!svg) return;
    const box = svg.getBoundingClientRect();
    const of = (sel) => root.querySelector(sel).getBoundingClientRect();
    const [row, name, dot, head] = [of(".starts > [aria-pressed=true]"), of(".starts > [aria-pressed=true] > :last-child"), of(".dot"), of(".from h2")];
    const y = row.y + row.height / 2 - box.y, x = head.x - box.x + 10;
    const down = `M${x} ${head.bottom - box.y + 2}V${y - 9}Q${x} ${y} ${x + 9} ${y}H${row.x - box.x}`;
    const on = `M${name.right - box.x + 9} ${y}H${dot.x - box.x}`;
    svg.innerHTML = `<path pathLength="1" d="${down}"/><path pathLength="1" d="${on}"/>`;
  };
})();
