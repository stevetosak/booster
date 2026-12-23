/** A spring that brings something to its place. No DOM, no React. */

export interface Spring {
  stiffness: number;
  damping: number;
}

/** How much of its way is left after so many seconds: 1 at the start, about 0 at rest, below 0 where it passes its end. */
export function wayLeft({ stiffness, damping }: Spring, seconds: number): number {
  const pull = damping / 2;
  const swing = Math.sqrt(stiffness - pull * pull); // both springs here swing, if only a little
  return Math.exp(-pull * seconds) * (Math.cos(swing * seconds) + (pull / swing) * Math.sin(swing * seconds));
}
