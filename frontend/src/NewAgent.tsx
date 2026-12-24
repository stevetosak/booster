import { Bot, Cloud, FolderGit2, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { shortPaths } from "./AddProject";
import { Fault, LacksKalfa } from "./AgentDialogs";
import { Becomes, WayInput, WordInput } from "./Becomes";
import type { AgentChange, Core, NewAgentGitHub, NewAgentOutcome, NewAgentPlan, NewAgentRunning, NewAgentStep, SessionInfo, Size } from "./core";
import { FolderRows, useFolders } from "./FolderField";
import { startDir } from "./folders";
import { keepFocus } from "./input";
import { agentGives, agentName, agentNameForm, refusalText } from "./kalfa";
import { isKey, keyOf } from "./keys";
import { isWhole, placeOf, saidYesTo, shownOf, withRepository, withSwitch, type Typed, type Way } from "./newAgentPlace";
import { useIslandHold } from "./OpenIsland";
import { KeyBox, useSelectedInView } from "./popup";
import { MarkOf } from "./ProjectMark";
import { RepositoryRows, useRepositories } from "./Repositories";
import { Switch } from "./Switch";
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

/**
 * Makes an Agent of a folder or of a repository on GitHub, in the island: the
 * mark that it gets, its place as it is typed, what it is for, and beside that
 * what the yes does, step by step, before anything is done. While the place has
 * the keys, the folders or the repositories to pick from stand where the words
 * go; Enter or a click on one goes on to the words.
 */
export function NewAgent({ core, home, first, now, size, onAgent, onMade, onSetup, onDismiss }: Props) {
  const kalfa = useKalfa(core);
  const field = useRef<HTMLInputElement>(null);
  const words = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [about, setAbout] = useState("");
  const [rest, setRest] = useState(nothingTyped);
  const change = (more: Partial<Typed>) => setRest((t) => ({ ...t, ...more }));
  const isGitHub = rest.way === "github";
  const folders = useFolders(core, home, first, true);
  const repositories = useRepositories(core, isGitHub, rest.from, (from) => change({ from, into: "" }));
  useSelectedInView(list, isGitHub ? repositories.at : folders.at);
  const [tried, setTried] = useState<Tried | null>(null);
  const [busy, setBusy] = useState(false);
  const [looks, setLooks] = useState(0);
  const running = useRunning(core, busy);

  const folder = folders.text.trim();
  const isPath = (text: string) => /^[~/]/.test(text);
  const into = rest.into.trim();
  const typed: Typed = { ...rest, from: rest.from.trim(), dir: isPath(folder) && folder !== first ? startDir(folder, home) : "", into: into && startDir(into, home) };
  const place = into && !isPath(into) ? null : placeOf(typed);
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
  useIslandHold(busy);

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

  /** From its place on to what it is for; with nothing to write the yes is next. */
  const goOn = () => (words.current ? words.current.focus() : make());
  const pick = (i: number) => {
    (isGitHub ? repositories : folders).select(i);
    words.current?.focus();
  };
  const turn = (way: Way) => {
    change({ way });
    field.current?.focus();
  };
  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.repeat && ev.key === "Enter") return;
    if (isKey(ev, "submit")) make();
    else if (ev.target === field.current) {
      if (ev.key === "Enter") goOn();
      else (isGitHub ? repositories : folders).key(ev);
    } else if (ev.key === "Enter" && ev.target instanceof HTMLInputElement) make();
  };

  if (cannot) return <LacksKalfa label="New Agent" kalfa={kalfa} onSetup={onSetup} onDismiss={onDismiss} />;
  const picks = isGitHub ? !repositories.named : !(folders.rows.length === 1 && folders.rows[0].label === folder) && folders.rows.length > 0;
  const short = (text: string) => shortPaths(text, home);
  const github = plan ? plan.github : isGitHub ? undefined : beforeThePlan;
  return (
    <KeyBox label="New Agent" className="new-agent" onDismiss={busy ? () => {} : onDismiss} onKeyDown={onKeyDown}>
      <Becomes
        mark={<MarkOf name={place ? name : ""} plain={Bot} />}
        title="New Agent"
        field={
          <WayInput
            ref={field}
            data-first
            name={isGitHub ? "from" : "folder"}
            aria-label={isGitHub ? "Its repository: find one of yours, or paste an address" : "Its folder: a new one, or one that is there"}
            value={isGitHub ? rest.from : folders.text}
            placeholder={isGitHub ? "owner/name" : "A folder, as ~/Projects/app"}
            readOnly={busy}
            aria-invalid={refused?.field === (isGitHub ? "repository" : "folder")}
            onChange={(ev) => (isGitHub ? repositories : folders).type(ev.target.value)}
          />
        }
        beside={
          <div className="ways" role="group" aria-label="Where it comes from">
            {ways.map(({ way, says, Mark }) => (
              <button key={way} type="button" aria-pressed={typed.way === way} disabled={busy} onMouseDown={keepFocus} onClick={() => turn(way)}>
                <Mark />
                {says}
              </button>
            ))}
          </div>
        }
      >
        {isWhole(typed) ? (
          <p className="says">
            Its name is <WordInput name="name" aria-label="Its name" value={name} readOnly={busy || plan?.owned} aria-invalid={wrong || refused?.field === "name"} placeholder="that of its folder" onChange={(ev) => change({ name: ev.target.value.trim() })} />
            {isGitHub && (
              <>
                , its folder <WordInput name="into" aria-label="The folder for it" value={rest.into || (plan ? short(plan.dir) : "")} readOnly={busy} aria-invalid={refused?.field === "folder"} placeholder="beside your other Projects" onChange={(ev) => change({ into: ev.target.value })} />
              </>
            )}
          </p>
        ) : (
          <p className="says">{isGitHub ? "One of your repositories, or the address of another one" : "A new folder, or one that is there"}</p>
        )}
      </Becomes>
      <div className="new-agent-body">
        <div className="for">
          {plan?.lives ? (
            <p>Its main session runs already.</p>
          ) : (
            <label>
              <span>What is it for? This is its first prompt</span>
              <textarea ref={words} value={about} maxLength={5000} spellCheck readOnly={busy} placeholder="In your words: what it makes or keeps, and for whom. Empty, it starts with no prompt." onChange={(ev) => setAbout(ev.target.value)} />
            </label>
          )}
          {picks && !busy && (
            <div className="folder-rows results" ref={list} onMouseDown={keepFocus}>
              {isGitHub ? <RepositoryRows repositories={repositories} home={home} now={now} onSelect={pick} /> : <FolderRows folders={folders} home={home} now={now} onSelect={pick} />}
            </div>
          )}
        </div>
        <div className={current || !place ? "does" : "does stale"} role="status" aria-label="What your yes does" aria-busy={busy || (!!place && !current && !wrong)}>
          {!place && (
            <>
              <p>{agentGives}</p>
              <p className="hint">{isGitHub ? "Pick one of your repositories with Up and Down, or paste the address of another one on GitHub." : `Type the name of a new folder after ${short(first)}, or pick a folder with Up and Down.`} What will be done stands here before you say yes.</p>
            </>
          )}
          {wrong && <Fault>{agentNameForm}</Fault>}
          {refused && <Fault>{short(refused.field === "name" ? refusalText({ reason: refused.reason ?? "", message: refused.says }, name) : refused.says)}</Fault>}
          {!wrong && asked.current && asked.error && !last && <Fault>{short(asked.error)}</Fault>}
          {plan && plan.steps.length > 0 && <Steps steps={plan.steps} running={busy ? running : null} last={busy ? null : last} short={short} />}
          {last?.why && !refused && !plan?.steps.some((s) => s.id === last.failed) && <Fault>{short(last.why)}</Fault>}
        </div>
      </div>
      <footer className="take" onMouseDown={keepFocus}>
        <div className="gh">
          {github && <GitHubLine github={github} busy={busy} wrong={refused?.field === "repository"} onSwitch={(on) => change({ github: withSwitch(typed, on).github })} onName={(name) => change({ repository: withRepository(typed, name).repository })} />}
          {isUnasked && (
            <button type="button" className="again" onClick={lookAgain}>
              Look for GitHub again
            </button>
          )}
        </div>
        {busy && running.stops ? (
          <button type="button" className="act" onClick={() => void core.stopNewAgent().catch(() => {})}>
            Stop
          </button>
        ) : (
          <button type="button" className="act" disabled={busy} onClick={onDismiss}>
            Not now<kbd>Esc</kbd>
          </button>
        )}
        <button type="button" className="act first" disabled={!ready} onClick={make}>
          {busy ? "Working" : plan ? yesOf(plan, !!last?.failed) : "Make the Agent"}
          <kbd>{keyOf("submit")}</kbd>
        </button>
      </footer>
    </KeyBox>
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

interface StepsProps {
  steps: readonly NewAgentStep[];
  /** How far it is while it runs. */
  running: NewAgentRunning | null;
  /** The try that stopped. */
  last: Tried | null;
  short(text: string): string;
}

/** What the yes does, as the way to the Agent: a stop for each step, up to its main session. */
function Steps({ steps, running, last, short }: StepsProps) {
  const runs = running ? steps.findIndex((s) => s.id === running.step) : -1;
  return (
    <ol className="steps">
      {steps.map((s, i) => {
        const why = last?.failed === s.id ? short(last.why ?? "") : "";
        const how = why ? "failed" : s.done || i < runs ? "done" : i === runs ? "runs" : undefined;
        return (
          <li key={s.id} className={how}>
            <span className="visually-hidden">{how ? stands[how] : "To do: "}</span>
            {short(s.says)}
            {how === "runs" && running?.progress ? <i>{running.progress}</i> : s.notes.map((n) => <i key={n}>{short(n)}</i>)}
            {s.warning && (
              <b>
                <TriangleAlert />
                {s.warning}
              </b>
            )}
            {why && <strong role="alert">{why}</strong>}
          </li>
        );
      })}
    </ol>
  );
}

const stands = { failed: "Stopped: ", done: "Done: ", runs: "Runs now: " };

interface GitHubProps {
  github: NewAgentGitHub;
  busy: boolean;
  wrong: boolean;
  onSwitch(on: boolean): void;
  onName(name: string): void;
}

/** Whether it gets a repository on GitHub too, under which name, and why it cannot. */
export function GitHubLine({ github, busy, wrong, onSwitch, onName }: GitHubProps) {
  return (
    <>
      <div className="gh-line">
        <Switch on={github.on} disabled={busy || !github.can} onSwitch={onSwitch}>
          A private repository on GitHub
        </Switch>
        {github.on && (github.name || !github.fixed) && (
          <span className="says">
            {github.owner ? `${github.owner} / ` : "Its name there: "}
            <WordInput name="repository" aria-label="Its name on GitHub" value={github.name} readOnly={busy || github.fixed} aria-invalid={wrong} placeholder="as its folder" onChange={(ev) => onName(ev.target.value.trim())} />
          </span>
        )}
      </div>
      {github.says && <p>{github.says}</p>}
    </>
  );
}
