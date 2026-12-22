import { Check, Circle, Cloud, FolderGit2, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { shortPaths } from "./AddProject";
import { Fault, kalfaLacks } from "./AgentDialogs";
import type { AgentChange, Core, NewAgentGitHub, NewAgentOutcome, NewAgentPlan, NewAgentRunning, NewAgentStep, SessionInfo, Size } from "./core";
import { FolderLine, useFolders } from "./FolderField";
import { startDir } from "./folders";
import { keepFocus } from "./input";
import { agentGives, agentName, agentNameForm, refusalText } from "./kalfa";
import { isKey, keyOf } from "./keys";
import { placeOf, saidYesTo, shownOf, withRepository, withSwitch, type Typed, type Way } from "./newAgentPlace";
import { Overlay, useSelectedInView } from "./popup";
import { RepositoryField } from "./RepositoryField";
import { useKalfa } from "./useKalfa";
import { messageOf, usePlan } from "./usePlan";

interface Props {
  core: Pick<Core, "folders" | "recent" | "addProject" | "kalfa" | "newAgentPlan" | "newAgent" | "newAgentRunning" | "stopNewAgent" | "gitHubRepositories">;
  home: string;
  first: string;
  now: Date;
  size(): Size;
  onAgent(change: AgentChange): void;
  onMade(session: SessionInfo): void;
  onSetup(): void;
  onDismiss(): void;
}

type Tried = NewAgentOutcome & { of: string };

const nothingTyped: Omit<Typed, "dir"> = { way: "folder", from: "", into: "", name: null, repository: null, github: null };

export function NewAgent({ core, home, first, now, size, onAgent, onMade, onSetup, onDismiss }: Props) {
  const kalfa = useKalfa(core);
  const folders = useFolders(core, home, first, true);
  const list = useRef<HTMLDivElement>(null);
  useSelectedInView(list, folders.at);
  const words = useRef<HTMLTextAreaElement>(null);
  const [about, setAbout] = useState("");
  const [rest, setRest] = useState(nothingTyped);
  const [tried, setTried] = useState<Tried | null>(null);
  const [busy, setBusy] = useState(false);
  const [looks, setLooks] = useState(0);
  const running = useRunning(core, busy);

  const folder = folders.text.trim();
  const isPath = (text: string) => /^[~/]/.test(text);
  const into = rest.into.trim();
  const typed: Typed = { ...rest, from: rest.from.trim(), dir: isPath(folder) && folder !== first ? startDir(folder, home) : "", into: into && startDir(into, home) };
  const place = into && !isPath(into) ? null : placeOf(typed);
  const change = (more: Partial<Typed>) => setRest((t) => ({ ...t, ...more }));
  const wrong = typed.name !== null && !agentName.test(typed.name);
  const cannot = kalfa !== null && kalfa.stand !== "ready";
  const of = JSON.stringify([place, looks]);
  const asked = usePlan(!place || wrong || cannot ? null : of, (signal) => core.newAgentPlan(place!, signal));
  const last = tried?.of === of ? tried : null;
  const plan = place ? (last?.plan ?? asked.plan) : undefined;
  const current = !!last || asked.current;
  const refused = current ? plan?.refused : undefined;
  const name = plan?.owned ? plan.name : (typed.name ?? plan?.name ?? "");
  const ready = current && !busy && !wrong && !!plan && !refused;
  const isUnasked = !busy && (plan?.github?.can === false || refused?.reason === "no-answer");
  const lookAgain = () => setLooks((n) => n + 1);
  useOnReturn(isUnasked, lookAgain);

  const make = () => {
    if (!ready || !place) return;
    setBusy(true);
    const said = saidYesTo(typed, plan);
    setRest((t) => ({ ...t, github: said.github }));
    const of = JSON.stringify([placeOf(said), looks]);
    core
      .newAgent({ ...shownOf(placeOf(said)!, plan), about, shown: plan.steps }, size())
      .then(
        (out) => {
          if (out.agent) onAgent(out.agent);
          if (out.session) onMade(out.session);
          else setTried({ ...out, of });
        },
        (e: unknown) => setTried({ plan, why: messageOf(e), of }),
      )
      .finally(() => setBusy(false));
  };

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.repeat && ev.key === "Enter") return;
    if (isKey(ev, "submit")) cannot ? onSetup() : make();
    else if (ev.target instanceof HTMLInputElement && ev.target.name === "from") {
      if (ev.key === "Enter") words.current?.focus();
    } else if (ev.target instanceof HTMLInputElement && ev.target.name === "folder") {
      if (ev.key === "Enter") words.current?.focus();
      else if (ev.key === "ArrowUp" || ev.key === "ArrowDown") folders.key(ev);
    } else if (ev.key === "Enter" && ev.target instanceof HTMLInputElement) make();
  };

  const listed = [...folders.found, ...folders.used];
  const rows = listed.length === 1 && listed[0].label === folder ? [] : listed;
  const short = (text: string) => shortPaths(text, home);
  const says = plan && yesOf(plan, !!last?.failed);
  const github = plan ? plan.github : typed.way === "folder" ? beforeThePlan : undefined;
  const runs = plan?.steps.findIndex((s) => s.id === running.step) ?? -1;
  return (
    <Overlay label="New Agent" className="dialog agent-dialog new-agent" onDismiss={busy ? () => {} : onDismiss} onKeyDown={onKeyDown}>
      <h3>New Agent</h3>
      <p>{agentGives}</p>
      {cannot ? (
        <Fault>{kalfaLacks(kalfa)}</Fault>
      ) : (
        <div className="new-agent-body">
          <div className="new-agent-fields">
            <div className="seg-ctl new-ways" role="group" aria-label="Where it comes from">
              {ways.map(({ way, says, Mark }) => (
                <button key={way} type="button" aria-pressed={typed.way === way} disabled={busy} onMouseDown={keepFocus} onClick={() => change({ way })}>
                  <Mark />
                  {says}
                </button>
              ))}
            </div>
            {typed.way === "github" ? (
              <>
                <RepositoryField core={core} home={home} now={now} value={rest.from} readOnly={busy} invalid={refused?.field === "repository"} onType={(from) => change({ from, into: "" })} />
                <label>
                  <span>The folder for it</span>
                  <input name="into" value={rest.into || (plan ? short(plan.dir) : "")} spellCheck={false} autoComplete="off" readOnly={busy} aria-invalid={refused?.field === "folder"} placeholder="Beside your other Projects" onChange={(ev) => change({ into: ev.target.value })} />
                </label>
              </>
            ) : (
              <div className="folder-field">
                <label>
                  <span>Its folder: a new one, or one that is there</span>
                  <input data-first name="folder" value={folders.text} spellCheck={false} autoComplete="off" readOnly={busy} aria-invalid={refused?.field === "folder"} onChange={(ev) => folders.type(ev.target.value)} />
                </label>
                {rows.length > 0 && (
                  <div className="folder-rows results" ref={list} onMouseDown={keepFocus}>
                    {rows.map((r, i) => (
                      <FolderLine key={r.dir} row={r} selected={i === folders.at} now={now} onSelect={() => folders.select(i)} />
                    ))}
                  </div>
                )}
              </div>
            )}
            <label>
              <span>Its name</span>
              <input name="name" value={name} spellCheck={false} autoComplete="off" readOnly={busy || plan?.owned} aria-invalid={wrong || refused?.field === "name"} placeholder="As its folder" onChange={(ev) => change({ name: ev.target.value.trim() })} />
            </label>
            {github && <GitHubLine github={github} busy={busy} wrong={refused?.field === "repository"} onSwitch={(on) => change({ github: withSwitch(typed, on).github })} onName={(name) => change({ repository: withRepository(typed, name).repository })} />}
            {!plan?.lives && (
              <label>
                <span>What is it for? It gets this as its first prompt</span>
                <textarea ref={words} value={about} rows={5} maxLength={5000} spellCheck readOnly={busy} placeholder="In your words: what it makes or keeps, and for whom. Empty, it starts with no prompt." onChange={(ev) => setAbout(ev.target.value)} />
              </label>
            )}
          </div>
          <div className="new-agent-plan">
            <h4>What your yes does</h4>
            <div className={current || !place ? "agent-plan" : "agent-plan stale"} role="status" aria-busy={busy || (!!place && !current && !wrong)}>
              {!place && <p className="hint">{typed.way === "github" ? "Pick one of your repositories with Up and Down, or paste the address of another one on GitHub." : `Type the name of a new folder after ${short(first)}, or pick a folder with Up and Down.`} What will be done stands here before you say yes.</p>}
              {wrong && <Fault>{agentNameForm}</Fault>}
              {refused && <Fault>{short(refused.field === "name" ? refusalText({ reason: refused.reason ?? "", message: refused.says }, name) : refused.says)}</Fault>}
              {!wrong && asked.current && asked.error && !last && <Fault>{short(asked.error)}</Fault>}
              {plan && plan.steps.length > 0 && (
                <ol className={busy ? "new-steps busy" : "new-steps"}>
                  {plan.steps.map((s, i) => (
                    <StepLine key={s.id} step={busy && i < runs ? { ...s, done: true } : s} runs={busy && i === runs} progress={busy && i === runs ? running.progress : undefined} why={!busy && last?.failed === s.id ? short(last.why ?? "") : ""} short={short} />
                  ))}
                </ol>
              )}
              {last?.why && !refused && !plan?.steps.some((s) => s.id === last.failed) && <Fault>{short(last.why)}</Fault>}
            </div>
          </div>
        </div>
      )}
      <div className="dialog-actions">
        {isUnasked && (
          <button type="button" className="btn" onClick={lookAgain}>
            Look for GitHub again
          </button>
        )}
        {busy && running.stops ? (
          <button type="button" className="btn" onClick={() => void core.stopNewAgent().catch(() => {})}>
            Stop
          </button>
        ) : (
          <button type="button" className="btn" disabled={busy} onClick={onDismiss}>
            Not now (Esc)
          </button>
        )}
        {cannot ? (
          <button type="button" className="btn primary" onClick={onSetup}>
            Set up booster ({keyOf("submit")})
          </button>
        ) : (
          <button type="button" className="btn primary" disabled={!ready} onClick={make}>
            {busy ? "Working" : (says ?? "Make the Agent")} ({keyOf("submit")})
          </button>
        )}
      </div>
    </Overlay>
  );
}

