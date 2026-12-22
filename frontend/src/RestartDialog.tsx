import { useEffect, useState } from "react";
import type { Core, RestartPlan, Session } from "./core";
import { plural } from "./overview";
import { Overlay } from "./popup";
import { agentsOnly, harnessFault, harnessText, heldNow, rowsOf, type RestartRow } from "./restart";
import { StateMark } from "./StateMark";

const lookEvery = 2000;

interface Props {
  core: Pick<Core, "restartPlan" | "restartAgents" | "keepAgents">;
  sessions: readonly Session[];
  onDismiss(): void;
}

export function RestartDialog({ core, sessions, onDismiss }: Props) {
  const due = heldNow(sessions);
  const [follows] = useState(due.length > 0);
  const over = follows && due.length === 0;
  useEffect(() => {
    if (over) onDismiss();
  }, [over, onDismiss]);
  if (over) return null;
  return follows ? <Due core={core} due={due} onDismiss={onDismiss} /> : <Question core={core} sessions={sessions} onDismiss={onDismiss} />;
}

function Question({ core, sessions, onDismiss }: Props) {
  const { plan, fault } = usePlan(core);
  const { failed, busy, run } = useRun();
  const count = agentsOnly(sessions).length;
  const { held, ready: free } = plan ? rowsOf(plan, sessions) : { held: [], ready: [] };
  const wrong = failed || fault || (plan ? harnessFault(plan) : "");
  const ready = !!plan && !busy && !wrong && count > 0;
  const start = (now: boolean) => ready && run(core.restartAgents(now), onDismiss);
  return (
    <Overlay label="Restart all Agent sessions" className="dialog" onDismiss={onDismiss} onKeyDown={(ev) => ev.key === "Enter" && (ev.preventDefault(), start(false))}>
      <h3>Restart {plural(count, "Agent session", "Agent sessions")}?</h3>
      <div className="restart-plan" role="status" aria-busy={!plan}>
        {plan && !wrong && (
          <>
            <p>
              Each comes back in its conversation on {harnessText(plan)}. Shells stay as they are.
            </p>
            <Rows held={held} ready={free} />
          </>
        )}
        {!plan && !wrong && <p>booster looks at the sessions and at what is installed.</p>}
      </div>
      {wrong && (
        <p className="fault" role="alert">
          {wrong}
        </p>
      )}
      <div className="dialog-actions">
        <button tabIndex={-1} className="btn" onClick={onDismiss}>
          Cancel (Esc)
        </button>
        {held.length > 0 && (
          <button tabIndex={-1} className="btn danger" disabled={!ready} onClick={() => start(true)}>
            Restart all now
          </button>
        )}
        <button tabIndex={-1} className="btn primary" disabled={!ready} onClick={() => start(false)}>
          Restart (Enter)
        </button>
      </div>
    </Overlay>
  );
}

function Due({ core, due, onDismiss }: { core: Props["core"]; due: RestartRow[]; onDismiss(): void }) {
  const { failed, busy, run } = useRun();
  return (
    <Overlay label="The restart of the Agent sessions" className="dialog" onDismiss={onDismiss} onKeyDown={(ev) => ev.key === "Enter" && (ev.preventDefault(), onDismiss())}>
      <h3>{plural(due.length, "session still waits", "sessions still wait")} for the restart</h3>
      <Rows held={due} ready={[]} />
      {failed && (
        <p className="fault" role="alert">
          {failed}
        </p>
      )}
      <div className="dialog-actions">
        <button tabIndex={-1} className="btn" disabled={busy} onClick={() => run(core.keepAgents(), onDismiss)}>
          Leave them as they are
        </button>
        <button tabIndex={-1} className="btn danger" disabled={busy} onClick={() => run(core.restartAgents(true))}>
          Restart them now
        </button>
        <button tabIndex={-1} className="btn" onClick={onDismiss}>
          Close (Esc)
        </button>
      </div>
    </Overlay>
  );
}

function Rows({ held, ready }: { held: RestartRow[]; ready: RestartRow[] }) {
  return (
    <>
      <div className="restart-rows">
        <Group title="Later, so that nothing is lost" rows={held} />
        <Group title="At once" rows={ready} />
      </div>
      {held.length > 0 && <p className="hint">A restart now cuts off a turn where it is, ends background tasks and planned wakeups, and loses text that is not sent. Prompts that wait are kept.</p>}
    </>
  );
}

function Group({ title, rows }: { title: string; rows: RestartRow[] }) {
  if (rows.length === 0) return null;
  return (
    <>
      <h4>
        {title} · {rows.length}
      </h4>
      <ul>
        {rows.map((r) => (
          <li key={r.id}>
            <StateMark state={r.state} bare />
            <span className="name">{r.name}</span>
            {r.when && <span className="when">{r.when}</span>}
          </li>
        ))}
      </ul>
    </>
  );
}

function usePlan(core: Props["core"]) {
  const [plan, setPlan] = useState<RestartPlan | null>(null);
  const [fault, setFault] = useState("");
  useEffect(() => {
    let ended = false;
    let next: ReturnType<typeof setTimeout> | undefined;
    const look = (renew: boolean) =>
      core
        .restartPlan(renew)
        .then(
          (p) => !ended && (setPlan(p), setFault("")),
          (e: unknown) => !ended && setFault(messageOf(e)),
        )
        .finally(() => {
          if (!ended) next = setTimeout(() => look(false), lookEvery);
        });
    void look(true);
    return () => {
      ended = true;
      clearTimeout(next);
    };
  }, [core]);
  return { plan, fault };
}

function useRun() {
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  const run = (call: Promise<unknown>, then?: () => void) => {
    setBusy(true);
    setFailed("");
    call.then(then, (e: unknown) => setFailed(messageOf(e))).finally(() => setBusy(false));
  };
  return { failed, busy, run };
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
