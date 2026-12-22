import { Check, Circle, TriangleAlert } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";
import { shortPaths } from "./AddProject";
import { Fault, kalfaLacks } from "./AgentDialogs";
import type { AgentChange, Core, NewAgentOutcome, NewAgentPlan, NewAgentStep, SessionInfo, Size } from "./core";
import { FolderLine, useFolders } from "./FolderField";
import { startDir } from "./folders";
import { keepFocus } from "./input";
import { agentGives, agentName, agentNameForm, refusalText } from "./kalfa";
import { isKey, keyOf } from "./keys";
import { Overlay, useSelectedInView } from "./popup";
import { useKalfa } from "./useKalfa";
import { messageOf, usePlan } from "./usePlan";

interface Props {
  core: Pick<Core, "folders" | "recent" | "addProject" | "kalfa" | "newAgentPlan" | "newAgent">;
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

export function NewAgent({ core, home, first, now, size, onAgent, onMade, onSetup, onDismiss }: Props) {
  const kalfa = useKalfa(core);
  const folders = useFolders(core, home, first, true);
  const list = useRef<HTMLDivElement>(null);
  useSelectedInView(list, folders.at);
  const words = useRef<HTMLTextAreaElement>(null);
  const [about, setAbout] = useState("");
  const [typedName, setTypedName] = useState<string | null>(null);
  const [tried, setTried] = useState<Tried | null>(null);
  const [busy, setBusy] = useState(false);

  const typed = folders.text.trim();
  const dir = /^[~/]/.test(typed) && typed !== first ? startDir(typed, home) : "";
  const wrong = typedName !== null && !agentName.test(typedName);
  const of = JSON.stringify([dir, typedName ?? ""]);
  const cannot = kalfa !== null && kalfa.stand !== "ready";
  const asked = usePlan(!dir || wrong || cannot ? null : of, (signal) => core.newAgentPlan(dir, typedName ?? "", signal));
  const last = tried?.of === of ? tried : null;
  const plan = last?.plan ?? asked.plan;
  const current = !!last || asked.current;
  const refused = current ? plan?.refused : undefined;
  const name = plan?.owned ? plan.name : (typedName ?? plan?.name ?? "");
  const ready = current && !busy && !wrong && !!plan && !refused;

  const make = () => {
    if (!ready) return;
    setBusy(true);
    core
      .newAgent({ dir, name: typedName ?? "", about, shown: plan.steps }, size())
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
    else if (ev.target instanceof HTMLInputElement && ev.target.name === "folder") {
      if (ev.key === "Enter") words.current?.focus();
      else if (ev.key === "ArrowUp" || ev.key === "ArrowDown") folders.key(ev);
    } else if (ev.key === "Enter" && ev.target instanceof HTMLInputElement) make();
  };

  const listed = [...folders.found, ...folders.used];
  const rows = listed.length === 1 && listed[0].label === typed ? [] : listed;
  const short = (text: string) => shortPaths(text, home);
  const says = plan && yesOf(plan, !!last?.failed);
  return (
    <Overlay label="New Agent" className="dialog agent-dialog new-agent" onDismiss={busy ? () => {} : onDismiss} onKeyDown={onKeyDown}>
      <h3>New Agent</h3>
      <p>{agentGives}</p>
      {cannot ? (
        <Fault>{kalfaLacks(kalfa)}</Fault>
      ) : (
        <div className="new-agent-body">
          <div className="new-agent-fields">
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
            <label>
              <span>Its name</span>
              <input name="name" value={name} spellCheck={false} autoComplete="off" readOnly={busy || plan?.owned} aria-invalid={wrong || refused?.field === "name"} placeholder="As its folder" onChange={(ev) => setTypedName(ev.target.value.trim())} />
            </label>
            {!plan?.lives && (
              <label>
                <span>What is it for? It gets this as its first prompt</span>
                <textarea ref={words} value={about} rows={5} maxLength={5000} spellCheck readOnly={busy} placeholder="In your words: what it makes or keeps, and for whom. Empty, it starts with no prompt." onChange={(ev) => setAbout(ev.target.value)} />
              </label>
            )}
          </div>
          <div className="new-agent-plan">
            <h4>What your yes does</h4>
            <div className={current || !dir ? "agent-plan" : "agent-plan stale"} role="status" aria-busy={busy || (!!dir && !current && !wrong)}>
              {!dir && <p className="hint">Type the name of a new folder after {short(first)}, or pick a folder with Up and Down. What will be done stands here before you say yes.</p>}
              {wrong && <Fault>{agentNameForm}</Fault>}
              {refused && <Fault>{short(refused.field === "name" ? refusalText({ reason: refused.reason ?? "", message: refused.says }, name) : refused.says)}</Fault>}
              {!wrong && asked.current && asked.error && !last && <Fault>{short(asked.error)}</Fault>}
              {dir && plan && plan.steps.length > 0 && (
                <ol className={busy ? "new-steps busy" : "new-steps"}>
                  {plan.steps.map((s) => (
                    <StepLine key={s.id} step={s} why={last?.failed === s.id ? short(last.why ?? "") : ""} short={short} />
                  ))}
                </ol>
              )}
              {last?.why && !last.failed && !refused && <Fault>{short(last.why)}</Fault>}
            </div>
          </div>
        </div>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn" disabled={busy} onClick={onDismiss}>
          Not now (Esc)
        </button>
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

function StepLine({ step, why, short }: { step: NewAgentStep; why: string; short(text: string): string }) {
  const Mark = why ? TriangleAlert : step.done ? Check : Circle;
  return (
    <li className={why ? "failed" : step.done ? "done" : undefined}>
      <Mark />
      <span>
        <span className="visually-hidden">{why ? "Stopped: " : step.done ? "Done: " : "To do: "}</span>
        {short(step.says)}
        {step.notes.map((n) => (
          <i key={n}>{short(n)}</i>
        ))}
        {why && <strong role="alert">{why}</strong>}
      </span>
    </li>
  );
}
