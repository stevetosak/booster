import { Folder, FolderGit2, GitBranch, Plus } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { dayTime } from "./board";
import type { Core, FolderChoice, Kind, RecentList } from "./core";
import { firstText, foundRows, parentOf, startDir, usedRows, type FolderRow } from "./folders";
import { keepFocus, takeKey } from "./input";
import { fullDir, kindNames, placesOf, shortDir, type Group } from "./model";
import { Marked, moved, Overlay, useSelectedInView } from "./popup";

/** How long the typing pauses before the folders are read, in ms. */
const typingPause = 120;

const allKinds: Kind[] = ["claude", "pi", "shell"];

interface Props {
  core: Pick<Core, "folders" | "recent" | "addProject">;
  /** A Project offers its checkouts; Folders, or none, a folder to type. */
  group: Group | null;
  /** The folder to offer first. */
  preferred?: string;
  home: string;
  /** The session is for a note: only an agent can take it. */
  forNote?: boolean;
  now: Date;
  onStart(kind: Kind, dir: string): void;
  onDismiss(): void;
}

/** Starts a session: what it runs, and in which checkout or folder. */
export function NewSession({ core, group, preferred, home, forNote, now, onStart, onDismiss }: Props) {
  const kinds = forNote ? allKinds.filter((k) => k !== "shell") : allKinds;
  const [kind, setKind] = useState(0);
  const places = group?.project ? placesOf(group.project, preferred) : null;
  const folders = useFolders(core, home, firstText(preferred ?? home, home), !places);
  const [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const sel = places ? Math.min(at, places.length - 1) : folders.at;
  useSelectedInView(list, sel);
  const start = () => {
    const dir = places ? places[sel].dir : startDir(folders.text, home);
    if (dir) onStart(kinds[kind], dir);
  };
  const turn = (step: number) => setKind((kind + step + kinds.length) % kinds.length);

  return (
    <Overlay
      label="New session"
      // A folder's path is longer than a checkout's branch name.
      className={places ? "popup narrow" : "popup"}
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        if (ev.key === "Tab" && !ev.ctrlKey && !ev.altKey) {
          takeKey(ev);
          turn(ev.shiftKey ? -1 : 1);
        } else if (ev.key === "Enter") start();
        else if (places) {
          const next = moved(ev, sel, places.length, "ArrowUp", "ArrowDown");
          const side = moved(ev, kind, kinds.length, "ArrowLeft", "ArrowRight");
          if (next !== null) setAt(next);
          else if (side !== null) setKind(side);
        } else folders.key(ev);
      }}
    >
      <div className="head">
        <Plus />
        <span>
          New session in <strong>{group?.project ? group.name : "a folder"}</strong>
          {forNote ? ", with the note as its first prompt" : ""}
        </span>
      </div>
      <div className="seg" role="group" aria-label="What runs" onMouseDown={keepFocus}>
        {kinds.map((k, i) => (
          <button key={k} type="button" tabIndex={-1} aria-pressed={i === kind} onClick={() => setKind(i)}>
            {kindNames[k]}
          </button>
        ))}
        <kbd>Tab</kbd>
      </div>
      {places ? (
        <div className="results" ref={list} onMouseDown={keepFocus}>
          <h3>Checkout</h3>
          {places.map((p, i) => (
            <button key={p.dir} type="button" tabIndex={-1} className="row" aria-current={i === sel} onClick={() => setAt(i)} onDoubleClick={start}>
              <GitBranch />
              <span className="name">{p.label}</span>
              <span className="where end path">
                <bdi>{shortDir(p.dir, home)}</bdi>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <>
          <label className="field">
            <Folder />
            <span className="visually-hidden">Folder</span>
            <input value={folders.text} spellCheck={false} autoComplete="off" placeholder="A folder, as ~/Projects/app" onChange={(ev) => folders.type(ev.target.value)} />
          </label>
          <div className="results" ref={list} onMouseDown={keepFocus}>
            {folders.error && <p className="nothing error">The folders cannot be read: {folders.error}</p>}
            {folders.found.length > 0 && <h3>In {shortDir(parentOf(folders.typed, home), home)}</h3>}
            {folders.found.map((r, i) => (
              <FolderLine key={r.dir} row={r} selected={i === sel} now={now} onSelect={() => folders.select(i)} onStart={start} onAdd={() => folders.add(r)} />
            ))}
            {folders.used.length > 0 && <h3>Used before</h3>}
            {folders.used.map((r, i) => {
              const n = folders.found.length + i;
              return <FolderLine key={r.dir} row={r} selected={n === sel} now={now} onSelect={() => folders.select(n)} onStart={start} onAdd={() => folders.add(r)} />;
            })}
            {!folders.text.trim().match(/^[~/]/) && <p className="nothing">A folder starts with / or ~.</p>}
          </div>
        </>
      )}
      <footer>
        <span>Tab changes what runs</span>
        <span>{places ? "Up and Down pick the checkout" : "Up and Down pick a folder"}</span>
        {!places && folders.rows[sel]?.repo && !folders.rows[sel].project && <span>Alt+A adds it as a Project</span>}
        <span>Enter starts</span>
        <span>Esc cancels</span>
      </footer>
    </Overlay>
  );
}

function FolderLine({ row, selected, now, onSelect, onStart, onAdd }: { row: FolderRow; selected: boolean; now: Date; onSelect(): void; onStart(): void; onAdd(): void }) {
  const repository = row.repo && !row.project;
  return (
    <button type="button" tabIndex={-1} className="row" aria-current={selected} onClick={onSelect} onDoubleClick={onStart}>
      {row.repo ? <FolderGit2 /> : <Folder />}
      <span className="name path">
        <bdi>
          <Marked text={row.label} marks={row.marks} />
        </bdi>
      </span>
      {repository && selected ? (
        <span
          role="button"
          className="btn sm end"
          title="Add the repository as a Project (Alt+A)"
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
function useFolders(core: Props["core"], home: string, first: string, on: boolean) {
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
      else if (ev.code === "KeyA" && ev.altKey && !ev.ctrlKey && rows[sel]?.repo && !rows[sel].project) {
        takeKey(ev);
        add(rows[sel]);
      }
    },
  };
}
