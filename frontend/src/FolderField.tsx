/**
 * The folder field of New session, New Agent and Add a Project: it completes a
 * folder's path as it is typed and lists the folders used before.
 */

import { Folder, FolderGit2 } from "lucide-react";
import { Fragment, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { dayTime } from "./overview";
import type { Core, FolderChoice, RecentList } from "./core";
import { foundRows, parentOf, usedRows, type FolderRow } from "./folders";
import { takeKey } from "./input";
import { isKey, keyOf } from "./keys";
import { fullDir, shortDir } from "./model";
import { Marked, moved } from "./popup";

/** How long the typing pauses before the folders are read, in ms. */
export const typingPause = 120;

interface LineProps {
  row: FolderRow;
  /** Its name alone: the heading above it says where it lies. */
  named: boolean;
  selected: boolean;
  now: Date;
  onSelect(): void;
  /** A double click: what Enter does with the row. */
  onChoose?(): void;
  /** Adds the row's repository as a Project; without it the row has no Add button. */
  onAdd?(): void;
}

/** A folder of the field's list: a repository, the Project it is in, or when a session used it. */
function FolderLine({ row, named, selected, now, onSelect, onChoose, onAdd }: LineProps) {
  const repository = row.repo && !row.project;
  const from = named ? row.label.lastIndexOf("/") + 1 : 0;
  return (
    <button type="button" tabIndex={-1} className="row" aria-current={selected} onClick={onSelect} onDoubleClick={onChoose}>
      {row.repo ? <FolderGit2 /> : <Folder />}
      <span className="name path">
        <bdi>
          <Marked text={row.label.slice(from)} marks={row.marks.map((m) => ({ start: m.start - from, end: m.end - from }))} />
        </bdi>
      </span>
      {repository && selected && onAdd ? (
        <span
          role="button"
          className="btn sm end"
          title={`Add the repository as a Project (${keyOf("addRepository")})`}
          onClick={(ev) => {
            ev.stopPropagation();
            onAdd();
          }}
        >
          Add as a Project
        </span>
      ) : (
        <span className="where end">{row.project ? `in ${row.project}` : repository ? "a repository" : row.used ? `used ${dayTime(row.used, now)}` : ""}</span>
      )}
    </button>
  );
}

interface RowsProps {
  folders: Folders;
  home: string;
  now: Date;
  /** A click; the row alone is chosen when none is given. */
  onSelect?(i: number): void;
  onChoose?(): void;
  /** A repository can be added as a Project from its row. */
  canAdd?: boolean;
}

/** The list of the folder field: what lies under the typed path, by name, then the folders used before. */
export function FolderRows({ folders, home, now, onSelect = folders.select, onChoose, canAdd }: RowsProps) {
  const { error, found, rows, at, typed, add } = folders;
  return (
    <>
      {error && <p className="nothing error">The folders cannot be read: {error}</p>}
      {rows.map((r, i) => (
        <Fragment key={r.dir}>
          {i === 0 && found.length > 0 && <h3>In {shortDir(parentOf(typed, home), home)}</h3>}
          {i === found.length && <h3>Used before</h3>}
          <FolderLine row={r} named={i < found.length} selected={i === at} now={now} onSelect={() => onSelect(i)} onChoose={onChoose} onAdd={canAdd ? () => add(r) : undefined} />
        </Fragment>
      ))}
    </>
  );
}

export type Folders = ReturnType<typeof useFolders>;

/**
 * The folder field: what the Operator typed, the folders it lists, and the
 * row the arrows chose, which the field then shows. -1 is no row.
 */
export function useFolders(core: Pick<Core, "folders" | "recent" | "addProject">, home: string, first: string, on: boolean) {
  const [typed, setTyped] = useState(first);
  const [at, setAt] = useState(-1);
  /** None before the first answer, and the list waits for it: it would change under the eye. */
  const [found, setFound] = useState<FolderChoice[] | null>(null);
  const [used, setUsed] = useState<RecentList["folders"]>([]);
  const [error, setError] = useState("");
  const [again, setAgain] = useState(0);
  const isFirst = useRef(true);

  useEffect(() => {
    if (!on) return;
    let alive = true;
    core.recent().then(
      (l) => alive && setUsed(l.folders),
      () => {}, // no folders used before: the field still works
    );
    return () => {
      alive = false;
    };
  }, [core, on]);

  useEffect(() => {
    const prefix = fullDir(typed, home);
    if (!on || !prefix.startsWith("/")) {
      setFound([]);
      return;
    }
    const stop = new AbortController();
    const read = () => {
      isFirst.current = false;
      core.folders(prefix, stop.signal).then(
        (f) => {
          setFound(f);
          setError("");
        },
        (e: unknown) => {
          if (stop.signal.aborted) return;
          setFound([]);
          setError(e instanceof Error ? e.message : String(e));
        },
      );
    };
    const timer = setTimeout(read, isFirst.current ? 0 : typingPause);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [core, home, typed, on, again]);

  const foundList = foundRows(typed, home, found ?? []);
  const usedList = found ? usedRows(typed, home, used, foundList) : [];
  const rows = [...foundList, ...usedList];
  const sel = Math.min(at, rows.length - 1);
  const text = sel >= 0 ? rows[sel].label : typed;
  const add = (r: FolderRow) => {
    core.addProject(r.dir).then(
      () => setAgain((n) => n + 1), // the row now names its Project
      (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    );
  };
  return {
    typed,
    text,
    at: sel,
    rows,
    found: foundList,
    error,
    type(value: string) {
      setTyped(value);
      setAt(-1);
    },
    select: setAt,
    add,
    key(ev: KeyboardEvent) {
      // From the typed text Down goes to the first row and Up to the last; past the ends, back to the text.
      const next = moved(ev, sel + 1, rows.length + 1, "ArrowUp", "ArrowDown");
      if (next !== null) setAt(next - 1);
      else if (isKey(ev, "addRepository") && rows[sel]?.repo && !rows[sel].project) {
        takeKey(ev);
        add(rows[sel]);
      }
    },
  };
}
