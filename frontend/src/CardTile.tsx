import { Ban, Check, Combine, Copy, Inbox, ListChecks, PackageCheck, SendHorizontal, SquareTerminal } from "lucide-react";
import { memo, type ReactNode } from "react";
import { closedVerdict, doingOf, endText, isRaw, markText, movedAt, movedOnADay, nameOf, newestNote, oneLine, projectName, sessionOf, startStuck, startText, verdictText, type Doing } from "./cards";
import type { Card, Session } from "./core";
import { isPlan, isTopic, joinedText, partsOf, progressText, projectsIn } from "./joined";
import { Meter } from "./Meter";
import { keyOf } from "./keys";
import { ageText } from "./overview";
import { ProjectMark } from "./ProjectMark";
import { StateMark } from "./StateMark";

/** What a card's tile says besides the card, as values that stay the same while they say the same. */
interface Props {
  card: Card;
  /** Its Project's mark; with one Project on the Board no card says it again. */
  owner: boolean;
  age: string;
  /** What an agent found, what became of the yes to it, or what became of it. */
  aside: string;
  doing: Doing | null;
  /** Its place in Ready, from 1. */
  turn?: number;
  picked: boolean;
  open: boolean;
  landed: boolean;
  /** The Tab key comes to it. */
  tab: boolean;
}

/** What a tile is made from. */
export interface TileOf {
  cards: readonly Card[];
  sessions: readonly Session[];
  home: string;
  now: Date;
  project: string;
  picked: readonly string[];
  open: string | null;
  landed: ReadonlySet<string>;
  at: string | null;
}

export function tileProps(card: Card, t: TileOf, turn?: number): Props {
  return {
    card,
    owner: !t.project,
    age: ageText(movedAt(card), t.now, movedOnADay(card)),
    aside: card.column === "done" ? endText(card, t.cards) : card.column === "ready" ? startText(card, t.sessions) : markText(card, t.cards),
    doing: card.column === "work" ? doingOf(card, sessionOf(card, t.sessions), t.home, t.now) : null,
    turn,
    picked: t.picked.includes(card.id),
    open: t.open === card.id,
    landed: t.landed.has(card.id),
    tab: t.at === card.id,
  };
}

/** A tile that says the same is not drawn again, so one change of one session redraws only its card. */
const same = (a: Props, b: Props) => (Object.keys(b) as (keyof Props)[]).every((k) => a[k] === b[k] || (k === "doing" && JSON.stringify(a.doing) === JSON.stringify(b.doing)));

/**
 * A card in its column: two lines in Inbox, and in the other columns what its
 * work says. It carries its id in data-key and data-card, and each button its
 * command in data-do; the Board has the handlers.
 */
export const CardTile = memo(function CardTile(p: Props) {
  const { card, picked, open, landed, tab, age } = p;
  const raw = isRaw(card);
  return (
    <div
      className={["board-card", card.column, raw ? "raw" : "shaped", card.column === "you" && card.work?.question && "asks", card.joined?.how === "merge" && "stack", picked && "picked", open && "open", landed && "landed"].filter(Boolean).join(" ")}
      data-key={card.id}
      data-card={card.id}
      role="listitem"
      tabIndex={tab ? 0 : -1}
      aria-label={[`${projectName(card.project, card.personal)}: ${nameOf(card)}`, joinedText(card), progressText(card), p.aside, age, picked && "picked"].filter(Boolean).join(", ")}
      aria-haspopup="dialog"
    >
      {bodies[card.column](p, raw)}
    </div>
  );
}, same);

/** The marks of several Projects: the first two, and how many more. */
export function Marks({ projects }: { projects: readonly string[] }) {
  return (
    <span className="board-marks">
      {projects.slice(0, 2).map((p) => (
        <ProjectMark key={p} project={p} />
      ))}
      {projects.length > 2 && (
        <span className="board-age" title={projects.slice(2).join(", ")}>
          +{projects.length - 2}
        </span>
      )}
    </span>
  );
}

/** Whose a card is: its Project, and for one made of cards of several also theirs. */
const Owner = ({ card }: { card: Card }) => {
  const projects = projectsIn(card);
  if (!card.project && projects.length < 2) return <span className="board-none">{projectName(card.project, card.personal)}</span>;
  return projects.length > 1 ? <Marks projects={projects} /> : <ProjectMark project={card.project} named />;
};

/** What a card was made of, as a line under its name. */
export function Joined({ card }: { card: Card }) {
  if (!card.joined) return null;
  return (
    <p className="board-aside">
      {isPlan(card) ? <ListChecks /> : <Combine />}
      <span>{joinedText(card)}</span>
    </p>
  );
}

/** How many steps of its Plan are done, with the meter; nothing while that is not known. In a tile it is only the two numbers. */
export function Progress({ card, short }: { card: Card; short?: boolean }) {
  const text = progressText(card);
  const plan = card.work?.plan;
  if (!text || !plan) return null;
  return (
    <p className="board-steps" title={[short && text, plan.path, plan.part ?? plan.title].filter(Boolean).join(", ")}>
      <Meter percent={(100 * plan.done) / plan.total} />
      {short ? `${plan.done} of ${plan.total}` : text}
    </p>
  );
}

const bodies: Record<Card["column"], (p: Props, raw: boolean) => ReactNode> = {
  inbox: InboxBody,
  ready: ReadyBody,
  work: WorkBody,
  you: ForYouBody,
  done: DoneBody,
};

