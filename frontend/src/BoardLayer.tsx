import { Plus, Search, Undo2 } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { destinations, doneGroups, inboxGroups, isOpen, type CardGroup } from "./board";
import { beside, type Arrow } from "./boardNav";
import { ageEvery } from "./BoardPage";
import { cardMenu, groupMenu, type Offer } from "./cardCommands";
import { CardSheet } from "./CardSheet";
import { cardsText, nameOf, sentence } from "./cards";
import { useNow } from "./clock";
import type { Session } from "./core";
import { keepFocus, takeKey } from "./input";
import { keyOf } from "./keys";
import { Anchored, Menu, moved, Overlay, useSelectedInView, type MenuItem, type Point } from "./popup";
import { ProjectList } from "./ProjectPicker";
import { ShareDialog } from "./ShareDialog";
import type { Dialog } from "./ui";
import { onScreen, type BoardWays, type Word } from "./useBoard";

interface Props {
  board: BoardWays;
  sessions: readonly Session[];
  home: string;
  projects: readonly string[];
  dialog: Dialog | null;
  onDismiss(): void;
  /** Gives the keys to the place on the screen, when the card that had them in the Cards view is gone. */
  onLeave(): void;
}

/** What the Board has over the window, in every place: the open card, the menus and lists of the cards, and the word at the foot. */
export function BoardLayer({ board, sessions, home, projects, dialog, onDismiss, onLeave }: Props) {
  const { state } = board;
  useKeysOnCards(board, dialog !== null, onLeave);
  const open = board.find(state.open);
  return (
    <>
      {open && <OpenCard key={open.id} board={board} sessions={sessions} home={home} id={open.id} covered={dialog !== null} />}
      {dialog && <BoardDialog board={board} projects={projects} dialog={dialog} onDismiss={onDismiss} />}
      {board.word && !(state.open && board.word.undo) && <WordAtFoot word={board.word} onUndo={board.undo} raised={state.picked.length > 0} />}
    </>
  );
}

/** Gives the keys to the card or the row that a command named, once it is on the screen, and to the place when what had them is gone. */
function useKeysOnCards({ at, takeKeys, root, state }: BoardWays, covered: boolean, onLeave: () => void): void {
  /** The cards had the keys, also when the element that had them is gone. */
  const had = useRef(false);
  useEffect(() => {
    const onFocus = (ev: FocusEvent) => (had.current = !!(ev.target as Element).closest?.(".board-place, .board-sheet, .cards-tool"));
    // The card that the last command named may never show, as in a closed group: the next key or click goes on from where the keys are.
    const onNext = () => (takeKeys.current = false);
    window.addEventListener("focusin", onFocus);
    window.addEventListener("keydown", onNext, true);
    window.addEventListener("pointerdown", onNext, true);
    return () => {
      window.removeEventListener("focusin", onFocus);
      window.removeEventListener("keydown", onNext, true);
      window.removeEventListener("pointerdown", onNext, true);
    };
  }, [takeKeys]);
  useLayoutEffect(() => {
    if (covered || state.open) return;
    const lost = had.current && document.activeElement === document.body;
    if (!takeKeys.current && !lost) return;
    const el = at ? onScreen(at) : null;
    if (el) {
      takeKeys.current = false;
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: "nearest" });
    } else if (lost) (root.current ? () => root.current!.focus({ preventScroll: true }) : onLeave)();
  });
}

/** The open card, with the clock that its ages need. A click beside it closes it, unless it is being written. */
function OpenCard({ board, sessions, home, id, covered }: { board: BoardWays; sessions: readonly Session[]; home: string; id: string; covered: boolean }) {
  const now = useNow(ageEvery);
  const { state, source, archive, sheet, change } = board;
  const card = board.find(id)!;
  const cards = useMemo(() => [...source.cards, ...(archive ?? [])], [source.cards, archive]);
  useEffect(() => {
    onScreen(id)?.scrollIntoView({ block: "nearest" });
  }, [id]);
  useEffect(() => {
    if (covered || state.mode !== "read") return;
    const onPress = (ev: PointerEvent) => {
      const t = ev.target as Element;
      // A card's own place opens another one, or closes this one, with its click.
      if (!sheet.current?.contains(t) && !t.closest("[data-card], .board-word")) change({ do: "card", card: null });
    };
    window.addEventListener("pointerdown", onPress, true);
    return () => window.removeEventListener("pointerdown", onPress, true);
  }, [covered, state.mode, sheet, change]);
  const next = (key: Arrow) => {
    const from = onScreen(id);
    const root = from?.closest(".board-place, .cards-tool");
    if (!from || !root) return;
    const all = [...root.querySelectorAll<HTMLElement>("[data-card]")].filter((el) => el !== from).map((el) => ({ el, box: el.getBoundingClientRect() }));
    const to = beside(from.getBoundingClientRect(), all, key)?.el;
    if (!to) return;
    board.goTo(to.dataset.key!);
    change({ do: "card", card: to.dataset.card! });
  };
  return <CardSheet card={card} board={board} mode={state.mode} source={source} cards={cards} sessions={sessions} home={home} now={now} beside={() => onScreen(id)} onNext={next} />;
}

