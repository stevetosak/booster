import { Eye, Pin, Plus, SquareTerminal, X } from "lucide-react";
import { useEffect, useRef, type MouseEvent, type WheelEvent } from "react";
import type { Session } from "./core";
import { keepFocus, takeKey } from "./input";
import { Kept } from "./Kept";
import { NameField } from "./NameField";
import type { Point } from "./popup";
import { SearchBar } from "./SearchBar";
import type { ShellTab } from "./shells";
import { ViewFrame, type FrameOf } from "./Slots";
import type { Shells } from "./useShells";

interface Props {
  frame: FrameOf;
  shells: Shells;
  /** The shell whose name is a field in its tab. */
  renaming: string | null;
  /** The rename ends: the new name, or null to keep the old one. */
  onRenamed(id: string, name: string | null): void;
  /** A right click on a shell's tab, at that point. */
  onMenu(id: string, at: Point): void;
  onClose(shell: Session): void;
  /** Esc outside a shell and a field: the room takes the keys. */
  onLeave(): void;
  /** The search of the shown shell's scrollback is open. */
  searching: boolean;
  onSearchClose(): void;
}

/**
 * The Shells view: the Operator's own shells, one per checkout, and the one in
 * the home folder. It shows the shell of the session on the screen, or offers
 * to open one; a click on a tab keeps that shell until the view is set to
 * follow again. In a side slot the tabs take a line of their own.
 */
export function ShellsTool({ frame, shells, renaming, onRenamed, onMenu, onClose, onLeave, searching, onSearchClose }: Props) {
  const { tabs, shown, label, starting, attach, stage } = shells;
  const wide = frame.slot === "bottom";
  const strip = <ShellTabs tabs={tabs} shown={shown.shell?.id ?? shown.place} renaming={renaming} onRenamed={onRenamed} onPick={shells.pick} onMenu={onMenu} onClose={onClose} />;
  const terminal = searching ? shells.terminals.shown() : undefined;
  return (
    <ViewFrame
      view="shells"
      frame={frame}
      className="shells-tool"
      onKeyDown={(ev) => {
        if (ev.key !== "Escape" || ev.defaultPrevented || (ev.target as Element).closest(".terminals, input")) return;
        takeKey(ev);
        onLeave();
      }}
      strip={wide && strip}
      acts={
        <button
          className="follow"
          type="button"
          aria-pressed={!shown.kept}
          disabled={!shown.kept && !shown.shell}
          title={shown.kept ? "The view keeps this shell. A click lets it follow the session on the screen again." : "The view shows the shell of the session on the screen. A click pins this one."}
          onClick={() => shells.follow(shown.kept)}
        >
          {shown.kept ? <Pin /> : <Eye />}
          <span className="label">{shown.kept ? "Pinned" : "Follows the session"}</span>
        </button>
      }
    >
      {!wide && strip}
      <Kept className="stage" element={stage}>
        {!shown.shell && (starting ? <p className="lost-note">A shell starts in {label}…</p> : <Offer label={label} shells={shells} />)}
        {shown.shell && attach === "lost" && <p className="lost-note">The connection to this shell is lost; attaching again…</p>}
      </Kept>
      {shown.shell && terminal && <SearchBar key={shown.shell.id} terminal={terminal} onClose={onSearchClose} />}
    </ViewFrame>
  );
}

/** A place with no shell offers one; it takes the keys when the view is asked to, so that Enter opens it. */
function Offer({ label, shells: { wantsKeys, onKeysTaken, start } }: { label: string; shells: Shells }) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!wantsKeys) return;
    button.current?.focus();
    onKeysTaken();
  }, [wantsKeys, onKeysTaken]);
  return (
    <div className="shell-offer">
      <p>
        No shell in <strong>{label}</strong> yet.
      </p>
      <button className="btn" type="button" ref={button} onMouseDown={keepFocus} onClick={start}>
        <Plus />
        Open a shell here
      </button>
      <p className="hint">A checkout gets its shell the first time you use it, and keeps it.</p>
    </div>
  );
}

interface TabsProps {
  tabs: ShellTab[];
  /** The key of the tab on the screen. */
  shown: string;
  renaming: string | null;
  onRenamed(id: string, name: string | null): void;
  onPick(tab: ShellTab): void;
  onMenu(id: string, at: Point): void;
  onClose(shell: Session): void;
}

/** The running shells, and the home folder's place, as tabs; a wheel moves a strip that is too long. */
function ShellTabs({ tabs, shown, renaming, onRenamed, onPick, onMenu, onClose }: TabsProps) {
  const strip = useRef<HTMLDivElement>(null);
  // The shown tab stays in view, or the one whose name is a field; a new name changes the widths.
  useEffect(() => {
    strip.current?.querySelector(renaming ? ".shell-tab:has(.name-field)" : '[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [shown, renaming, tabs]);
  const menu = (shell: Session | null) => (ev: MouseEvent) => {
    ev.preventDefault();
    if (shell) onMenu(shell.id, { x: ev.clientX, y: ev.clientY });
  };
  const wheel = (ev: WheelEvent) => {
    if (strip.current && ev.deltaX === 0) strip.current.scrollLeft += ev.deltaY;
  };
  return (
    <div className="shell-tabs" role="tablist" aria-label="The shells" ref={strip} onMouseDown={keepFocus} onWheel={wheel}>
      {tabs.map((t) => (
        <div
          key={t.key}
          role="tab"
          aria-selected={t.key === shown}
          className="shell-tab"
          title={t.shell ? [t.shell.dir, t.shell.title].filter(Boolean).join("\n") : "The shell of your home folder"}
          onClick={() => onPick(t)}
          onContextMenu={menu(t.shell)}
        >
          <SquareTerminal />
          <span className="name">{t.label}</span>
          {t.shell && t.shell.id === renaming ? <NameField session={t.shell} onEnd={(name) => onRenamed(t.shell!.id, name)} /> : t.more && <span className="which">{t.more}</span>}
          {t.shell && (
            <button
              className="x"
              type="button"
              tabIndex={-1}
              title="Close the shell"
              onClick={(ev) => {
                ev.stopPropagation();
                onClose(t.shell!);
              }}
            >
              <X />
              <span className="visually-hidden">Close the shell {[t.label, t.more].filter(Boolean).join(" ")}</span>
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
