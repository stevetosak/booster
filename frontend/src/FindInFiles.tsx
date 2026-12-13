import { Filter, Search } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CodeRoom, Spot } from "./codeRoom";
import type { Core, FindQuery, Found, Hit } from "./core";
import { reselect, spotOf, summaryOf, type FindOption, type FindState } from "./find";
import { HitList, HitPreview } from "./Hits";
import { keepFocus, takeKey } from "./input";
import { isKey, keyOf, type PlaceKey } from "./keys";
import { moved, Overlay } from "./popup";

/** How long the typing pauses before the search runs, in ms. */
const typingPause = 150;

const options: { option: FindOption; label: string; title: string; key: PlaceKey }[] = [
  { option: "case", label: "Aa", title: "Match case", key: "matchCase" },
  { option: "word", label: "W", title: "Words", key: "words" },
  { option: "regex", label: ".*", title: "Regex", key: "regex" },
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
  const input = useRef<HTMLInputElement>(null);
  const hits = found?.hits ?? [];
  const sel = Math.min(at, hits.length - 1);
  const hit: Hit | undefined = hits[sel];
  const selected = useRef(hit);
  selected.current = hit;
  const read = useCallback((path: string) => core.readFile(place.project, place.dir, path).then((f) => f.text), [core, place.project, place.dir]);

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

  const change = (q: Partial<FindQuery>) => setQuery((old) => ({ ...old, ...q }));
  const open = (i: number) => hits[i] && onOpen(hits[i].path, spotOf(hits[i]));

  return (
    <Overlay
      label="Find in files"
      className="popup wide find"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        const option = options.find((o) => isKey(ev, o.key))?.option;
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
            <button key={o.option} type="button" tabIndex={-1} title={`${o.title} (${keyOf(o.key)})`} aria-pressed={query[o.option]} onClick={() => change({ [o.option]: !query[o.option] })}>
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
      <HitList hits={hits} selected={sel} onSelect={setAt} onOpen={open}>
        {error && <p className="nothing error">{error}</p>}
        {!error && !busy && found && hits.length === 0 && <p className="nothing">No line holds this text.</p>}
        {!query.text && <p className="nothing">Type the text to find in the files of {place.where}.</p>}
      </HitList>
      <HitPreview room={room} dir={place.dir} hit={hit} read={read} />
      <footer>
        <span>Enter opens the file at the match</span>
        <span>{options.map((o) => keyOf(o.key)).join(", ")}: the options</span>
        <span>Esc closes</span>
        <span className="count">{busy ? "Searching…" : found ? summaryOf(found) : ""}</span>
      </footer>
    </Overlay>
  );
}
