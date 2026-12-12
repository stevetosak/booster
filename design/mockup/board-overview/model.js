/* booster, the Board as the big picture: what was done, what runs now and what comes next, per Project,
   worked out from the core's answers (frontend/src/core.ts). The Agents tree beside it keeps the
   sessions; the Board keeps the work. */
(() => {
  "use strict";

  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const short = (key) => key.slice(key.lastIndexOf("/") + 1);
  const upper = (text) => text.charAt(0).toUpperCase() + text.slice(1);
  const dayMs = 86400000;

  /** The days of Done, as the core keeps closed Tasks. */
  const days = 14;
  /** What a Project shows: short until the Operator opens it, so that every Project stands on one screen. */
  const limits = { short: { done: 2, now: 3 }, full: { done: 8 } };
  /** An open Task that nobody touched for longer stands still. */
  const stillAfter = 7;

  /** The text up to the first of the marks, when enough stands before it to say something. */
  function upTo(text, marks, least = 12) {
    const at = marks.map((m) => text.indexOf(m)).filter((i) => i >= least);
    return at.length ? text.slice(0, Math.min(...at)) : text;
  }

  /** A Plan's name: its title up to the colon, or what follows when that is only the Project's name. */
  function planName(title, project) {
    const at = title.indexOf(": ");
    if (at < 0) return title;
    return title.slice(0, at).toLowerCase() === project.toLowerCase() ? upper(title.slice(at + 2)) : title.slice(0, at);
  }

  const kinds = /^(feat|fix|chore)-/;
  /** A kind that makes another Task of the same work: "Worker start, proof" beside "Worker start". */
  const aside = /^(docs|design|test|spike|proof|refactor)-(.+)$/;
  const acronyms = /\b(ui|ux|ci|cd|api|seo|vpa|dns|cli|pr|ssh|css)\b/gi;
  /** A Task's name from its id, since a goal is often a whole prompt. An id that is only a branch's name says nothing: there the goal's first words stand. */
  function taskName(task) {
    if (/^(main|master|trunk)$/.test(task.id)) return upTo(task.goal, [": ", ", ", "; ", ". ", " ("]);
    return upper(task.id.replace(kinds, "").replace(aside, "$2, $1").replace(/-/g, " ").replace(acronyms, (a) => a.toUpperCase()));
  }

  /** The first step of a next line. What it waits for stands after a colon, so there the colon does not end it. */
  const firstStep = (text = "") => upTo(text, ["; ", ...(/^waits for/i.test(text) ? [] : [": "]), ". ", " ("]).replace(/[.:;]$/, "");

  window.boardModel = ({ now: nowText, home, feed, board, agentsTree, fault, current }) => {
    const now = new Date(nowText);
    const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const today = midnight(now);
    const live = feed.sessions;
    const byId = (id) => live.find((s) => s.id === id);
    const stateOf = (s) => s?.status?.state ?? "none";

    const agoOf = (iso) => Math.round((today - midnight(new Date(iso))) / dayMs);
    const dateOf = (t) => `${t.getDate()} ${months[t.getMonth()]}`;
    function dayOf(iso) {
      const n = agoOf(iso);
      return n <= 0 ? "today" : n === 1 ? "yesterday" : dateOf(new Date(iso));
    }
    function dayTime(iso) {
      const t = new Date(iso);
      const time = `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
      const n = agoOf(iso);
      return n <= 0 ? time : n === 1 ? `yesterday ${time}` : dateOf(t);
    }

    // -------------------------------------------------------------- The Agents tree

    /** Every node of the tree, with the Task the core gives its session: one, also where several Tasks share a branch. */
    const nodesOf = (nodes = []) => nodes.flatMap((n) => [n, ...nodesOf(n.started)]);
    const nodes = [...agentsTree.agents.flatMap((a) => nodesOf([...a.workers, ...a.threads.flatMap((t) => t.workers), ...a.yours])), ...nodesOf(agentsTree.folders)];

    function treeView() {
      const rowsOf = (store) =>
        function rows(list = []) {
          return list.flatMap((node) => {
            const s = byId(node.id);
            if (!s) return [];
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
        const rows = rowsOf(a.store && (a.repositories.find((r) => r.key === a.store)?.project ?? short(a.store)));
        const [main] = a.main ? rows([{ id: a.main, role: "main" }]) : [];
        const line = rows(a.workers);
        const branches = a.threads.map((t) => ({ thread: t, rows: rows(t.workers) }));
        const yours = rows(a.yours);
        if (yours.length) branches.push({ rows: yours });
        const onThreads = rows(a.threads.filter((t) => t.session && t.session !== a.main).map((t) => ({ id: t.session })));
        const others = [...line, ...onThreads, ...branches.flatMap((b) => b.rows)].filter((r) => !r.done);
        return { name: a.name, store: a.store, main, line, branches, count: countOf(others, main), repositories: a.repositories.map((r) => r.project ?? short(r.key)) };
      });
      const folders = rowsOf("")(agentsTree.folders);
      return { groups, folders, foldersCount: countOf(folders) };
    }

    // -------------------------------------------------------------- Done

    /** A closed Task's time: exact where its Task Record has it, else when the record last changed. */
    const closedAt = (t) => t.closedAt ?? (t.closed && !t.updated.startsWith(t.closed) ? t.closed : t.updated);

    function doneOf(project, has) {
      const closed = project.tasks
        .filter((t) => t.status === "closed" && agoOf(closedAt(t)) < days && has(t.id, t.goal, ...(t.sectionTitles ?? [])))
        .sort((a, b) => new Date(closedAt(b)) - new Date(closedAt(a)));
      const perDay = Array.from({ length: days }, () => 0);
      for (const t of closed) perDay[days - 1 - Math.max(0, agoOf(closedAt(t)))]++;
      return {
        tasks: closed.map((t) => ({ id: t.id, name: taskName(t), day: dayOf(closedAt(t)) })),
        perDay,
        // A Plan that ended counts as done in these days when one of its Tasks closed in them.
        plans: project.plans.filter((p) => p.status === "done" && closed.some((t) => t.plan === p.path)).map((p) => planName(p.title, project.name)),
      };
    }

    // -------------------------------------------------------------- Now and Next

    /** A Plan is under way when a Task is open on it or a step is done: "proposed" alone can stand on a Plan that is nearly finished. */
    const begun = (plan, tasks) => tasks.length > 0 || plan.status === "active" || plan.progress.done > 0;

    function openTask(t) {
      const states = nodes.filter((n) => n.task?.id === t.id).map((n) => stateOf(byId(n.id)));
      const state = ["waiting", "working"].find((s) => states.includes(s)) ?? "none";
      const still = state === "none" && agoOf(t.updated) > stillAfter;
      return { id: t.id, name: taskName(t), state, still, last: dayOf(t.updated), when: state === "waiting" ? "waits for you" : state === "working" ? "now" : still ? `still since ${dayOf(t.updated)}` : agoOf(t.updated) <= 0 ? `today ${dayTime(t.updated)}` : dayOf(t.updated), next: firstStep(t.next), tip: t.next ?? "" };
    }

    function aheadOf(project, has) {
      const open = project.tasks.filter((t) => t.status === "open").sort((a, b) => new Date(b.updated) - new Date(a.updated));
      const plans = project.plans.filter((p) => p.status !== "done");
      const entries = [];
      const later = [];
      for (const plan of plans) {
        const tasks = open.filter((t) => t.plan === plan.path);
        if (!has(plan.title, ...tasks.flatMap((t) => [t.id, t.goal]))) continue;
        const name = planName(plan.title, project.name);
        if (!begun(plan, tasks)) later.push({ name, title: plan.title });
        else entries.push({ plan: { name, title: plan.title, ...plan.progress }, tasks: tasks.map(openTask), next: plan.progress.done === plan.progress.total ? "Every step is done: close the Plan" : firstStep(plan.next?.label), tip: plan.next?.label ?? "", at: tasks.length ? +new Date(tasks[0].updated) : 0 });
      }
      for (const t of open.filter((t) => !plans.some((p) => p.path === t.plan) && has(t.id, t.goal))) entries.push({ tasks: [openTask(t)], next: "", tip: "", at: +new Date(t.updated) });
      return { entries: entries.sort((a, b) => b.at - a.at), later };
    }

    // -------------------------------------------------------------- The whole Board

    /** The Board for a filter; withFault adds a read that failed to one Project. */
    function view(query, withFault) {
      const q = query.trim().toLowerCase();
      const rows = [];
      const quiet = [];
      for (const project of [...board.projects].sort((a, b) => Number(b.name === current) - Number(a.name === current))) {
        const named = !q || project.name.toLowerCase().includes(q);
        const has = (...texts) => named || texts.some((t) => t?.toLowerCase().includes(q));
        const faults = withFault && project.name === fault.project ? [fault.text] : (project.errors ?? []);
        const done = doneOf(project, has);
        const { entries, later } = aheadOf(project, has);
        const deferred = project.deferred.filter((d) => has(d.summary));
        if (done.tasks.length + entries.length + later.length + deferred.length + faults.length === 0) {
          if (named) quiet.push(project.name);
          continue;
        }
        const last = project.tasks.map((t) => (t.status === "closed" ? closedAt(t) : t.updated)).sort((a, b) => new Date(b) - new Date(a))[0];
        rows.push({ name: project.name, current: project.name === current, last: last ? dayOf(last) : "", done, entries, later, deferred, faults });
      }
      const personal = board.personal.deferred.filter((d) => !q || "personal".includes(q) || d.summary.toLowerCase().includes(q));
      const sum = (f) => rows.reduce((n, r) => n + f(r), 0);
      return {
        filtered: q !== "", query: query.trim(), rows, quiet, personal,
        most: Math.max(1, ...rows.flatMap((r) => r.done.perDay)),
        from: dateOf(new Date(today - (days - 1) * dayMs)),
        dayName: (i) => dayOf(new Date(today - (days - 1 - i) * dayMs)),
        totals: {
          done: sum((r) => r.done.tasks.length),
          tasks: sum((r) => r.entries.reduce((n, e) => n + e.tasks.length, 0)), plans: sum((r) => r.entries.filter((e) => e.plan).length),
          later: sum((r) => r.later.length), deferred: sum((r) => r.deferred.length) + personal.length,
        },
      };
    }

    /** What a click on a Task or a Plan shows: the goal whole, what each Section did, and the next step. */
    function cardOf(projectName, id) {
      const project = board.projects.find((p) => p.name === projectName);
      const t = project.tasks.find((t) => t.id === id);
      const plan = project.plans.find((p) => p.path === t.plan);
      return { name: taskName(t), open: t.status === "open", when: t.status === "open" ? `last worked on ${dayOf(t.updated)}` : `closed ${dayOf(closedAt(t))}`, plan: plan?.title ?? "", goal: t.goal, sections: t.sectionTitles ?? [], next: t.status === "open" ? (t.next ?? "") : "" };
    }

    const count = (state) => live.filter((s) => stateOf(s) === state).length;
    return {
      view, treeView, cardOf, plural, dayTime, limits,
      projects: feed.projects.length, sessions: live.length, working: count("working"), waiting: count("waiting"),
      titleOf: (id) => byId(id)?.title ?? "", firstWaiting: live.find((s) => stateOf(s) === "waiting")?.id,
    };
  };
})();
