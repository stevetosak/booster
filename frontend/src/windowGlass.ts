import type { WindowFrame } from "./frame";

/**
 * The glass that the page lies on, as a small picture. The window draws the
 * glass below the page, so what floats over the page's words can be a piece of
 * it, and hide them, only with a picture of it. No DOM, no React.
 */
export class WindowGlass {
  private newest: string | undefined;

  /** ask has the window make a picture of the glass as it is now (Platform.glass). */
  constructor(
    private readonly frame: Pick<WindowFrame, "look">,
    private readonly ask: () => Promise<string>,
  ) {}

  /** The address of the newest picture, "" where the window draws no glass; none before its first answer. */
  get picture(): string | undefined {
    return this.frame.look.glass ? this.newest : "";
  }

  /** Takes a new picture. The last one stays until this one can be drawn. */
  async renew(): Promise<string | undefined> {
    if (this.frame.look.glass) this.newest = await this.ask().catch(() => "");
    return this.picture;
  }
}
