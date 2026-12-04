import { Bot, Folder, FolderGit2, GitBranch, Pi, Plus, SquareTerminal, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { dayTime } from "./board";
import type { Core, FolderChoice, Kind, RecentList, Session } from "./core";
import { firstText, foundRows, parentOf, startDir, usedRows, type FolderRow } from "./folders";
import { keepFocus, takeKey } from "./input";
import { fullDir, kindNames, placesOf, shortDir, type Group } from "./model";
import { Anchored, Marked, moved, useSelectedInView, type Point } from "./popup";

/** How long the typing pauses before the folders are read, in ms. */
const typingPause = 120;

const allKinds: Kind[] = ["claude", "pi", "shell"];

const kindIcons: Record<Kind, LucideIcon> = { claude: Bot, pi: Pi, shell: SquareTerminal };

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
  /** The point it drops from, under the + of the tab strip; none puts it at the top of the window with its title. */
  at?: Point;
  onStart(kind: Kind, dir: string): void;
  onDismiss(): void;
}

/** How many sessions of a kind run in a checkout, or in Folders in a folder. */
export function sessionsHere(sessions: Session[], kind: Kind, dir: string, inProject: boolean): number {
  return sessions.filter((s) => s.kind === kind && (inProject ? s.worktree : s.dir) === dir).length;
}

/**
 * Starts a session: a menu that drops from the + of the tab strip. In a
 * Project the checkouts are chips on top, the one on the screen first, and a
 * digit starts what runs at once; in Folders a folder field with its
 * completion takes their place, Tab turns what runs and Enter starts it.
 */
export function NewSession({ core, group, preferred, home, forNote, now, at, onStart, onDismiss }: Props) {
  const kinds = forNote ? allKinds.filter((k) => k !== "shell") : allKinds;
  const [kind, setKind] = useState(0);
  const places = group?.project ? placesOf(group.project, preferred) : null;
  const folders = useFolders(core, home, firstText(preferred ?? home, home), !places);
  const [chosen, choose] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  useSelectedInView(list, folders.at);
  const place = places ? Math.min(chosen, places.length - 1) : 0;
  const dir = places ? places[place].dir : startDir(folders.text, home);
  const start = (k: number) => {
    if (dir && kinds[k]) onStart(kinds[k], dir);
  };
  const here = (k: Kind) => (dir ? sessionsHere(group?.sessions ?? [], k, dir, !!places) : 0);
  const turn = (n: number, step: number) => (n + step + kinds.length) % kinds.length;
  const repository = !places && folders.rows[folders.at]?.repo && !folders.rows[folders.at].project;
  const hint = places
    ? places.length > 1 && "Left and Right pick the checkout"
    : repository
      ? "Tab changes what runs; Alt+A adds the repository as a Project"
      : "Up and Down pick a folder, Tab what runs";

  const key = (ev: KeyboardEvent) => {
    if (ev.key === "Enter") return start(kind);
    const tab = ev.key === "Tab" && !ev.ctrlKey && !ev.altKey;
    if (!places) {
      if (!tab) return folders.key(ev);
      takeKey(ev);
      return setKind(turn(kind, ev.shiftKey ? -1 : 1));
    }
    const digit = /^Digit([1-9])$/.exec(ev.code);
    if (digit && !ev.ctrlKey && !ev.altKey && !ev.shiftKey && !ev.metaKey) {
      takeKey(ev);
      return start(Number(digit[1]) - 1);
    }
    if (tab) takeKey(ev);
    const side = tab ? (place + (ev.shiftKey ? -1 : 1) + places.length) % places.length : moved(ev, place, places.length, "ArrowLeft", "ArrowRight");
    if (side !== null) return choose(side);
    const next = moved(ev, kind, kinds.length, "ArrowUp", "ArrowDown");
    if (next !== null) setKind(next);
  };

  return (
    <Anchored label="New session" at={at} className={places ? "new-session" : "new-session wide"} onDismiss={onDismiss} onKeyDown={key}>
      {(!at || forNote) && (
        <div className="title">
          <Plus />
          <span>
            New session in <strong>{group?.project ? group.name : "a folder"}</strong>
            {forNote ? ", with the note as its first prompt" : ""}
          </span>
        </div>
      )}
      {places ? (
        <div className="where" role="group" aria-label="Checkout" onMouseDown={keepFocus}>
          {places.map((p, i) => (
            <button key={p.dir} type="button" tabIndex={-1} aria-pressed={i === place} title={shortDir(p.dir, home)} onClick={() => choose(i)}>
              <GitBranch />
              <span className="name">{p.label}</span>
            </button>
          ))}
        </div>
      ) : (
        <>
          <label className="field small">
            <Folder />
            <span className="visually-hidden">Folder</span>
            <input value={folders.text} spellCheck={false} autoComplete="off" placeholder="A folder, as ~/Projects/app" onChange={(ev) => folders.type(ev.target.value)} />
          </label>
          <div className="results" ref={list} onMouseDown={keepFocus}>
            {folders.error && <p className="nothing error">The folders cannot be read: {folders.error}</p>}
            {folders.found.length > 0 && <h3>In {shortDir(parentOf(folders.typed, home), home)}</h3>}
            {folders.found.map((r, i) => (
              <FolderLine key={r.dir} row={r} selected={i === folders.at} now={now} onSelect={() => folders.select(i)} onStart={() => start(kind)} onAdd={() => folders.add(r)} />
            ))}
            {folders.used.length > 0 && <h3>Used before</h3>}
            {folders.used.map((r, i) => {
              const n = folders.found.length + i;
              return <FolderLine key={r.dir} row={r} selected={n === folders.at} now={now} onSelect={() => folders.select(n)} onStart={() => start(kind)} onAdd={() => folders.add(r)} />;
            })}
            {!folders.text.trim().match(/^[~/]/) && <p className="nothing">A folder starts with / or ~.</p>}
          </div>
        </>
      )}
      <hr />
      <div className="kinds" role="group" aria-label="What runs" onMouseDown={keepFocus}>
        {kinds.map((k, i) => {
          const Icon = kindIcons[k];
          const n = here(k);
          return (
            <button key={k} type="button" tabIndex={-1} className="row" aria-current={i === kind} onMouseEnter={() => setKind(i)} onClick={() => start(i)}>
              <Icon />
              <span className="name">{kindNames[k]}</span>
              <span className="end">
                {n > 0 && <span className="here">{n} here</span>}
                {places && <kbd className="key">{i + 1}</kbd>}
              </span>
            </button>
          );
        })}
      </div>
      {hint && <p className="hint">{hint}</p>}
    </Anchored>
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
