import { ArrowUpRight, Bot, Check, Circle, CircleCheck, CircleDashed, CloudDownload, Copy, FolderInput, FolderPlus, RefreshCw, SquareTerminal, TriangleAlert, type LucideIcon } from "lucide-react";
import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import type { Offer, SetupState, SetupTool } from "./core";
import { keyOf } from "./keys";
import { offersLine } from "./offers";
import { plural } from "./overview";
import { canStart, progressText, projectsShown, shownSteps, stepNow, toolSays, wordsOf, type ShownStep, type StepId, type StepStand } from "./setup";

export interface SetupActions {
  onImport(): void;
  onAdd(): void;
  onOffers(): void;
  /** Opens New session in a Project, or with none in a folder. */
  onStart(project?: string): void;
  onShell(): void;
  onCopy(text: string): Promise<void>;
  onLink(url: string): void;
  onLook(): void;
  onSkip(step: StepId, skipped: boolean): void;
  /** Ends the setup: with every step done or skipped it is finished, else put away. */
  onEnd(how: "finished" | "away"): void;
}

interface Props extends SetupActions {
  state: SetupState | null;
  error: string;
  looking: boolean;
  projects: readonly string[];
  offers: readonly Offer[];
  /** Gives the page the keys: the control that had them last, else the page. */
  focus?: Ref<() => void>;
}

interface BodyProps extends Props {
  state: SetupState;
  /** It is the step to do now, so its first button stands out. */
  now: boolean;
}

const stepBodies: Record<StepId, (p: BodyProps) => ReactNode> = {
  tools: ToolsBody,
  projects: ProjectsBody,
  repositories: RepositoriesBody,
  session: SessionBody,
};

export function SetupPage(p: Props) {
  const { state, error, focus } = p;
  const page = useRef<HTMLElement>(null);
  const last = useRef<HTMLElement | null>(null);
  useImperativeHandle(focus, () => () => {
    if (page.current?.contains(document.activeElement)) return;
    if (last.current?.isConnected) last.current.focus();
    else page.current?.focus();
  });
  const steps = state ? shownSteps(state) : [];
  const now = stepNow(steps);
  return (
    <section
      className="setup"
      ref={page}
      tabIndex={-1}
      aria-label="Set up booster"
      onFocus={(ev) => {
        if (ev.target !== ev.currentTarget) last.current = ev.target;
      }}
    >
      <div className="setup-page">
        <header>
          <h1>Set up booster</h1>
          <p>From here to your first agent session. Skip what you do not want now: booster changes nothing before you say so.</p>
          <p className="setup-progress" role="status">
            {state && progressText(steps)}
          </p>
        </header>
        {error && (
          <p className="setup-fault" role="alert">
            <TriangleAlert />
            <span>The state of the setup cannot be read: {error}</span>
          </p>
        )}
        {!state && !error && <Skeleton />}
        {state && (
          <ol>
            {steps.map((step) => (
              <Step key={step.id} step={step} now={step.id === now} onSkip={p.onSkip}>
                {stepBodies[step.id]({ ...p, state, now: step.id === now })}
              </Step>
            ))}
          </ol>
        )}
        {state && (
          <footer>
            {now === null ? (
              <button type="button" className="btn primary" onClick={() => p.onEnd("finished")}>
                <Check />
                Finish the setup
              </button>
            ) : (
              <button type="button" className="btn" onClick={() => p.onEnd("away")}>
                Put the setup away
              </button>
            )}
            <span>To open it again, press Shift twice and type “set up”.</span>
          </footer>
        )}
      </div>
    </section>
  );
}

const standIcons: Record<StepStand, LucideIcon> = { done: CircleCheck, skipped: CircleDashed, open: Circle };
const standWords: Record<StepStand, string> = { done: "Done", skipped: "Skipped", open: "To do" };

function Step({ step, now, onSkip, children }: { step: ShownStep; now: boolean; onSkip: Props["onSkip"]; children: ReactNode }) {
  const Icon = standIcons[step.stand];
  const title = `setup-${step.id}`;
  return (
    <li className={`setup-step ${step.stand}`} aria-current={now ? "step" : undefined} aria-labelledby={title}>
      <Icon />
      <div className="setup-body">
        <div className="setup-title">
          <h2 id={title}>{step.title}</h2>
          <span className={step.stand === "open" ? "visually-hidden" : "setup-stand"}>{standWords[step.stand]}</span>
          {step.stand !== "done" && (
            <button type="button" className="btn sm" aria-describedby={title} onClick={() => onSkip(step.id, step.stand === "open")}>
              {step.stand === "open" ? "Skip" : "Take it up again"}
            </button>
          )}
        </div>
        {step.stand !== "skipped" && (
          <>
            <p className="setup-gives">{step.gives}</p>
            {children}
          </>
        )}
      </div>
    </li>
  );
}

const primary = (is: boolean) => (is ? "btn primary" : "btn");

