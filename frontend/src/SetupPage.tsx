import { ArrowUpRight, Bot, BotMessageSquare, Check, ChevronDown, Circle, CircleCheck, CircleDashed, CircleDot, CloudDownload, FolderInput, FolderPlus, RefreshCw, SquareTerminal, TriangleAlert, type LucideIcon } from "lucide-react";
import { useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { flushSync } from "react-dom";
import type { Harness, KalfaState, ModuleChange, Offer, SetupState, SetupTool } from "./core";
import { KalfaModules } from "./KalfaModules";
import { keyOf } from "./keys";
import { offersLine } from "./offers";
import { SetupCompare, useSetupLook } from "./SetupCompare";
import { CommandLine, primary } from "./SetupParts";
import { agentsThere, canStart, missingTools, modulesThere, progressText, projectsShown, projectsThere, shownSteps, toolsStayOpen, stepNow, toolSays, toolsThere, wordsOf, type ShownStep, type StepId, type StepStand } from "./setup";

export interface SetupActions {
  onImport(): void;
  onAdd(): void;
  onOffers(): void;
  /** Opens New session in a Project, or with none in a folder. */
  onStart(project?: string): void;
  /** Shows the main session of an Agent, which starts when none runs. */
  onOpenAgent(agent: string): void;
  onShell(): void;
  onCopy(text: string): Promise<void>;
  onLink(url: string): void;
  onLook(): void;
  onSkip(step: StepId, skipped: boolean): void;
  onMakeAgent(project: string): void;
  onRemoveAgent(agent: string): void;
  planModule(name: string, on: boolean): Promise<ModuleChange>;
  switchModule(name: string, on: boolean): Promise<ModuleChange>;
  installKalfa(shown: readonly Harness[]): Promise<void>;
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
  agents: AgentsBody,
  modules: ModulesBody,
  session: SessionBody,
};

interface DoneLine {
  says: string;
  acts?: ReactNode;
}

const doneLines: Record<StepId, (p: BodyProps) => DoneLine> = {
  tools: ({ state }) => ({ says: toolsThere(state.tools) }),
  projects: ({ projects, onImport }) => ({
    says: projectsThere(projects),
    acts: (
      <button type="button" className="btn sm" onClick={onImport}>
        <FolderInput />
        Import more
      </button>
    ),
  }),
  repositories: () => ({ says: "" }),
  agents: ({ state }) => ({ says: agentsThere(state.agents) }),
  modules: ({ state }) => ({ says: state.kalfa ? modulesThere(state.kalfa) : "" }),
  session: (p) => ({
    says: "An agent has worked here.",
    acts: canStart(p.state) && p.projects.slice(0, startsInLine).map((name) => <Start key={name} project={name} size="btn sm" {...p} />),
  }),
};

const startsInLine = 2;

const isSeen = (e: HTMLElement) => e.isConnected && !e.closest("[hidden]");

export function SetupPage(p: Props) {
  const { state, error, focus } = p;
  const [look, setLook] = useSetupLook();
  const [opened, setOpened] = useState<ReadonlySet<StepId>>(new Set());
  const [before, setBefore] = useState(state);
  const page = useRef<HTMLElement>(null);
  const last = useRef<HTMLElement | null>(null);
  useImperativeHandle(focus, () => () => {
    if (page.current?.contains(document.activeElement)) return;
    const back = last.current;
    if (back && isSeen(back)) back.focus();
    else (back?.closest(".setup-step")?.querySelector<HTMLElement>(".setup-fold") ?? page.current)?.focus();
  });
  const open = (step: StepId, is: boolean) => setOpened((all) => new Set(is ? [...all, step] : [...all].filter((s) => s !== step)));
  if (state !== before) {
    setBefore(state);
    if (toolsStayOpen(before, state)) open("tools", true);
  }
  const steps = state ? shownSteps(state) : [];
  const goTo = (step: StepId) => {
    if (steps.some((s) => s.id === step && s.stand === "done")) flushSync(() => open(step, true));
    const section = page.current?.querySelector<HTMLElement>(`.setup-step[aria-labelledby="${titleOf(step)}"]`);
    section?.scrollIntoView({ block: "start" });
    section?.focus({ preventScroll: true });
  };
  const now = stepNow(steps);
  return (
    <section
      className="setup"
      data-look={look}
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
          <p className="setup-progress" role="status">
            {state && progressText(steps)}
          </p>
          <p>From here to your first agent session. Skip what you do not want now: booster changes nothing before you say so.</p>
        </header>
        {look === "index" && state && <Index steps={steps} now={now} onGo={goTo} />}
        <div className="setup-main">
          {error && (
            <p className="setup-fault" role="alert">
              <TriangleAlert />
              <span>The state of the setup cannot be read: {error}</span>
            </p>
          )}
          {!state && !error && <Skeleton />}
          {state && (
            <ol className="setup-steps">
              {steps.map((step) => {
                const body = { ...p, state, now: step.id === now };
                return (
                  <Step key={step.id} step={step} now={step.id === now} line={doneLines[step.id](body)} opened={opened.has(step.id)} onOpened={(is) => open(step.id, is)} onSkip={p.onSkip}>
                    {stepBodies[step.id](body)}
                  </Step>
                );
              })}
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
      </div>
      <SetupCompare look={look} onLook={setLook} />
    </section>
  );
}

const titleOf = (step: StepId) => `setup-${step}`;

const standIcons: Record<StepStand, LucideIcon> = { done: CircleCheck, skipped: CircleDashed, open: Circle };
const standWords: Record<StepStand, string> = { done: "Done", skipped: "Skipped", open: "To do" };
const iconOf = (stand: StepStand, now: boolean) => (now ? CircleDot : standIcons[stand]);
const standWord = (stand: StepStand, now: boolean) => (now ? "To do now" : standWords[stand]);

function Index({ steps, now, onGo }: { steps: readonly ShownStep[]; now: StepId | null; onGo(step: StepId): void }) {
  return (
    <nav className="setup-index" aria-label="The steps">
      <ol>
        {steps.map(({ id, title, stand }) => {
          const isNow = id === now;
          const Icon = iconOf(stand, isNow);
          return (
            <li key={id}>
              <button type="button" className={stand} aria-current={isNow ? "step" : undefined} title={title} onClick={() => onGo(id)}>
                <Icon />
                <strong>{title}</strong>
                <span>{standWord(stand, isNow)}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

interface StepProps {
  step: ShownStep;
  now: boolean;
  line: DoneLine;
  opened: boolean;
  onOpened(opened: boolean): void;
  onSkip: Props["onSkip"];
  children: ReactNode;
}

function Step({ step: { id, title, gives, stand }, now, line, opened, onOpened, onSkip, children }: StepProps) {
  const body = useRef<HTMLDivElement>(null);
  const fold = useRef<HTMLButtonElement>(null);
  const done = stand === "done";
  const folded = done && !opened;
  useLayoutEffect(() => {
    if (folded && body.current?.contains(document.activeElement)) fold.current?.focus();
  }, [folded]);
  const Icon = iconOf(stand, now);
  const heading = titleOf(id);
  return (
    <li className={`setup-step ${stand}${folded ? " folded" : ""}`} tabIndex={-1} aria-current={now ? "step" : undefined} aria-labelledby={heading}>
      <div className="setup-lead">
        <div className="setup-head">
          <Icon />
          <h2 id={heading}>
            {done ? (
              <button type="button" className="setup-fold" ref={fold} aria-expanded={opened} aria-controls={`${heading}-body`} onClick={() => onOpened(!opened)}>
                {title}
              </button>
            ) : (
              title
            )}
          </h2>
          <span className="setup-stand">{standWord(stand, now)}</span>
          {folded && <p className="setup-there">{line.says}</p>}
          {folded && line.acts && <div className="setup-acts">{line.acts}</div>}
          {done ? (
            <ChevronDown className="setup-chev" />
          ) : (
            <button type="button" className="btn sm" aria-describedby={heading} onClick={() => onSkip(id, stand === "open")}>
              {stand === "open" ? "Skip" : "Take it up again"}
            </button>
          )}
        </div>
        {stand !== "skipped" && !folded && <p className="setup-gives">{gives}</p>}
      </div>
      {stand !== "skipped" && (
        <div className="setup-body" id={`${heading}-body`} ref={body} hidden={folded}>
          {children}
        </div>
      )}
    </li>
  );
}

function ToolsBody({ state, now, looking, onCopy, onLink, onShell, onLook }: BodyProps) {
  const missing = missingTools(state);
  const first = now ? (missing.find((t) => t.needed) ?? missing[0]) : undefined;
  return (
    <>
      <ul className="setup-rows setup-tools">
        {state.tools.map((t) => (
          <Tool key={t.id} tool={t} first={t === first} onCopy={onCopy} onLink={onLink} />
        ))}
      </ul>
      {missing.length > 0 && (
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

function Tool({ tool, first, onCopy, onLink }: { tool: SetupTool; first: boolean } & Pick<Props, "onCopy" | "onLink">) {
  const { name, gives, needs, page } = wordsOf(tool.id);
  const { found, fault, offPath, get } = tool;
  return (
    <li className={found ? "found" : tool.needed ? "missing needed" : "missing"}>
      {found ? <Check /> : <Circle />}
      <p className="setup-tool">
        <strong>{name}</strong>
        <span>{toolSays(tool)}</span>
      </p>
      <div className="setup-what">
        <p>
          {gives}
          {!found && !offPath && needs && ` ${needs}`}
        </p>
        {fault && <p className="setup-why">{fault}</p>}
        {offPath && <p>It is in ~/.local/bin. {get?.command ? "This command adds that folder to the ones that your shell looks in." : "Add that folder to the PATH of your shell."}</p>}
      </div>
      {!found && get && (
        <button type="button" className="setup-link" onClick={() => onLink(get.url)}>
          <ArrowUpRight />
          {page ?? (get.command && !offPath ? `Other ways to install ${name}` : `How to install ${name}`)}
        </button>
      )}
      {!found && get?.command && <CommandLine label={offPath ? `Copy the command that lets your shell find ${name}` : `Copy the command that installs ${name}`} command={get.command} first={first} onCopy={onCopy} />}
    </li>
  );
}

function ProjectsBody({ projects, now, onImport, onAdd }: BodyProps) {
  return (
    <>
      {projects.length > 0 && (
        <p className="setup-names">{projectsThere(projects)}</p>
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

function AgentsBody({ state, now, onMakeAgent, onRemoveAgent, ...p }: BodyProps) {
  const { agents = [], agentsFault, kalfa } = state;
  if (kalfa?.stand === "old") return <OldKalfa of={kalfa} now={now} {...p} />;
  if (agentsFault) return <p className="setup-why">kalfa's list of Agents cannot be read: {agentsFault}</p>;
  if (agents.length === 0) return <p className="setup-names">Import or add a Project first, under Your Projects.</p>;
  const shown = [...agents.filter((a) => a.agent), ...agents.filter((a) => !a.agent)].slice(0, projectsShown);
  const first = shown.find((a) => !a.agent);
  return (
    <>
      <ul className="setup-rows setup-agents">
        {shown.map(({ project, agent }) => (
          <li key={project}>
            <strong>{project}</strong>
            <span>{agent ? `the Agent ${agent}` : "no Agent"}</span>
            {agent ? (
              <button type="button" className="btn sm" aria-label={`Remove the Agent ${agent}`} onClick={() => onRemoveAgent(agent)}>
                Remove
              </button>
            ) : (
              <button type="button" className={`${primary(now && project === first?.project)} sm`} aria-label={`Make ${project} an Agent`} onClick={() => onMakeAgent(project)}>
                <BotMessageSquare />
                Make it an Agent
              </button>
            )}
          </li>
        ))}
      </ul>
      {agents.length > shown.length && <p className="setup-hint">{agents.length - shown.length} more are in the Agents view, each with the same button.</p>}
    </>
  );
}

function ModulesBody({ state, now, ...p }: BodyProps) {
  if (!state.kalfa) return null;
  if (state.kalfa.stand === "old") return <OldKalfa of={state.kalfa} now={now} {...p} />;
  return <KalfaModules of={state.kalfa} now={now} {...p} />;
}

function OldKalfa({ of, now, looking, onCopy, onLink, onLook }: { of: KalfaState; now: boolean } & Pick<Props, "looking" | "onCopy" | "onLink" | "onLook">) {
  return (
    <>
      <p className="setup-why">kalfa needs an update: the one on this machine cannot do this from booster yet. Everything else works as before.</p>
      {of.update?.command && <CommandLine label="Copy the command that updates kalfa" command={of.update.command} first={now} onCopy={onCopy} />}
      <div className="setup-acts">
        <button type="button" className="btn" aria-busy={looking} onClick={onLook}>
          <RefreshCw />
          Look again
        </button>
        {of.update && (
          <button type="button" className="setup-link" onClick={() => onLink(of.update!.url)}>
            <ArrowUpRight />
            kalfa on the web
          </button>
        )}
      </div>
    </>
  );
}

const agentOf = (state: SetupState, project: string) => state.agents?.find((a) => a.project === project)?.agent;

function Start({ project, size, state, onStart, onOpenAgent }: { project: string; size: string } & Pick<BodyProps, "state" | "onStart" | "onOpenAgent">) {
  const agent = agentOf(state, project);
  return (
    <button type="button" className={size} onClick={() => (agent ? onOpenAgent(agent) : onStart(project))}>
      {agent ? <BotMessageSquare /> : <Bot />}
      {agent ? `Start the Agent ${agent}` : `Start in ${project}`}
    </button>
  );
}

function SessionBody(p: BodyProps) {
  const { state, projects, now, onStart } = p;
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
          <Start key={name} project={name} size={primary(now && i === 0)} {...p} />
        ))}
      </div>
      {projects.some((name) => agentOf(state, name)) && <p className="setup-hint">An Agent starts with its main session, the one that you talk to.</p>}
      {projects.length > projectsShown && <p className="setup-hint">{keyOf("switch")} opens any other Project.</p>}
    </>
  );
}

function Skeleton() {
  return (
    <div className="skeleton setup-wait" aria-label="Looking at this machine">
      <i />
      <i />
      <i />
      <i />
    </div>
  );
}
