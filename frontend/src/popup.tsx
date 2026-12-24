import { Check } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { keepFocus, takeKey } from "./input";
import { isKey } from "./keys";
import { parts, type Marks } from "./match";
import { putOnGlass, seenWith, useGlass } from "./useGlass";

interface BoxProps {
  label: string;
  /** The class of its form. */
  className: string;
  onDismiss(): void;
  onKeyDown?(ev: KeyboardEvent): void;
  children: ReactNode;
}

/**
 * A box that has the keys: Esc dismisses it, and its first field gets them, or
 * the one with data-first. It says nothing of where it is: in the open island,
 * or over the window (Overlay).
 */
export function KeyBox({ label, className, onDismiss, onKeyDown, children }: BoxProps) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const field = box.current?.querySelector<HTMLElement>("[data-first]") ?? box.current?.querySelector<HTMLElement>("[autofocus], input, textarea");
    (field ?? box.current)?.focus({ preventScroll: true });
  }, []);
  return (
    <div
      ref={box}
      className={className}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      onMouseDown={(ev) => ev.stopPropagation()}
      onKeyDown={(ev) => {
        // Enter is a new line in a text box; the box's own keys save it.
        const newLine = ev.target instanceof HTMLTextAreaElement && !isKey(ev, "submit");
        if (ev.key === "Escape" || (ev.key === "Enter" && !newLine)) takeKey(ev);
        if (ev.key === "Escape") onDismiss();
        else onKeyDown?.(ev);
      }}
    >
      {children}
    </div>
  );
}

/** A box over the window, for what the island cannot show: a part of the window that failed. A click beside it dismisses it too. */
export function Overlay(props: Omit<BoxProps, "className">) {
  return (
    <div
      className="modal-overlay"
      onMouseDown={(ev) => {
        keepFocus(ev);
        props.onDismiss();
      }}
    >
      <KeyBox {...props} className="dialog" />
    </div>
  );
}

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

/** A command of a menu. */
export interface MenuItem {
  label: string;
  keys?: string;
  disabled?: boolean;
  /** A rule above it starts a new group. */
  ruleAbove?: boolean;
  /** It is the one chosen now, as a tick shows. */
  checked?: boolean;
  run(): void;
}

/** Where a menu opened at a point goes: there, or moved in so that all of it stays in the window. */
export function menuPlace(at: Point, size: Size, room: Size, margin = 4): Point {
  return {
    x: Math.max(margin, Math.min(at.x, room.width - size.width - margin)),
    y: Math.max(margin, Math.min(at.y, room.height - size.height - margin)),
  };
}

interface AnchoredProps {
  label: string;
  /** The point it drops from. */
  at: Point;
  role?: string;
  className: string;
  /** Its text can be selected, so a press in it takes the keys from its controls. */
  selectable?: boolean;
  onDismiss(): void;
  onKeyDown?(ev: KeyboardEvent): void;
  children: ReactNode;
}

/**
 * A box that drops from a point, as a menu: a small sheet of the window's glass,
 * and nothing dims the window under it.
 * Esc or a click beside it dismisses it, and its field, else the box, has the
 * keys. It moves in so that all of it stays in the window.
 */
export function Anchored({ label, at, role = "dialog", className, selectable, onDismiss, onKeyDown, children }: AnchoredProps) {
  const box = useRef<HTMLDivElement>(null);
  const picture = useGlass(label);
  // A new point moves it; the same point in a new object does not.
  const { x, y } = at;
  useLayoutEffect(() => {
    const b = box.current;
    if (!b) return;
    const place = menuPlace({ x, y }, { width: b.offsetWidth, height: b.offsetHeight }, { width: window.innerWidth, height: window.innerHeight });
    putOnGlass(b, { left: place.x, top: place.y }, picture);
  }, [x, y, picture]);
  useEffect(() => {
    (box.current?.querySelector<HTMLElement>("[autofocus], input") ?? box.current)?.focus();
  }, []);
  return (
    <div
      className="menu-overlay"
      onMouseDown={(ev) => {
        keepFocus(ev);
        onDismiss();
      }}
      onContextMenu={(ev) => {
        ev.preventDefault();
        onDismiss();
      }}
    >
      <div
        ref={box}
        className={`anchored of-glass on-glass ${className}`}
        role={role}
        aria-label={label}
        tabIndex={-1}
        style={seenWith(picture)}
        onMouseDown={(ev) => {
          ev.stopPropagation();
          // A field keeps its own clicks; elsewhere the keys stay where they are.
          if (!selectable && !(ev.target instanceof HTMLInputElement)) keepFocus(ev);
        }}
        onContextMenu={(ev) => ev.stopPropagation()}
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

/**
 * A menu at a point, where a right click opened it. A click on a command or
 * Enter runs it, the arrows move between the commands, and Esc or a click
 * beside the menu dismisses it.
 */
export function Menu({ label, caption, at, items, onDismiss }: { label: string; caption?: string; at: Point; items: MenuItem[]; onDismiss(): void }) {
  const [selected, setSelected] = useState(-1);
  const usable = items.flatMap((it, i) => (it.disabled ? [] : [i]));
  const choose = (i: number) => {
    if (items[i] && !items[i].disabled) items[i].run();
  };
  return (
    <Anchored
      label={label}
      at={at}
      role="menu"
      className="menu"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        if (ev.key === "Enter") return choose(selected);
        // With none selected, Down goes to the first command and Up to the last.
        const from = usable.indexOf(selected);
        const next = moved(ev, from < 0 && ev.key === "ArrowUp" ? 0 : from, usable.length, "ArrowUp", "ArrowDown");
        if (next !== null) setSelected(usable[next]);
      }}
    >
      {caption && <div className="caption">{caption}</div>}
      {items.map((it, i) => (
        <button
          key={i}
          type="button"
          role={it.checked === undefined ? "menuitem" : "menuitemradio"}
          aria-checked={it.checked}
          tabIndex={-1}
          aria-disabled={it.disabled || undefined}
          className={[it.ruleAbove && "rule", i === selected && "selected"].filter(Boolean).join(" ") || undefined}
          onMouseEnter={() => setSelected(it.disabled ? -1 : i)}
          onMouseLeave={() => setSelected(-1)}
          onClick={() => choose(i)}
        >
          <span>{it.label}</span>
          {it.keys && <kbd>{it.keys}</kbd>}
          {it.checked && <Check className="tick" />}
        </button>
      ))}
    </Anchored>
  );
}

/** Moves a place in a list of n with the arrow keys, round at the ends; null for another key. */
export function moved(ev: KeyboardEvent, at: number, n: number, back: string, forth: string): number | null {
  if (n === 0 || (ev.key !== back && ev.key !== forth)) return null;
  ev.preventDefault();
  return (at + (ev.key === forth ? 1 : -1) + n) % n;
}

/** A text with the typed letters marked. */
export function Marked({ text, marks }: { text: string; marks: Marks }) {
  return (
    <>
      {parts(text, marks).map((p, i) =>
        p.marked ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>,
      )}
    </>
  );
}

/** Keeps the selected row of a list in view as the keys move it. */
export function useSelectedInView(list: RefObject<HTMLElement | null>, at: number): void {
  useLayoutEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
  }, [list, at]);
}
