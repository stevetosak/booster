import { Filter, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { CodeRoom, Preview, Spot } from "./codeRoom";
import type { Core, FindQuery, Found, Hit } from "./core";
import { optionKeys, reselect, shownLine, spotOf, summaryOf, type FindOption, type FindState } from "./find";
import { keepFocus, takeKey } from "./input";
import { Marked, moved, Overlay, useSelectedInView } from "./popup";

/** How long the typing pauses before the search runs, in ms. */
const typingPause = 150;

const options: { option: FindOption; label: string; title: string }[] = [
  { option: "case", label: "Aa", title: "Match case (Alt+C)" },
  { option: "word", label: "W", title: "Words (Alt+W)" },
  { option: "regex", label: ".*", title: "Regex (Alt+X)" },
];

interface Props {
  core: Pick<Core, "find" | "readFile">;
  room: Pick<CodeRoom, "preview">;
  /** The checkout the code room shows, and how it is named. */
  place: { project: string; dir: string; where: string };
  /** The last search, as it opens. */
  last: FindState;
  /** Each change of the search, for the next time. */
  onKeep(s: FindState): void;
  onOpen(path: string, at: Spot): void;
  onDismiss(): void;
}

/**
 * Find in files, as in JetBrains: the text with its options and a file mask,
 * the matching lines, and the selected one in a read-only preview. Enter opens
 * the file at the match.
 */
export function FindInFiles({ core, room, place, last, onKeep, onOpen, onDismiss }: Props) {
  const same = last.dir === place.dir;
  const [query, setQuery] = useState<FindQuery>(last.query);
  const [found, setFound] = useState<Found | null>(same ? last.found : null);
  const [at, setAt] = useState(same ? last.at : 0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const texts = useRef(new Map<string, Promise<string>>());
  const hits = found?.hits ?? [];
  const sel = Math.min(at, hits.length - 1);
  const hit: Hit | undefined = hits[sel];
  const selected = useRef(hit);
  selected.current = hit;
  useSelectedInView(list, sel);

  // The last text is selected, so that typing replaces it.
  useEffect(() => input.current?.select(), []);

  useEffect(() => onKeep({ query, dir: place.dir, found, at: Math.max(0, sel) }), [onKeep, query, place.dir, found, sel]);

  useEffect(() => {
    if (!query.text) {
      setFound(null);
      setError("");
      setBusy(false);
      return;
    }
    const stop = new AbortController();
    setBusy(true);
    const timer = setTimeout(() => {
      core.find(place.project, place.dir, query, stop.signal).then(
        (f) => {
          setFound(f);
          setError("");
          setAt(reselect(selected.current, f.hits));
          setBusy(false);
        },
        (e: unknown) => {
          if (stop.signal.aborted) return;
          setFound(null);
          setError(e instanceof Error ? e.message : String(e));
          setBusy(false);
        },
      );
    }, typingPause);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [core, place.project, place.dir, query]);

  useEffect(() => {
    let alive = true;
    let made: Preview | null = null;
    room.preview(host.current!).then(
      (p) => {
        made = p;
        if (alive) setPreview(p);
        else p.dispose();
      },
      () => {}, // no editor: the list still works
    );
    return () => {
      alive = false;
      made?.dispose();
    };
  }, [room]);

  useEffect(() => {
    if (!preview) return;
    if (!hit) return preview.clear();
    let alive = true;
    let text = texts.current.get(hit.path);
    if (!text) {
      text = core.readFile(place.project, place.dir, hit.path).then((f) => f.text);
      texts.current.set(hit.path, text);
      text.catch(() => texts.current.delete(hit.path));
    }
    text.then(
      (t) => alive && preview.show(place.dir, hit.path, t, hit.line, hit.columns),
      () => alive && preview.clear(),
    );
    return () => {
      alive = false;
    };
  }, [core, preview, place.project, place.dir, hit]);

  const change = (q: Partial<FindQuery>) => setQuery((old) => ({ ...old, ...q }));
  const open = (i: number) => hits[i] && onOpen(hits[i].path, spotOf(hits[i]));

  return (
    <Overlay
      label="Find in files"
      className="popup wide find"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        const option = ev.altKey && !ev.ctrlKey && !ev.metaKey ? optionKeys[ev.code] : undefined;
        const next = moved(ev, sel, hits.length, "ArrowUp", "ArrowDown");
        if (option) {
          takeKey(ev);
          change({ [option]: !query[option] });
        } else if (next !== null) setAt(next);
        else if (ev.key === "Enter") open(sel);
      }}
    >
      <div className="head">
        <strong>Find in files</strong>
        <span>in {place.where}</span>
      </div>
      <div className="field">
        <Search />
        <input ref={input} aria-label="Text to find" placeholder="Text to find" value={query.text} spellCheck={false} autoComplete="off" onChange={(ev) => change({ text: ev.target.value })} />
        <div className="options" role="group" aria-label="Options" onMouseDown={keepFocus}>
          {options.map((o) => (
            <button key={o.option} type="button" tabIndex={-1} title={o.title} aria-pressed={query[o.option]} onClick={() => change({ [o.option]: !query[o.option] })}>
              {o.label}
            </button>
          ))}
        </div>
      </div>
      <label className="field small">
        <Filter />
        <span className="visually-hidden">File mask</span>
        <input placeholder="File mask, as *.go, !*_test.go" value={query.mask} spellCheck={false} autoComplete="off" onChange={(ev) => change({ mask: ev.target.value })} />
      </label>
      <div className="results hits" ref={list} onMouseDown={keepFocus}>
        {hits.map((h, i) => {
          const line = shownLine(h);
          return (
            <button key={`${h.path}:${h.line}`} type="button" tabIndex={-1} className="row hit" aria-current={i === sel} title={`${h.path}:${h.line}`} onClick={() => setAt(i)} onDoubleClick={() => open(i)}>
              <span className="text">
                <Marked text={line.text} marks={line.marks} />
              </span>
              <span className="where">
                {h.path.slice(h.path.lastIndexOf("/") + 1)}:{h.line}
              </span>
            </button>
          );
        })}
        {error && <p className="nothing error">{error}</p>}
        {!error && !busy && found && hits.length === 0 && <p className="nothing">No line holds this text.</p>}
        {!query.text && <p className="nothing">Type the text to find in the files of {place.where}.</p>}
      </div>
      <div className="preview-title">{hit ? `${hit.path}:${hit.line}` : " "}</div>
      <div className="preview" ref={host} />
      <footer>
        <span>Enter opens the file at the match</span>
        <span>Alt+C, Alt+W, Alt+X: the options</span>
        <span>Esc closes</span>
        <span className="count">{busy ? "Searching…" : found ? summaryOf(found) : ""}</span>
      </footer>
    </Overlay>
  );
}
