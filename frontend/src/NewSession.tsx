import { Bot, Folder, GitBranch, Pi, type LucideIcon } from "lucide-react";
import type { StartPlaces } from "./crew";
import { useRef, useState, type KeyboardEvent } from "react";
import type { AgentKind, Core, Session } from "./core";
import { FolderLine, useFolders } from "./FolderField";
import { firstText, parentOf, startDir } from "./folders";
import { keepFocus, takeKey } from "./input";
import { keyOf } from "./keys";
import { kindNames, shortDir } from "./model";
import { theCards } from "./cards";
import { KeyBox, moved, useSelectedInView } from "./popup";

const kinds: AgentKind[] = ["claude", "pi"];

const kindIcons: Record<AgentKind, LucideIcon> = { claude: Bot, pi: Pi };

interface Props {
  core: Pick<Core, "folders" | "recent" | "addProject">;
  /** The checkouts to choose from, the one on the screen first; none asks for a folder. */
  from: StartPlaces | null;
  /** Every running session, for how many run where. */
  sessions: Session[];
  /** The folder to offer first. */
  preferred?: string;
  home: string;
  /** How many cards the session gets as its first prompt. */
  cards?: number;
  /** What runs, chosen when the menu opens. */
  firstKind?: AgentKind;
  now: Date;
  /** With a prompt, the agent works on it at once; "" for none. */
  onStart(kind: AgentKind, dir: string, prompt: string): void;
  onDismiss(): void;
}

/** How many sessions of a kind run in a checkout, or in Folders in a folder. */
export function sessionsHere(sessions: Session[], kind: AgentKind, dir: string, inProject: boolean): number {
  return sessions.filter((s) => s.kind === kind && (inProject ? s.worktree : s.dir) === dir).length;
}

/**
 * Starts a session, in the island. A text says what it should do and is its
 * first prompt; with none it starts and waits. The checkouts of the Agent's
 * repositories, or of a Project that no Agent owns, are chips, the one on the
 * screen first. While the text is empty a digit starts what runs at once and
 * the arrows choose; then they are the text's own. In Folders a folder field
 * with its completion takes the place of both, Tab turns what runs and Enter
 * starts it.
 */
