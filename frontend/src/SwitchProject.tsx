import { FolderPlus, LayoutGrid } from "lucide-react";
import { useRef, useState } from "react";
import { keepFocus } from "./input";
import { keyOf } from "./keys";
import { groupSummary, matchGroups, type Group } from "./model";
import { Marked, moved, Overlay, useSelectedInView } from "./popup";
import { ProjectMark } from "./ProjectMark";
import { StateMark } from "./StateMark";

interface Props {
  /** The Projects in the Operator's order, then Folders. */
  groups: Group[];
  onSelect(key: string): void;
  /** Opens Add Project with what was typed. */
  onAdd(typed: string): void;
  onDismiss(): void;
}

/** Opens a Project by its name; Folders stays last, and Add a Project after it, selected when no Project matches. */
export function SwitchProject({ groups, onSelect, onAdd, onDismiss }: Props) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const rows = matchGroups(groups, query);
  const adding = rows.length; // the last row
  const sel = Math.min(at, adding);
  useSelectedInView(list, sel);
  const choose = (i: number) => (i === adding ? onAdd(query) : onSelect(rows[i].item.key));
  return (
    <Overlay
      label="Switch Project"
      className="popup narrow"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        const next = moved(ev, sel, rows.length + 1, "ArrowUp", "ArrowDown");
        if (next !== null) setAt(next);
        else if (ev.key === "Enter") choose(sel);
      }}
    >
      <label className="field">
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
      <div className="results" ref={list} onMouseDown={keepFocus}>
        {rows.map((m, i) => (
          <button
            key={m.item.key}
            type="button"
            tabIndex={-1}
            className={`row${!m.item.project && i > 0 ? " folders" : ""}`}
            aria-current={i === sel}
            onMouseMove={() => setAt(i)}
            onClick={() => choose(i)}
          >
            <StateMark state={m.item.state} />
            <ProjectMark project={m.item.project?.name} named />
            <span className="name">
              <Marked text={m.item.name} marks={m.label} />
            </span>
            <span className="where end">{groupSummary(m.item)}</span>
          </button>
        ))}
        {rows.length === 0 && <p className="nothing">No Project has this name.</p>}
        <button type="button" tabIndex={-1} className="row add" aria-current={sel === adding} onMouseMove={() => setAt(adding)} onClick={() => choose(adding)}>
          <FolderPlus />
          <span className="name">Add a Project…</span>
          {query.trim() && <span className="where end">{query.trim()}</span>}
        </button>
      </div>
      <footer>
        <span>Enter opens</span>
        <span>{keyOf("overview")} shows the Overview</span>
        <span>Esc closes</span>
      </footer>
    </Overlay>
  );
}
