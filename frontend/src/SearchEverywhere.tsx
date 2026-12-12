import { Box, Braces, FileCode, NotebookPen, Search, Settings2, SquareFunction, Variable, Zap } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type { FoundSymbol } from "./codeRoom";
import { scopeNames, scopesOf, sectionsOf, symbolMark, type Row, type Scope, type SettingHit, type Sources } from "./everywhere";
import { keepFocus, takeKey } from "./input";
import { Marked, moved, Overlay, useSelectedInView } from "./popup";
import { StateMark } from "./StateMark";

/** The current Project's files, read once the popup opens. */
export interface FileSource {
  project: string;
  load(): Promise<string[]>;
}

/** The current Project's symbols, which its language servers find per query. */
export interface SymbolSource {
  project: string;
  find(query: string, signal: AbortSignal): Promise<FoundSymbol[]>;
}

/** How long the typing pauses before the servers are asked, in ms. */
const typingPause = 150;

interface Props {
  sources: Omit<Sources, "files" | "symbols">;
  /** Null on the Board and in Folders. */
  files: FileSource | null;
  symbols: SymbolSource | null;
  now: Date;
  /** Opens a row; a switch of the settings flips, and the popup stays. */
  onChoose(row: Row): void;
  onDismiss(): void;
}

/** Search Everywhere: the Projects, the current Project's files, the sessions, the notes, the settings and the actions. */
export function SearchEverywhere({ sources, files, symbols, now, onChoose, onDismiss }: Props) {
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<Scope>("all");
  const [at, setAt] = useState(0);
  const [paths, setPaths] = useState<string[] | null>(null);
  const [pathsError, setPathsError] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const [found, setFound] = useState<FoundSymbol[] | null>(null);
  const [symbolsError, setSymbolsError] = useState("");
  const [asking, setAsking] = useState(false);
  const finder = useRef(symbols?.find);
  finder.current = symbols?.find;
  const symbolsOf = symbols?.project ?? "";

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

  // In Symbols, the servers find the symbols once the typing pauses; a new query cancels the last.
  useEffect(() => {
    const find = finder.current;
    if (!find || scope !== "symbols" || !query.trim()) {
      setFound(null);
      setSymbolsError("");
      setAsking(false);
      return;
    }
    const stop = new AbortController();
    setAsking(true);
    const timer = setTimeout(() => {
      find(query.trim(), stop.signal).then(
        (f) => {
          setFound(f);
          setSymbolsError("");
          setAsking(false);
        },
        (e: unknown) => {
          if (stop.signal.aborted) return;
          setFound(null);
          setSymbolsError(e instanceof Error ? e.message : String(e));
          setAsking(false);
        },
      );
    }, typingPause);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [symbolsOf, scope, query]);

  const scopes = scopesOf(files !== null);
  // Matching thousands of paths takes time: the field shows each letter first
  // and the rows follow; they are not matched again as the mouse moves.
  const matched = useDeferredValue(query);
  const project = files?.project ?? "";
  const sections = useMemo(
    () => sectionsOf({ ...sources, files: project && paths ? { project, paths } : null, symbols: symbolsOf && found ? { project: symbolsOf, found } : null }, matched, scope, now),
    [sources, project, paths, symbolsOf, found, matched, scope, now],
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
          placeholder={scope === "symbols" ? `Symbols of ${symbolsOf}` : files ? `Projects, files of ${files.project}, sessions, notes, settings, actions` : "Projects, sessions, notes, settings, actions"}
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
                  {row.kind === "setting" && <SettingValue setting={row.setting} />}
                </button>
              );
            })}
          </section>
        ))}
        {files && scope === "files" && !paths && <p className={`nothing${pathsError ? " error" : ""}`}>{pathsError ? `The files cannot be read: ${pathsError}` : "Reading the files…"}</p>}
        {scope === "symbols" && !query.trim() && <p className="nothing">Type a symbol's name: the language servers of {symbolsOf} find it.</p>}
        {scope === "symbols" && query.trim() && asking && !found && <p className="nothing">Asking the language servers…</p>}
        {scope === "symbols" && symbolsError && <p className="nothing error">{symbolsError}</p>}
        {rows.length === 0 && (scope === "files" ? paths : scope === "symbols" ? found && !asking : true) && <p className="nothing">{matched.trim() ? `Nothing matches “${matched.trim()}”.` : "Nothing to show."}</p>}
      </div>
      <footer>
        <span>{enterOf(rows[sel])}</span>
        <span>Tab changes the scope</span>
        <span>Esc closes</span>
      </footer>
    </Overlay>
  );
}

/** What Enter does with the selected row. */
function enterOf(row: Row | undefined): string {
  if (row?.kind !== "setting") return "Enter opens";
  return row.setting.on === undefined ? "Enter opens Settings there" : "Enter flips the switch";
}

/** A setting's value now: a switch as its control shows it. */
function SettingValue({ setting }: { setting: SettingHit }) {
  if (setting.on === undefined) return setting.value ? <span className="value">{setting.value}</span> : null;
  return (
    <span className="value">
      {setting.value}
      <span className="switch" aria-hidden="true" aria-checked={setting.on} />
    </span>
  );
}

function RowMark({ row }: { row: Row }) {
  switch (row.kind) {
    case "project":
    case "session":
      return <StateMark state={row.state} />;
    case "file":
      return <FileCode />;
    case "symbol":
      return <SymbolIcon kind={row.symbol.kind} />;
    case "note":
      return <NotebookPen />;
    case "setting":
      return <Settings2 />;
    case "action":
      return <Zap />;
  }
}

function SymbolIcon({ kind }: { kind: number }) {
  switch (symbolMark(kind)) {
    case "function":
      return <SquareFunction />;
    case "type":
      return <Box />;
    case "value":
      return <Variable />;
    case "other":
      return <Braces />;
  }
}