function ToolsBody({ state, looking, onCopy, onLink, onShell, onLook }: BodyProps) {
  const missing = state.tools.some((t) => !t.found);
  return (
    <>
      <ul className="setup-tools">
        {state.tools.map((t) => (
          <Tool key={t.id} tool={t} onCopy={onCopy} onLink={onLink} />
        ))}
      </ul>
      {missing && (
        <div className="setup-acts">
          <button type="button" className="btn" onClick={onShell}>
            <SquareTerminal />
            Open a shell
          </button>
          <button type="button" className="btn" aria-busy={looking} onClick={onLook}>
            <RefreshCw />
            Look again
          </button>
          <span className="setup-hint">booster also looks by itself, and shows a tool here once it is installed.</span>
        </div>
      )}
    </>
  );
}

function Tool({ tool, onCopy, onLink }: { tool: SetupTool } & Pick<Props, "onCopy" | "onLink">) {
  const { name, gives, needs } = wordsOf(tool.id);
  const { found, fault, offPath, get } = tool;
  return (
    <li className={found ? "found" : tool.needed ? "missing needed" : "missing"}>
      {found ? <Check /> : <Circle />}
      <div>
        <p className="setup-tool">
          <strong>{name}</strong>
          <span>{toolSays(tool)}</span>
        </p>
        <p className="setup-gives">{gives}</p>
        {fault && <p className="setup-why">{fault}</p>}
        {offPath && <p className="setup-gives">It is in ~/.local/bin. {get?.command ? "This command adds that folder to the ones that your shell looks in." : "Add that folder to the PATH of your shell."}</p>}
        {!found && !offPath && needs && <p className="setup-gives">{needs}</p>}
        {!found && get && (
          <div className="setup-get">
            {get.command && <CommandLine label={offPath ? `Copy the command that lets your shell find ${name}` : `Copy the command that installs ${name}`} command={get.command} onCopy={onCopy} />}
            <button type="button" className="setup-link" onClick={() => onLink(get.url)}>
              <ArrowUpRight />
              {get.command && !offPath ? `Other ways to install ${name}` : `How to install ${name}`}
            </button>
          </div>
        )}
      </div>
    </li>
  );
}

const copiedFor = 2_000;

function CommandLine({ label, command, onCopy }: { label: string; command: string } & Pick<Props, "onCopy">) {
  const [says, setSays] = useState("");
  useEffect(() => {
    if (!says) return;
    const timer = setTimeout(() => setSays(""), copiedFor);
    return () => clearTimeout(timer);
  }, [says]);
  return (
    <div className="setup-command">
      <code>{command}</code>
      <button
        type="button"
        className="btn sm"
        aria-label={label}
        onClick={() =>
          onCopy(command).then(
            () => setSays("Copied"),
            () => setSays("Not copied"),
          )
        }
      >
        {says === "Copied" ? <Check /> : <Copy />}
        <span role="status">{says || "Copy"}</span>
      </button>
    </div>
  );
}

function ProjectsBody({ projects, now, onImport, onAdd }: BodyProps) {
  return (
    <>
      {projects.length > 0 && (
        <p className="setup-names">
          {plural(projects.length, "Project", "Projects")}: {projects.slice(0, projectsShown).join(", ")}
          {projects.length > projectsShown && ` and ${projects.length - projectsShown} more`}
        </p>
      )}
      <div className="setup-acts">
        <button type="button" className={primary(now)} onClick={onImport}>
          <FolderInput />
          {projects.length > 0 ? "Import more" : "Import from a folder"}
        </button>
        <button type="button" className="btn" onClick={onAdd}>
          <FolderPlus />
          Add one Project
        </button>
      </div>
    </>
  );
}

function RepositoriesBody({ offers, now, onOffers }: BodyProps) {
  const line = offersLine(offers);
  return (
    line && (
      <div className="setup-acts">
        <button type="button" className={primary(now)} onClick={onOffers}>
          <CloudDownload />
          {line.text}
        </button>
      </div>
    )
  );
}

function SessionBody({ state, projects, now, onStart }: BodyProps) {
  if (!canStart(state)) return <p className="setup-names">Install Claude Code or pi first, under Tools.</p>;
  return (
    <>
      <div className="setup-acts">
        {projects.length === 0 && (
          <button type="button" className={primary(now)} onClick={() => onStart()}>
            <Bot />
            Start in a folder
          </button>
        )}
        {projects.slice(0, projectsShown).map((name, i) => (
          <button key={name} type="button" className={primary(now && i === 0)} onClick={() => onStart(name)}>
            <Bot />
            Start in {name}
          </button>
        ))}
      </div>
      {projects.length > projectsShown && <p className="setup-hint">{keyOf("switch")} opens any other Project.</p>}
    </>
  );
}

function Skeleton() {
  return (
    <div className="skeleton" aria-label="Looking at this machine">
      <i />
      <i />
      <i />
      <i />
    </div>
  );
}
