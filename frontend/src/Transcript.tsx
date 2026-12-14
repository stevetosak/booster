import { ArrowLeft, ScrollText } from "lucide-react";
import { useEffect, useLayoutEffect, useState, type RefObject } from "react";
import type { Core, Kind, Session, TranscriptTurn } from "./core";
import { keepFocus } from "./input";
import { tabTitle } from "./model";
import { Marked } from "./popup";
import { queryMarks, speaker, type TranscriptAt } from "./transcriptText";

interface Props {
  core: Pick<Core, "transcript">;
  session: Session;
  at: TranscriptAt;
  /** The list of the turns, which takes the keys to scroll. */
  list: RefObject<HTMLDivElement>;
  onBack(): void;
}

/**
 * A session's transcript in the place of its terminal, read-only, at the turn
 * that Search Everywhere found. It is what the agent kept when it opened: it
 * does not follow the session.
 */
export function Transcript({ core, session, at, list, onBack }: Props) {
  const [turns, setTurns] = useState<TranscriptTurn[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const stop = new AbortController();
    core.transcript(at.session, stop.signal).then(
      (read) => {
        setTurns(read);
        setError("");
      },
      (e: unknown) => !stop.signal.aborted && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => stop.abort();
  }, [core, at]);
  // A long turn is taller than the window, so the match itself comes into view.
  useLayoutEffect(() => {
    const turn = list.current?.querySelector(".turn.at");
    (turn?.querySelector("mark") ?? turn)?.scrollIntoView({ block: "center" });
  }, [list, at, turns]);
  return (
    <section className="transcript" aria-label={`The transcript of ${tabTitle(session)}`}>
      <div className="bar" onMouseDown={keepFocus}>
        <ScrollText />
        <strong>{tabTitle(session)}</strong>
        <span className="about">its transcript, read-only, at “{at.query}”</span>
        <button className="btn" type="button" onClick={onBack}>
          <ArrowLeft />
          Back to the terminal (Esc)
        </button>
      </div>
      <div className="turns" ref={list} tabIndex={0}>
        {error ? <p className="note error">The transcript cannot be read: {error}</p> : turns ? <Turns turns={turns} kind={session.kind} at={at} /> : <p className="note">Reading the transcript…</p>}
      </div>
    </section>
  );
}

/** The turns, with the one that a search found, as plain text: what an agent wrote is never markup of the page. */
export function Turns({ turns, kind, at }: { turns: readonly TranscriptTurn[]; kind: Kind; at?: TranscriptAt }) {
  return (
    <>
      {turns.map((t, i) => (
        <article key={i} className={i === at?.turn ? "turn at" : "turn"}>
          <span className="who">{speaker(t.who, kind)}</span>
          {t.text && (
            <p className={t.who === "you" ? "you" : "said"}>
              <Marked text={t.text} marks={queryMarks(t.text, at?.query ?? "")} />
            </p>
          )}
          {t.tools?.map((tool, j) => (
            <span key={j} className="tcall">
              ● {[tool.name, tool.detail].filter(Boolean).join(" ")}
            </span>
          ))}
        </article>
      ))}
    </>
  );
}
