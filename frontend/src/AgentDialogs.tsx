import { TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { shortPaths } from "./AddProject";
import type { AgentChange, Core } from "./core";
import { typingPause } from "./FolderField";
import { agentGives, agentName, agentNameForm, reachText, refusalText } from "./kalfa";
import { Overlay } from "./popup";
import { useKalfa } from "./useKalfa";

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
  const { plan, error, current } = usePlan(!wrong, typed ?? "", (signal) => core.agentPlan(project, typed ?? "", signal));
  const name = typed ?? plan?.agent.name ?? "";
  const refused = plan?.refused && refusalText(plan.refused, typed ?? "");
  const cannot = kalfa !== null && kalfa.stand !== "ready";
  const ready = current && !busy && !cannot && !!plan && !refused && !wrong;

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

  const fault = wrong ? agentNameForm : failed || (current ? (refused ?? error) : "");
  return (
    <Overlay label={`Make ${project} an Agent`} className="dialog agent-dialog" onDismiss={onDismiss} onKeyDown={(ev) => onEnter(ev, cannot ? onSetup : make)}>
      <h3>Make {project} an Agent?</h3>
      <p>{agentGives}</p>
      {cannot ? (
        <Fault>{kalfa.stand === "old" ? "kalfa needs an update before booster can do this." : "kalfa is not installed, and it keeps the list of the Agents."} Set up booster says how.</Fault>
      ) : (
        <>
          <label>
            <span>Its name</span>
            <input value={name} spellCheck={false} autoComplete="off" aria-invalid={wrong} placeholder={plan || error ? "" : "kalfa looks at the repository"} onChange={(ev) => (setTyped(ev.target.value.trim()), setFailed(""))} />
          </label>
          <div className={current ? "agent-plan" : "agent-plan stale"} role="status" aria-busy={busy || !current}>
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
        </>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onDismiss}>
          Not now (Esc)
        </button>
        {cannot ? (
          <button type="button" className="btn primary" onClick={onSetup}>
            Set up booster (Enter)
          </button>
        ) : (
          <button type="button" className="btn primary" disabled={!ready} onClick={make}>
            Make it an Agent (Enter)
          </button>
        )}
      </div>
    </Overlay>
  );
}

interface RemoveProps {
  core: Pick<Core, "removalPlan" | "removeAgent">;
  agent: string;
  onRemoved(change: AgentChange): void;
  onDismiss(): void;
}

export function RemoveAgent({ core, agent, onRemoved, onDismiss }: RemoveProps) {
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  const { plan, error } = usePlan(true, agent, (signal) => core.removalPlan(agent, signal));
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
    <Overlay label={`Remove the Agent ${agent}`} className="dialog agent-dialog" onDismiss={onDismiss} onKeyDown={(ev) => onEnter(ev, remove)}>
      <h3>Remove the Agent {agent}?</h3>
      <p>kalfa takes it out of its list. The repository stays, and so do its sessions and what kalfa remembers of it.</p>
      <div className="agent-plan" role="status" aria-busy={busy || (!plan && !error)}>
        {plan && !plan.refused && (
          <>
            <p>{reachText(plan, "goes")}</p>
            <Notes of={plan} />
          </>
        )}
        {fault && <Fault>{fault}</Fault>}
      </div>
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onDismiss}>
          Keep it (Esc)
        </button>
        <button type="button" className="btn danger" disabled={!ready} onClick={remove}>
          Remove it (Enter)
        </button>
      </div>
    </Overlay>
  );
}

const Notes = ({ of }: { of: AgentChange }) => of.notes.map((n) => <p key={n}>{n}</p>);

function Fault({ children }: { children: ReactNode }) {
  return (
    <p className="agent-fault">
      <TriangleAlert />
      <span>{children}</span>
    </p>
  );
}

function usePlan(on: boolean, of: string, read: (signal: AbortSignal) => Promise<AgentChange>): { plan?: AgentChange; error?: string; current: boolean } {
  const [got, setGot] = useState<{ of: string; plan?: AgentChange; error?: string } | null>(null);
  const ask = useRef(read);
  ask.current = read;
  const first = useRef(true);
  useEffect(() => {
    if (!on) return;
    const stop = new AbortController();
    const timer = setTimeout(
      () => {
        first.current = false;
        ask.current(stop.signal).then(
          (plan) => !stop.signal.aborted && setGot({ of, plan }),
          (e: unknown) => !stop.signal.aborted && setGot({ of, error: messageOf(e) }),
        );
      },
      first.current ? 0 : typingPause,
    );
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [on, of]);
  return { plan: got?.plan, error: got?.error, current: got?.of === of };
}

function onEnter(ev: KeyboardEvent, act: () => void) {
  if (ev.key !== "Enter" || ev.repeat) return;
  if (ev.target instanceof HTMLButtonElement) ev.target.click();
  else act();
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
