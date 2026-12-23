(() => {
  "use strict";

  const B = window.B;
  const { h, icon } = B;

  B.lights = () => h("span", { class: "lights", "aria-hidden": "true" }, h("i"), h("i"), h("i"));

  const glyph = (g, cls = "") => h("span", { class: `g ${cls}` }, g);
  const lineOf = (l) => {
    switch (l.k) {
      case "you": return h("div", { class: "tl you" }, glyph("❯"), h("span", { class: "x" }, l.t));
      case "result": return h("div", { class: "tl you result" }, glyph("❯"), h("span", { class: "x" }, `The worker “${l.t}” is done. ${l.sub}`));
      case "item": return h("div", { class: "tl item" }, glyph(" "), h("span", { class: "x" }, l.t));
      case "tool": return h("div", { class: "tl tool" }, glyph("●"), h("span", { class: "x" }, h("b", null, l.name), `(${l.arg})`, l.out && h("span", { class: "out" }, h("i", null, "└ "), l.out)));
      case "box": return h("div", { class: "tl box" }, h("span", { class: "x" }, h("b", null, l.t), l.options.map((o, i) => h("span", { class: i ? "opt" : "opt on" }, `${i ? " " : "❯"} ${i + 1}. ${o}`))));
      default: return h("div", { class: `tl say${l.strong ? " strong" : ""}` }, glyph("●"), h("span", { class: "x" }, l.t));
    }
  };

  B.terminal = () => {
    const flow = h("div", { class: "tflow" });
    const typed = h("span", { class: "typed" });
    const caret = h("i", { class: "caret" });
    const status = h("div", { class: "tstatus" });
    const input = h("div", { class: "tinput" }, glyph("❯"), typed, caret);
    const view = h("div", { class: "term" }, h("div", { class: "tscroll" }, flow), input, status);
    let shown = null;
    const foot = () => (flow.parentNode.scrollTop = flow.parentNode.scrollHeight);
    const stream = async (node, text) => {
      const x = B.$(".x", node);
      if (B.calm) return;
      x.textContent = "";
      for (let i = 0; i <= text.length; i += 3) {
        x.textContent = text.slice(0, i + 3);
        foot();
        await new Promise((r) => setTimeout(r, 26));
      }
    };
    const show = (s) => {
      shown = s;
      flow.replaceChildren(...s.lines.map(lineOf));
      B.text(status, `${s.agent}  ${s.branch}  Opus 5.6  ${s.context} % of the context`);
      typed.textContent = "";
      foot();
    };
    B.on("line", ({ s, line }) => {
      if (s !== shown) return;
      const node = lineOf(line);
      flow.append(node);
      while (flow.children.length > 26) flow.firstChild.remove();
      if (line.typed) stream(node, line.t);
      else B.play(node, [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 260 });
      foot();
    });
    B.on("answer", ({ s }) => s === shown && show(s));
    const type = async (text) => {
      for (let i = 1; i <= text.length; i++) {
        typed.textContent = text.slice(0, i);
        await new Promise((r) => setTimeout(r, 24));
      }
      await new Promise((r) => setTimeout(r, 160));
      typed.textContent = "";
    };
    return { view, input, show, type, foot, get shown() { return shown; } };
  };

  B.acts = {
    start: () => B.story.start() || B.story.tidy(),
    ask: () => B.story.ask() || B.next(),
    answer: () => B.story.answer(),
    finish: () => B.story.finish() || B.story.tidy(),
    open: () => B.tell("open"),
    room: () => B.place("room"),
    flow: () => B.place("flow"),
    board: () => B.place("board"),
    overview: () => B.place("overview"),
    agent: () => {
      const mains = B.world.agents.filter((a) => a.main);
      const at = mains.findIndex((a) => a.id === B.here().agent);
      B.go(mains[(at + 1) % mains.length].main);
    },
  };
  B.obey = () => addEventListener("message", ({ data, source }) => {
    if (source === parent && typeof data === "string" && Object.hasOwn(B.acts, data)) B.acts[data]();
  });

  B.strip = (page, looks) => {
    if (B.small) document.documentElement.classList.add("small");
    const go = (label, fn, tip) => h("button", { type: "button", title: tip, onclick: fn }, label);
    const story = h("button", { type: "button", "aria-pressed": "true", title: "The events come by themselves; off, only your own clicks move the window", onclick: () => {
      B.run.on = !B.run.on;
      story.setAttribute("aria-pressed", B.run.on);
    } }, "Runs by itself");
    document.body.append(h("div", { class: "strip" },
      h("span", { class: "says" }, "Not part of booster:"),
      go("Start a worker", B.acts.start),
      go("An agent asks", B.acts.ask),
      go("Answer it", B.acts.answer),
      go("A worker is done", B.acts.finish),
      go("Send a prompt", () => B.tell("typeprompt")),
      go("Open it again", B.acts.open),
      story,
      h("span", { class: "push" }),
      looks,
      h("a", { href: "../whole-ui.html" }, "Side by side"),
    ));
  };

  B.keys = () => {
    let lastShift = 0;
    addEventListener("keydown", (e) => {
      if (e.key === "Shift" && !e.repeat) {
        const now = performance.now();
        if (now - lastShift < 320) {
          lastShift = 0;
          return B.tell("search");
        }
        lastShift = now;
        return;
      }
      if (e.key !== "Shift") lastShift = 0;
      if (e.key === "Escape") return B.tell("escape");
      if (!(e.metaKey || e.ctrlKey) || !e.shiftKey) return;
      const does = { KeyJ: B.next, KeyB: () => B.place(B.at.place === "board" ? "room" : "board"), KeyO: () => B.place(B.at.place === "overview" ? "room" : "overview"), KeyM: () => B.place(B.at.place === "flow" ? "room" : "flow"), Space: () => B.face(B.at.face === "code" ? "agents" : "code"), KeyN: () => B.tell("note") }[e.code];
      if (!does) return;
      e.preventDefault();
      does();
    });
  };

  B.matches = (query) => {
    const q = query.trim().toLowerCase();
    const all = B.found();
    if (!q) return all.filter((r) => r.group !== "Files" || r.id === "f-month").slice(0, 11);
    return all.filter((r) => `${r.title} ${r.sub}`.toLowerCase().includes(q)).slice(0, 11);
  };

  B.code = () => {
    const syntax = (t) =>
      t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/("[^"]*")/g, "\u0001$1\u0002")
        .replace(/\b(export|function|const|return|new|true|false)\b/g, '<i class="kw">$1</i>')
        .replace(/\b(useState|startOfMonth|setDate|getDate|monthDays|nightsOf|monthName|map|has|dayId|onPick|Month|Day|Date)\b(?=[(\s/&]|$)/g, '<i class="fn">$1</i>')
        .replace(/\u0001/g, '<i class="st">').replace(/\u0002/g, "</i>");
    return h("div", { class: "diff" }, B.diff.map(([sign, n, text]) =>
      h("div", { class: `dl ${sign === "+" ? "add" : sign === "-" ? "del" : ""}` }, h("span", { class: "n" }, String(n)), h("span", { class: "sg" }, sign || " "), h("code", { html: syntax(text) || " " }))));
  };

  B.overview = (mark) => {
    const most = Math.max(...B.projects.flatMap((p) => p.days));
    const plan = (p) => h("div", { class: `plan${p.moved ? " moved" : ""}` }, h("span", { class: "cut" }, p.title), h("span", { class: "steps", title: `${p.done} of ${p.of} steps are done` }, Array.from({ length: p.of }, (_, i) => h("i", { class: i < p.done ? "on" : null }))), h("span", { class: "of num" }, `${p.done} of ${p.of}`));
    const tasks = (p) => p.tasks.length ? h("p", { class: "tasks cut" }, p.waits && h("i", { class: "waits-dot" }), `${p.tasks.length} ${p.tasks.length === 1 ? "Task" : "Tasks"}: `, h("span", null, p.tasks.join(", "))) : null;
    return h("div", { class: "ovw" },
      h("div", { class: "lit" }),
      h("div", { class: "ovh" }, h("span", null, "Project"), h("span", null, "Done, 14 days"), h("span", { class: "now" }, "Now"), h("span", null, "Next")),
      B.projects.map((p) => h("div", { class: "ovr", onclick: () => B.go(B.agent(p.agent).main) },
        h("div", { class: "who" }, mark(B.agent(p.agent)), h("b", null, p.agent)),
        h("div", { class: "was" },
          h("div", { class: "bars" }, p.days.map((n) => h("i", { vars: { n: n / most }, class: n ? null : "none", title: `${n} commits` }))),
          p.ended && h("p", { class: "cut" }, h("b", null, p.ended), ", the Plan ended"),
          p.closed.slice(0, p.ended ? 1 : 2).map((t) => h("p", { class: "cut" }, t))),
        h("div", { class: "is" }, p.plans.map(plan), tasks(p)),
        h("div", { class: "then" }, p.plans.map((x) => h("p", { class: "cut" }, x.next)), p.later && h("p", { class: "cut later" }, p.later)))),
      h("p", { class: "rest" }, "Nothing to tell: shop-net, orchard, sketchbook, shop-docs"));
  };

  B.words = (e, id) => {
    const who = e.s.role === "main" ? "main" : e.s.title;
    switch (e.kind) {
      case "start": return { icon: e.s.role === "orchestrator" ? "workflow" : "play", strong: who, rest: e.s.role === "orchestrator" ? "leads its workers" : "started" };
      case "section": return { icon: "flag", strong: e.text, rest: who };
      case "pr": return { icon: "git-merge", strong: e.text, rest: who, tone: "good" };
      case "ask": return { icon: "hand", strong: who, rest: "asked you", tone: "ask" };
      case "thread": return { icon: "arrow-up-right", strong: e.t.from === id ? `Asked ${e.t.to}` : `${e.t.from} asked`, rest: e.t.what };
      default: return { icon: "check", strong: who, rest: e.text, tone: "good" };
    }
  };

  B.boardView = ({ mark, lamp }) => {
    const at = {};
    let inbox = 29;
    const node = h("div", { class: "cols" }, [["inbox", "Inbox"], ["ready", "Ready"], ["work", "In work"], ["you", "For you"], ["done", "Done"]].map(([id, name]) => {
      at[id] = { stack: h("div", { class: "stack" }), n: h("span", { class: "n num" }) };
      return h("section", { class: `col ${id}` }, h("header", null, h("b", null, name), at[id].n), at[id].stack);
    }));
    at.inbox.stack.append(...B.board.inbox.map((g) => g.raw
      ? h("div", { class: "topic raw" }, g.raw)
      : h("div", { class: "topic" }, h("b", { class: "cut" }, g.title, h("i", null, g.n)), h("span", { class: "m" }, g.of.map((id) => mark(B.agent(id)))), h("p", { class: "cut" }, g.about), h("span", { class: "a" }, g.age))));
    const fill = (card, c) => {
      const { s } = c;
      const a = B.agent(c.agent);
      const sig = s ? `${s.state}|${B.doing(s)}` : c.col;
      if (card.dataset.sig === sig) return;
      const same = card.dataset.state === (s?.state ?? c.col) && s && s.state !== "waiting";
      card.dataset.sig = sig;
      if (same) return B.swap(B.$(".now", card), B.doing(s));
      card.dataset.state = s?.state ?? c.col;
      card.className = `card ${c.col}${s?.state === "waiting" ? " asks" : ""}`;
      if (c.col === "done") return card.replaceChildren(h("b", null, c.title), h("div", { class: "by" }, mark(a), c.pr, h("span", { class: "push" }), c.age));
      if (!s) return card.replaceChildren(h("b", null, c.title), h("p", null, c.about), h("div", { class: "by" }, mark(a), a.id));
      if (s.state === "waiting") return card.replaceChildren(h("b", null, s.title), h("p", null, s.asks.text), s.asks.command ? h("code", null, s.asks.command) : "", h("button", { class: "go", type: "button" }, "Go and answer"));
      if (s.state === "finished") return card.replaceChildren(h("b", null, s.title), h("p", null, `${s.came}. ${s.pr} is merged.`), h("div", { class: "by" }, mark(a), a.id, h("span", { class: "push" }), B.clock(s.end)));
      const now = h("span", { class: "now cut" });
      card.replaceChildren(h("b", null, s.title), h("div", { class: "by" }, lamp(s.state, a), now));
      B.swap(now, B.doing(s));
    };
    const twin = { "w-arrival": "arrival", "w-cancel": "cancel", arrival: "w-arrival", cancel: "w-cancel" };
    const draw = () => {
      const c = B.cards();
      const shown = node.offsetWidth > 0;
      const all = () => B.$$("[data-card]", node);
      const was = new Map(all().map((n) => [n.dataset.card, n.getBoundingClientRect()]));
      const lists = { ready: c.ready, work: c.work, you: c.you, done: c.done };
      for (const [col, items] of Object.entries(lists)) {
        const { stack, n } = at[col];
        B.count(n, col === "done" ? 12 : items.length);
        const kept = (stack.kept ??= new Map());
        for (const [k, card] of kept) if (!items.some((x) => x.id === k)) {
          kept.delete(k);
          card.remove();
        }
        items.forEach((x, i) => {
          const s = x.state ? x : null;
          let card = kept.get(x.id);
          if (!card) kept.set(x.id, (card = h("article", { "data-card": x.id, onclick: () => s && B.go(s.id) })));
          if (stack.children[i] !== card) stack.insertBefore(card, stack.children[i] ?? null);
          fill(card, { ...x, s, col });
        });
      }
      B.count(at.inbox.n, inbox);
      B.oneBreath(node);
      if (!shown || !was.size) return;
      for (const card of all()) {
        const from = was.get(card.dataset.card) ?? was.get(twin[card.dataset.card]);
        if (!from) continue;
        const to = card.getBoundingClientRect();
        const dx = from.left - to.left;
        const dy = from.top - to.top;
        if (Math.abs(dx) + Math.abs(dy) < 2) continue;
        const far = Math.abs(dx) > 40;
        card.style.position = "relative";
        if (far) card.style.zIndex = 3;
        B.play(card, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: far ? 720 : 460, easing: B.ease.glide }).finished.then(() => (card.style.zIndex = ""), () => {});
      }
    };
    const one = (x) => {
      const s = x.state ? x : null;
      const card = h("article", { onclick: () => s && B.go(s.id) });
      fill(card, { ...x, s, col: "side" });
      return card;
    };
    return { node, draw, one, more: () => B.count(at.inbox.n, ++inbox) };
  };

  B.askView = () => h("div", { class: "askview" },
    h("div", { class: "talk" }, B.asked.map((m) => m.you ? h("p", { class: "you" }, m.you) : h("div", { class: "say" }, h("p", null, m.say), m.files.map((f) => h("button", { type: "button", onclick: () => B.face("code") }, icon("file-code"), f))))),
    h("label", { class: "askfield" }, h("input", { type: "text", placeholder: "Ask about the code", spellcheck: "false" }), h("span", null, "Haiku 5.5")));

  B.codeView = () => h("div", { class: "codeface" },
    h("div", { class: "files" }, h("p", { class: "hint" }, "Since main, by this session"), B.changes.map((c, i) => h("div", { class: `fl${i ? "" : " on"}` }, icon("file-code"), h("span", { class: "cut" }, c.path.split("/").pop()), h("span", { class: "c num" }, h("span", { class: "plus" }, `+${c.added}`), c.removed ? h("span", { class: "minus" }, ` −${c.removed}`) : "")))),
    h("div", { class: "diffbox" }, h("div", { class: "crumb" }, "src", icon("chevron-right"), "calendar", icon("chevron-right"), h("b", null, "Month.tsx")), B.code()));

  B.agentCards = (id) => {
    const all = B.cards();
    const of = (list) => list.filter((c) => c.agent === id);
    return [["For you", of(all.you)], ["In work", of(all.work)], ["Ready", of(all.ready)]].filter(([, list]) => list.length);
  };

  B.asked = [
    { you: "Where does a booking become a mail?" },
    { say: "In src/mail/confirm.ts. The page saves the booking first, and the mail goes out after the save. If the save fails, no mail goes out.", files: ["src/mail/confirm.ts", "src/booking/save.ts"] },
    { you: "And who sends the reminder?" },
    { say: "Nobody yet. Reminders for guests works on it now, in src/mail/reminder.ts of its own checkout.", files: ["src/mail/reminder.ts"] },
  ];

  B.boot = (page, looks) => {
    B.strip(page, looks);
    B.keys();
    B.live_on();
    if (B.small) B.obey();
    if (new URLSearchParams(location.search).has("still")) B.run.on = false;
  };
})();
