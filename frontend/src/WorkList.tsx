import { ArrowRight, ArrowUp, Check, Clock, FileLock, GitBranch, Laptop, TriangleAlert, type LucideIcon } from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";
import { Branches, type BranchRow } from "./Branches";
import type { Elsewhere, Session, WorkClick, WorkElsewhere } from "./core";
import { cameWords, clickOn, goesOn, machineOf, offerOf, reasonOf, refusedWords, shutWords, whyNone, workKey, workName, workRows, type Fact } from "./elsewhere";
import { keepFocus, takeKey } from "./input";
import { islandQuestion } from "./IslandFaces";
import { useIslandLight } from "./OpenIsland";
import { KeyBox, moved } from "./popup";
import { ProjectMark } from "./ProjectMark";
import { StateMark } from "./StateMark";

interface Props {
  /** Its works; the list is open only while there are some. */
  state: Elsewhere;
  /** The chosen work, by its key; one that left the list gives its place to the first. */
  chosen: string;
  onChoose(work: string): void;
  /** The Project here with a repository's key; none where booster has none. */
  projectOf(key: string): string | undefined;
  /** The running sessions, for what the one of before asks. */
  sessions: readonly Session[];
  home: string;
  now: Date;
  /** The way out of what stops every work, beside its reason, where booster has one. */
  wayOut?: ReactNode;
  onContinue(work: WorkElsewhere): void;
  /** Shows the session here that had the work before. */
  onSession(id: string): void;
  onDismiss(): void;
}

const signs: Record<Exclude<Fact["kind"], "busy" | "part">, LucideIcon> = { no: TriangleAlert, heard: Clock, code: GitBranch, here: Check, stays: FileLock };

/**
 * The work of the other machine as the branch that comes over: that machine
 * with its work below it, and a lit line through the chosen one to the dot
 * where it goes on here. Beside the dot stands what the Operator has to know
 * before the click, and the click is their yes to it. Up, Down and Tab choose,
 * and Enter clicks. It is dismissed at any time, and that stops nothing.
 */
