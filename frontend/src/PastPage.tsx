import { ArrowLeft, Search } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type MutableRefObject } from "react";
import { useToday } from "./clock";
import { noAgent, type Core, type PastList, type PastSession } from "./core";
import { keepFocus, takeKey } from "./input";
import { plural } from "./overview";
import { cameOf, clockTime, daysOf, ranFor, whoseOf, type PastAt } from "./past";
import { PastMark } from "./PastMark";

/** Gives the keys to the past sessions: to their filter where that is asked for, else to where they were. */
export type FocusPast = ((to?: "filter") => void) | undefined;

interface Props {
  core: Pick<Core, "pastSessions">;
  at: PastAt;
  /** Takes how the list gets the keys: in the row that was open last, else in the filter. */
  focus: MutableRefObject<FocusPast>;
  /** It changes when a session ends, and the list is read again. */
  live: string;
  onNarrow(to: Partial<Pick<PastAt, "text" | "agent">>): void;
  onOpen(id: string): void;
  onLeave(): void;
}

/** How many sessions the list has first, and how many more each time. */
const pageOf = 100;

/** How long the text rests before the core looks for it, in ms. */
const restFor = 120;

/**
 * The list of all past sessions over the main area, the last ended first, by
 * their days. The core finds and counts them, since there are thousands after a
 * year. The keys start in the filter; the arrows go through the rows, and Enter
 * opens one. While one is open the list stays behind it as it was.
 */
export function PastPage({ core, at, focus, live, onNarrow, onOpen, onLeave }: Props) {
  const [limit, setLimit] = useState(pageOf);
  const [found, setFound] = useState<PastList | null>(null);
  const [error, setError] = useState("");
  const root = useRef<HTMLElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const opened = useRef("");
  /** How many rows there were when the Operator asked for more. */
  const had = useRef(0);
  const today = useToday();

  useEffect(() => {
    const stop = new AbortController();
    const timer = setTimeout(
      () =>
        core.pastSessions({ text: at.text, agent: at.agent, limit }, stop.signal).then(
          (list) => {
            setFound(list);
            setError("");
          },
          (e: unknown) => !stop.signal.aborted && setError(e instanceof Error ? e.message : String(e)),
        ),
      at.text ? restFor : 0,
    );
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [core, at.text, at.agent, limit, live]);

  const open = at.session !== null;
  useEffect(() => {
    if (!open) focus.current = (to) => ((to !== "filter" && root.current?.querySelector<HTMLElement>(`[data-past="${opened.current}"]`)) || field.current)?.focus();
  }, [focus, open]);

  // The keys go on at the first of the new rows, where the button was.
  useEffect(() => {
    if (had.current) root.current?.querySelectorAll<HTMLElement>("[data-past]")[had.current]?.focus({ preventScroll: true });
    had.current = 0;
  }, [found]);

  const narrow = (to: Parameters<typeof onNarrow>[0]) => {
    setLimit(pageOf);
    opened.current = "";
    onNarrow(to);
  };

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.ctrlKey || ev.altKey || ev.metaKey || ev.shiftKey) return;
    const t = ev.target as HTMLElement;
    const inField = t instanceof HTMLInputElement;
    const rows = [...(root.current?.querySelectorAll<HTMLElement>("[data-past]") ?? [])];
    const here = rows.indexOf(t);
    const go = (i: number) => (i < 0 ? field.current : rows[Math.min(i, rows.length - 1)])?.focus();
    /** How many rows a page has. */
    const page = () => Math.max(1, Math.floor((root.current?.querySelector(".past-list")?.clientHeight ?? 0) / (rows[0]?.offsetHeight || 1)) - 1);
    switch (ev.key) {
      case "ArrowDown":
        go(here + 1);
        break;
      case "ArrowUp":
        if (here < 0) return;
        go(here - 1);
        break;
      case "PageDown":
        go(Math.max(here, 0) + page());
        break;
      case "PageUp":
        if (here < 0) return;
        go(Math.max(here - page(), 0));
        break;
      case "Home":
      case "End":
        if (inField) return;
        go(ev.key === "Home" ? 0 : rows.length - 1);
        break;
      case "Escape":
        if (inField && at.text) narrow({ text: "" });
        else onLeave();
        break;
      default:
        return;
    }
    takeKey(ev);
  };

  const chip = (agent: string, name: string, count?: number) => (
    <button key={agent} type="button" aria-pressed={at.agent === agent} onClick={() => narrow({ agent })}>
      {name}
      {count !== undefined && <span className="n">{count}</span>}
    </button>
  );
  const agents = found?.agents.map((a) => ({ key: a.agent || noAgent, name: a.agent || "No Agent", count: a.count })) ?? [];
  // The chosen Agent keeps its chip, also where the text finds none of its sessions.
  if (at.agent && !agents.some((a) => a.key === at.agent)) agents.push({ key: at.agent, name: at.agent === noAgent ? "No Agent" : at.agent, count: 0 });
  return (
    <section className="past-place" aria-label="Past sessions" ref={root} hidden={open} onKeyDown={onKeyDown}>
      <div className="past-bar">
        <label className="filter">
          <Search />
          <span className="visually-hidden">Filter the past sessions</span>
          <input ref={field} type="text" value={at.text} placeholder="A word of its name, Task or result" autoComplete="off" spellCheck={false} onChange={(ev) => narrow({ text: ev.target.value })} />
        </label>
        <div className="chips" role="group" aria-label="The Agent they worked for" onMouseDown={keepFocus}>
          {chip("", "All", found?.agents.reduce((n, a) => n + a.count, 0))}
          {agents.map((a) => chip(a.key, a.name, a.count))}
        </div>
        <button className="btn" type="button" onClick={onLeave}>
          <ArrowLeft />
          Back (Esc)
        </button>
      </div>
      <div className="past-list">
        {error && <p className="note error">The past sessions cannot be read: {error}</p>}
        {!error && !found && <p className="note">Reading the past sessions…</p>}
        {found?.sessions.length === 0 && (
          <p className="note">{at.text || at.agent ? "No past session has that." : "No session has ended yet. Each one that ends from now on is in this list."}</p>
        )}
        {found &&
          daysOf(found.sessions, today).map((d) => (
            <section key={d.name} aria-label={d.name}>
              <h3>{d.name}</h3>
              {d.sessions.map((s) => (
                <PastRow key={s.id} of={s} onOpen={() => {
                  opened.current = s.id;
                  onOpen(s.id);
                }} />
              ))}
            </section>
          ))}
        {found && found.found > found.sessions.length && (
          <button className="btn more" type="button" data-past onClick={() => {
              had.current = found.sessions.length;
              setLimit(limit + pageOf);
            }}>
            {Math.min(pageOf, found.found - found.sessions.length)} more of {plural(found.found, "session", "sessions")}
          </button>
        )}
      </div>
    </section>
  );
}

/** One past session: what it was, its Task and what came of it, and when it ended and how long it ran. */
export function PastRow({ of: s, onOpen }: { of: PastSession; onOpen(): void }) {
  const came = cameOf(s);
  return (
    <button type="button" className="past-row" data-past={s.id} onClick={onOpen}>
      <PastMark of={s} />
      <span className="name">{s.label}</span>
      <span className="task">{s.task?.goal ?? s.thread?.summary ?? ""}</span>
      <time>{clockTime(s.ended)}</time>
      <span className="whose">{whoseOf(s)}</span>
      <span className="came">{came}</span>
      <span className="ran">{ranFor(s)}</span>
    </button>
  );
}
