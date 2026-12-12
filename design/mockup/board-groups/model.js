/* booster, the Board's groups: what the Board shows, worked out from the core's answers as
   frontend/src/board.ts, agents.ts and tree.ts do. Every way to draw the Board reads this one view,
   so each keeps what the Board shows today and its order. */
(() => {
  "use strict";

  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const short = (key) => key.slice(key.lastIndexOf("/") + 1);

  window.boardModel = ({ now: nowText, home, feed, board, agentsTree, fault, current }) => {
    const now = new Date(nowText);
    const live = feed.sessions;
    const byId = (id) => live.find((s) => s.id === id);
    const stateOf = (s) => s?.status?.state ?? "none";
    const placeOf = (s) => s.project ?? s.dir.replace(home, "~");
    const order = (s) => (s.project ? feed.projects.findIndex((p) => p.name === s.project) : feed.projects.length);
    const inRail = [...live].sort((a, b) => order(a) - order(b));

    function dayTime(iso) {
      const t = new Date(iso);
      const time = `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
      const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
      if (t.toDateString() === now.toDateString()) return time;
      if (t.toDateString() === yesterday.toDateString()) return `yesterday ${time}`;
      return `${t.getDate()} ${months[t.getMonth()]}`;
    }

    function ageOf(iso) {
      const s = Math.round((now - new Date(iso)) / 1000);
      return s < 60 ? "now" : s < 3600 ? `${Math.floor(s / 60)} min` : s < 86400 ? `${Math.floor(s / 3600)} h` : `${Math.floor(s / 86400)} d`;
    }

    // -------------------------------------------------------------- A Project's lines

    const lastSection = (task) => task.sectionTitles?.at(-1) ?? "";
    const strongest = (states) => ["waiting", "working", "idle"].find((s) => states.includes(s)) ?? "none";
    const sessionsOf = (task) => live.filter((s) => task.sessions?.includes(s.id));
    const taskState = (task) => strongest(sessionsOf(task).map(stateOf));
    const proposedOnly = (l) => !l.task && l.plan?.status === "proposed";

    /** The Plans with a Task first, the last worked on first, then the active ones with none, then the proposed ones. */
    function linesOf(project) {
      const open = project.tasks.filter((t) => t.status === "open").sort((a, b) => new Date(b.updated) - new Date(a.updated));
      const entries = project.plans.map((plan) => {
        const tasks = open.filter((t) => t.plan === plan.path);
        if (tasks.length === 0) return { rank: plan.status === "proposed" ? 2 : 1, updated: 0, lines: [{ plan, first: true }] };
        return { rank: 0, updated: new Date(tasks[0].updated), lines: tasks.map((task, i) => ({ plan, first: i === 0, task })) };
      });
      for (const task of open.filter((t) => !project.plans.some((p) => p.path === t.plan))) entries.push({ rank: 0, updated: new Date(task.updated), lines: [{ first: true, task }] });
      return entries.sort((a, b) => a.rank - b.rank || b.updated - a.updated).flatMap((e) => e.lines.map(lineOf));
    }

    function lineOf({ plan, first, task }) {
      const state = task ? taskState(task) : "none";
      const [session] = task ? sessionsOf(task) : [];
      return {
        plan, first, task, state,
        title: plan && first ? `${plan.title}${plan.status === "proposed" ? " (proposed)" : ""}` : plan ? "" : "no Plan",
        steps: plan && first ? plan.progress : null,
        when: task ? (state === "working" || state === "waiting" ? "now" : dayTime(task.updated)) : "",
        tip: (task ? [task.goal, lastSection(task) && `Last: ${lastSection(task)}`, task.next && `Next: ${task.next}`, task.worktree] : [plan.next && `Next: ${plan.next.label}`]).filter(Boolean).join("\n"),
        goes: session ? `Goes to the session “${session.title}”.` : task ? `No session runs there: opens New session in ${task.worktree.replace(home, "~")}.` : "Opens the Project.",
      };
    }

    /** At most five lines, and the proposed Plans fold unless they are all. */
    const folded = (all) => (all.every(proposedOnly) ? all : all.filter((l) => !proposedOnly(l))).slice(0, 5);

    function moreText(all, shown) {
      const hidden = all.filter((l) => !shown.includes(l));
      if (hidden.length === 0) return "";
      const tasks = hidden.filter((l) => l.task).length;
      const proposed = hidden.filter(proposedOnly).length;
      const plans = hidden.length - tasks - proposed;
      return `${hidden.length} more: ${[tasks && plural(tasks, "Task", "Tasks"), plans && `${plural(plans, "active Plan", "active Plans")} with no Task`, proposed && `${proposed} proposed`].filter(Boolean).join(", ")}`;
    }

    // -------------------------------------------------------------- The Agents band

    const marksOf = (agent) =>
      agent.sessions.map(({ id, role }) => {
        const s = byId(id);
        const doing = stateOf(s) === "waiting" ? `waits for you: ${s.status.detail}` : s.title;
        return { id, role, title: s.title, state: stateOf(s), place: placeOf(s), tip: [s.branch, doing].filter(Boolean).join(" — ") };
      });

    function headOf(agent) {
      const listed = (names) => (names.length > 3 ? `${names.slice(0, 3).join(", ")} +${names.length - 3}` : names.join(", "));
      const owns = agent.systems?.length ? agent.systems.join(", ") : listed(agent.repositories.map(short));
      const marks = marksOf(agent);
      const threads = board.agents.threads.filter((t) => t.from.agent === agent.name || t.to === agent.name);
      const waits = marks.filter((m) => m.state === "waiting").length + threads.filter((t) => t.waits === "operator").length;
      return { name: agent.name, meta: `${agent.store ? `store ${short(agent.store)}` : "no store, so no main session"} · ${owns}`, marks, threads: threads.length, waits };
    }

    const moves = { request: "asked", take: "took it", ask: "asked back", reply: "replied", answer: "answered" };
    function threadOf(t) {
      const yours = t.waits === "operator";
      const mover = yours || t.status === "question" || t.status === "answered" ? t.from.agent : t.to;
      const target = byId((mover === t.from.agent ? t.from.session : t.taker)?.id);
      return {
        id: t.id, from: t.from.agent, to: t.to, summary: t.summary, yours, at: new Date(t.last.at), status: yours ? "waits for you" : t.status, age: ageOf(t.last.at),
        last: yours ? `hop ${t.hops}: kalfa request release ${t.id}` : `${t.last.by} ${moves[t.last.verb]} · ${mover}'s move`,
        target: target?.title ?? "",
      };
    }

    // -------------------------------------------------------------- Now

    function tiles() {
      const tasks = board.projects.flatMap((p) => p.tasks).filter((t) => t.status === "open");
      const waiting = inRail.filter((s) => stateOf(s) === "waiting");
      const working = inRail.filter((s) => stateOf(s) === "working");
      return [...waiting, ...working].map((s) => {
        const task = tasks.find((t) => t.sessions.includes(s.id));
        const line = stateOf(s) === "waiting" ? `Waits for you: ${s.status.detail}` : task && lastSection(task) ? `Last: ${lastSection(task)}` : "";
        return { id: s.id, state: stateOf(s), place: placeOf(s), title: task?.goal ?? s.title, line, session: s.title };
      });
    }

    // -------------------------------------------------------------- The whole Board

    /** What the Board shows for a filter; withFault adds a read that failed to one Project. */
    function view(query, withFault) {
      const q = query.trim().toLowerCase();
      const has = (...texts) => !q || texts.some((t) => t?.toLowerCase().includes(q));
      const lines = board.agents.threads
        .filter((t) => has(t.summary, t.id, t.from.agent, t.to))
        .map(threadOf)
        .sort((a, b) => Number(b.yours) - Number(a.yours) || b.at - a.at);
      const heads = board.agents.agents.map(headOf).filter((h) => !q || has(h.name) || lines.some((l) => l.from === h.name || l.to === h.name));
      const rest = { deferred: [], quiet: [], personal: q ? [] : board.personal.deferred };
      const blocks = [];
      for (const project of [...board.projects].sort((a, b) => Number(b.name === current) - Number(a.name === current))) {
        const faults = withFault && project.name === fault.project ? [fault.text] : [];
        const all = linesOf(project);
        if (all.length + faults.length === 0) {
          if (!has(project.name)) continue;
          if (project.deferred.length > 0) rest.deferred.push({ project: project.name, items: project.deferred });
          else rest.quiet.push(project.name);
          continue;
        }
        const found = has(project.name) ? all : all.filter((l) => has(l.plan?.title, l.task?.goal, l.task?.id));
        if (found.length === 0) continue;
        const shown = q ? found : folded(all);
        blocks.push({ name: project.name, current: project.name === current, deferred: project.deferred, lines: shown, all: found, more: moreText(found, shown), faults });
      }
      return { filtered: q !== "", query: query.trim(), band: heads.length + lines.length > 0 ? { heads, lines } : null, tiles: tiles().filter((t) => has(t.place, t.title, t.line)), blocks, rest };
    }

    // -------------------------------------------------------------- The Agents tree

    function treeView() {
      const rowsOf = (store) =>
        function rows(nodes) {
          return nodes.flatMap((node) => {
            const s = byId(node.id);
            const done = node.role === "worker" && node.task?.status === "closed" && stateOf(s) === "idle";
            return [{ id: s.id, name: s.title, state: stateOf(s), done, end: s.project === store ? "" : (s.project ?? short(s.dir)) }, ...rows(node.started)];
          });
        };
      const countOf = (rows, main) => {
        const n = (state) => [...rows, ...(main ? [main] : [])].filter((r) => r.state === state).length;
        if (n("waiting")) return { waits: true, text: plural(n("waiting"), "waits", "wait") };
        return n("working") ? { text: `${n("working")} working` } : rows.length ? { text: `${rows.length} idle` } : null;
      };
      const groups = agentsTree.agents.map((a) => {
        const rows = rowsOf(a.store && short(a.store));
        const [main] = a.main ? rows([{ id: a.main, role: "main", started: [] }]) : [];
        const line = rows(a.workers);
        const branches = a.threads.map((t) => ({ thread: t, rows: rows(t.workers) }));
        if (a.yours.length) branches.push({ rows: rows(a.yours) });
        const onThreads = rows(a.threads.filter((t) => t.session).map((t) => ({ id: t.session, started: [] })));
        const others = [...line, ...onThreads, ...branches.flatMap((b) => b.rows)].filter((r) => !r.done);
        return { name: a.name, store: a.store, main, line, branches, count: countOf(others, main), repositories: a.repositories.map((r) => r.project) };
      });
      const folders = rowsOf("")(agentsTree.folders);
      return { groups, folders, foldersCount: countOf(folders) };
    }

    const count = (state) => live.filter((s) => stateOf(s) === state).length;
    return {
      view, treeView, plural, dayTime,
      projects: feed.projects.length, sessions: live.length, working: count("working"), waiting: count("waiting"),
      titleOf: (id) => byId(id)?.title ?? "", firstWaiting: live.find((s) => stateOf(s) === "waiting").id,
    };
  };
})();