export function WorkList({ state, chosen, onChoose, projectOf, sessions, home, now, wayOut, onContinue, onSession, onDismiss }: Props) {
  const rows = workRows(state.works);
  const at = Math.max(0, rows.findIndex((r) => r.key === chosen));
  const row = rows[at];
  const none = whyNone(state.works);
  const offer = offerOf(row, { click: clickOn(state, row.key), none, now, home });
  const before = offer.way === "asks" ? row.work.session?.id : undefined;
  const asker = sessions.find((s) => s.id === before);
  const asks = asker && islandQuestion(asker, home);
  useIslandLight(none || offer.way === "asks" ? "var(--color-waiting)" : "var(--color-working)");

  const isOff = offer.way === "off" || offer.way === "goes";
  const go = () => {
    if (isOff) return;
    if (before) onSession(before);
    else onContinue(row.work);
  };
  const key = (ev: KeyboardEvent) => {
    if (ev.key === "Enter") return go();
    if (ev.key === "Tab") {
      takeKey(ev);
      return onChoose(rows[(at + (ev.shiftKey ? -1 : 1) + rows.length) % rows.length].key);
    }
    const next = moved(ev, at, rows.length, "ArrowUp", "ArrowDown");
    if (next !== null) onChoose(rows[next].key);
  };

  const machine = machineOf(state.works);
  const withParts = new Set(row.parts.map(workKey));
  const lines = rows.map((r, i): BranchRow => {
    const project = projectOf(r.work.project);
    const isOnWay = goesOn(clickOn(state, r.key));
    return {
      key: r.key,
      below: r.isPart ? 0 : rows[i - 1]?.isPart ? rows.slice(0, i).reverse().findIndex((b) => !b.isPart) : 0,
      className: [r.isPart && "part", r.parts.length > 0 && "lead", withParts.has(r.key) && "lit"].filter(Boolean).join(" ") || undefined,
      title: r.work.goal,
      says: (
        <>
          {!r.isPart && <ProjectMark project={project} />}
          {!machine && !r.isPart && <span className="of">{r.work.from.machine}</span>}
          <span className="name">{workName(r.work)}</span>
          {(r.work.from.inWork || isOnWay) && (
            <span className="run">
              <span className="state working" title={isOnWay ? "It comes here now" : "A session was in work on it when the machine was last heard of"} />
            </span>
          )}
        </>
      ),
    };
  });
  const head = (
    <>
      <Laptop className="machine" />
      <span className="name">{machine || "Your other machines"}</span>
    </>
  );

  return (
    <KeyBox label={`The work of ${machine || "your other machines"}`} className={none ? "new-session work-list is-shut" : "new-session work-list"} onDismiss={onDismiss} onKeyDown={key}>
      {none && (
        <div className="shut" role="alert">
          <i className="knot">
            <ArrowUp />
          </i>
          <p title={reasonOf(none, home)}>{shutWords(none, home)}</p>
          {wayOut}
        </div>
      )}
      <Branches head={head} label="Work" rows={lines} at={at} onChoose={(i) => onChoose(rows[i].key)} runs={offer.way === "goes"}>
        <p className="given">
          {offer.name}
          {offer.next && <small>{offer.next}</small>}
        </p>
        {offer.way === "asks" ? (
          <div className="here-asks">
            {asks && (
              <p>
                {asks.own ? `“${asks.text}”` : asks.text}
                {asks.code && <code>{asks.code}</code>}
              </p>
            )}
            <p className="why">Your session here still asks you this. After your answer the same click goes on in that session.</p>
          </div>
        ) : (
          <Facts of={offer.facts} />
        )}
        <div className="take" onMouseDown={keepFocus}>
          <button className="act" type="button" tabIndex={-1} onClick={onDismiss}>
            {offer.way === "goes" ? "Close" : "Not now"}
          </button>
          <button className="act first" type="button" tabIndex={-1} disabled={isOff} aria-busy={offer.way === "goes"} onClick={go}>
            {offer.yes}
          </button>
        </div>
      </Branches>
    </KeyBox>
  );
}

function Facts({ of }: { of: readonly Fact[] }) {
  return (
    <ul className="facts">
      {of.map((f, i) => {
        const Sign = f.kind === "busy" || f.kind === "part" ? null : signs[f.kind];
        const isNo = f.kind === "part" && f.works === undefined;
        return (
          <li key={i} className={f.kind === "busy" ? "busy" : f.kind === "no" || isNo ? "no" : undefined}>
            {Sign ? <Sign /> : isNo ? <TriangleAlert /> : <StateMark state={f.kind === "busy" || f.works ? "working" : "idle"} bare />}
            <span title={f.kind === "no" ? f.text : undefined}>
              {f.name && <b>{f.name}</b>} {f.text}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** The word after a click: what came and what stayed, under a line that is whole now; or why nothing came, with the way back to the work. */
export function ClickFace({ click, here, home, onOpen }: { click: WorkClick; here: string; home: string; onOpen(): void }) {
  const { title, text } = click.came ? cameWords(click) : refusedWords(click, home);
  return (
    <section className="over-word" onMouseDown={keepFocus}>
      <div className="ends" aria-hidden="true">
        <span className="machine here">
          <i>
            <Laptop />
          </i>
          {here}
        </span>
        <span className="line">
          <i className="knot">{click.came ? <Check /> : <TriangleAlert />}</i>
        </span>
        <span className="machine there">
          <i>
            <Laptop />
          </i>
          {click.came?.from ?? click.work.from?.machine}
        </span>
      </div>
      <div className="says">
        <div>
          <p className="asked">{title}</p>
          {text && (
            <p className="why" title={click.refused && text}>
              {text}
            </p>
          )}
        </div>
        {click.refused && (
          <button className="act" type="button" onClick={onOpen}>
            Look at it <ArrowRight />
          </button>
        )}
      </div>
    </section>
  );
}
