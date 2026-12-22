import { Folder, FolderGit2, FolderPlus, LayoutGrid, Square, SquareCheck, TriangleAlert, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AgentChange, Core, ProjectPlan } from "./core";
import { FolderLine, typingPause, useFolders } from "./FolderField";
import { parentOf, startDir } from "./folders";
import { noResult, withAgent } from "./importRepositories";
import { keepFocus } from "./input";
import { shortDir } from "./model";
import { Overlay, useSelectedInView } from "./popup";
import { useKalfa } from "./useKalfa";

interface Props {
  core: Pick<Core, "folders" | "recent" | "addProject" | "createProject" | "projectPlan" | "kalfa" | "makeAgent">;
  home: string;
  /** What the field holds first. */
  first: string;
  now: Date;
  /** The folder is in a Project already: that Project opens. */
  onOpen(name: string): void;
  /** The new Project is on the list. */
  onAdded(name: string): void;
  onAgent(change: AgentChange): void;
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
export function AddProject({ core, home, first, now, onOpen, onAdded, onAgent, onDismiss }: Props) {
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

  const kalfa = useKalfa(core);
  const [asks, setAsks] = useState(false);
  const [done, setDone] = useState<{ name: string; said: string[] } | null>(null);

  const finish = async (name: string) => {
    if (!asks) return onAdded(name);
    const answer = await core.makeAgent(name).catch(messageOf);
    if (typeof answer !== "string" && answer.written) onAgent(answer);
    const { said } = withAgent(noResult, name, answer);
    if (said.length === 0) return onAdded(name);
    setBusy(false);
    setDone({ name, said });
  };
  const act = () => {
    if (done) return onAdded(done.name);
    const p = plan.plan;
    if (busy || !plan.current || !p?.way) return;
    if (p.way === "open") return onOpen(p.name);
    setBusy(true);
    (p.way === "add" ? core.addProject(target) : core.createProject(target)).then(
      (added) => finish(added.name),
      (e: unknown) => {
        setBusy(false);
        setFailed({ dir: target, error: messageOf(e) });
      },
    );
  };

  const refused = error ?? (plan.plan && !line ? plan.plan.refused : undefined);
  // While the next plan is read, the last one shows dimmed and Enter waits.
  const stale = !plan.current && failed?.dir !== target;
  if (done)
    return (
      <Overlay label="The Project is added" className="popup narrow add-project" onDismiss={act} onKeyDown={(ev) => ev.key === "Enter" && act()}>
        <div className="head">
          <FolderPlus />
          <strong>{done.name} is a Project now</strong>
        </div>
        {done.said.map((text) => (
          <p key={text} className="plan refused" role="alert">
            <TriangleAlert />
            <span>{shortPaths(text, home)}</span>
          </p>
        ))}
        <div className="add-acts">
          <button type="button" className="btn primary" onClick={act}>
            Go on (Enter)
          </button>
        </div>
      </Overlay>
    );
  const Box = asks ? SquareCheck : Square;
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
      {kalfa?.stand === "ready" && line && plan.plan?.way !== "open" && (
        <button type="button" className="with-agent" role="checkbox" aria-checked={asks} disabled={busy} onClick={() => setAsks(!asks)}>
          <Box />
          <span>
            Make it an Agent too
            <i>An Agent keeps one repository: a main session that you talk to. With kalfa's sync on, your other machines get it too.</i>
          </span>
        </button>
      )}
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
