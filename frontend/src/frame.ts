/**
 * The window's frame, where the page draws it: how the window stands, and
 * which buttons it has. The window tells it (internal/window/frame.go). No DOM,
 * no React.
 */

export type WindowKey = "minimize" | "maximize" | "close";

/** The frame as the page draws it. */
export interface FrameLook {
  /** False where the system draws the frame. */
  own: boolean;
  /** The window draws what lies behind it below the page, whose ground is clear then. */
  glass: boolean;
  /** The page rounds its corners: the window has room round it, and shows what lies behind. */
  round: boolean;
  maximized: boolean;
  left?: WindowKey[];
  right?: WindowKey[];
  doubleClick?: "maximize" | "minimize" | "none";
}

export interface FrameState extends FrameLook {
  /** Counts the changes, so the newer of two states is known. */
  n: number;
}

/** What the page draws before the window told anything, and in a browser. */
const systems: FrameLook = { own: false, glass: false, round: false, maximized: false };

/** The newest state of the frame. */
export class WindowFrame {
  look = systems;
  private n = -1;
  private said = JSON.stringify(systems);
  private readonly lookers = new Set<() => void>();

  /** Takes a state, unless a newer one came before it. */
  take(state: FrameState): void {
    if (state.n <= this.n) return;
    const { n, ...look } = state;
    this.n = n;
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
}
