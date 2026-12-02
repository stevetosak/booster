import { CircleExclamationPoint, Layers, Plus } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { BoardPage } from "./BoardPage";
import { useNow } from "./clock";
import { Core, readParams, type Kind } from "./core";
import { CloseDialog, NewDialog, NoteDialog, RenameDialog, SendDialog, SwitchDialog } from "./dialogs";
import { Events } from "./events";
import { keepFocus } from "./input";
import { commandOf, type Command } from "./keys";
import { needsConfirm, placeOf, shortDir, stateCounts, type Group } from "./model";
import { agentsFor, contextOf, openCounts, projectFor } from "./notes";
import { wails } from "./platform";
import { TerminalPool } from "./pool";
import { Rail } from "./Rail";
import { SearchBar } from "./SearchBar";
import { StatusBar } from "./StatusBar";
import { Tabs } from "./Tabs";
import type { AttachState } from "./terminal";
import { TopBar } from "./TopBar";
import { currentGroup, currentSession, groups, initial, reduce, shownSession } from "./ui";

const params = readParams();
const core = new Core(params.address, wails.locateCore);

/** Where the page keeps the selected group, and whether the rail shows, for the next window. */
const groupKey = "booster.group";
const railKey = "booster.rail";
/** Where the page keeps the draft of a new note, and the Project of the last one. */
const draftKey = "booster.noteDraft";
const noteProjectKey = "booster.noteProject";

/** A new note that is not saved yet, with what the window showed when it began. */
interface Draft {
  project: string;
  text: string;
  context: string;
}

const noDraft: Draft = { project: "", text: "", context: "" };

/** The page's storage can be missing; a draft then lives as long as the page. */
function stored(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function store(key: string, value: string): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // nothing to keep it in
  }
}

function storedDraft(): Draft {
  try {
    const d = JSON.parse(stored(draftKey) || "null") as Partial<Draft> | null;
    if (typeof d?.text === "string") return { project: String(d.project ?? ""), text: d.text, context: String(d.context ?? "") };
  } catch {
    // a draft that cannot be read is no draft
  }
  return noDraft;
}

/**
 * The window: the top bar, the Project rail on the left, and the Board of
 * every Project or the selected group's sessions as tabs with the chosen
 * session's terminal; the status bar below. Closing the window leaves the
 * sessions running in the core.
 */
