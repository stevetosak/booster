import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { Kind, Session } from "./core";
import { keepFocus, takeKey } from "./input";
import { fullDir, kindNames, matchGroups, placesOf, shortDir, statusText, tabTitle, type Group } from "./model";
import { Dot } from "./Sidebar";

/** A box over the window. Esc or a click beside it dismisses it. */
function Dialog({ label, onDismiss, onKeyDown, children }: { label: string; onDismiss(): void; onKeyDown?(ev: KeyboardEvent): void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The first field gets the keys, else the box itself.
    (box.current?.querySelector<HTMLElement>("[autofocus], input") ?? box.current)?.focus();
  }, []);
  return (
    <div
      className="overlay"
      onMouseDown={(ev) => {
        keepFocus(ev);
        onDismiss();
      }}
    >
      <div
        ref={box}
        className="dialog"
        role="dialog"
        aria-label={label}
        tabIndex={-1}
        onMouseDown={(ev) => ev.stopPropagation()}
        onKeyDown={(ev) => {
          if (ev.key === "Escape" || ev.key === "Enter") takeKey(ev);
          if (ev.key === "Escape") onDismiss();
          else onKeyDown?.(ev);
        }}
      >
        {children}
      </div>
    </div>
  );
}

/** Moves a place in a list of n with the arrow keys; null for another key. */
function moved(ev: KeyboardEvent, at: number, n: number, back: string, forth: string): number | null {
  if (n === 0 || (ev.key !== back && ev.key !== forth)) return null;
  ev.preventDefault();
  return (at + (ev.key === forth ? 1 : -1) + n) % n;
}

/** Opens a Project by its name. */
export function SwitchDialog({ groups, onSelect, onDismiss }: { groups: Group[]; onSelect(key: string): void; onDismiss(): void }) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const found = matchGroups(groups, query);
  return (
    <Dialog
      label="Open a Project"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        const next = moved(ev, at, found.length, "ArrowUp", "ArrowDown");
        if (next !== null) setAt(next);
        else if (ev.key === "Enter" && found[at]) onSelect(found[at].key);
      }}
    >
      <input
        placeholder="Open a Project by name"
        value={query}
        spellCheck={false}
        onChange={(ev) => {
          setQuery(ev.target.value);
          setAt(0);
        }}
      />
      <ul className="choices">
        {found.map((g, i) => (
          <li key={g.key} className={i === at ? "selected" : ""} onMouseEnter={() => setAt(i)} onClick={() => onSelect(g.key)}>
            <Dot state={g.state} />
            <span className="name">{g.name}</span>
            {g.sessions.length > 0 && <span className="count">{g.sessions.length}</span>}
          </li>
        ))}
        {found.length === 0 && <li className="none">No Project has this name.</li>}
      </ul>
    </Dialog>
  );
}

const kinds: Kind[] = ["claude", "pi", "shell"];

interface NewProps {
  group: Group | null;
  /** The folder to offer first. */
  preferred?: string;
  home: string;
  onStart(kind: Kind, dir: string): void;
  onDismiss(): void;
}

/** Starts a session: what it runs, and in which checkout or folder. */
export function NewDialog({ group, preferred, home, onStart, onDismiss }: NewProps) {
  const [kind, setKind] = useState(0);
  const [at, setAt] = useState(0);
  const [dir, setDir] = useState(shortDir(preferred ?? home, home));
  const places = group?.project ? placesOf(group.project, preferred) : null;
  const start = () => onStart(kinds[kind], places ? places[Math.min(at, places.length - 1)].dir : fullDir(dir, home));
  return (
    <Dialog
      label="New session"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        const typing = ev.target instanceof HTMLInputElement;
        const place = moved(ev, at, places?.length ?? 0, "ArrowUp", "ArrowDown");
        const side = typing ? null : moved(ev, kind, kinds.length, "ArrowLeft", "ArrowRight");
        if (place !== null) setAt(place);
        else if (side !== null) setKind(side);
        else if (ev.key === "Tab") {
          ev.preventDefault();
          setKind((kind + (ev.shiftKey ? kinds.length - 1 : 1)) % kinds.length);
        } else if (ev.key === "Enter") start();
      }}
    >
      <h3>New session in {group?.name ?? "Elsewhere"}</h3>
      <div className="kinds">
        {kinds.map((k, i) => (
          <button key={k} tabIndex={-1} className={i === kind ? "selected" : ""} onClick={() => setKind(i)}>
            {kindNames[k]}
          </button>
        ))}
      </div>
      {places ? (
        <ul className="choices">
          {places.map((p, i) => (
            <li key={p.dir} className={i === at ? "selected" : ""} onClick={() => setAt(i)} onDoubleClick={start}>
              <span className="name">{p.label}</span>
              <span className="path">
                <bdi>{shortDir(p.dir, home)}</bdi>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <input value={dir} spellCheck={false} placeholder="Folder" onChange={(ev) => setDir(ev.target.value)} />
      )}
      <p className="hint">Tab: what runs. {places ? "↑ ↓: the checkout. " : ""}Enter: start. Esc: cancel.</p>
      <div className="buttons">
        <button tabIndex={-1} className="primary" onClick={start}>
          Start
        </button>
      </div>
    </Dialog>
  );
}

/** Names a session. */
export function RenameDialog({ session, onRename, onDismiss }: { session: Session; onRename(name: string): void; onDismiss(): void }) {
  const [name, setName] = useState(session.name ?? "");
  return (
    <Dialog
      label="Rename the session"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        if (ev.key === "Enter") onRename(name);
      }}
    >
      <h3>Name of this session</h3>
      <input value={name} maxLength={80} placeholder={session.title || kindNames[session.kind]} onChange={(ev) => setName(ev.target.value)} />
      <p className="hint">Enter: save. An empty name shows the program's own title.</p>
    </Dialog>
  );
}

/** Asks before an agent that works or waits ends. */
export function CloseDialog({ session, onClose, onDismiss }: { session: Session; onClose(): void; onDismiss(): void }) {
  return (
    <Dialog
      label="End the session"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        if (ev.key === "Enter") onClose();
      }}
    >
      <h3>End “{tabTitle(session)}”?</h3>
      <p>
        {kindNames[session.kind]} is {statusText(session.status)}.
      </p>
      <div className="buttons">
        <button tabIndex={-1} onClick={onDismiss}>
          Keep it (Esc)
        </button>
        <button tabIndex={-1} className="danger" onClick={onClose}>
          End it (Enter)
        </button>
      </div>
    </Dialog>
  );
}
