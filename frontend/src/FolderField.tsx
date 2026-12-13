/**
 * The folder field of New session and Add Project: it completes a folder's
 * path as it is typed and lists the folders used before.
 */

import { Folder, FolderGit2 } from "lucide-react";
import { useEffect, useState, type KeyboardEvent } from "react";
import { dayTime } from "./overview";
import type { Core, FolderChoice, RecentList } from "./core";
import { foundRows, usedRows, type FolderRow } from "./folders";
import { takeKey } from "./input";
import { isKey, keyOf } from "./keys";
import { fullDir } from "./model";
import { Marked, moved } from "./popup";

/** How long the typing pauses before the folders are read, in ms. */
export const typingPause = 120;

interface LineProps {
  row: FolderRow;
  selected: boolean;
  now: Date;
  onSelect(): void;
  /** A double click: what Enter does with the row. */
  onChoose?(): void;
  /** Adds the row's repository as a Project; without it the row has no Add button. */
  onAdd?(): void;
}

/** A folder of the field's list: a repository, the Project it is in, or when a session used it. */
export function FolderLine({ row, selected, now, onSelect, onChoose, onAdd }: LineProps) {
  const repository = row.repo && !row.project;
  return (
    <button type="button" tabIndex={-1} className="row" aria-current={selected} onClick={onSelect} onDoubleClick={onChoose}>
      {row.repo ? <FolderGit2 /> : <Folder />}
      <span className="name path">
        <bdi>
          <Marked text={row.label} marks={row.marks} />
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

/**
 * The folder field: what the Operator typed, the folders it lists, and the
 * row the arrows chose, which the field then shows. -1 is no row.
 */
export function useFolders(core: Pick<Core, "folders" | "recent" | "addProject">, home: string, first: string, on: boolean) {
  const [typed, setTyped] = useState(first);
  const [at, setAt] = useState(-1);
  const [found, setFound] = useState<FolderChoice[]>([]);
  const [used, setUsed] = useState<RecentList["folders"]>([]);
  const [error, setError] = useState("");
  const [again, setAgain] = useState(0);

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
    const timer = setTimeout(() => {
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
    }, typingPause);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [core, home, typed, on, again]);

  const foundList = foundRows(typed, home, found);
  const usedList = usedRows(typed, home, used, foundList);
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
    used: usedList,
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
