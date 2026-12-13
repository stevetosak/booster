import { Check, ChevronDown, Search } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";
import { keepFocus, takeKey } from "./input";
import { matchItems } from "./match";
import { Anchored, Marked, moved, useSelectedInView, type Point } from "./popup";
import { ProjectMark } from "./ProjectMark";

interface Props {
  /** The chosen Project; "" for none. */
  project: string;
  /** Those it offers, in the Operator's order. */
  projects: readonly string[];
  /** What the choice is for, as the button's tip says it. */
  title: string;
  onChoose(project: string): void;
}

/** What the open list begins with: the point it drops from, and a letter typed on the button. */
interface Opened {
  at: Point;
  typed: string;
}

/**
 * The Project of something, as a button with its mark and its name, and the
 * list to choose another one from. On the button a click, Enter, Space or an
 * arrow opens the list, and a letter opens it with what was typed.
 */
export function ProjectPicker({ project, projects, title, onChoose }: Props) {
  const button = useRef<HTMLButtonElement>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const open = (typed = "") => {
    const r = button.current!.getBoundingClientRect();
    setOpened({ at: { x: r.left, y: r.bottom + 4 }, typed });
  };
  const close = () => {
    setOpened(null);
    button.current?.focus();
  };
  return (
    <>
      <button
        ref={button}
        className="project-btn"
        type="button"
        disabled={projects.length === 0}
        aria-haspopup="dialog"
        aria-expanded={!!opened}
        title={title}
        onClick={() => open()}
        onKeyDown={(ev) => {
          const typed = opens(ev);
          if (typed === null) return;
          takeKey(ev);
          open(typed);
        }}
      >
        <ProjectMark project={project} named />
        <span className="name">{project || "No Project"}</span>
        <ChevronDown />
      </button>
      {opened && (
        <ProjectList
          {...opened}
          label={title}
          project={project}
          projects={projects}
          onChoose={(name) => {
            close();
            if (name !== project) onChoose(name);
          }}
          onDismiss={close}
        />
      )}
    </>
  );
}

/** What a key on the button opens the list with: the letter typed, or "" for a key that only opens it; null for every other key. */
export function opens(ev: Pick<KeyboardEvent, "key" | "ctrlKey" | "altKey" | "metaKey">): string | null {
  if (ev.ctrlKey || ev.altKey || ev.metaKey) return null;
  if (["Enter", " ", "ArrowDown", "ArrowUp"].includes(ev.key)) return "";
  return [...ev.key].length === 1 ? ev.key : null;
}

interface ListProps extends Opened {
  label: string;
  project: string;
  projects: readonly string[];
  onChoose(project: string): void;
  onDismiss(): void;
}

/** The list of the Projects, found by typing. The chosen one is selected first. */
export function ProjectList({ at, typed, label, project, projects, onChoose, onDismiss }: ListProps) {
  const [query, setQuery] = useState(typed);
  /** The selected row; null until the keys or the pointer move it. */
  const [selected, setSelected] = useState<number | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const found = matchItems(projects, query, (name) => ({ label: name }));
  const first = query.trim() ? 0 : Math.max(0, projects.indexOf(project));
  const sel = Math.min(selected ?? first, found.length - 1);
  useSelectedInView(list, sel);
  const choose = (i: number) => found[i] && onChoose(found[i].item);
  return (
    <Anchored
      label={label}
      at={at}
      className="project-list"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        const next = moved(ev, sel, found.length, "ArrowUp", "ArrowDown");
        if (next !== null) setSelected(next);
        else if (ev.key === "Enter") choose(sel);
        else if (ev.key === "Tab") {
          takeKey(ev); // it would leave the list open with the keys behind it
          onDismiss();
        }
      }}
    >
      <label className="field small">
        <Search />
        <span className="visually-hidden">Project</span>
        <input
          value={query}
          placeholder="A Project’s name"
          spellCheck={false}
          autoComplete="off"
          onChange={(ev) => {
            setQuery(ev.target.value);
            setSelected(null);
          }}
        />
      </label>
      <div className="results" ref={list} onMouseDown={keepFocus}>
        {found.map((m, i) => (
          <button key={m.item} type="button" tabIndex={-1} className="row" aria-current={i === sel} onMouseMove={() => setSelected(i)} onClick={() => choose(i)}>
            <ProjectMark project={m.item} named />
            <span className="name">
              <Marked text={m.item} marks={m.label} />
            </span>
            {m.item === project && (
              <span className="end" title="Chosen now">
                <Check />
              </span>
            )}
          </button>
        ))}
        {found.length === 0 && <p className="nothing">No Project has this name.</p>}
      </div>
    </Anchored>
  );
}
