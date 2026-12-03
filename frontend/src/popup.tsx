import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { keepFocus, takeKey } from "./input";
import { parts, type Marks } from "./match";

interface OverlayProps {
  label: string;
  /** The box's class: "dialog", or "popup" with its width. */
  className: string;
  onDismiss(): void;
  onKeyDown?(ev: KeyboardEvent): void;
  children: ReactNode;
}

/**
 * A box over the window: the dialogs and the popups. Esc or a click beside it
 * dismisses it; its first field gets the keys.
 */
export function Overlay({ label, className, onDismiss, onKeyDown, children }: OverlayProps) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    (box.current?.querySelector<HTMLElement>("[autofocus], input, textarea") ?? box.current)?.focus();
  }, []);
  return (
    <div
      className="modal-overlay"
      onMouseDown={(ev) => {
        keepFocus(ev);
        onDismiss();
      }}
    >
      <div
        ref={box}
        className={className}
        role="dialog"
        aria-label={label}
        tabIndex={-1}
        onMouseDown={(ev) => ev.stopPropagation()}
        onKeyDown={(ev) => {
          // Enter is a new line in a text box; the box's own keys save it.
          const newLine = ev.target instanceof HTMLTextAreaElement && !ev.ctrlKey;
          if (ev.key === "Escape" || (ev.key === "Enter" && !newLine)) takeKey(ev);
          if (ev.key === "Escape") onDismiss();
          else onKeyDown?.(ev);
        }}
      >
        {children}
      </div>
    </div>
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
