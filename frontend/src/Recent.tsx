import { FileCode } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { dayTime } from "./overview";
import { StatusIcon, statusNames } from "./ChangesTool";
import type { Core, Project, RecentList, Session, TouchedFile } from "./core";
import { keepFocus, takeKey } from "./input";
import { commandOf, keyOf } from "./keys";
import { kindNames, sessionState, tabTitle } from "./model";
import { moved, Overlay, useSelectedInView } from "./popup";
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
 * Recent: the sessions and files the Operator used last, the one before the
 * current one selected; its Changed view lists the files the agents changed
 * last. Ctrl+Shift+E (Ctrl+E in the editor) again moves down; Tab changes the view.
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
  const sel = Math.min(at ?? (view === "recent" ? startAt(recent, here) : 0), n - 1);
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
  const loading = view === "recent" ? !list : !changed;
  const error = errors[view];

  return (
    <Overlay
      label="Recent"
      className="popup narrow"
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
        <kbd>{keyOf("recent")}</kbd>
      </div>
      <div className="results" ref={box} onMouseDown={keepFocus}>
        {view === "recent" &&
          recent.map((row, i) => (
            <button key={row.id} type="button" tabIndex={-1} className="row" aria-current={i === sel} onMouseMove={() => setAt(i)} onClick={() => open(i)}>
              {row.kind === "session" ? (
                <>
                  <StateMark state={sessionState(row.session)} />
                  <span className="name">{tabTitle(row.session)}</span>
                  <span className="where end">
                    <ProjectMark project={row.session.project} named />
                    {row.session.project ?? "Folders"}, {kindNames[row.session.kind]}
                  </span>
                </>
              ) : (
                <>
                  <FileCode />
                  <span className="name" title={row.path}>
                    {row.path.slice(row.path.lastIndexOf("/") + 1)}
                  </span>
                  <span className="where end">
                    <ProjectMark project={row.project} named />
                    {row.where}
                  </span>
                </>
              )}
            </button>
          ))}
        {view === "changed" &&
          touched.map(({ id, file, where }, i) => (
            <button
              key={id}
              type="button"
              tabIndex={-1}
              className="row change"
              aria-current={i === sel}
              title={`${file.path}\n${statusNames[file.status]}`}
              onMouseMove={() => setAt(i)}
              onClick={() => open(i)}
            >
              <StatusIcon status={file.status} />
              <span className={`name ${file.status}`}>{file.path.slice(file.path.lastIndexOf("/") + 1)}</span>
              <span className="where">
                <ProjectMark project={file.project} named />
                {where}
              </span>
              <span className="end">{dayTime(file.at, now)}</span>
            </button>
          ))}
        {error && <p className="nothing error">{view === "recent" ? "Recent" : "The changes"} cannot be read: {error}</p>}
        {!error && loading && <p className="nothing">{view === "recent" ? "Reading…" : "Reading the changes of every checkout with a session…"}</p>}
        {!error && !loading && n === 0 && (
          <p className="nothing">{view === "recent" ? "Nothing yet: the sessions and files you look at come here." : "No checkout with a session has a change."}</p>
        )}
      </div>
      <footer>
        {view === "recent" ? <span>{keyOf("recent")} again moves down</span> : <span>Enter opens the review</span>}
        <span>Tab shows {view === "recent" ? "Changed" : "Recent"}</span>
        {view === "recent" && <span>Enter opens</span>}
        <span>Esc closes</span>
      </footer>
    </Overlay>
  );
}
