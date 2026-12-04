import { Folder, FolderGit2, FolderPlus, LayoutGrid, TriangleAlert, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Core, ProjectPlan } from "./core";
import { FolderLine, typingPause, useFolders } from "./FolderField";
import { parentOf, startDir } from "./folders";
import { keepFocus } from "./input";
import { shortDir } from "./model";
import { Overlay, useSelectedInView } from "./popup";

interface Props {
  core: Pick<Core, "folders" | "recent" | "addProject" | "createProject" | "projectPlan">;
  home: string;
  /** What the field holds first. */
  first: string;
  now: Date;
  /** The folder is in a Project already: that Project opens. */
  onOpen(name: string): void;
  /** The new Project is on the list. */
  onAdded(name: string): void;
  onDismiss(): void;
}

/** What the line under the field says Enter will do: the text, then the Project's name, then the rest. */
export interface PlanLine {
  icon: LucideIcon;
  text: string;
  name: string;
  tail: string;
}

/** The line for a plan the core gave; null for one it refused. */
export function planLine(plan: ProjectPlan, home: string): PlanLine | null {
  switch (plan.way) {
    case "make":
      return { icon: FolderPlus, text: "Enter makes the folder and a repository in it, and adds the Project", name: plan.name, tail: "." };
    case "init":
      return { icon: FolderGit2, text: "Enter makes a repository in this folder and adds the Project", name: plan.name, tail: "." };
    case "add":
      return { icon: FolderGit2, text: `Enter adds the repository ${shortDir(plan.dir, home)} as the Project`, name: plan.name, tail: "." };
    case "open":
      return { icon: LayoutGrid, text: "This folder is in the Project", name: plan.name, tail: ". Enter opens it." };
    default:
      return null;
  }
}

/** A message from the core with the home folder as "~". */
export function shortPaths(text: string, home: string): string {
  return home.length > 1 ? text.split(home + "/").join("~/") : text;
}

/**
 * Adds a Project from a folder: a path field with the folder completion of
 * New session, and a line that says what Enter does before anything changes,
 * as the core tells it: add the repository, make a repository, make the
 * folder and a repository, or open the Project the folder is in.
 */
export function AddProject({ core, home, first, now, onOpen, onAdded, onDismiss }: Props) {
  const folders = useFolders(core, home, first, true);
  const list = useRef<HTMLDivElement>(null);
  useSelectedInView(list, folders.at);
  const typed = folders.text.trim();
  const target = /^[~/]/.test(typed) ? startDir(typed, home) : "";
  const plan = usePlan(core, target);
  const [failed, setFailed] = useState<{ dir: string; error: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const error = failed?.dir === target ? failed.error : plan.current ? plan.error : undefined;
  const line = plan.plan && planLine(plan.plan, home);

  const act = () => {
    const p = plan.plan;
    if (busy || !plan.current || !p?.way) return;
    if (p.way === "open") return onOpen(p.name);
    setBusy(true);
    (p.way === "add" ? core.addProject(target) : core.createProject(target)).then(
      (added) => onAdded(added.name),
      (e: unknown) => {
        setBusy(false);
        setFailed({ dir: target, error: messageOf(e) });
      },
    );
  };

  const refused = error ?? (plan.plan && !line ? plan.plan.refused : undefined);
  // While the next plan is read, the last one shows dimmed and Enter waits.
  const stale = !plan.current && failed?.dir !== target;
  return (
    <Overlay label="Add a Project" className="popup narrow add-project" onDismiss={onDismiss} onKeyDown={(ev) => (ev.key === "Enter" ? act() : folders.key(ev))}>
      <div className="head">
        <FolderPlus />
        <strong>Add a Project</strong>
      </div>
      <label className="field">
        <Folder />
        <span className="visually-hidden">Folder</span>
        <input value={folders.text} spellCheck={false} autoComplete="off" placeholder="A folder, as ~/Projects/app" onChange={(ev) => folders.type(ev.target.value)} />
      </label>
      <p className={["plan", refused ? "refused" : "", stale ? "stale" : ""].filter(Boolean).join(" ")} role="status" aria-busy={busy}>
        {!target ? (
          <span>A folder starts with / or ~.</span>
        ) : refused ? (
          <>
            <TriangleAlert />
            <span>{shortPaths(refused, home)}</span>
          </>
        ) : (
          line && (
            <>
              <line.icon />
              <span>
                {line.text} <strong>{line.name}</strong>
                {line.tail}
              </span>
            </>
          )
        )}
      </p>
      <div className="results" ref={list} onMouseDown={keepFocus}>
        {folders.error && <p className="nothing error">The folders cannot be read: {folders.error}</p>}
        {folders.found.length > 0 && <h3>In {shortDir(parentOf(folders.typed, home), home)}</h3>}
        {folders.found.map((r, i) => (
          <FolderLine key={r.dir} row={r} selected={i === folders.at} now={now} onSelect={() => folders.select(i)} />
        ))}
        {folders.used.length > 0 && <h3>Used before</h3>}
        {folders.used.map((r, i) => {
          const n = folders.found.length + i;
          return <FolderLine key={r.dir} row={r} selected={n === folders.at} now={now} onSelect={() => folders.select(n)} />;
        })}
      </div>
      <footer>
        <span>{plan.plan?.way === "open" ? "Enter opens" : "Enter adds"}</span>
        <span>Up and Down pick a folder</span>
        <span>Esc closes</span>
      </footer>
    </Overlay>
  );
}

/** The core's plan for a folder, read after a pause in the typing; current while it is the plan of that folder. */
function usePlan(core: Props["core"], dir: string): { plan?: ProjectPlan; error?: string; current: boolean } {
  const [got, setGot] = useState<{ dir: string; plan?: ProjectPlan; error?: string } | null>(null);
  useEffect(() => {
    if (!dir) return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      core.projectPlan(dir, stop.signal).then(
        (plan) => setGot({ dir, plan }),
        (e: unknown) => !stop.signal.aborted && setGot({ dir, error: messageOf(e) }),
      );
    }, typingPause);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [core, dir]);
  return { plan: got?.plan, error: got?.error, current: !!dir && got?.dir === dir };
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
