/**
 * The animations of the opening, which end together. What moves keeps a layer of
 * its own until then: where WebKitGTK drops one, what lies round it can be gone
 * for a picture, and a layer less at each end of a movement showed that in one
 * start of eight.
 */
export class Play {
  private running: Animation[] = [];
  private readonly layers = new Set<HTMLElement>();

  /** Runs one; its first picture stands before it begins, and its last one after its end. Of a pseudo element only colours can move, which the page paints. */
  run(el: HTMLElement | null, frames: Keyframe[], timing: KeyframeAnimationOptions): void {
    if (!el) return;
    if (!timing.pseudoElement) {
      el.style.willChange = "transform, opacity";
      this.layers.add(el);
    }
    this.running.push(el.animate(frames, { fill: "both", ...timing }));
  }

  /** How long it runs already, in ms, by the clock of what moves. */
  get time(): number {
    return Number(this.running[0]?.currentTime ?? 0);
  }

  /** Begins the next scene, and then ends the last one. WebKit goes back to an older movement that still runs when the newer one on top of it has ended. */
  next(scene: () => void): void {
    const last = this.running;
    this.running = [];
    scene();
    for (const a of last) a.cancel();
  }

  /** Ends all of them; each element is then as the page has it. */
  end(): void {
    this.next(() => {});
    for (const el of this.layers) el.style.willChange = "";
    this.layers.clear();
  }
}
