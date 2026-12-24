import { Box, Braces, FileCode, Search, Settings2, SquareFunction, SquareKanban, Variable, Zap } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type { FoundSymbol } from "./codeRoom";
import type { OutputFound } from "./core";
import { listKey, scopeNames, scopesOf, sectionsOf, symbolMark, type Row, type Scope, type SettingHit, type Sources } from "./everywhere";
import { keepFocus, takeKey } from "./input";
import { KeyBox, Marked, moved, useSelectedInView } from "./popup";
import { ProjectMark } from "./ProjectMark";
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

/** What the sessions of the place said, which the core finds in their transcripts per query. */
export interface OutputSource {
  find(query: string, signal: AbortSignal): Promise<OutputFound>;
}

/** How long the typing pauses before the servers or the core are asked, in ms. */
const typingPause = 150;

/** An answer to a query, or why there is none. */
interface Answer<T> {
  query: string;
  found: T | null;
  error: string;
}

/**
 * Asks once the typing pauses, while its scope is on the screen; a new query
 * cancels the last, whose answer stays until the new one comes.
 */
function useAsked<T>(find: ((query: string, signal: AbortSignal) => Promise<T>) | undefined, of: string, on: boolean, query: string): { answer: Answer<T> | null; asking: boolean } {
  const [answer, setAnswer] = useState<Answer<T> | null>(null);
  const [asking, setAsking] = useState(false);
  const latest = useRef(find);
  latest.current = find;
  const asked = query.trim();
  useEffect(() => {
    const find = latest.current;
    if (!find || !on || !asked) {
      setAnswer(null);
      setAsking(false);
      return;
    }
    const stop = new AbortController();
    setAsking(true);
    const end = (a: Answer<T>) => {
      if (stop.signal.aborted) return;
      setAnswer(a);
      setAsking(false);
    };
    const timer = setTimeout(() => {
      find(asked, stop.signal).then(
        (found) => end({ query: asked, found, error: "" }),
        (e: unknown) => end({ query: asked, found: null, error: e instanceof Error ? e.message : String(e) }),
      );
    }, typingPause);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [of, on, asked]);
  return { answer, asking };
}

interface Props {
  sources: Omit<Sources, "files" | "symbols" | "output">;
  /** Null on the Overview and in Folders. */
  files: FileSource | null;
  symbols: SymbolSource | null;
  output: OutputSource;
  now: Date;
  /** Opens a row; a switch of the settings flips, and the popup stays. */
  onChoose(row: Row): void;
  onDismiss(): void;
}

/**
 * Search Everywhere, in the island: the Projects, the current Project's files,
 * the sessions, the cards, the settings, the actions and what the sessions
 * said. A light falls from the line that is typed in on the list, and what fits
 * the words is lit.
 */
export function SearchEverywhere({ sources, files, symbols, output, now, onChoose, onDismiss }: Props) {
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<Scope>("all");
  const [at, setAt] = useState(0);
  const [paths, setPaths] = useState<string[] | null>(null);
  const [pathsError, setPathsError] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const symbolsOf = symbols?.project ?? "";
  const { answer: named, asking: askingServers } = useAsked(symbols?.find, symbolsOf, scope === "symbols", query);
  const { answer: said, asking: askingCore } = useAsked(output.find, "", scope === "output", query);
  const found = named?.found;
  const heard = said?.found;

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
    () => sectionsOf({ ...sources, files: project && paths ? { project, paths } : null, symbols: symbolsOf && found ? { project: symbolsOf, found } : null, output: said && heard ? { query: said.query, found: heard } : null }, matched, scope, now),
    [sources, project, paths, symbolsOf, found, said, heard, matched, scope, now],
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
    <KeyBox
      label="Search Everywhere"
      className="popup search-face"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        const next = moved(ev, sel, rows.length, "ArrowUp", "ArrowDown");
        if (next !== null) return setAt(next);
        const does = listKey(ev, rows[sel], scopes, scope);
        if (!does) return;
        takeKey(ev);
        if ("open" in does) onChoose(does.open);
        else choose(does.scope);
      }}
    >
      <label className="field lit falls">
        <Search />
        <span className="visually-hidden">Search</span>
        <input
          value={query}
          spellCheck={false}
          autoComplete="off"
          placeholder={placeholderOf(scope, symbolsOf, files?.project)}
          onChange={(ev) => {
            setQuery(ev.target.value);
            setAt(0);
          }}
        />
      </label>
      <div className="seg" role="group" aria-label="Search in" onMouseDown={keepFocus}>
        {scopes.map((s) => (
          <button key={s} type="button" tabIndex={-1} aria-pressed={s === scope} onClick={() => choose(s)}>
            {scopeNames[s]}
          </button>
        ))}
        <kbd>Shift Shift</kbd>
      </div>
      <div className="results" ref={list} onMouseDown={keepFocus}>
        {sections.map((s) => (
          <section key={s.scope} aria-label={s.title}>
            <h3>{s.title}</h3>
            {s.rows.map((row) => {
              const i = index++;
              return (
                <button key={row.id} type="button" tabIndex={-1} className={row.kind === "output" ? "row hit" : "row"} aria-current={i === sel} onMouseMove={() => setAt(i)} onClick={() => onChoose(row)}>
                  <RowText row={row} />
                </button>
              );
            })}
          </section>
        ))}
        {files && scope === "files" && !paths && <p className={`nothing${pathsError ? " error" : ""}`}>{pathsError ? `The files cannot be read: ${pathsError}` : "Reading the files…"}</p>}
        {scope === "symbols" && !query.trim() && <p className="nothing">Type a symbol's name: the language servers of {symbolsOf} find it.</p>}
        {scope === "symbols" && query.trim() && askingServers && !found && <p className="nothing">Asking the language servers…</p>}
        {scope === "symbols" && named?.error && <p className="nothing error">{named.error}</p>}
        {scope === "output" && !query.trim() && <p className="nothing">Type what an agent said or was told: Output searches the transcripts of the sessions here.</p>}
        {scope === "output" && query.trim() && askingCore && !heard && <p className="nothing">Searching the transcripts…</p>}
        {scope === "output" && said?.error && <p className="nothing error">The transcripts cannot be searched: {said.error}</p>}
        {rows.length === 0 && (scope === "files" ? paths : scope === "symbols" ? found && !askingServers : scope === "output" ? heard && !askingCore : true) && <p className="nothing">{matched.trim() ? `Nothing matches “${matched.trim()}”.` : "Nothing to show."}</p>}
      </div>
      <footer>
        <span>{enterOf(rows[sel])}</span>
        <span>Tab changes the scope</span>
        <span>Esc closes</span>
      </footer>
    </KeyBox>
  );
}