export function yesOf(plan: NewAgentPlan, failed: boolean): string {
  if (failed) return "Try again";
  if (!plan.owned) return "Make the Agent";
  return `${plan.lives ? "Show" : "Open"} ${plan.name}`;
}

const ways: { way: Way; says: string; Mark: typeof Cloud }[] = [
  { way: "folder", says: "From a folder", Mark: FolderGit2 },
  { way: "github", says: "From GitHub", Mark: Cloud },
];

const beforeThePlan: NewAgentGitHub = { on: true, can: false, fixed: true, name: "" };

const notRunning: NewAgentRunning = { stops: false };
const runningPause = 300;

function useRunning(core: Pick<Core, "newAgentRunning">, busy: boolean): NewAgentRunning {
  const [running, setRunning] = useState(notRunning);
  useEffect(() => {
    if (!busy) return;
    const stop = new AbortController();
    const timer = setInterval(() => {
      core.newAgentRunning(stop.signal).then(
        (now) => !stop.signal.aborted && setRunning(now),
        () => {},
      );
    }, runningPause);
    return () => {
      clearInterval(timer);
      stop.abort();
      setRunning(notRunning);
    };
  }, [core, busy]);
  return running;
}

function useOnReturn(on: boolean, look: () => void) {
  const latest = useRef(look);
  latest.current = look;
  useEffect(() => {
    if (!on) return;
    const again = () => latest.current();
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [on]);
}

interface GitHubProps {
  github: NewAgentGitHub;
  busy: boolean;
  wrong: boolean;
  onSwitch(on: boolean): void;
  onName(name: string): void;
}

export function GitHubLine({ github, busy, wrong, onSwitch, onName }: GitHubProps) {
  return (
    <div className={github.can || github.on ? "new-github" : "new-github off"}>
      <div>
        <Cloud />
        <span id="new-github">A private repository on GitHub</span>
        <button type="button" className="switch" role="switch" aria-checked={github.on} aria-labelledby="new-github" disabled={busy || !github.can} onMouseDown={keepFocus} onClick={() => onSwitch(!github.on)} />
      </div>
      {github.says && <p>{github.says}</p>}
      {github.on && (
        <label>
          <span>{github.owner ? `${github.owner} /` : "Its name there"}</span>
          <input name="repository" value={github.name} spellCheck={false} autoComplete="off" readOnly={busy || github.fixed} aria-label="Its name on GitHub" aria-invalid={wrong} placeholder="As its folder" onChange={(ev) => onName(ev.target.value.trim())} />
        </label>
      )}
    </div>
  );
}

function StepLine({ step, runs, progress, why, short }: { step: NewAgentStep; runs: boolean; progress?: string; why: string; short(text: string): string }) {
  const Mark = why ? TriangleAlert : step.done ? Check : Circle;
  return (
    <li className={why ? "failed" : step.done ? "done" : runs ? "runs" : undefined}>
      <Mark />
      <span>
        <span className="visually-hidden">{why ? "Stopped: " : step.done ? "Done: " : runs ? "Runs now: " : "To do: "}</span>
        {short(step.says)}
        {progress ? <i>{progress}</i> : step.notes.map((n) => <i key={n}>{short(n)}</i>)}
        {step.warning && (
          <b>
            <TriangleAlert />
            {step.warning}
          </b>
        )}
        {why && <strong role="alert">{why}</strong>}
      </span>
    </li>
  );
}