function BoardDialog({ board, projects, dialog, onDismiss }: { board: BoardWays; projects: readonly string[]; dialog: Dialog; onDismiss(): void }) {
  const { state, source } = board;
  switch (dialog.kind) {
    case "cardMenu": {
      const card = board.find(dialog.card);
      return card ? <Menu label={`The card ${nameOf(card)}`} at={dialog} items={items(cardMenu(card), (c) => board.run(c, card))} onDismiss={onDismiss} /> : null;
    }
    case "groupMenu": {
      const now = new Date();
      const g = [...inboxGroups(source, state, now), ...doneGroups(source, state, now)].find((g): g is CardGroup => g.id === dialog.cardGroup);
      return g ? <Menu label={g.name} at={dialog} items={items(groupMenu(g, isOpen(g.id, state)), (c) => board.runGroup(c, g))} onDismiss={onDismiss} /> : null;
    }
    case "topics":
      return <TopicList board={board} ids={dialog.cards} at={dialog} onDismiss={onDismiss} />;
    case "cardProject": {
      const card = board.find(dialog.card);
      if (!card) return null;
      return (
        <ProjectList
          at={dialog}
          typed=""
          label="The Project of the card"
          project={card.project}
          projects={projects}
          onDismiss={onDismiss}
          onChoose={(project) => {
            onDismiss();
            // Its own Project once more takes a card that stayed behind to where the others of it lie.
            if (project !== card.project || !card.shared) board.edit(card, { project });
          }}
        />
      );
    }
    case "boardProjects":
      return (
        <ProjectList
          at={dialog}
          typed=""
          label="Show the cards of"
          project={state.project}
          projects={dialog.projects}
          onDismiss={onDismiss}
          onChoose={(project) => {
            onDismiss();
            board.change({ do: "narrow", project });
          }}
        />
      );
    case "deleteCard": {
      const card = board.find(dialog.card);
      if (!card) return null;
      return (
        <Overlay className="dialog" label="Delete the card" onDismiss={onDismiss} onKeyDown={(ev) => ev.key === "Enter" && board.remove(card)}>
          <h3>Delete “{nameOf(card)}” for good?</h3>
          <p>{card.notes.length > 1 ? `Its ${card.notes.length} notes go` : "Your words go"} with it, and nothing brings {card.notes.length > 1 ? "them" : "it"} back. In the archive it costs nothing to keep.</p>
          <div className="dialog-actions">
            <button tabIndex={-1} className="btn" type="button" onClick={onDismiss}>
              Keep it (Esc)
            </button>
            <button tabIndex={-1} className="btn danger" type="button" onClick={() => board.remove(card)}>
              Delete it (Enter)
            </button>
          </div>
        </Overlay>
      );
    }
    case "share":
      return <ShareDialog share={dialog.share} onAnswer={board.answerShare} />;
    case "cardProblems":
      return (
        <Anchored className="board-problems" label="Where the cards lie" at={dialog} selectable onDismiss={onDismiss}>
          <h3>Where the cards lie</h3>
          <ul>
            {source.problems.map((text) => (
              <li key={text}>{sentence(text)}</li>
            ))}
            {source.problems.length === 0 && <li>Nothing is wrong now.</li>}
          </ul>
          {source.topics.filter((t) => t.mayGo).map((t) => (
            <div key={t.id} className="board-go">
              <p>
                <b>{t.name}</b>
                {t.about && `: ${t.about}`}
              </p>
              <button className="btn" type="button" onClick={() => board.letTopicGo(t)}>
                Let these words go to your other machines
              </button>
            </div>
          ))}
        </Anchored>
      );
    default:
      return null;
  }
}

const items = <C,>(offers: readonly Offer<C>[], run: (c: C) => void): MenuItem[] => offers.map((o) => ({ label: o.label, keys: o.keys, ruleAbove: o.ruleAbove, run: () => run(o.command) }));

/** Where cards of Inbox can go, found by typing; a name that is not there makes a new topic. */
function TopicList({ board, ids, at, onDismiss }: { board: BoardWays; ids: readonly string[]; at: Point; onDismiss(): void }) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const found = destinations(ids, query, board.source);
  const sel = Math.min(selected, found.length - 1);
  useSelectedInView(list, sel);
  const choose = (i: number) => {
    if (!found[i]) return;
    onDismiss();
    board.place(ids, found[i]);
  };
  return (
    <Anchored
      label="Move to"
      at={at}
      className="project-list"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        const next = moved(ev, sel, found.length, "ArrowUp", "ArrowDown");
        if (next !== null) setSelected(next);
        else if (ev.key === "Enter") choose(sel);
        else if (ev.key === "Tab") {
          takeKey(ev); // it would leave the list open with the keys behind it
          onDismiss();
        }
      }}
    >
      <label className="field small">
        <Search />
        <span className="visually-hidden">Topic</span>
        <input
          value={query}
          placeholder="A topic, or a new name"
          maxLength={80}
          spellCheck={false}
          autoComplete="off"
          onChange={(ev) => {
            setQuery(ev.target.value);
            setSelected(0);
          }}
        />
      </label>
      <div className="results" ref={list} onMouseDown={keepFocus}>
        {found.map((d, i) => (
          <button key={d.to || "new topic"} type="button" tabIndex={-1} className="row" aria-current={i === sel} onMouseMove={() => setSelected(i)} onClick={() => choose(i)}>
            {!d.to && <Plus />}
            <span className="name">{d.to ? d.name : `New topic “${d.name}”`}</span>
            {d.count !== undefined && <span className="end">{cardsText(d.count)}</span>}
            {d.to === "later" && <span className="end"><kbd>L</kbd></span>}
          </button>
        ))}
        {found.length === 0 && <p className="nothing">Type the name of a new topic.</p>}
      </div>
    </Anchored>
  );
}

/** What a command did, at the foot of the window, with Undo where it can be taken back. */
function WordAtFoot({ word, onUndo, raised }: { word: Word; onUndo(): void; raised: boolean }) {
  return (
    <div className={raised ? "foot-island board-word raised" : "foot-island board-word"} role="status" onMouseDown={keepFocus}>
      <span>{word.text}</span>
      {word.undo && (
        <button className="btn sm" type="button" title={`${keyOf("undo")} on the Board`} onClick={onUndo}>
          <Undo2 />
          Undo
        </button>
      )}
    </div>
  );
}