function InboxBody({ card, owner, age, aside }: Props, raw: boolean) {
  const note = newestNote(card)?.text ?? "";
  return (
    <div className={aside || card.joined ? "board-top short" : "board-top"}>
      <div className="board-text">
        <p className="board-name">
          {!raw ? card.title : card.title ? (
            <>
              <b>{card.title}</b> {card.title === note ? "" : note}
            </>
          ) : (
            note
          )}
        </p>
        {aside ? (
          <p className="board-aside found">
            {card.mark?.kind === "built" ? <PackageCheck /> : <Copy />}
            <span>{aside}</span>
          </p>
        ) : (
          <Joined card={card} />
        )}
      </div>
      <span className="board-side">
        {owner && <Owner card={card} />}
        {card.mark ? (
          <button className="board-close" type="button" tabIndex={-1} data-do="confirm" title="Yes: it goes to the archive, with your words. Open the card to keep it.">
            Close it
          </button>
        ) : (
          <span className="board-age">{age}</span>
        )}
      </span>
    </div>
  );
}

/** How many steps of a Plan stand on its tile by name. */
const firstSteps = 3;

/** The first steps of a topic's Plan, and how many more. */
function FirstSteps({ card }: { card: Card }) {
  const steps = partsOf(card);
  return (
    <>
      <ol className="board-first">
        {steps.slice(0, firstSteps).map((s) => (
          <li key={s.id}>
            <span>{nameOf(s)}</span>
          </li>
        ))}
      </ol>
      {steps.length > firstSteps && <p className="board-more">and {steps.length - firstSteps} more</p>}
    </>
  );
}

function ReadyBody({ card, owner, turn, aside }: Props, raw: boolean) {
  return (
    <>
      <div className="board-top">
        <span className="board-turn">{turn}</span>
        <p className="board-name">{nameOf(card)}</p>
      </div>
      <Joined card={card} />
      {isTopic(card) ? <FirstSteps card={card} /> : <p className="board-more">{card.doneWhen || card.goal || (raw ? "Raw: an agent gives it a goal and a Done when before it starts." : "")}</p>}
      {(owner || aside) && (
        <div className="board-foot">
          {owner && <Owner card={card} />}
          <span className={startStuck(card) ? "board-start stuck" : "board-start"} title={aside}>
            {aside}
          </span>
        </div>
      )}
    </>
  );
}

/** Work that goes on is a line, as in the Agents tree: its agent's state, its name, and what the agent does now. */
function WorkBody({ card, owner, doing }: Props) {
  const goes = card.work?.session ? "Go to its session" : "Start a session for it";
  return (
    <div className="board-top">
      {doing && <StateMark state={doing.state} bare />}
      <div className="board-text">
        <div className="board-top">
          <p className="board-name">{nameOf(card)}</p>
          {owner && <Owner card={card} />}
        </div>
        <p className="board-now" title={card.work?.problem}>
          <span className="board-line">{doing && <DoingText doing={doing} />}</span>
          {doing?.age && <span className="board-age">{doing.age}</span>}
          <button className="icon-btn" type="button" tabIndex={-1} data-do="session" title={`${goes} (${keyOf("cardSession")})`}>
            <SquareTerminal />
            <span className="visually-hidden">{goes}</span>
          </button>
        </p>
        <Progress card={card} short />
      </div>
    </div>
  );
}

/** What a session does now, with a command or a path in the code's face. */
export function DoingText({ doing }: { doing: Doing }) {
  return (
    <>
      {doing.words}
      {doing.code && (
        <>
          {" "}
          <code>{doing.code}</code>
        </>
      )}
      {doing.text && ` ${doing.text}`}
    </>
  );
}

/** What waits for the Operator, in the three parts of a card in Ready: its name, the question or what was done, and at the foot whose it is with the ways to answer it. */
function ForYouBody({ card, owner, age }: Props) {
  const { question, result } = card.work ?? {};
  const verdict = result && verdictText(result.verdict);
  return (
    <>
      <div className="board-top">
        {question ? <StateMark state="waiting" bare /> : <Inbox />}
        <p className="board-name">{nameOf(card)}</p>
      </div>
      {question && <p className="board-says">{question.code ? <>{question.words} <code>{question.what}</code></> : question.what || question.words}</p>}
      {result && verdict && (
        <p className="board-says">
          {!verdict.met && <b className="board-unmet">{verdict.text} </b>}
          {oneLine(result.done || result.proof || verdict.text)}
        </p>
      )}
      <Progress card={card} short />
      <div className="board-foot">
        {owner && <Owner card={card} />}
        <span className="board-age">{age}</span>
        {question && (
          <button className="board-do asks" type="button" tabIndex={-1} data-do="session" title={`Goes to its session, where the question is open (${keyOf("cardSession")})`}>
            Answer
          </button>
        )}
        {result && (
          <>
            <button className="board-do" type="button" tabIndex={-1} data-do="sendBack" title="Say what is missing; the agent gets it as its next prompt">
              Send back
            </button>
            <button className="board-do main" type="button" tabIndex={-1} data-do="accept" title={`The card goes to Done (${keyOf("moveRight")})`}>
              Accept
            </button>
          </>
        )}
      </div>
    </>
  );
}

function DoneBody({ card, owner, age, aside }: Props) {
  return (
    <>
      <div className="board-top">
        <p className="board-name">{nameOf(card)}</p>
        {owner && <Owner card={card} />}
      </div>
      <p className="board-end" title={aside}>
        <EndMark card={card} />
        <span className="board-line">{aside}</span>
        <span className="board-age">{age}</span>
      </p>
    </>
  );
}

/** How a card was closed, as a small mark. */
export function EndMark({ card }: { card: Card }) {
  switch (card.closed?.how) {
    case "duplicate":
      return <Copy />;
    case "built":
      return <PackageCheck />;
    case "sent":
      return <SendHorizontal />;
    case "dropped":
      return <Ban />;
    default:
      return <Check className={closedVerdict(card.closed!)?.met === false ? "board-unmet" : undefined} />;
  }
}
