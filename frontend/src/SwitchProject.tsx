import { CloudDownload, Folder, LayoutGrid, Plus } from "lucide-react";
import { useContext, useRef, useState, type ReactNode } from "react";
import type { Offer } from "./core";
import { colourOf } from "./marks";
import { MarkTile, MarkTiles, movedInTiles } from "./MarkTiles";
import { groupSays, matchGroups, type Group } from "./model";
import { offerFor } from "./offers";
import { useIslandLight } from "./OpenIsland";
import { KeyBox, Marked } from "./popup";
import { ProjectMark, ProjectMarks } from "./ProjectMark";
import { StateMark } from "./StateMark";

interface Props {
  /** The Projects in the Operator's order, then Folders. */
  groups: Group[];
  onSelect(key: string): void;
  /** Opens Add Project with what was typed. */
  onAdd(typed: string): void;
  /** The repositories of kalfa's Agents that are no Project here. */
  offers: readonly Offer[];
  onOffer(key: string): void;
  onDismiss(): void;
}

/** What Enter can choose here: its tile, and what the foot says of it. */
interface Choice {
  key: string;
  mark: ReactNode;
  sign?: ReactNode;
  name: ReactNode;
  title: string;
  says: string;
  enter: string;
  /** The colour of the island's light while it is chosen; none for what has no mark of its own. */
  light?: string;
  run(): void;
}

/**
 * Opens a Project by its mark or its name; Folders stays last, then the way to
 * a repository of kalfa's Agents that is not here, when there is one with that
 * name, and Add a Project. With no Project of the name, the first of these two
 * is chosen. The island takes the light of the chosen one's mark.
 */
export function SwitchProject({ groups, offers, onSelect, onOffer, onAdd, onDismiss }: Props) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const tiles = useRef<HTMLDivElement>(null);
  const marks = useContext(ProjectMarks);
  const typed = query.trim();
  const found = matchGroups(groups, query);
  const offer = offerFor(query, offers);
  const choices: Choice[] = found.map(({ item: g, label }) => {
    const mark = g.project && marks.get(g.project.name);
    return {
      key: `group ${g.key}`,
      mark: mark ? <ProjectMark project={g.name} named /> : <Folder />,
      sign: g.state !== "none" && <StateMark state={g.state} bare />,
      name: <Marked text={g.name} marks={label} />,
      title: g.name,
      says: groupSays(g),
      enter: "Enter opens it",
      light: mark ? colourOf(mark).light : undefined,
      run: () => onSelect(g.key),
    };
  });
  const nothing = found.length === 0 && typed ? `No Project has the name “${typed}”.` : "";
  if (offer) choices.push({ key: "offer", mark: <CloudDownload />, name: "Not here yet", title: offer.text, says: nothing || "Your Agents own it.", enter: "Enter shows it", run: () => onOffer(offer.key) });
  choices.push({ key: "add", mark: <Plus />, name: "Add one…", title: "Add a Project", says: nothing || "From a folder, or with a new one.", enter: "Enter goes on", run: () => onAdd(query) });

  const sel = Math.min(at, choices.length - 1);
  const chosen = choices[sel];
  useIslandLight(chosen.light ?? null);
  return (
    <KeyBox
      label="Switch Project"
      className="projects"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        const next = movedInTiles(ev, tiles.current, sel, choices.length);
        if (next !== null) setAt(next);
        else if (ev.key === "Enter") chosen.run();
      }}
    >
      <label className="field lit">
        <LayoutGrid />
        <span className="visually-hidden">Project</span>
        <input
          placeholder="A Project’s name"
          value={query}
          spellCheck={false}
          autoComplete="off"
          onChange={(ev) => {
            setQuery(ev.target.value);
            setAt(0);
          }}
        />
      </label>
      <MarkTiles tiles={tiles} at={sel}>
        {choices.map((c, i) => (
          <MarkTile key={c.key} mark={c.mark} sign={c.sign} name={c.name} title={c.title} chosen={i === sel} onPoint={() => setAt(i)} onChoose={c.run} />
        ))}
      </MarkTiles>
      <footer className="foot">
        <strong>{chosen.title}</strong>
        <span>{chosen.says}</span>
        <kbd>{chosen.enter}</kbd>
      </footer>
    </KeyBox>
  );
}