export function App() {
  const [ui, dispatch] = useReducer(reduce, undefined, () => initial(stored(groupKey), params.session, stored(railKey) !== "0"));
  const [connected, setConnected] = useState(true);
  const [retryAt, setRetryAt] = useState<number | null>(null);
  const [unreachable, setUnreachable] = useState("");
  const [attach, setAttach] = useState<Record<string, AttachState>>({});
  const [error, setError] = useState("");
  const [draft, setDraft] = useState(storedDraft);
  const stage = useRef<HTMLDivElement>(null);
  const pool = useRef<TerminalPool | null>(null);
  const events = useRef<Events | null>(null);

  const shown = shownSession(ui);
  const group = currentGroup(ui);
  const notes = ui.feed?.notes ?? [];

  useEffect(() => store(draftKey, draft.text.trim() ? JSON.stringify(draft) : ""), [draft]);

  useEffect(() => {
    const e = new Events(core, {
      feed: (feed) => dispatch({ type: "feed", feed }),
      show: (id) => dispatch({ type: "session", id }),
      connected: setConnected,
      retry: setRetryAt,
      unreachable: setUnreachable,
      files: () => {},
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
    if (ui.feed) store(groupKey, ui.group);
  }, [ui.feed, ui.group]);

  useEffect(() => store(railKey, ui.rail ? "" : "0"), [ui.rail]);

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

  /** Writes a new note: the draft as it was, or a new one about what the window shows now. */
  const openNote = useCallback(() => {
    if (ui.dialog?.kind === "note") return;
    setDraft((d) =>
      d.text.trim() ? d : { project: projectFor(ui.group, stored(noteProjectKey), ui.feed?.projects ?? []), text: "", context: contextOf(ui.view, shownSession(ui), params.home) },
    );
    dispatch({ type: "dialog", dialog: { kind: "note" } });
  }, [ui]);

  /** Puts a Project at its new place at once; a refused move reads the core's order again. */
  const move = useCallback(
    (name: string, to: number) => {
      dispatch({ type: "move", name, to });
      attempt(
        core.moveProject(name, to).catch((e: unknown) => {
          events.current?.refresh();
          throw e;
        }),
      );
    },
    [attempt],
  );

  const create = (kind: Kind, dir: string) => {
    const note = ui.dialog?.kind === "new" ? ui.dialog.note : undefined;
    dispatch({ type: "dialog", dialog: null });
    const size = pool.current!.measure();
    const started = note ? core.startNote(note, kind, dir, size).then((r) => r.session) : core.create(kind, dir, size);
    attempt(started.then((s) => dispatch({ type: "session", id: s.id })));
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
        case "board":
          return dispatch({ type: "view", view: "board" });
        case "rail":
          return dispatch({ type: "rail" });
        case "note":
          return openNote();
        case "nextWaiting":
        case "search":
          return dispatch({ type: c.do });
      }
    },
    [ui, shown, close, openNew, openNote],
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
  const onBoard = ui.view === "board";
  const sessions = ui.feed?.sessions ?? [];
  const counts = stateCounts(sessions);
  const place = group && !onBoard ? placeOf(group, shown) : { branch: "", dir: "" };
  const dialog = ui.dialog;
  const about = dialog && "session" in dialog ? ui.feed?.sessions.find((s) => s.id === dialog.session) : undefined;
  const dismiss = () => dispatch({ type: "dialog", dialog: null });
  const openNoteOf = (id: string | undefined) => notes.find((n) => n.id === id && !n.sent);
  const editing = dialog?.kind === "note" ? openNoteOf(dialog.note) : undefined;
  const sending = dialog?.kind === "send" ? openNoteOf(dialog.note) : undefined;
  const projectNames = ui.feed?.projects.map((p) => p.name) ?? [];
  const nextWaiting = () => dispatch({ type: "nextWaiting" });
  const toBoard = () => dispatch({ type: "view", view: "board", open: true });

  return (
    <>
      <div className="window">
        <TopBar
          group={onBoard ? null : group}
          branch={place.branch}
          waiting={counts.waiting}
          onSwitch={() => dispatch({ type: "dialog", dialog: { kind: "switch" } })}
          onNote={openNote}
          onNextWaiting={nextWaiting}
        />
        <nav className="stripe" aria-label="Tool windows" onMouseDown={keepFocus}>
          <button type="button" aria-pressed={ui.rail} data-tip="Projects  Ctrl+Shift+1" onClick={() => dispatch({ type: "rail" })}>
            <Layers />
            <span className="visually-hidden">Projects</span>
          </button>
        </nav>
        {ui.rail && (
          <aside className="tool">
            <Rail
              groups={ui.feed ? all : null}
              current={onBoard ? "board" : ui.group}
              notes={openCounts(notes)}
              onBoard={toBoard}
              onSelect={(key) => dispatch({ type: "group", key })}
              onMove={move}
              onFold={() => dispatch({ type: "rail", shown: false })}
            />
          </aside>
        )}
        <main className="main">
          {!connected && <CoreLost retryAt={retryAt} why={unreachable} onTryNow={() => events.current?.retryNow()} />}
          {ui.feed?.error && <p className="banner">The Projects cannot be read: {ui.feed.error}</p>}
          {error && (
            <p className="banner" title="Click to dismiss" onMouseDown={keepFocus} onClick={() => setError("")}>
              {error}
            </p>
          )}
          {onBoard && (
            <BoardPage
              core={core}
              groups={ui.feed ? all : null}
              current={ui.group}
              notes={ui.feed ? notes : null}
              notesOpen={ui.notesPane}
              onNotesToggle={() => dispatch({ type: "notesPane" })}
              home={params.home}
              onShow={(id) => dispatch({ type: "session", id })}
              onOpen={(key) => dispatch({ type: "group", key })}
              onStart={openNew}
              onNewNote={openNote}
              onEditNote={(note) => dispatch({ type: "dialog", dialog: { kind: "note", note } })}
              onSendNote={(note) => dispatch({ type: "dialog", dialog: { kind: "send", note } })}
              onStartNote={(note) => dispatch({ type: "dialog", dialog: { kind: "new", group: note.project, note: note.id } })}
            />
          )}
          {!onBoard && group && (
            <Tabs
              group={group}
              current={shown?.id ?? null}
              home={params.home}
              onSelect={(id) => dispatch({ type: "session", id })}
              onClose={close}
              onRename={(id) => dispatch({ type: "dialog", dialog: { kind: "rename", session: id } })}
              onNew={() => openNew(group.key, currentSession(ui)?.worktree)}
            />
          )}
          <div className="stage" ref={stage} style={{ display: onBoard ? "none" : undefined }}>
            {ui.feed && !onBoard && !shown && group && <Empty group={group} hasProjects={ui.feed.projects.length > 0} onNew={() => openNew(group.key)} />}
            {shown && attach[shown.id] === "lost" && <p className="lost-note">The connection to this session is lost; attaching again…</p>}
          </div>
          {ui.search && shown && pool.current?.shown() && (
            <SearchBar key={shown.id} terminal={pool.current.shown()!} onClose={() => dispatch({ type: "search", open: false })} />
          )}
        </main>
        <StatusBar
          place={
            onBoard
              ? { board: true, counts: ui.feed && { projects: ui.feed.projects.length, sessions: sessions.length } }
              : { board: false, branch: place.branch, dir: shortHome(place.dir) }
          }
          working={counts.working}
          waiting={counts.waiting}
          lost={!connected}
          onBoard={toBoard}
          onNextWaiting={nextWaiting}
        />
      </div>
      {dialog?.kind === "switch" && <SwitchDialog groups={all} onSelect={(key) => dispatch({ type: "group", key })} onDismiss={dismiss} />}
      {dialog?.kind === "new" && (
        <NewDialog
          group={all.find((g) => g.key === dialog.group) ?? null}
          preferred={dialog.dir}
          home={params.home}
          forNote={dialog.note !== undefined}
          onStart={create}
          onDismiss={dismiss}
        />
      )}
      {dialog?.kind === "note" && !dialog.note && (
        <NoteDialog
          initial={draft}
          projects={projectNames}
          onChange={(d) => setDraft((old) => ({ ...old, ...d }))}
          onSave={(d) => {
            const saved = { ...draft, ...d };
            dismiss();
            setDraft(noDraft);
            store(noteProjectKey, d.project);
            attempt(
              core.addNote(d.project, d.text, saved.context).catch((e: unknown) => {
                setDraft(saved); // nothing is lost
                throw e;
              }),
            );
          }}
          onDismiss={dismiss}
        />
      )}
      {editing && (
        <NoteDialog
          note={editing}
          initial={{ project: editing.project, text: editing.text }}
          projects={projectNames}
          onSave={(d) => {
            dismiss();
            attempt(core.editNote(editing.id, d.project, d.text));
          }}
          onDelete={() => {
            dismiss();
            attempt(core.removeNote(editing.id));
          }}
          onDismiss={dismiss}
        />
      )}
      {sending && (
        <SendDialog
          note={sending}
          sessions={agentsFor(sending, sessions)}
          home={params.home}
          onSend={(id) => {
            dismiss();
            attempt(core.sendNote(sending.id, id).then(() => dispatch({ type: "session", id })));
          }}
          onNew={() => dispatch({ type: "dialog", dialog: { kind: "new", group: sending.project, note: sending.id } })}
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
    </>
  );
}

/** A folder with the home folder as "~". */
function shortHome(dir: string): string {
  return shortDir(dir, params.home);
}

/** The core does not answer: when the window tries again, and a button to try now. */
function CoreLost({ retryAt, why, onTryNow }: { retryAt: number | null; why: string; onTryNow(): void }) {
  const now = useNow(1000);
  const lost = why ? `booster cannot find or start the core: ${why}.` : "The core does not answer.";
  const next =
    retryAt === null
      ? "booster tries to reach it now."
      : `booster tries again in ${Math.max(0, Math.ceil((retryAt - now.getTime()) / 1000))} s and starts it when none runs; your sessions come back.`;
  return (
    <div className="banner" role="alert">
      <CircleExclamationPoint />
      <span>
        {lost} {next}
      </span>
      <button className="btn" type="button" disabled={retryAt === null} onMouseDown={keepFocus} onClick={onTryNow}>
        Try now
      </button>
    </div>
  );
}

/** A group with no sessions says how to start one. */
function Empty({ group, hasProjects, onNew }: { group: Group; hasProjects: boolean; onNew(): void }) {
  return (
    <div className="empty whole">
      <strong>No sessions in {group.name}.</strong>
      <span>{group.project ? "Ctrl+Shift+T starts an agent or a shell in one of its checkouts." : "Ctrl+Shift+T starts an agent or a shell in a folder outside every Project."}</span>
      {!hasProjects && (
        <span>
          No Projects yet. <code>booster project import ~/Projects/Active</code> adds each repository of a folder.
        </span>
      )}
      <button className="btn primary" type="button" onMouseDown={keepFocus} onClick={onNew}>
        <Plus />
        New session
      </button>
    </div>
  );
}
