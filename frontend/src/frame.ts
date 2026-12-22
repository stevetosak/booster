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

/** The desktop's picture as glass, for a dark theme and a light one. */
export interface Picture {
  dark: string;
  light: string;
  /** The picture's own size, for a desktop that shows it unscaled. */
  width: number;
  height: number;
  fit: "cover" | "contain" | "stretch" | "center" | "tile" | "span";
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
  monitors?: Box[];
  picture?: Picture;
  /** The desktop's own colour, for what no picture covers. */
  plain?: { dark: string; light: string };
  left?: WindowKey[];
  right?: WindowKey[];
  doubleClick?: "maximize" | "minimize" | "none";
}

/** The frame but for the window's place, which changes with each move. */
export type FrameLook = Omit<FrameState, "n" | "at">;

/** What the page draws before the window told anything, and in a browser. */
const systems: FrameLook = { own: false, round: false, maximized: false };

/**
 * The newest state of the frame. A move of the window reaches only those who
 * ask for moves, so that it draws no part of the page again.
 */
export class WindowFrame {
  look: FrameLook = systems;
  /** Where the page begins on the desktop; null when it is not known. */
  at: Spot | null = null;
  private n = -1;
  private said = JSON.stringify(systems);
  private readonly lookers = new Set<() => void>();
  private readonly movers = new Set<() => void>();

  /** Takes a state, unless a newer one came before it. */
  take(state: FrameState): void {
    if (state.n <= this.n) return;
    const { n, at, ...look } = state;
    this.n = n;
    if (at?.x !== this.at?.x || at?.y !== this.at?.y) {
      this.at = at ?? null;
      for (const f of this.movers) f();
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
}

/** A sheet of the glass: a place on the desktop with the picture on it. */
export interface Sheet extends Box {
  size: string;
  position: string;
  repeat: "no-repeat" | "repeat";
}

/** The picture on each monitor, as the desktop lays it. */
export function sheetsOf(monitors: readonly Box[], picture: Picture): Sheet[] {
  const own = `${picture.width}px ${picture.height}px`;
  const size = { cover: "cover", span: "cover", contain: "contain", stretch: "100% 100%", center: own, tile: own }[picture.fit];
  const places = picture.fit === "span" && monitors.length > 0 ? [around(monitors)] : monitors;
  return places.map((m) => ({ x: m.x, y: m.y, width: m.width, height: m.height, size, position: picture.fit === "tile" ? "0 0" : "center", repeat: picture.fit === "tile" ? "repeat" : "no-repeat" }));
}

/** The box that holds every monitor. */
function around(monitors: readonly Box[]): Box {
  const x = Math.min(...monitors.map((m) => m.x));
  const y = Math.min(...monitors.map((m) => m.y));
  return { x, y, width: Math.max(...monitors.map((m) => m.x + m.width)) - x, height: Math.max(...monitors.map((m) => m.y + m.height)) - y };
}

/** Where the page lies on the desktop; in the middle of the first monitor when the system does not tell. */
export function placeOf(at: Spot | null, monitors: readonly Box[], page: { width: number; height: number }): Spot {
  if (at) return at;
  const m = monitors[0];
  return m ? { x: m.x + Math.round((m.width - page.width) / 2), y: m.y + Math.round((m.height - page.height) / 2) } : { x: 0, y: 0 };
}
