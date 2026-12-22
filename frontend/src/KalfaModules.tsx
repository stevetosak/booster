import { RefreshCw, SlidersHorizontal } from "lucide-react";
import { useId, useState } from "react";
import type { Harness, KalfaModule, KalfaState, ModuleChange } from "./core";
import { changesOf, harnessName, inOrder, isCore, isOn, moduleGives, moduleSays, waitingInstall } from "./kalfa";
import { plural } from "./overview";
import type { SetupActions } from "./SetupPage";
import { CommandLine, primary } from "./SetupParts";

type Ways = Pick<SetupActions, "planModule" | "switchModule" | "installKalfa" | "onCopy" | "onLook">;

export function KalfaModules({ of, now, looking, ...ways }: { of: KalfaState; now: boolean; looking: boolean } & Ways) {
  const { modules, unknown, harnesses, fault } = of;
  if (fault)
    return (
      <>
        <p className="setup-why">kalfa's Modules cannot be read: {fault}</p>
        <div className="setup-acts">
          <button type="button" className="btn" aria-busy={looking} onClick={ways.onLook}>
            <RefreshCw />
            Look again
          </button>
        </div>
      </>
    );
  return (
    <>
      <ul className="setup-modules">
        {inOrder(modules).map((m) => (
          <Module key={m.name} of={m} {...ways} />
        ))}
      </ul>
      {unknown.length > 0 && (
        <p className="setup-hint">
          kalfa's settings also name {unknown.map((u) => u.name).join(", ")}, which {unknown.length === 1 ? "is no Module" : "are no Modules"} on this machine.
        </p>
      )}
      {harnesses.map((h) => h.problem && <p key={h.name} className="setup-why">{`The settings of ${harnessName(h.name)} cannot be read: ${h.problem}`}</p>)}
      <Install harnesses={waitingInstall(harnesses)} now={now} installKalfa={ways.installKalfa} />
    </>
  );
}

function Module({ of: m, planModule, switchModule, onCopy }: { of: KalfaModule } & Ways) {
  const title = useId();
  const [plan, setPlan] = useState<ModuleChange | null>(null);
  const [fault, setFault] = useState("");
  const [busy, setBusy] = useState(false);
  const on = isOn(m);
  const run = (ask: Promise<ModuleChange>, then: (change: ModuleChange) => void) => {
    setBusy(true);
    setFault("");
    ask
      .then(
        (change) => (change.refused ? setFault(change.refused.message) : then(change)),
        (e: unknown) => setFault(messageOf(e)),
      )
      .finally(() => setBusy(false));
  };
  const word = on ? "off" : "on";
  return (
    <li>
      {isCore(m) ? <span /> : <button type="button" className="setup-switch" role="switch" aria-checked={on} aria-labelledby={title} disabled={busy || (!!m.problem && !on)} onClick={() => (plan ? setPlan(null) : run(planModule(m.name, !on), setPlan))} />}
      <div>
        <p className="setup-tool">
          <strong id={title}>{m.name}</strong>
          <span>{moduleSays(m)}</span>
        </p>
        <p className="setup-gives">{m.advice?.recommended && !m.default ? `kalfa recommends it. ${m.advice.why}` : moduleGives(m)}</p>
        {m.advice && !m.advice.recommended && !m.default && <p className="setup-hint">{m.advice.why}</p>}
        {m.problem && <p className="setup-why">{m.problem}</p>}
        {on && m.setup && !m.setup.done && (
          <>
            <p className="setup-gives">It is on and does nothing yet: it needs a setup of its own first. Run this in a shell; it asks what it needs.</p>
            <CommandLine label={`Copy the command that sets up ${m.name}`} command={m.setup.command} onCopy={onCopy} />
          </>
        )}
        {plan && (
          <div className="setup-ask" role="group" aria-label={`Turn ${m.name} ${word}`}>
            <p>
              This turns {m.name} {word} for this machine, in {plan.settings}.
            </p>
            {plan.notes.map((n) => (
              <p key={n}>{n}</p>
            ))}
            <div className="setup-acts">
              <button type="button" className="btn primary sm" autoFocus disabled={busy} onClick={() => run(switchModule(m.name, !on), () => setPlan(null))}>
                Turn it {word}
              </button>
              <button type="button" className="btn sm" onClick={() => setPlan(null)}>
                Leave it {on ? "on" : "off"}
              </button>
            </div>
          </div>
        )}
        {fault && (
          <p className="setup-why" role="alert">
            {fault}
          </p>
        )}
      </div>
    </li>
  );
}

function Install({ harnesses, now, installKalfa }: { harnesses: Harness[]; now: boolean } & Pick<Ways, "installKalfa">) {
  const [fault, setFault] = useState("");
  const [busy, setBusy] = useState(false);
  const count = harnesses.reduce((n, h) => n + h.changes.length, 0);
  const install = () => {
    setBusy(true);
    setFault("");
    installKalfa(harnesses)
      .catch((e: unknown) => setFault(messageOf(e)))
      .finally(() => setBusy(false));
  };
  return (
    <>
      {count > 0 && (
        <div className="setup-ask" role="group" aria-label="Put kalfa into the settings of your coding agents">
          <p>kalfa is not up to date in the settings of your coding agents. These changes put it there, and the sessions that start after them have it:</p>
          {harnesses.map((h) => (
            <Changes key={h.name} of={h} />
          ))}
          <div className="setup-acts">
            <button type="button" className={`${primary(now)} sm`} disabled={busy} aria-busy={busy} onClick={install}>
              <SlidersHorizontal />
              {busy ? "kalfa writes them…" : `Make ${plural(count, "this change", "these changes").replace(/^\d+ /, "")}`}
            </button>
          </div>
        </div>
      )}
      {fault && (
        <p className="setup-why" role="alert">
          {fault}
        </p>
      )}
    </>
  );
}

function Changes({ of: h }: { of: Harness }) {
  const { plain, approvals, text } = changesOf(h);
  return (
    <>
      <p>
        <strong>{harnessName(h.name)}</strong>, {h.settings}
      </p>
      {plain.length > 0 && (
        <ul>
          {plain.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      )}
      {approvals.length > 0 && (
        <details>
          <summary>{text}</summary>
          <ul>
            {approvals.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
