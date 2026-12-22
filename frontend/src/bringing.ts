export type BringingDone = (projects: string[]) => void;

/** Tells the opener of Import Projects or of the offers, once, which Projects came while the popup was open; none when it was only closed. */
export class Bringing {
  private open: { before: ReadonlySet<string>; named: string[]; done?: BringingDone } | null = null;

  begin(projects: readonly string[], done?: BringingDone): void {
    this.end(projects);
    this.open = { before: new Set(projects), named: [], done };
  }

  /** Names that the core gave, which the feed may not have yet. */
  added(names: readonly string[]): void {
    this.open?.named.push(...names);
  }

  end(projects: readonly string[]): void {
    const open = this.open;
    if (!open) return;
    this.open = null;
    open.done?.([...new Set([...open.named, ...projects.filter((p) => !open.before.has(p))])]);
  }
}
