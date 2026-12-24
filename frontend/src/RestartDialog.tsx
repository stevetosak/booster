import { useEffect, useState, type ReactNode } from "react";
import type { Core, RestartPlan, Session } from "./core";
import { keepFocus } from "./input";
import { plural } from "./overview";
import { KeyBox } from "./popup";
import { agentsOnly, harnessFault, harnessText, heldNow, rowsOf, type RestartRow } from "./restart";
import { ringParts } from "./ring";
import { StateMark } from "./StateMark";
import { messageOf } from "./usePlan";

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
  const { plan, fault } = useRestartPlan(core);
  const { failed, busy, run } = useRun();
  const count = agentsOnly(sessions).length;
  const { held, ready: free } = plan ? rowsOf(plan, sessions) : { held: [], ready: [] };
  const wrong = failed || fault || (plan ? harnessFault(plan) : "");
  const ready = !!plan && !busy && !wrong && count > 0;
  const start = (now: boolean) => ready && run(core.restartAgents(now), onDismiss);
  return (
    <KeyBox label="Restart all Agent sessions" className="restart-face" onDismiss={onDismiss} onKeyDown={(ev) => ev.key === "Enter" && start(false)}>
      <Head count={count} now={free.length} title={`Restart ${plural(count, "Agent session", "Agent sessions")}?`} busy={!plan}>
        {!wrong && (plan ? `Each comes back in its conversation on ${harnessText(plan)}. Shells stay as they are.` : "booster looks at the sessions and at what is installed.")}
      </Head>
      {!wrong && <Rows held={held} ready={free} />}
      <Foot fault={wrong} held={held.length > 0}>
        <button tabIndex={-1} className="act" type="button" onClick={onDismiss}>
          Not now
          <kbd>Esc</kbd>
        </button>
        {held.length > 0 && (
          <button tabIndex={-1} className="act red" type="button" disabled={!ready} onClick={() => start(true)}>
            Restart all now
          </button>
        )}
        <button tabIndex={-1} className="act first" type="button" disabled={!ready} onClick={() => start(false)}>
          Restart
          <kbd>Enter</kbd>
        </button>
      </Foot>
    </KeyBox>
  );
}

function Due({ core, due, onDismiss }: { core: Props["core"]; due: RestartRow[]; onDismiss(): void }) {
  const { failed, busy, run } = useRun();
  return (
    <KeyBox label="The restart of the Agent sessions" className="restart-face" onDismiss={onDismiss} onKeyDown={(ev) => ev.key === "Enter" && onDismiss()}>
      <Head count={due.length} now={0} title={`${plural(due.length, "session still waits", "sessions still wait")} for the restart`}>
        Each comes back in its conversation, once it can.
      </Head>
      <Rows held={due} ready={[]} />
      <Foot fault={failed} held>
        <button tabIndex={-1} className="act" type="button" disabled={busy} onClick={() => run(core.keepAgents(), onDismiss)}>
          Leave them as they are
        </button>
        <button tabIndex={-1} className="act red" type="button" disabled={busy} onClick={() => run(core.restartAgents(true))}>
          Restart them now
        </button>
        <button tabIndex={-1} className="act first" type="button" onClick={onDismiss}>
          Close
          <kbd>Esc</kbd>
        </button>
      </Foot>
    </KeyBox>
  );
}

const ringSize = 84;
const ringLine = 5;

/** The question beside a ring with a part for each session: lit for one that restarts at once. */
function Head({ count, now, title, busy, children }: { count: number; now: number; title: string; busy?: boolean; children: ReactNode }) {
  return (
    <header>
      <span className="ring" aria-hidden="true">
        <svg viewBox={`0 0 ${ringSize} ${ringSize}`}>
          {ringParts(count, ringSize, ringLine).map((d, i) => (
            <path key={i} d={d} className={i < now ? "now" : undefined} style={{ transitionDelay: `${i * 24}ms` }} />
          ))}
        </svg>
        <b>{count}</b>
      </span>
      <div role="status" aria-busy={busy}>
        <h2>{title}</h2>
        <p>{children}</p>
      </div>
    </header>
  );
}

function Rows({ held, ready }: { held: RestartRow[]; ready: RestartRow[] }) {
  if (held.length + ready.length === 0) return null;
  return (
    <div className="restart-rows">
      <Group title="At once" rows={ready} />
      <Group title="Later, so that nothing is lost" rows={held} />
    </div>
  );
}

function Group({ title, rows }: { title: string; rows: RestartRow[] }) {
  if (rows.length === 0) return null;
  return (
    <section>
      <h3>
        {title} <span>{rows.length}</span>
      </h3>
      <ul>
        {rows.map((r) => (
          <li key={r.id}>
            <StateMark state={r.state} bare />
            <span className="name">{r.name}</span>
            {r.when && <span className="when">{r.when}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What went wrong, or what a restart of all of them now costs, and the ways on. */
function Foot({ fault, held, children }: { fault: string; held: boolean; children: ReactNode }) {
  return (
    <footer className="take" onMouseDown={keepFocus}>
      {fault ? (
        <span className="fault" role="alert">
          {fault}
        </span>
      ) : (
        <span>{held && "A restart now cuts off a turn where it is, ends background tasks and planned wakeups, and loses text that is not sent. Prompts that wait are kept."}</span>
      )}
      {children}
    </footer>
  );
}

function useRestartPlan(core: Props["core"]) {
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
