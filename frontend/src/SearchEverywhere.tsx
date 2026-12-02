import { FileCode, NotebookPen, Search, Zap } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { scopeNames, scopesOf, sectionsOf, type Row, type Scope, type Sources } from "./everywhere";
import { keepFocus, takeKey } from "./input";
import { Marked, moved, Overlay, useSelectedInView } from "./popup";
import { StateMark } from "./StateMark";

/** The current Project's files, read once the popup opens. */
export interface FileSource {
  project: string;
  load(): Promise<string[]>;
}

interface Props {
  sources: Omit<Sources, "files">;
  /** Null on the Board and in Folders. */
  files: FileSource | null;
  now: Date;
  onChoose(row: Row): void;
  onDismiss(): void;
}

/** Search Everywhere: the Projects, the current Project's files, the sessions, the notes and the actions. */
export function SearchEverywhere({ sources, files, now, onChoose, onDismiss }: Props) {
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<Scope>("all");
  const [at, setAt] = useState(0);
  const [paths, setPaths] = useState<string[] | null>(null);
  const [pathsError, setPathsError] = useState("");
  const list = useRef<HTMLDivElement>(null);

  // Once, as the popup opens: a list of thousands of paths is not read again per letter.
  useEffect(() => {
    if (!files) return;
    let alive = true;
    files.load().then(
      (p) => alive && setPaths(p),
      (e: unknown) => alive && setPathsError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      alive = false;
    };
  }, []);

  const scopes = scopesOf(files !== null);
  // Matching thousands of paths takes time: the field shows each letter first
  // and the rows follow; they are not matched again as the mouse moves.
  const matched = useDeferredValue(query);
  const project = files?.project ?? "";
  const sections = useMemo(
    () => sectionsOf({ ...sources, files: project && paths ? { project, paths } : null }, matched, scope, now),
    [sources, project, paths, matched, scope, now],
  );
  const rows = sections.flatMap((s) => s.rows);
  const sel = Math.min(at, rows.length - 1);
  useSelectedInView(list, sel);
  const choose = (s: Scope) => {
    setScope(s);
    setAt(0);
  };
  let index = 0;
  return (
    <Overlay
      label="Search Everywhere"
      className="popup"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        const next = moved(ev, sel, rows.length, "ArrowUp", "ArrowDown");
        if (next !== null) setAt(next);
        else if (ev.key === "Enter" && rows[sel]) onChoose(rows[sel]);
        else if (ev.key === "Tab" && !ev.ctrlKey && !ev.altKey) {
          takeKey(ev);
          const i = scopes.indexOf(scope);
          choose(scopes[(i + (ev.shiftKey ? scopes.length - 1 : 1)) % scopes.length]);
        }
      }}
    >
      <div className="seg" role="group" aria-label="Search in" onMouseDown={keepFocus}>
        {scopes.map((s) => (
          <button key={s} type="button" tabIndex={-1} aria-pressed={s === scope} onClick={() => choose(s)}>
            {scopeNames[s]}
          </button>
        ))}
        <kbd>Shift Shift</kbd>
      </div>
      <label className="field">
        <Search />
        <span className="visually-hidden">Search</span>
        <input
          value={query}
          spellCheck={false}
          autoComplete="off"
          placeholder={files ? `Projects, files of ${files.project}, sessions, notes, actions` : "Projects, sessions, notes, actions"}
          onChange={(ev) => {
            setQuery(ev.target.value);
            setAt(0);
          }}
        />
      </label>
      <div className="results" ref={list} onMouseDown={keepFocus}>
        {sections.map((s) => (
          <section key={s.scope} aria-label={s.title}>
            <h3>{s.title}</h3>
            {s.rows.map((row) => {
              const i = index++;
              return (
                <button key={row.id} type="button" tabIndex={-1} className="row" aria-current={i === sel} onMouseMove={() => setAt(i)} onClick={() => onChoose(row)}>
                  <RowMark row={row} />
                  <span className="name">
                    <Marked text={row.label} marks={row.labelMarks} />
                  </span>
                  <span className="where end">
                    <Marked text={row.where} marks={row.whereMarks} />
                  </span>
                </button>
              );
            })}
          </section>
        ))}
        {files && scope === "files" && !paths && <p className={`nothing${pathsError ? " error" : ""}`}>{pathsError ? `The files cannot be read: ${pathsError}` : "Reading the files…"}</p>}
        {rows.length === 0 && (paths || scope !== "files") && <p className="nothing">{matched.trim() ? `Nothing matches “${matched.trim()}”.` : "Nothing to show."}</p>}
      </div>
      <footer>
        <span>Enter opens</span>
        <span>Tab changes the scope</span>
        <span>Esc closes</span>
      </footer>
    </Overlay>
  );
}

function RowMark({ row }: { row: Row }) {
  switch (row.kind) {
    case "project":
    case "session":
      return <StateMark state={row.state} />;
    case "file":
      return <FileCode />;
    case "note":
      return <NotebookPen />;
    case "action":
      return <Zap />;
  }
}
