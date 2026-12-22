/**
 * The window's frame, where the page draws it: how the window stands, what lies
 * behind its glass and which buttons it has. The window tells it
 * (internal/window/frame.go). No DOM, no React.
 */

export interface Spot {
  x: number;
  y: number;
}

export interface Box extends Spot {
  width: number;
  height: number;
}

export type WindowKey = "minimize" | "maximize" | "close";

/** What lies behind the window as glass: the part of the desktop that it shows, and its few px for a dark theme and a light one. */
export interface Picture extends Box {
  dark: string;
  light: string;
  /** How many px a row has. */
  columns: number;
}

export interface FrameState {
  /** Counts the changes, so the newer of two states is known. */
  n: number;
  /** False where the system draws the frame. */
  own: boolean;
  /** The page rounds its corners: the window has room round it, and shows what lies behind. */
  round: boolean;
  maximized: boolean;
  /** Where the page begins on the desktop; none where the system does not tell. */
  at?: Spot;
  picture?: Picture;
  /** The desktop's own colour, for what no picture covers. */
  plain?: { dark: string; light: string };
  left?: WindowKey[];
  right?: WindowKey[];
  doubleClick?: "maximize" | "minimize" | "none";
}

/** The frame but for what changes often and only the glass asks for: the window's place, and what lies behind it. */
export type FrameLook = Omit<FrameState, "n" | "at" | "picture">;

/** What the page draws before the window told anything, and in a browser. */
const systems: FrameLook = { own: false, round: false, maximized: false };

/**
 * The newest state of the frame. A move of the window, or of what lies behind
 * it, reaches only those who ask for it, so that it draws no part of the page
 * again.
 */
export class WindowFrame {
  look: FrameLook = systems;
  /** Where the page begins on the desktop; null when it is not known. */
  at: Spot | null = null;
  /** What lies behind the window; null until it is known. */
  behind: Picture | null = null;
  private n = -1;
  private said = JSON.stringify(systems);
  private readonly lookers = new Set<() => void>();
  private readonly movers = new Set<() => void>();
  private readonly watchers = new Set<() => void>();

  /** Takes a state, unless a newer one came before it. */
  take(state: FrameState): void {
    if (state.n <= this.n) return;
    const { n, at, picture, ...look } = state;
    this.n = n;
    if (at?.x !== this.at?.x || at?.y !== this.at?.y) {
      this.at = at ?? null;
      for (const f of this.movers) f();
    }
    if (picture?.dark !== this.behind?.dark) {
      this.behind = picture ?? null;
      for (const f of this.watchers) f();
    }
    const said = JSON.stringify(look);
    if (said === this.said) return;
    this.said = said;
    this.look = look;
    for (const f of this.lookers) f();
  }

  readonly onLook = (f: () => void): (() => void) => {
    this.lookers.add(f);
    return () => this.lookers.delete(f);
  };

  readonly onMove = (f: () => void): (() => void) => {
    this.movers.add(f);
    return () => this.movers.delete(f);
  };

  readonly onBehind = (f: () => void): (() => void) => {
    this.watchers.add(f);
    return () => this.watchers.delete(f);
  };
}

/** Where the page lies in the part of the desktop that its glass shows; in the middle when the system does not tell. */
export function placeIn(picture: Box, at: Spot | null, page: { width: number; height: number }): Spot {
  if (at) return { x: at.x - picture.x, y: at.y - picture.y };
  return { x: Math.round((picture.width - page.width) / 2), y: Math.round((picture.height - page.height) / 2) };
}
