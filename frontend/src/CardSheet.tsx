import { ArrowRight, Check, ChevronDown, CircleAlert, Copy, Hourglass, Inbox, Laptop, PackageCheck, Pencil, Reply, RotateCcw, SendHorizontal, Split, SquarePlus, SquareTerminal, Undo2, X, CircleCheck, type LucideIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { groupOf, topicOf, type BoardSource, type CardMode } from "./board";
import { asksMenu, asksMove, cardKey, cardWays, type CardCommand } from "./cardCommands";
import { beforeWork, cardsText, closedText, closedVerdict, columnTitle, doingOf, endText, isRaw, markWhy, mayPlace, nameOf, noteFoot, projectName, sentence, sessionOf, startSays, startsElsewhere, verdictText } from "./cards";
import { DoingText, EndMark, Joined, Progress } from "./CardTile";
import type { Card, CardEdit, CardNote, Session } from "./core";
import { takeKey } from "./input";
import { findCard, isTopic, partsOf, progressText } from "./joined";
import { isKey, keyOf } from "./keys";
import { ageOf } from "./tree";
import { dayAndTime, listed } from "./overview";
import { ProjectMark } from "./ProjectMark";
import { StateMark } from "./StateMark";
import type { Point } from "./popup";
import type { BoardWays } from "./useBoard";
import { putOnGlass, seenWith, useGlass } from "./useGlass";

/** What the sheet of a card is made from. */
export interface SheetOf {
  source: BoardSource;
  /** Every card there is, for the one that another is the same as. */
  cards: readonly Card[];
  sessions: readonly Session[];
  home: string;
  now: Date;
}

interface Props extends SheetOf {
  card: Card;
  /** The card's place on the screen, which the sheet stands beside; none puts it in the middle. */
  beside(): HTMLElement | null;
}

/** The room between the sheet and its card, and the window's edges, in px. */
const gap = 8;

/** Puts the sheet of a card beside it, on the side with room, whole inside the window. It gives the sheet's style. */
function usePlace(sheet: RefObject<HTMLElement>, { card, beside }: Props) {
  const picture = useGlass(card.id);
  useLayoutEffect(() => {
    const put = () => {
      const el = sheet.current;
      if (!el) return;
      const r = beside()?.getBoundingClientRect();
      const right = r ? r.right + gap : (window.innerWidth - el.offsetWidth) / 2;
      const left = r ? r.left - gap - el.offsetWidth : right;
      const x = right + el.offsetWidth + gap <= window.innerWidth || left < gap ? right : left;
      const keep = (at: number, size: number, room: number) => Math.max(gap, Math.min(at, room - size - gap));
      putOnGlass(el, { left: keep(x, el.offsetWidth, window.innerWidth), top: keep(r?.top ?? 96, el.offsetHeight, window.innerHeight) }, picture);
    };
    put();
    window.addEventListener("resize", put);
    return () => window.removeEventListener("resize", put);
  });
  return seenWith(picture);
}

/** A card whole while the pointer rests on it or the keys are on it; it takes no click. */
export function CardGlance(p: Props & { sheet: RefObject<HTMLElement> }) {
  const style = usePlace(p.sheet, p);
  return (
    <article className="board-sheet of-glass on-glass passing" role="tooltip" ref={p.sheet} style={style}>
      <Head {...p} />
      <Told {...p} />
      <p className="board-hint">Click, or Enter, keeps it open</p>
    </article>
  );
}

/** A card that stays open beside its place, with the ways out of it. Esc closes it. */
export function CardSheet(p: Props & { board: BoardWays; mode: CardMode; onNext(key: "ArrowUp" | "ArrowDown"): void }) {
  const { card, board, mode } = p;
  const style = usePlace(board.sheet, p);
  useEffect(() => {
    if (mode === "read") board.sheet.current?.focus({ preventScroll: true });
  }, [card.id, mode, board.sheet]);

  const close = () => {
    board.change({ do: "card", card: null });
    board.goTo(card.id, true);
  };
  const run = (command: CardCommand, at?: Point) => board.run(command, card, at);
  const onKeyDown = (ev: KeyboardEvent) => {
    const inField = ev.target instanceof HTMLTextAreaElement;
    if (ev.key === "Escape") {
      takeKey(ev);
      return mode === "read" ? close() : board.change({ do: "card", card: card.id });
    }
    if (inField) return; // a field has its own keys, and the form's "submit"
    if (asksMenu(ev)) {
      takeKey(ev);
      return board.openMenu(card, pointUnder(ev.currentTarget as HTMLElement));
    }
    if ((ev.key === "ArrowUp" || ev.key === "ArrowDown") && !ev.altKey && !ev.ctrlKey && !ev.shiftKey) {
      takeKey(ev);
      return p.onNext(ev.key);
    }
    const onButton = ev.target instanceof HTMLButtonElement && (ev.key === "Enter" || ev.key === " ") && !isKey(ev, "cardSession");
    const command = onButton ? null : cardKey(ev, card);
    if (command && command !== "open" && command !== "pick") {
      takeKey(ev);
      run(command);
    } else if (asksMove(ev)) {
      takeKey(ev);
      board.refuseMove(card);
    }
  };

  return (
    <article className="board-sheet of-glass on-glass" role="dialog" aria-label={nameOf(card)} tabIndex={-1} ref={board.sheet} style={style} onKeyDown={onKeyDown}>
      <Head {...p} board={board} onClose={close} />
      {mode === "edit" ? <EditForm card={card} board={board} now={p.now} /> : <Told {...p} onOther={() => run("other")}>{mode === "back" && <BackForm card={card} board={board} />}</Told>}
      {mode === "read" && (
        <div className="board-ways">
          {cardWays(card).map((w) => {
            const Icon = wayIcons[w.command];
            return (
              <button key={w.command} className={w.primary ? "btn primary" : "btn"} type="button" title={w.tip} onClick={() => run(w.command)}>
                {Icon && <Icon />}
                {w.label}
              </button>
            );
          })}
        </div>
      )}
    </article>
  );
}

const pointUnder = (el: HTMLElement): Point => {
  const r = el.getBoundingClientRect();
  return { x: r.left + 24, y: r.top + 40 };
};

const wayIcons: Partial<Record<CardCommand, LucideIcon>> = {
  ready: ArrowRight, inbox: Undo2, split: Split, putBack: Undo2, outOfLater: Undo2, refuse: Undo2, again: RotateCcw, later: Hourglass, hand: CircleCheck, confirm: Check, accept: Check, sendBack: Reply, edit: Pencil, session: SquareTerminal, start: SquarePlus,
};

/** Whose card it is and where it stands: buttons where the Operator may change it. */
function Head({ card, source, board, onClose }: Props & { board?: BoardWays; onClose?(): void }) {
  const at = (ev: { currentTarget: HTMLElement }) => {
    const r = ev.currentTarget.getBoundingClientRect();
    return { x: r.left, y: r.bottom + 4 };
  };
  const group = card.column === "inbox" ? placeName(card, source) : columnTitle(card.column);
  return (
    <>
      <header>
        {board && beforeWork(card) && !isTopic(card) ? (
          <button className="board-project" type="button" title="Change the Project" onClick={(ev) => board.askProject(card, at(ev))}>
            <ProjectMark project={card.project} named />
            <span>{projectName(card.project, card.personal)}</span>
            <ChevronDown />
          </button>
        ) : (
          <span className="board-project">
            <ProjectMark project={card.project} named />
            <span>{projectName(card.project, card.personal)}</span>
          </span>
        )}
        {board && mayPlace(card) ? (
          <button className="board-project board-topic" type="button" title="Move it to another topic (T)" onClick={(ev) => board.run("topic", card, at(ev))}>
            <span>{group}</span>
            <ChevronDown />
          </button>
        ) : (
          <span className="board-topic dim">{group}</span>
        )}
        {card.task && <span className="board-task dim" title={card.work?.record}>Task {card.task.id}</span>}
        {onClose && (
          <button className="icon-btn" type="button" title="Close (Esc)" onClick={onClose}>
            <X />
            <span className="visually-hidden">Close</span>
          </button>
        )}
      </header>
      {card.title && <h3>{card.title}</h3>}
    </>
  );
}

/** The group of Inbox that a card stands in, by name. */
function placeName(card: Card, source: BoardSource): string {
  const names: Record<string, string> = { new: "New", close: "To close", later: "Deferred", alone: "On its own" };
  return names[groupOf(card, source)] ?? topicOf(card, source.topics)?.name ?? "";
}

/** What the card says: what it needs from the Operator now, its goal, what was done, and the Operator's own words. */
function Told({ card, cards, sessions, home, now, onOther, children }: Props & { onOther?(): void; children?: ReactNode }) {
  const raw = isRaw(card);
  const done = card.work?.result?.done ?? card.closed?.done;
  const written = !raw && card.notes.length > 0 && card.column === "inbox" && writtenParts(card); // without a note, anybody can have written it with kalfa
  return (
    <div className="board-body">
      <Lead card={card} cards={cards} sessions={sessions} home={home} now={now} onOther={onOther} />
      <PlanPage card={card} />
      <Part title="Goal" text={card.goal} />
      <Part title="Done when" text={card.doneWhen} />
      <Part title="Deferred until" text={card.condition} />
      <Part title="Text" text={card.body} />
      <Part title="What was done" text={done} />
      {card.pullRequest && (
        <>
          <h4>Pull request</h4>
          <p className="board-address">{card.pullRequest}</p>
        </>
      )}
      {card.joined ? <Parts card={card} now={now} /> : raw && card.notes.length === 1 && !card.title ? <Quote note={card.notes[0]} now={now} whole /> : <Words notes={card.notes} now={now} />}
      {written && <p className="dim">An agent wrote {written}.</p>}
      {mayPlace(card) && card.yours?.includes("place") && <p className="dim board-yours">You put it here, so the agent leaves it here.</p>}
      {children}
    </div>
  );
}

/** The parts of a shaped card that are not the Operator's, in words. */
function writtenParts(card: Card): string {
  const parts = ([["title", "the title"], ["goal", "the goal"], ["doneWhen", "the Done when"]] as const).filter(([part]) => card[part] && !card.yours?.includes(part)).map(([, name]) => name);
  return listed(parts);
}

function Part({ title, text }: { title: string; text: string | undefined }) {
  if (!text) return null;
  return (
    <>
      <h4>{title}</h4>
      <p className="board-told">{text}</p>
    </>
  );
}

/** How far the Plan of the card is, and the page that says so. */
function PlanPage({ card }: { card: Card }) {
  const plan = card.work?.plan;
  if (!plan || !progressText(card)) return null;
  return (
    <>
      <h4>The Plan</h4>
      <Progress card={card} />
      <p className="dim">
        {plan.path}, {plan.part ?? plan.title}
      </p>
    </>
  );
}

/** The cards that a card was made of, whole: the steps of a topic's Plan, or what the Operator put together with the newest note first. */
function Parts({ card, now }: { card: Card; now: Date }) {
  const parts = partsOf(card);
  const waits = beforeWork(card);
  if (isTopic(card)) {
    return (
      <>
        <h4>{waits ? `The steps, ${cardsText(parts.length)}` : `The topic's ${cardsText(parts.length)}`}</h4>
        {waits && <p className="dim">An agent puts them in order and writes the Plan before it starts the first.</p>}
        <ol className="board-parts" role="list">
          {parts.map((p) => (
            <li key={p.id}>
              <Piece part={p} of={card} now={now} waits={waits} />
            </li>
          ))}
        </ol>
      </>
    );
  }
  const newest = [...parts].sort((a, b) => Date.parse(b.notes[0]?.written ?? "") - Date.parse(a.notes[0]?.written ?? ""));
  return (
    <>
      <h4>
        Your words, {card.notes.length} notes of {cardsText(parts.length)}
      </h4>
      {newest.map((p) => (
        <Piece key={p.id} part={p} of={card} now={now} />
      ))}
    </>
  );
}

/** One of the cards that a card was made of: what it said, and its notes, or the cards that it was made of itself. A raw note is its own name. */
function Piece({ part, of, now, waits }: { part: Card; of: Card; now: Date; waits?: boolean }) {
  const elsewhere = part.project !== of.project;
  const named = !!part.title || !!part.joined;
  return (
    <div className="board-piece">
      {(named || elsewhere) && (
        <p className="board-step">
          {named && <b>{nameOf(part)}</b>}
          {elsewhere && <ProjectMark project={part.project} />}
        </p>
      )}
      <Joined card={part} />
      {part.joined ? partsOf(part).map((p) => <Piece key={p.id} part={p} of={part} now={now} />) : part.notes.map((n, i) => <Quote key={i} note={n} now={now} />)}
      {part.goal && <p className="dim board-told">Goal: {part.goal}</p>}
      {part.doneWhen && <p className="dim board-told">Done when: {part.doneWhen}</p>}
      {part.body && <p className="board-told">{part.body}</p>}
      {waits && !part.doneWhen && <p className="dim">Raw: an agent writes its Done when before it starts.</p>}
    </div>
  );
}

function Words({ notes, now }: { notes: readonly CardNote[]; now: Date }) {
  if (notes.length === 0) return null;
  return (
    <>
      <h4>{notes.length > 1 ? `Your words, ${notes.length} notes` : "Your words"}</h4>
      {notes.map((n, i) => (
        <Quote key={i} note={n} now={now} />
      ))}
    </>
  );
}

function Quote({ note, now, whole }: { note: CardNote; now: Date; whole?: boolean }) {
  return (
    <blockquote className={whole ? "board-words whole" : "board-words"}>
      <p>{note.text}</p>
      <footer>{noteFoot(note, now)}</footer>
    </blockquote>
  );
}

/** What stands over the goal: what an agent found or asks, what came of the yes or of the work, or what its session does. */
function Lead({ card, cards, sessions, home, now, onOther }: Omit<SheetOf, "source"> & { card: Card; onOther?(): void }) {
  const { work, mark, closed } = card;
  if (mark && !closed) {
    const twin = findCard(cards, mark.of);
    return (
      <div className="board-lead">
        {mark.kind === "built" ? <PackageCheck /> : <Copy />}
        <div>
          <p>{markWhy(mark)}</p>
          {mark.proof && <p className="dim">{mark.proof}</p>}
          {twin && (
            <p className="dim">
              The same as “{nameOf(twin.card)}”{twin.holder !== twin.card && `, which is a part of “${nameOf(twin.holder)}” now`}. <OtherCard onOther={onOther} />
            </p>
          )}
        </div>
      </div>
    );
  }
  if (closed) {
    const verdict = closedVerdict(closed);
    return (
      <div className="board-lead">
        <EndMark card={card} />
        <div>
          <p>
            {endText(card, cards)} <span className="dim">{closedText(closed, now)}</span>
          </p>
          {verdict && <p className={verdict.met ? "board-met" : "board-unmet"}>{verdict.text}</p>}
        </div>
      </div>
    );
  }
  if (work?.question) {
    const { words, what, code, since } = work.question;
    return (
      <div className="board-lead asks">
        <StateMark state="waiting" bare />
        <div>
          <p>
            {words} {!code && what} <span className="dim">{waitedText(since, now)}</span>
          </p>
          {code && what && <code className="board-code">{what}</code>}
        </div>
      </div>
    );
  }
  if (work?.result) {
    const verdict = verdictText(work.result.verdict);
    return (
      <div className="board-lead">
        <Inbox />
        <div>
          <p className={verdict.met ? "board-met" : "board-unmet"}>{verdict.text}</p>
          {work.result.proof && <p className="board-told">{work.result.proof}</p>}
          <p className="dim">Closed {dayAndTime(work.result.at, now)}</p>
        </div>
      </div>
    );
  }
  const start = startSays(card, sessions);
  if (start) {
    const Icon = start.bad ? CircleAlert : startsElsewhere(card) ? Laptop : card.start?.state === "waits" ? Hourglass : SendHorizontal;
    return (
      <div className="board-lead">
        <Icon />
        <div>
          <p className={start.bad ? "board-unmet" : undefined}>
            {start.text} {start.at && <span className="dim">{dayAndTime(start.at, now)}</span>}
          </p>
          {start.reason && <p className="board-told">{sentence(start.reason)}</p>}
          <p className="dim">
            {start.next} {findCard(cards, card.start?.for) && <OtherCard onOther={onOther} />}
          </p>
        </div>
      </div>
    );
  }
  if (card.column !== "work") return null;
  const doing = doingOf(card, sessionOf(card, sessions), home, now);
  return (
    <div className="board-lead">
      <StateMark state={doing.state} bare />
      <div>
        <p>
          <DoingText doing={doing} /> {doing.age && <span className="dim">for {doing.age}</span>}
        </p>
        {work?.branch && <p className="dim">On the branch {work.branch}</p>}
        {work?.problem && <p className="dim">{work.problem}</p>}
        {card.sentBack && <p className="dim">You sent it back: {card.sentBack.words}</p>}
      </div>
    </div>
  );
}

function OtherCard({ onOther }: { onOther?(): void }) {
  if (!onOther) return null;
  return (
    <button className="board-link" type="button" onClick={onOther}>
      Show that card
    </button>
  );
}

function waitedText(since: string, now: Date): string {
  const age = ageOf(since, now);
  return !age || age === "now" ? "" : `for ${age}`;
}

/** The words of a card as fields. What is typed stays with the card until it is saved or cancelled. */
function EditForm({ card, board, now }: { card: Card; board: BoardWays; now: Date }) {
  const raw = isRaw(card);
  const fields = raw ? [field("title", "Title, if you have one", 1), ...(card.notes.length === 1 ? [field("text", "Your words", 6)] : [])] : [field("title", "Title", 1), field("goal", "Goal", 3), field("doneWhen", "Done when", 3)];
  const was = (name: FieldName) => (name === "text" ? card.notes[0]?.text : card[name]) ?? "";
  const [values, setValues] = useState<Record<string, string>>(() => ({ ...Object.fromEntries(fields.map((f) => [f.name, was(f.name)])), ...board.drafts.get(card.id) }));
  const ready = !raw || card.notes.length !== 1 || values.text.trim() !== "";
  const leave = () => {
    board.drafts.delete(card.id);
    board.change({ do: "card", card: card.id });
  };
  const save = () => {
    if (!ready) return;
    const changed = fields.filter((f) => values[f.name].trim() !== was(f.name).trim()).map((f) => [f.name, values[f.name].trim()]);
    board.edit(card, Object.fromEntries(changed) as CardEdit);
    leave();
  };
  return (
    <>
      <div className="board-body">
        <Fields
          fields={fields}
          values={values}
          onSave={save}
          onChange={(next) => {
            setValues(next);
            board.drafts.set(card.id, next);
          }}
        />
        {card.joined ? <Parts card={card} now={now} /> : !(raw && card.notes.length === 1) && <Words notes={card.notes} now={now} />}
      </div>
      <div className="board-ways">
        <button className="btn primary" type="button" title={keyOf("submit")} disabled={!ready} onClick={save}>
          Save
        </button>
        <button className="btn" type="button" title="Leaves the card as it was; Esc keeps what you typed for the next Edit" onClick={leave}>
          Cancel
        </button>
      </div>
    </>
  );
}

/** What is missing in a result, for the agent's next prompt. */
function BackForm({ card, board }: { card: Card; board: BoardWays }) {
  const [words, setWords] = useState(board.drafts.get(card.id)?.back ?? "");
  const ready = words.trim() !== "";
  const send = () => ready && board.sendBack(card, words.trim());
  return (
    <>
      <Fields
        fields={[{ name: "back", label: "What is missing? The agent gets it as its next prompt.", rows: 3 }]}
        values={{ back: words }}
        onSave={send}
        onChange={({ back }) => {
          setWords(back);
          board.drafts.set(card.id, { back });
        }}
      />
      <div className="board-ways">
        <button className="btn primary" type="button" title={keyOf("submit")} disabled={!ready} onClick={send}>
          Send it back
        </button>
        <button
          className="btn"
          type="button"
          onClick={() => {
            board.drafts.delete(card.id);
            board.change({ do: "card", card: card.id });
          }}
        >
          Cancel
        </button>
      </div>
    </>
  );
}

type FieldName = "title" | "text" | "goal" | "doneWhen";
interface Field<N extends string = string> {
  name: N;
  label: string;
  rows: number;
}
const field = (name: FieldName, label: string, rows: number): Field<FieldName> => ({ name, label, rows });

/** Text fields with their labels; the first one takes the keys, and the key "submit" saves. */
function Fields({ fields, values, onChange, onSave }: { fields: Field[]; values: Record<string, string>; onChange(values: Record<string, string>): void; onSave(): void }) {
  return (
    <div className="board-edit">
      {fields.map((f, i) => (
        <label key={f.name}>
          <span>{f.label}</span>
          <textarea
            rows={f.rows}
            value={values[f.name]}
            spellCheck
            ref={(el) => {
              if (!el || i > 0 || el.dataset.began) return;
              el.dataset.began = "";
              el.focus();
              el.setSelectionRange(el.value.length, el.value.length);
            }}
            onChange={(ev) => onChange({ ...values, [f.name]: ev.target.value })}
            onKeyDown={(ev) => {
              if (!isKey(ev, "submit")) return;
              takeKey(ev);
              onSave();
            }}
          />
        </label>
      ))}
    </div>
  );
}
