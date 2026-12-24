import { useEffect, useRef, useState, type ReactNode } from "react";
import { statusNames } from "./ChangesTool";
import type { Core, Project, RecentList, Session, TouchedFile } from "./core";
import { keepFocus, takeKey } from "./input";
import { commandOf, keyOf } from "./keys";
import { sessionState, tabTitle } from "./model";
import { ageText } from "./overview";
import { KeyBox, moved, useSelectedInView } from "./popup";
import { ProjectMark } from "./ProjectMark";
import { changedRows, recentRows, startAt, type Here } from "./recentRows";
import { StateMark } from "./StateMark";

/** A file in a checkout of a Project. */
export interface FileAt {
  project: string;
  dir: string;
  path: string;
}

type View = "recent" | "changed";

interface Props {
  core: Pick<Core, "recent" | "changed">;
  sessions: Session[];
  projects: Project[];
  here: Here;
  now: Date;
  onSession(id: string): void;
  /** Opens a file, or with review its review. */
  onFile(f: FileAt, review: boolean): void;
  onDismiss(): void;
}

/**
 * Recent: the sessions and files the Operator used last, on one line from now
 * into the past, lit as far as the chosen one, which is at first the one before
 * the current one. Its Changed view has the files the agents changed last.
 * Ctrl+Shift+E (Ctrl+E in the editor) again goes further back; Tab changes the view.
 */
export function Recent({ core, sessions, projects, here, now, onSession, onFile, onDismiss }: Props) {
  const [view, setView] = useState<View>("recent");
  const [list, setList] = useState<RecentList | null>(null);
  const [changed, setChanged] = useState<TouchedFile[] | null>(null);
  const [errors, setErrors] = useState<Partial<Record<View, string>>>({});
  /** The selected row; null until the keys move it, for the row selected first. */
  const [at, setAt] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    const failed = (v: View) => (e: unknown) => alive && setErrors((all) => ({ ...all, [v]: e instanceof Error ? e.message : String(e) }));
    core.recent().then((l) => alive && setList(l), failed("recent"));
    core.changed().then((c) => alive && setChanged(c), failed("changed"));
    return () => {
      alive = false;
    };
  }, [core]);

  const recent = list ? recentRows(list, sessions, projects) : [];
  const touched = changed ? changedRows(changed, projects) : [];
  const n = view === "recent" ? recent.length : touched.length;
  /** The first row is what the window shows: then the way back begins at it. */
  const first = view === "recent" ? startAt(recent, here) : 0;
  const sel = Math.min(at ?? first, n - 1);
  useSelectedInView(box, sel);
  const open = (i: number) => {
    if (view === "changed") {
      const f = touched[i]?.file;
      if (f) onFile({ project: f.project, dir: f.dir, path: f.path }, true);
      return;
    }
    const row = recent[i];
    if (row?.kind === "session") onSession(row.session.id);
    else if (row) onFile({ project: row.project, dir: row.dir, path: row.path }, false);
  };
  const switchView = () => {
    setView(view === "recent" ? "changed" : "recent");
    setAt(null);
  };
  const stop = (i: number) => ({ type: "button" as const, tabIndex: -1, className: "row", "aria-current": i === sel, onMouseMove: () => i !== sel && setAt(i), onClick: () => open(i) });
  const loading = view === "recent" ? !list : !changed;
  const error = errors[view];

  return (
    <KeyBox
      label="Recent"
      className="recent-face"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        const next = moved(ev, sel, n, "ArrowUp", "ArrowDown");
        if (next !== null) setAt(next);
        else if (ev.key === "Enter") open(sel);
        else if (ev.key === "Tab" && !ev.ctrlKey && !ev.altKey) {
          takeKey(ev);
          switchView();
        } else if (commandOf(ev)?.do === "recent" && n > 0) {
          // The key that opened Recent, again.
          takeKey(ev);
          setAt((sel + 1) % n);
        }
      }}
    >
      <div className="seg" role="group" aria-label="Recent" onMouseDown={keepFocus}>
        <button type="button" tabIndex={-1} aria-pressed={view === "recent"} onClick={() => view !== "recent" && switchView()}>
          Recent
        </button>
        <button type="button" tabIndex={-1} aria-pressed={view === "changed"} onClick={() => view !== "changed" && switchView()}>
          Changed
        </button>
        <kbd>{keyOf("recent")} again goes further back</kbd>
      </div>
      <div className="results way-back" ref={box} onMouseDown={keepFocus}>
        {view === "recent" &&
          recent.map((row, i) => (
            <button key={row.id} {...stop(i)} title={row.kind === "file" ? row.path : undefined}>
              {row.kind === "session" ? (
                <>
                  <span className="stop">
                    <StateMark state={sessionState(row.session)} bare />
                  </span>
                  <span className="name">{tabTitle(row.session)}</span>
                  <Where project={row.session.project}>{row.session.project ?? "Folders"}</Where>
                </>
              ) : (
                <>
                  <span className="stop" />
                  <span className="name">{nameIn(row.path)}</span>
                  <Where project={row.project}>{row.where}</Where>
                </>
              )}
              <span className="end">{i < first ? "now" : ageText(row.at, now)}</span>
            </button>
          ))}
        {view === "changed" &&
          touched.map(({ id, file, where }, i) => (
            <button key={id} {...stop(i)} title={`${file.path}\n${statusNames[file.status]}`}>
              <span className={`stop ${file.status}`} />
              <span className={`name ${file.status}`}>{nameIn(file.path)}</span>
              <Where project={file.project}>{where}</Where>
              <span className="end">{ageText(file.at, now)}</span>
            </button>
          ))}
        {error && <p className="nothing error">{view === "recent" ? "Recent" : "The changes"} cannot be read: {error}</p>}
        {!error && loading && <p className="nothing">{view === "recent" ? "Reading…" : "Reading the changes of every checkout with a session…"}</p>}
        {!error && !loading && n === 0 && (
          <p className="nothing">{view === "recent" ? "Nothing yet: the sessions and files you look at come here." : "No checkout with a session has a change."}</p>
        )}
      </div>
      <footer className="foot">
        <span>{view === "recent" ? "Tab shows what the agents changed." : "Tab shows what you looked at."}</span>
        <kbd>{view === "recent" ? "Enter opens it" : "Enter opens its review"}</kbd>
      </footer>
    </KeyBox>
  );
}

/** Where it is: the mark of its Project, and the words. */
function Where({ project, children }: { project?: string; children: ReactNode }) {
  return (
    <span className="where">
      <ProjectMark project={project} named />
      {children}
    </span>
  );
}

const nameIn = (path: string) => path.slice(path.lastIndexOf("/") + 1);