export function NewSession({ core, from, sessions, preferred, home, cards = 0, firstKind, now, onStart, onDismiss }: Props) {
  const [kind, setKind] = useState(() => Math.max(0, firstKind ? kinds.indexOf(firstKind) : 0));
  const places = from?.places;
  const folders = useFolders(core, home, firstText(preferred ?? home, home), !places);
  const [chosen, choose] = useState(0);
  const [text, setText] = useState("");
  /** Cards are the first prompt themselves. */
  const asks = !!places && cards === 0;
  const list = useRef<HTMLDivElement>(null);
  useSelectedInView(list, folders.at);
  const place = places ? Math.min(chosen, places.length - 1) : 0;
  const dir = places ? places[place].dir : startDir(folders.text, home);
  const start = (k: number) => {
    if (dir && kinds[k]) onStart(kinds[k], dir, text.trim());
  };
  const here = (k: AgentKind) => (dir ? sessionsHere(sessions, k, dir, !!places) : 0);
  const turn = (n: number, step: number) => (n + step + kinds.length) % kinds.length;
  const repository = !places && folders.rows[folders.at]?.repo && !folders.rows[folders.at].project;
  const hint = places
    ? places.length > 1 && "Tab picks the checkout"
    : repository
      ? `Tab changes what runs; ${keyOf("addRepository")} adds the repository as a Project`
      : "Up and Down pick a folder, Tab what runs";

  const key = (ev: KeyboardEvent) => {
    if (ev.key === "Enter") {
      if (ev.shiftKey && asks) return; // a new line
      takeKey(ev);
      return start(kind);
    }
    const tab = ev.key === "Tab" && !ev.ctrlKey && !ev.altKey;
    if (!places) {
      if (!tab) return folders.key(ev);
      takeKey(ev);
      return setKind(turn(kind, ev.shiftKey ? -1 : 1));
    }
    const digit = new RegExp(`^Digit([1-${kinds.length}])$`).exec(ev.code);
    if (!text && digit && !ev.ctrlKey && !ev.altKey && !ev.shiftKey && !ev.metaKey) {
      takeKey(ev);
      return start(Number(digit[1]) - 1);
    }
    if (tab) takeKey(ev);
    const side = tab ? (place + (ev.shiftKey ? -1 : 1) + places.length) % places.length : text ? null : moved(ev, place, places.length, "ArrowLeft", "ArrowRight");
    if (side !== null) return choose(side);
    if (text) return;
    const next = moved(ev, kind, kinds.length, "ArrowUp", "ArrowDown");
    if (next !== null) setKind(next);
  };

  return (
    <KeyBox label="New session" className="new-session" onDismiss={onDismiss} onKeyDown={key}>
      <h2>
        <span>
          New session in <strong>{from?.name ?? "a folder"}</strong>
          {cards > 0 && `, with ${theCards(cards)} as its first prompt`}
        </span>
      </h2>
      {asks && <textarea data-first value={text} rows={3} spellCheck aria-label="What it should do" placeholder="What should it do?" onChange={(ev) => setText(ev.target.value)} />}
      {places ? (
        <div className="where" role="group" aria-label="Checkout" onMouseDown={keepFocus}>
          {places.map((p, i) => (
            <button key={p.dir} type="button" tabIndex={-1} aria-pressed={i === place} title={shortDir(p.dir, home)} onClick={() => choose(i)}>
              <GitBranch />
              {p.repository && <span className="of">{p.repository}</span>}
              <span className="name">{p.label}</span>
            </button>
          ))}
        </div>
      ) : (
        <>
          <label className="field small">
            <Folder />
            <span className="visually-hidden">Folder</span>
            <input value={folders.text} spellCheck={false} autoComplete="off" placeholder="A folder, as ~/Projects/app" onChange={(ev) => folders.type(ev.target.value)} />
          </label>
          <div className="results" ref={list} onMouseDown={keepFocus}>
            {folders.error && <p className="nothing error">The folders cannot be read: {folders.error}</p>}
            {folders.found.length > 0 && <h3>In {shortDir(parentOf(folders.typed, home), home)}</h3>}
            {folders.found.map((r, i) => (
              <FolderLine key={r.dir} row={r} selected={i === folders.at} now={now} onSelect={() => folders.select(i)} onChoose={() => start(kind)} onAdd={() => folders.add(r)} />
            ))}
            {folders.used.length > 0 && <h3>Used before</h3>}
            {folders.used.map((r, i) => {
              const n = folders.found.length + i;
              return <FolderLine key={r.dir} row={r} selected={n === folders.at} now={now} onSelect={() => folders.select(n)} onChoose={() => start(kind)} onAdd={() => folders.add(r)} />;
            })}
            {!folders.text.trim().match(/^[~/]/) && <p className="nothing">A folder starts with / or ~.</p>}
          </div>
        </>
      )}
      <footer role="group" aria-label="What runs" onMouseDown={keepFocus}>
        <span className="hint">{hint}</span>
        {kinds.map((k, i) => {
          const Icon = kindIcons[k];
          const n = here(k);
          return (
            <button key={k} type="button" tabIndex={-1} className="act" aria-current={i === kind} title={n > 0 ? `${n} of them ${n === 1 ? "runs" : "run"} there now` : undefined} onClick={() => start(i)}>
              <Icon />
              <span className="name">{kindNames[k]}</span>
              <span className="end">
                {n > 0 && <span className="here">{n} here</span>}
                {i === kind && text ? <kbd className="key">Enter</kbd> : places && !text && <kbd className="key">{i + 1}</kbd>}
              </span>
            </button>
          );
        })}
      </footer>
    </KeyBox>
  );
}