/** What the field asks for in a scope. */
function placeholderOf(scope: Scope, symbolsOf: string, project: string | undefined): string {
  if (scope === "symbols") return `Symbols of ${symbolsOf}`;
  if (scope === "output") return "What an agent said or was told";
  return project === undefined ? "Projects, sessions, cards, settings, actions" : `Projects, files of ${project}, sessions, cards, settings, actions`;
}

/** What a row shows: its name and where it is; a hit of Output also what was said, on a second line. */
export function RowText({ row }: { row: Row }) {
  const mark = <ProjectMark project={row.project} named />;
  const line = (
    <>
      <RowMark row={row} />
      {row.kind === "project" && mark}
      <span className="name">
        <Marked text={row.label} marks={row.labelMarks} />
      </span>
      <span className="where end">
        {row.kind !== "project" && mark}
        <Marked text={row.where} marks={row.whereMarks} />
      </span>
    </>
  );
  if (row.kind === "setting") {
    return (
      <>
        {line}
        <SettingValue setting={row.setting} />
      </>
    );
  }
  if (row.kind !== "output") return line;
  return (
    <>
      <span className="top">{line}</span>
      <span className="snip">
        <Marked text={row.hit.text} marks={row.hit.ranges.map(([start, end]) => ({ start, end }))} />
      </span>
    </>
  );
}

/** What Enter does with the selected row. */
function enterOf(row: Row | undefined): string {
  if (row?.kind === "output") return "Enter opens the transcript there";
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
    case "output":
      return <StateMark state={row.state} />;
    case "file":
      return <FileCode />;
    case "symbol":
      return <SymbolIcon kind={row.symbol.kind} />;
    case "card":
      return <SquareKanban />;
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
