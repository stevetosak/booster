import { Bot, Minus, TriangleAlert, Wrench } from "lucide-react";
import { useState, type ReactNode } from "react";
import { shortPaths } from "./AddProject";
import { Becomes, WayInput } from "./Becomes";
import type { AgentChange, Core, KalfaState } from "./core";
import { agentGives, agentName, agentNameForm, reachText, refusalText } from "./kalfa";
import { KeyBox } from "./popup";
import { MarkOf } from "./ProjectMark";
import { Question } from "./Question";
import { useKalfa } from "./useKalfa";
import { messageOf, usePlan } from "./usePlan";

interface MakeProps {
  core: Pick<Core, "agentPlan" | "makeAgent" | "kalfa">;
  project: string;
  home: string;
  onMade(change: AgentChange): void;
  onSetup(): void;
  onDismiss(): void;
}

export function MakeAgent({ core, project, home, onMade, onSetup, onDismiss }: MakeProps) {
  const kalfa = useKalfa(core);
  const [typed, setTyped] = useState<string | null>(null);
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  const wrong = typed !== null && !agentName.test(typed);
  const { plan, error, current } = usePlan(wrong ? null : (typed ?? ""), (signal) => core.agentPlan(project, typed ?? "", signal));
  const name = typed ?? plan?.agent.name ?? "";
  const refused = plan?.refused && refusalText(plan.refused, typed ?? "");
  const cannot = kalfa !== null && kalfa.stand !== "ready";
  const ready = current && !busy && !!plan && !refused && !wrong;

  const make = () => {
    if (!ready) return;
    setBusy(true);
    setFailed("");
    core
      .makeAgent(project, name)
      .then(
        (change) => (change.written ? onMade(change) : setFailed(change.refused ? refusalText(change.refused, name) : "kalfa did not write it.")),
        (e: unknown) => setFailed(messageOf(e)),
      )
      .finally(() => setBusy(false));
  };

  const label = `Make ${project} an Agent`;
  if (cannot) return <LacksKalfa label={label} project={project} kalfa={kalfa} onSetup={onSetup} onDismiss={onDismiss} />;
  const fault = wrong ? agentNameForm : failed || (current ? (refused ?? error) : "");
  return (
    <KeyBox label={label} className="becomes-face" onDismiss={onDismiss} onKeyDown={(ev) => ev.key === "Enter" && !ev.repeat && make()}>
      <Becomes
        mark={<MarkOf name={project} plain={Bot} />}
        title={label}
        field={<WayInput aria-label="Its name" value={name} readOnly={busy} aria-invalid={wrong} placeholder={plan || error ? "" : "kalfa looks at the repository"} onChange={(ev) => (setTyped(ev.target.value.trim()), setFailed(""))} />}
      >
        <p className="says">The name that you call it by</p>
      </Becomes>
      <div className="words">
        <p>{agentGives}</p>
        <div className={current || wrong ? undefined : "stale"} role="status" aria-busy={busy || !current}>
          {plan && !plan.refused && !wrong && (
            <>
              <p>
                kalfa writes <strong>{name}</strong> for {plan.agent.store} in its list. {reachText(plan, "comes")}
              </p>
              <Notes of={plan} />
            </>
          )}
          {fault && <Fault>{shortPaths(fault, home)}</Fault>}
        </div>
      </div>
      <footer className="take">
        <span />
        <button type="button" className="act" tabIndex={-1} onClick={onDismiss}>
          Not now<kbd>Esc</kbd>
        </button>
        <button type="button" className="act first" tabIndex={-1} disabled={!ready} onClick={make}>
          Make it an Agent<kbd>Enter</kbd>
        </button>
      </footer>
    </KeyBox>
  );
}

interface LacksProps {
  label: string;
  project?: string;
  kalfa: KalfaState;
  onSetup(): void;
  onDismiss(): void;
}

/** In the place of what makes an Agent, where kalfa is missing or too old for it: the way to the setup. */
export function LacksKalfa({ label, project, kalfa, onSetup, onDismiss }: LacksProps) {
  const isOld = kalfa.stand === "old";
  return (
    <Question label={label} project={project} sign={Wrench} name={label} asks={isOld ? "Update kalfa first?" : "Set up kalfa first?"} yes="Set up booster" no="Not now" onYes={onSetup} onDismiss={onDismiss}>
      <p>{isOld ? "kalfa needs an update before booster can do this." : "kalfa is not installed, and it keeps the list of the Agents."} Set up booster says how.</p>
    </Question>
  );
}

interface RemoveProps {
  core: Pick<Core, "removalPlan" | "removeAgent">;
  agent: string;
  /** The Project of its repository, whose mark it has. */
  project?: string;
  onRemoved(change: AgentChange): void;
  onDismiss(): void;
}

export function RemoveAgent({ core, agent, project, onRemoved, onDismiss }: RemoveProps) {
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  const { plan, error } = usePlan(agent, (signal) => core.removalPlan(agent, signal));
  const refused = plan?.refused && refusalText(plan.refused, agent);
  const ready = !!plan && !refused && !busy;
  const remove = () => {
    if (!ready) return;
    setBusy(true);
    core
      .removeAgent(agent)
      .then(
        (change) => (change.written ? onRemoved(change) : setFailed(change.refused ? refusalText(change.refused, agent) : "kalfa did not write it.")),
        (e: unknown) => setFailed(messageOf(e)),
      )
      .finally(() => setBusy(false));
  };
  const fault = failed || refused || error;
  return (
    <Question label={`Remove the Agent ${agent}`} project={project} sign={Minus} name={agent} of="Agent" asks="Take it off the list of your Agents?" yes="Remove it" ready={ready} onYes={remove} onDismiss={onDismiss}>
      <div role="status" aria-busy={busy || (!plan && !error)}>
        <p>Its repository stays, and so do its sessions and what kalfa remembers of it.</p>
        {plan && !plan.refused && (
          <>
            <p>{reachText(plan, "goes")}</p>
            <Notes of={plan} />
          </>
        )}
        {fault && <Fault>{fault}</Fault>}
      </div>
    </Question>
  );
}

const Notes = ({ of }: { of: AgentChange }) => of.notes.map((n) => <p key={n}>{n}</p>);

/** What cannot be done, or was not, and why. */
export function Fault({ children }: { children: ReactNode }) {
  return (
    <p className="fault-line">
      <TriangleAlert />
      <span>{children}</span>
    </p>
  );
}
