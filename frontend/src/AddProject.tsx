import { Check, FolderGit2, FolderPlus } from "lucide-react";
import { useRef, useState } from "react";
import { Fault } from "./AgentDialogs";
import { Becomes, WayInput } from "./Becomes";
import type { AgentChange, Core, ProjectPlan } from "./core";
import { FolderRows, useFolders } from "./FolderField";
import { startDir } from "./folders";
import { noResult, withAgent } from "./importRepositories";
import { keepFocus } from "./input";
import { agentGives } from "./kalfa";
import { shortDir } from "./model";
import { KeyBox, useSelectedInView } from "./popup";
import { MarkOf } from "./ProjectMark";
import { Question } from "./Question";
import { Switch } from "./Switch";
import { useKalfa } from "./useKalfa";
import { messageOf, usePlan } from "./usePlan";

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
  text: string;
  name: string;
  tail?: string;
}

/** The line for a plan the core gave for a folder; null for one it refused. */
export function planLine(plan: ProjectPlan, folder: string, home: string): PlanLine | null {
  switch (plan.way) {
    case "make":
      return { text: "Enter makes the folder and a repository in it, and adds the Project", name: plan.name };
    case "init":
      return { text: "Enter makes a repository in this folder and adds the Project", name: plan.name };
    case "add":
      return { text: `Enter adds ${plan.dir === folder ? "this repository" : `the repository ${shortDir(plan.dir, home)}`} as the Project`, name: plan.name };
    case "open":
      return { text: "This folder is in the Project", name: plan.name, tail: ". Enter opens it." };
    default:
      return null;
  }
}

/** A message from the core with the home folder as "~". */
export function shortPaths(text: string, home: string): string {
  return home.length > 1 ? text.split(home + "/").join("~/") : text;
}

/**
 * Adds a Project from a folder: its path, large, with the folder completion of
 * New session, and a line that says what Enter does before anything changes,
 * as the core tells it: add the repository, make a repository, make the
 * folder and a repository, or open the Project the folder is in.
 */
export function AddProject({ core, home, first, now, onOpen, onAdded, onAgent, onDismiss }: Props) {
  const folders = useFolders(core, home, first, true);
  const list = useRef<HTMLDivElement>(null);
  useSelectedInView(list, folders.at);
  const typed = folders.text.trim();
  const isPath = /^[~/]/.test(typed);
  /** The folder that it opens on is only the way to one. */
  const isAsked = !(typed === first && first.endsWith("/"));
  const target = isPath && isAsked ? startDir(typed, home) : "";
  const plan = usePlan(target || null, (signal) => core.projectPlan(target, signal));
  const [failed, setFailed] = useState<{ dir: string; error: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const error = failed?.dir === target ? failed.error : plan.current ? plan.error : undefined;
  const line = plan.plan && planLine(plan.plan, target, home);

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
  const ready = !busy && plan.current && !!plan.plan?.way;
  const act = () => {
    const p = plan.plan;
    if (!ready || !p) return;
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

  if (done) {
    const goOn = () => onAdded(done.name);
    return (
      <Question label="The Project is added" project={done.name} plain={FolderGit2} sign={Check} name={done.name} asks="It is a Project now" yes="Go on" no={null} onYes={goOn} onDismiss={goOn}>
        {done.said.map((text) => (
          <Fault key={text}>{shortPaths(text, home)}</Fault>
        ))}
      </Question>
    );
  }
  const refused = error ?? (plan.plan && !line ? plan.plan.refused : undefined);
  // While the next plan is read, the last one shows dimmed and Enter waits.
  const stale = !!target && !plan.current && failed?.dir !== target;
  const opens = plan.plan?.way === "open";
  return (
    <KeyBox label="Add a Project" className="becomes-face" onDismiss={onDismiss} onKeyDown={(ev) => (ev.key === "Enter" ? !ev.repeat && act() : folders.key(ev))}>
      <Becomes
        mark={<MarkOf name={target ? (plan.plan?.name ?? "") : ""} plain={FolderPlus} />}
        title="Add a Project"
        field={<WayInput aria-label="Its folder" value={folders.text} readOnly={busy} placeholder="A folder, as ~/Projects/app" onChange={(ev) => folders.type(ev.target.value)} />}
      >
        <p className={stale ? "says stale" : "says"} role="status" aria-busy={busy}>
          {!isPath ? (
            "A folder starts with / or ~."
          ) : !target ? (
            "Type the name of a new folder, or pick one with Up and Down."
          ) : refused ? (
            <span className="not">{shortPaths(refused, home)}</span>
          ) : (
            line && (
              <>
                {line.text} <strong>{line.name}</strong>
                {line.tail}
              </>
            )
          )}
        </p>
      </Becomes>
      <div className="results" ref={list} onMouseDown={keepFocus}>
        <FolderRows folders={folders} home={home} now={now} />
      </div>
      <footer className="take" onMouseDown={keepFocus}>
        <span>
          {kalfa?.stand === "ready" && !!target && !!line && !opens && (
            <Switch on={asks} disabled={busy} onSwitch={setAsks}>
              <span title={`${agentGives} With kalfa's sync on, your other machines get it too.`}>Make it an Agent too, with a main session that you talk to</span>
            </Switch>
          )}
        </span>
        <button type="button" className="act" tabIndex={-1} onClick={onDismiss}>
          Not now<kbd>Esc</kbd>
        </button>
        <button type="button" className="act first" tabIndex={-1} disabled={!ready} onClick={act}>
          {opens ? "Open it" : "Add it"}
          <kbd>Enter</kbd>
        </button>
      </footer>
    </KeyBox>
  );
}
