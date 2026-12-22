import { ArrowLeft, History } from "lucide-react";
import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { verdictText } from "./cards";
import { useToday } from "./clock";
import { CoreError, type Core, type PastDetail, type TranscriptTurn, type WayBack } from "./core";
import { wayText } from "./ended";
import { keepFocus } from "./input";
import { shortDir } from "./model";
import { noTranscript, ranAt, ranFor, starterText, whoseOf } from "./past";
import type { FocusPast } from "./PastPage";
import { Turns } from "./Transcript";

interface Props {
  core: Pick<Core, "pastSession" | "transcript" | "wayBack">;
  id: string;
  /** It changes when a session starts or ends, and the way back is read again. */
  live: string;
  /** Brings the session back and shows it; it fails with why it did not come. */
  onBringBack(): Promise<void>;
  /** Shows the live session that is in its way. */
  onSession(id: string): void;
  /** Takes how the page gets the keys: in the part that scrolls. */
  focus: MutableRefObject<FocusPast>;
  home: string;
  /** Goes back to the list, or with none to what was on the screen. */
  onBack(): void;
  listed: boolean;
}

/**
 * A past session, read-only: what came of it and its Task, then what it did, from
 * the transcript that its agent wrote. Both are read when it opens; booster keeps
 * no copy of the transcript.
 */
export function PastSessionPage({ core, id, live, onBringBack, onSession, focus, home, onBack, listed }: Props) {
  const [of, setOf] = useState<PastDetail | null>(null);
  const [error, setError] = useState("");
  const [turns, setTurns] = useState<TranscriptTurn[] | null>(null);
  /** Why there are no turns. */
  const [none, setNone] = useState("");
  const [way, setWay] = useState<WayBack | null>(null);
  const [comes, setComes] = useState(false);
  const [failed, setFailed] = useState("");
  const today = useToday();
  useEffect(() => {
    const stop = new AbortController();
    core.wayBack(id, stop.signal).then(setWay, () => !stop.signal.aborted && setWay(null));
    return () => stop.abort();
  }, [core, id, live, failed]);
  const bringBack = () => {
    setComes(true);
    setFailed("");
    onBringBack().catch((e: unknown) => {
      setFailed(e instanceof Error ? e.message : String(e));
      setComes(false);
    });
  };
  useEffect(() => {
    const stop = new AbortController();
    const says = (e: unknown) => (e instanceof Error ? e.message : String(e));
    core.pastSession(id, stop.signal).then(
      (s) => {
        setOf(s);
        const why = noTranscript(s, false);
        if (why) return setNone(why);
        core.transcript(id, stop.signal).then(setTurns, (e: unknown) => !stop.signal.aborted && setNone(e instanceof CoreError && e.status === 404 ? noTranscript(s, true) : `Its transcript cannot be read: ${says(e)}`));
      },
      (e: unknown) => !stop.signal.aborted && setError(says(e)),
    );
    return () => stop.abort();
  }, [core, id]);
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    focus.current = () => page.current?.focus();
  }, [focus]);
  return (
    <section className="transcript past-session" aria-label={of ? `The past session ${of.label}` : "A past session"}>
      <div className="bar" onMouseDown={keepFocus}>
        <History />
        <strong>{of?.label}</strong>
        <span className="about">{of ? `${whoseOf(of)}; ${way && !way.open ? "it ended, so you can only read it" : "it ended"}` : ""}</span>
        {way?.open && (
          <button className="btn primary" type="button" disabled={comes} onClick={bringBack}>
            Bring it back
          </button>
        )}
        <button className="btn" type="button" onClick={onBack}>
          <ArrowLeft />
          {listed ? "Back to the list (Esc)" : "Back (Esc)"}
        </button>
      </div>
      <div className="turns" ref={page} tabIndex={0}>
        {error && <p className="note error">This session cannot be read: {error}</p>}
        {!error && !of && <p className="note">Reading the session…</p>}
        {failed && (
          <p className="note error" role="alert">
            It did not come back: {failed}
          </p>
        )}
        {of && <Facts of={of} home={home} now={today} way={way} onSession={onSession} />}
        {of && <h3>What it did</h3>}
        {of && (turns ? turns.length > 0 ? <Turns turns={turns} kind={of.kind} /> : <p className="note">Its transcript has no words.</p> : <p className="note">{none || "Reading its transcript…"}</p>)}
      </div>
    </section>
  );
}

/** The short answer to what it was doing: what came of it, its Task, when it ran, and what started it. */
export function Facts({ of: s, home, now, way = null, onSession }: { of: PastDetail; home: string; now: Date; way?: WayBack | null; onSession?(id: string): void }) {
  const back = way && wayText(way);
  const verdict = s.verdict && verdictText(s.verdict);
  return (
    <dl className="past-facts">
      {back && (
        <Fact name="Way back">
          <p className={back.closed ? "waits" : undefined}>{back.text}</p>
          {way.session && onSession && (
            <button type="button" className="rest" onClick={() => onSession(way.session!)}>
              Go to that session
            </button>
          )}
        </Fact>
      )}
      {(verdict || s.result || s.fault) && (
        <Fact name="Result">
          {verdict && <p className={verdict.met ? "board-met" : "board-unmet"}>{verdict.text}</p>}
          <Long text={s.proof || s.result} />
          {s.fault && <p className="dim">kalfa did not say how it was closed: {s.fault}</p>}
        </Fact>
      )}
      {s.done && (
        <Fact name="Done">
          <Long text={s.done} />
        </Fact>
      )}
      {s.task && (
        <Fact name="Task">
          <Long text={s.task.goal} />
          {s.doneWhen && <Long text={`Done when: ${s.doneWhen}`} dim />}
          {s.task.status === "open" && <p className="dim">It is still open.</p>}
        </Fact>
      )}
      {s.thread && (
        <Fact name="Thread">
          {s.thread.from} asked {s.thread.to}: {s.thread.summary} <span className="dim">({s.thread.status})</span>
        </Fact>
      )}
      <Fact name="Ran">
        {ranAt(s, now)} <span className="dim">({ranFor(s)})</span>
      </Fact>
      <Fact name="Started by">{starterText(s)}</Fact>
      <Fact name="Checkout">
        {shortDir(s.dir, home)}
        {s.branch && <span className="dim">, {s.branch}</span>}
        {s.dirGone && <span className="dim">; this folder is gone</span>}
      </Fact>
    </dl>
  );
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </>
  );
}

/** A text longer than this many characters shows its begin first. */
const longText = 420;

/** A text of a Task Record, as plain text; a long one opens on a click. */
function Long({ text, dim = false }: { text: string | undefined; dim?: boolean }) {
  const [all, setAll] = useState(false);
  if (!text) return null;
  const cut = !all && text.length > longText;
  return (
    <p className={dim ? "long dim" : "long"}>
      {cut ? `${text.slice(0, longText).trimEnd()}… ` : text}
      {cut && (
        <button type="button" className="rest" onClick={() => setAll(true)}>
          Show the rest
        </button>
      )}
    </p>
  );
}
