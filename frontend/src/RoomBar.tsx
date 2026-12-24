import { ArrowLeft, GitBranch, GitCompare, Hourglass, Inbox, MessageCircleQuestionMark } from "lucide-react";
import type { Session, WaitingResult } from "./core";
import type { Crew } from "./crew";
import { keepFocus } from "./input";
import { keyOf } from "./keys";
import { kindNames, questionIn, shortDir, statusText } from "./model";
import { SessionNameField } from "./NameField";
import { broughtBy, resultsIn } from "./results";
import { heldOf } from "./waiting";

interface Props {
  crew: Crew;
  /** The session on the screen. */
  session: Session;
  /** The results that wait for a session. */
  results: readonly WaitingResult[];
  home: string;
  /** Its name is a field here, since it has no row on the screen. */
  renaming: boolean;
  /** The rename ends: the new name, or null to keep the old one. */
  onRenamed(name: string | null): void;
  /** Goes back to the Agent's main session. */
  onMain(): void;
  /** Types the first prompt that waits in the session now. */
  onDeliver(): void;
  /** What the agent's last text asks needs no answer. */
  onNoAnswer(): void;
  /** The changes of the checkout on the screen, when it has any. */
  changes: { files: number; added: number; removed: number } | null;
  /** Opens their review in the code room. */
  onReview(): void;
}

/**
 * The bar over the terminal: where the session on the screen runs, since the
 * island has its name, and the way back to the Agent's main one. At its end,
 * what its agent asks in its last text, the results that its next prompt
 * brings, the prompts that wait in it and why, and the changes of the checkout
 * on the screen, which open their review.
 */
export function RoomBar({ crew, session, results, home, renaming, onRenamed, onMain, onDeliver, onNoAnswer, changes, onReview }: Props) {
  const { agent, main } = crew;
  const held = heldOf(session);
  const asks = questionIn(session);
  const brought = resultsIn(results, session.id);
  return (
    <div className="session-bar" onMouseDown={keepFocus} title={[kindNames[session.kind], session.dir, statusText(session)].filter(Boolean).join("\n")}>
      {main && main.id !== session.id && (
        <button className="btn sm back" type="button" title={`Back to ${agent!.name}'s main session (${keyOf("tab1")})`} onClick={onMain}>
          <ArrowLeft />
          main
          <kbd>{keyOf("tab1")}</kbd>
        </button>
      )}
      {renaming ? (
        <SessionNameField key={session.id} session={session} onEnd={onRenamed} />
      ) : (
        <>
          {session.branch && (
            <span className="branch">
              <GitBranch />
              <span>{session.branch}</span>
            </span>
          )}
          <span className="dir">{shortDir(session.dir, home)}</span>
        </>
      )}
      <span className="fill" />
      {asks && (
        <span className="held-prompt yours asks" role="status" title={asks}>
          <MessageCircleQuestionMark />
          <span>{asks}</span>
          <button className="btn sm" type="button" title="Take its mark off; an answer does so too" onClick={onNoAnswer}>
            Needs no answer
          </button>
        </span>
      )}
      {brought && (
        <span className="held-prompt brought" role="status" title={brought.lines}>
          <Inbox />
          <span>
            {brought.text}: {broughtBy(brought)}
          </span>
        </span>
      )}
      {held && (
        <span className={held.yours ? "held-prompt yours" : "held-prompt"} role="status" title={`${held.text}\n${held.first}`}>
          <Hourglass />
          <span>{held.text}</span>
          {held.deliverable && (
            <button className="btn sm" type="button" title={`Deliver it now (${keyOf("deliver")}); your unsent text stays in the input\n${held.first}`} onClick={onDeliver}>
              Deliver now
            </button>
          )}
        </span>
      )}
      {changes && changes.files > 0 && (
        <button className="btn sm handoff" type="button" title="Review the changes in the code room" onClick={onReview}>
          <GitCompare />
          {changes.files === 1 ? "1 file" : `${changes.files} files`}
          {changes.added > 0 && <span className="add">+{changes.added}</span>}
          {changes.removed > 0 && <span className="del">-{changes.removed}</span>}
        </button>
      )}
    </div>
  );
}
