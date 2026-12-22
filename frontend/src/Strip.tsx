import { Copy, Minus, Square, X, type LucideIcon } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import type { WindowFrame, WindowKey } from "./frame";
import { keepFocus } from "./input";
import type { Platform } from "./platform";
import { useLook } from "./useLook";

/** What the window can do to itself. */
export type WindowActions = Pick<Platform, "minimize" | "toggleMaximize" | "close" | "windowMenu">;

interface Props {
  frame: WindowFrame;
  actions: WindowActions;
  /** An agent waits for the Operator: the bead of the mark is lit. */
  asks: boolean;
  island: ReactNode;
  /** The buttons at the right end. */
  children: ReactNode;
}

/**
 * The strip along the top of the window: booster's mark, the island in the
 * middle, and the buttons at the right. Between them it is the window's title
 * bar: it drags the window, and a double click and a right click do there what
 * the desktop has for a title bar. Where the page draws the frame, the window's
 * own buttons stand at the ends that the desktop names.
 */
export function Strip({ frame, actions, asks, island, children }: Props) {
  const look = useLook(frame);
  const onGround = (ev: MouseEvent) => look.own && !(ev.target as Element).closest("button");
  return (
    <header
      className="window-strip"
      onMouseDown={keepFocus}
      onDoubleClick={(ev) => {
        if (!onGround(ev)) return;
        if (look.doubleClick === "minimize") actions.minimize();
        else if (look.doubleClick !== "none") actions.toggleMaximize();
      }}
      onContextMenu={(ev) => {
        if (!onGround(ev)) return;
        ev.preventDefault();
        actions.windowMenu();
      }}
    >
      <div className="start on-glass">
        <WindowKeys keys={look.left} maximized={look.maximized} actions={actions} />
        <span className={asks ? "home asks" : "home"}>
          <svg viewBox="0 0 20 22" aria-hidden="true">
            <circle cx="12.6" cy="14.2" r="6.3" />
            <rect x="2.4" y="1" width="6.4" height="20" rx="3.2" />
          </svg>
          <span>booster</span>
        </span>
      </div>
      {island}
      <div className="end on-glass">
        {children}
        <WindowKeys keys={look.right} maximized={look.maximized} actions={actions} />
      </div>
    </header>
  );
}

/** The window's own buttons at one end of the strip. */
function WindowKeys({ keys, maximized, actions }: { keys?: WindowKey[]; maximized: boolean; actions: WindowActions }) {
  if (!keys || keys.length === 0) return null;
  const all: Record<WindowKey, { title: string; Icon: LucideIcon; run(): void }> = {
    minimize: { title: "Minimize", Icon: Minus, run: actions.minimize },
    maximize: maximized ? { title: "Restore", Icon: Copy, run: actions.toggleMaximize } : { title: "Maximize", Icon: Square, run: actions.toggleMaximize },
    close: { title: "Close", Icon: X, run: actions.close },
  };
  return (
    <div className="window-keys">
      {keys.map((k) => {
        const { title, Icon, run } = all[k];
        return (
          <button key={k} type="button" className={k} title={title} onClick={run}>
            <Icon />
            <span className="visually-hidden">{title}</span>
          </button>
        );
      })}
    </div>
  );
}
