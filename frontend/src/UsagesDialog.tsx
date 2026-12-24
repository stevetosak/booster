import { Waypoints } from "lucide-react";
import { useCallback, useState } from "react";
import { isOutside } from "./code";
import type { CodeRoom, Spot, Usages } from "./codeRoom";
import type { Core } from "./core";
import { spotOf, usagesSummary } from "./find";
import { HitList, HitPreview } from "./Hits";
import { KeyBox, moved } from "./popup";

interface Props {
  usages: Usages;
  core: Pick<Core, "readFile" | "outsideFile">;
  room: Pick<CodeRoom, "preview">;
  /** The Project of the usages' checkout. */
  project: string;
  /** How the checkout is named. */
  where: string;
  onOpen(path: string, at: Spot): void;
  onDismiss(): void;
}

/**
 * The usages of a symbol, as JetBrains shows them, in find in files' list: a
 * line per usage, and the code of the selected one below them. Enter opens the
 * file at the usage.
 */
export function UsagesDialog({ usages, core, room, project, where, onOpen, onDismiss }: Props) {
  const [at, setAt] = useState(0);
  const hits = usages.hits ?? [];
  const sel = Math.min(at, hits.length - 1);
  const read = useCallback(
    (path: string) => (isOutside(path) ? core.outsideFile(path) : core.readFile(project, usages.dir, path)).then((f) => f.text),
    [core, project, usages.dir],
  );
  const open = (i: number) => hits[i] && onOpen(hits[i].path, spotOf(hits[i]));

  return (
    <KeyBox
      label={`Usages of ${usages.name}`}
      className="find-face"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        const next = moved(ev, sel, hits.length, "ArrowUp", "ArrowDown");
        if (next !== null) setAt(next);
        else if (ev.key === "Enter") open(sel);
      }}
    >
      <header className="field lit falls">
        <Waypoints />
        <h2>{usages.name}</h2>
        <span>its usages in {where}</span>
      </header>
      <HitList hits={hits} selected={sel} onSelect={setAt} onOpen={open}>
        {usages.hits === null && <p className="nothing">Finding the usages of {usages.name}…</p>}
        {usages.error && <p className="nothing error">{usages.error}</p>}
        {usages.hits?.length === 0 && !usages.error && <p className="nothing">{usages.name} has no usages.</p>}
      </HitList>
      <HitPreview room={room} dir={usages.dir} hit={hits[sel]} read={read} />
      <footer className="foot">
        <span>{usages.hits === null ? "Searching…" : usagesSummary(usages.hits)}</span>
        <kbd>Enter opens the file there</kbd>
      </footer>
    </KeyBox>
  );
}
