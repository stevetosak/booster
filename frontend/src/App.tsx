import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { BoardView } from "./BoardView";
import { Core, readParams, type Kind } from "./core";
import { CloseDialog, NewDialog, RenameDialog, SwitchDialog } from "./dialogs";
import { Events } from "./events";
import { keepFocus } from "./input";
import { commandOf, type Command } from "./keys";
import { needsConfirm } from "./model";
import { wails } from "./platform";
import { TerminalPool } from "./pool";
import { SearchBar } from "./SearchBar";
import { Sidebar } from "./Sidebar";
import { Tabs } from "./Tabs";
import type { AttachState } from "./terminal";
import { currentGroup, currentSession, groups, initial, reduce, shownSession } from "./ui";

const params = readParams();
const core = new Core(params.address, wails.locateCore);

/** Where the page keeps the selected group for the next window. */
const groupKey = "booster.group";

/**
 * The window: the Projects on the left, the sessions of the selected one as
 * tabs, and the chosen session's terminal, or the Board in its place. Closing
 * the window leaves the sessions running in the core.
 */
export function App() {
  const [ui, dispatch] = useReducer(reduce, undefined, () => initial(localStorage.getItem(groupKey) ?? "", params.session));
  const [connected, setConnected] = useState(true);
  const [unreachable, setUnreachable] = useState("");
  const [attach, setAttach] = useState<Record<string, AttachState>>({});
  const [error, setError] = useState("");
  const stage = useRef<HTMLDivElement>(null);
  const pool = useRef<TerminalPool | null>(null);
  const events = useRef<Events | null>(null);

  const shown = shownSession(ui);
  const group = currentGroup(ui);

  useEffect(() => {
    const e = new Events(core, {
      feed: (feed) => dispatch({ type: "feed", feed }),
      show: (id) => dispatch({ type: "session", id }),
      connected: setConnected,
      unreachable: setUnreachable,
    });
    events.current = e;
    return () => e.close();
  }, []);

  useEffect(() => {
    const p = new TerminalPool(stage.current!, core, wails, (id, s) => setAttach((all) => ({ ...all, [id]: s })));
    pool.current = p;
    return () => p.dispose();
  }, []);

  useLayoutEffect(() => {
    pool.current?.sync(ui.feed?.sessions.map((s) => s.id) ?? [], shown?.id ?? null);
  }, [ui.feed, shown?.id]);

  useEffect(() => {
    if (ui.feed) localStorage.setItem(groupKey, ui.group);
  }, [ui.feed, ui.group]);

  // The core does not notify about the session that the Operator looks at.
  useEffect(() => {
    const tell = () => events.current?.focus(document.hasFocus() ? (shown?.id ?? "") : "");
    const back = () => {
      tell();
      events.current?.refresh();
    };
    tell();
    window.addEventListener("focus", back);
    window.addEventListener("blur", tell);
    return () => {
      window.removeEventListener("focus", back);
      window.removeEventListener("blur", tell);
    };
  }, [shown?.id]);

  // A dialog or the search that closes gives the keys back to the program.
  useEffect(() => {
    if (!ui.dialog && !ui.search) pool.current?.shown()?.focus();
  }, [ui.dialog, ui.search, shown?.id]);

  const attempt = useCallback((what: Promise<unknown>) => {
    setError("");
    what.catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const openNew = useCallback((groupName: string, dir?: string) => {
    events.current?.refresh(); // a worktree may be new
    dispatch({ type: "dialog", dialog: { kind: "new", group: groupName, dir } });
  }, []);

  const close = useCallback(
    (id: string) => {
      const s = ui.feed?.sessions.find((s) => s.id === id);
      if (!s) return;
      if (needsConfirm(s)) dispatch({ type: "dialog", dialog: { kind: "close", session: id } });
      else attempt(core.close(id));
    },
    [ui.feed, attempt],
  );

  const create = (kind: Kind, dir: string) => {
    dispatch({ type: "dialog", dialog: null });
    attempt(core.create(kind, dir, pool.current!.measure()).then((s) => dispatch({ type: "session", id: s.id })));
  };

  const run = useCallback(
    (c: Command) => {
      switch (c.do) {
        case "switch":
          return dispatch({ type: "dialog", dialog: { kind: "switch" } });
        case "new":
          return openNew(ui.group, currentSession(ui)?.worktree);
        case "rename":
          return shown && dispatch({ type: "dialog", dialog: { kind: "rename", session: shown.id } });
        case "close":
          return shown && close(shown.id);
        case "copy":
          return void pool.current?.shown()?.copy();
        case "paste":
          return void pool.current?.shown()?.paste();
        case "tab":
          return dispatch({ type: "tab", index: c.index });
        case "step":
          return dispatch({ type: "step", step: c.step });
        case "nextWaiting":
        case "board":
        case "search":
          return dispatch({ type: c.do });
      }
    },
    [ui, shown, close, openNew],
  );

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const c = commandOf(ev);
      if (!c) return;
      // In a dialog's field the browser's own copy and paste work.
      if (ui.dialog && (c.do === "copy" || c.do === "paste")) return;
      ev.preventDefault();
      ev.stopPropagation(); // before the terminal sends it to the program
      if (!ev.repeat || c.do === "step") run(c);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [run, ui.dialog]);

  const all = groups(ui);
  const dialog = ui.dialog;
  const about = dialog && "session" in dialog ? ui.feed?.sessions.find((s) => s.id === dialog.session) : undefined;
  const dismiss = () => dispatch({ type: "dialog", dialog: null });

  return (
    <div className="app">
      <Sidebar
        groups={all}
        selected={ui.board ? null : ui.group}
        board={ui.board}
        onBoard={() => dispatch({ type: "board", open: true })}
        onSelect={(key) => dispatch({ type: "group", key })}
      />
      <main>
        {!ui.board && group && (
          <Tabs
            group={group}
            current={shown?.id ?? null}
            onSelect={(id) => dispatch({ type: "session", id })}
            onClose={close}
            onRename={(id) => dispatch({ type: "dialog", dialog: { kind: "rename", session: id } })}
            onNew={() => openNew(group.key, currentSession(ui)?.worktree)}
          />
        )}
        {!connected && (
          <p className="banner">
            {unreachable ? `booster cannot find or start the core: ${unreachable}` : "The core does not answer; booster attaches to the next core, and starts one when none runs."}
          </p>
        )}
        {ui.feed?.error && <p className="banner">The Projects cannot be read: {ui.feed.error}</p>}
        {error && (
          <p className="banner" onMouseDown={keepFocus} onClick={() => setError("")}>
            {error}
          </p>
        )}
        {ui.board && (
          <BoardView
            core={core}
            sessions={ui.feed?.sessions ?? []}
            home={params.home}
            onShow={(id) => dispatch({ type: "session", id })}
            onStart={openNew}
          />
        )}
        <div className="stage" ref={stage} style={{ display: ui.board ? "none" : undefined }}>
          {ui.feed && !ui.board && !shown && <Empty hasProjects={ui.feed.projects.length > 0} />}
          {shown && attach[shown.id] === "lost" && <p className="lost">The connection to this session is lost; attaching again…</p>}
        </div>
        {ui.search && shown && pool.current?.shown() && (
          <SearchBar key={shown.id} terminal={pool.current.shown()!} onClose={() => dispatch({ type: "search", open: false })} />
        )}
      </main>
      {dialog?.kind === "switch" && <SwitchDialog groups={all} onSelect={(key) => dispatch({ type: "group", key })} onDismiss={dismiss} />}
      {dialog?.kind === "new" && (
        <NewDialog
          group={all.find((g) => g.key === dialog.group) ?? null}
          preferred={dialog.dir}
          home={params.home}
          onStart={create}
          onDismiss={dismiss}
        />
      )}
      {dialog?.kind === "rename" && about && (
        <RenameDialog
          session={about}
          onRename={(name) => {
            dismiss();
            attempt(core.rename(about.id, name));
          }}
          onDismiss={dismiss}
        />
      )}
      {dialog?.kind === "close" && about && (
        <CloseDialog
          session={about}
          onClose={() => {
            dismiss();
            attempt(core.close(about.id));
          }}
          onDismiss={dismiss}
        />
      )}
    </div>
  );
}

function Empty({ hasProjects }: { hasProjects: boolean }) {
  return (
    <div className="empty">
      <p>No sessions here. Ctrl+Shift+T starts one.</p>
      {!hasProjects && (
        <p>
          No Projects yet. <code>booster project import ~/Projects/Active</code> adds each repository of a folder.
        </p>
      )}
    </div>
  );
}
