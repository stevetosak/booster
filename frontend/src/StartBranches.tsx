import type { ReactNode } from "react";
import { agentsOf } from "./ask";
import { Branches, type BranchRow } from "./Branches";
import type { Session } from "./core";
import type { StartPlaces } from "./crew";
import { sessionState, shortDir } from "./model";
import { ProjectMark } from "./ProjectMark";
import { StateMark } from "./StateMark";

interface Props {
  from: StartPlaces;
  /** The checkout that is chosen, by its place in the list. */
  at: number;
  /** Every running session, for the marks of those that run in a checkout. */
  sessions: Session[];
  home: string;
  onChoose(at: number): void;
  /** What stands at the end of the branch: what the session should do, and who starts it. */
  children: ReactNode;
}

/** So many marks stand at a checkout; more are a number. */
const marksShown = 4;

/**
 * A new session as the branch that it becomes: its Agent with the checkouts
 * below it, as in the Agents tree, and a lit line through the chosen one to
 * the dot where the session begins.
 */
export function StartBranches({ from, at, sessions, home, onChoose, children }: Props) {
  const rows = from.places.map((p, i): BranchRow => {
    const here = agentsOf(p.dir, sessions);
    return {
      key: p.dir,
      title: shortDir(p.dir, home),
      says: (
        <>
          {p.repository && <span className="of">{p.repository}</span>}
          <span className="name">{p.label}</span>
          {here.length > 0 && (
            <span className="run">
              {here.slice(0, marksShown).map((s) => (
                <StateMark key={s.id} state={sessionState(s)} />
              ))}
              {here.length > marksShown && `+${here.length - marksShown}`}
            </span>
          )}
          {i !== at && i === (at + 1) % from.places.length && <kbd title="Tab picks the next checkout">Tab</kbd>}
        </>
      ),
    };
  });
  const head = (
    <>
      <ProjectMark project={from.project} named />
      <span className="name">{from.name}</span>
    </>
  );
  return (
    <Branches head={head} label="Checkout" rows={rows} at={at} onChoose={onChoose}>
      {children}
    </Branches>
  );
}
