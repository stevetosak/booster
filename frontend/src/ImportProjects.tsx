import { Bot, Folder, FolderGit2, FolderInput, Square, SquareCheck, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { shortPaths } from "./AddProject";
import type { AgentChange, Core, ImportPlan } from "./core";
import { typingPause, useFolders } from "./FolderField";
import { firstText, startDir } from "./folders";
import { canTick, importRows, noResult, pickedIn, resultText, toggled, withAgent, withReport, type ImportRow } from "./importRepositories";
import { keepFocus, takeKey } from "./input";
import { isKey, keyOf } from "./keys";
import { shortDir } from "./model";
import { plural } from "./overview";
import { moved, Overlay, useSelectedInView } from "./popup";
import { useKalfa } from "./useKalfa";

interface Props {
  core: Pick<Core, "folders" | "recent" | "addProject" | "importPlan" | "importProjects" | "kalfa" | "makeAgent">;
  home: string;
  first: string;
  onAdded(names: string[]): void;
  onAgent(change: AgentChange): void;
  onDismiss(): void;
}

export function ImportProjects({ core, home, first, onAdded, onAgent, onDismiss }: Props) {
  const folders = useFolders(core, home, first, true);
  const [at, setAt] = useState(-1);
  const [ticked, setTicked] = useState<readonly string[]>([]);
  const [agents, setAgents] = useState<readonly string[]>([]);
  const kalfa = useKalfa(core);
  const [result, setResult] = useState(noResult);
  const [fault, setFault] = useState("");
  const [busy, setBusy] = useState(false);
  const [reads, setReads] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const typed = folders.typed.trim();
  const target = /^[~/]/.test(typed) ? startDir(typed, home) : "";
  const { plan, error, current } = useImportPlan(core, target, reads);

  const picked = pickedIn(plan, ticked);
  const rows = importRows(plan, folders.found, kalfa?.stand === "ready" ? picked : []);
  const sel = Math.min(at, rows.length - 1);
  useSelectedInView(list, sel);
  const open = (plan?.repositories ?? []).filter(canTick).map((r) => r.dir);
  const all = open.length > 0 && picked.length === open.length;
  const ready = current && !busy && picked.length > 0;

  const type = (text: string) => {
    folders.type(text);
    setAt(-1);
    setFault("");
  };
  const tick = (row: ImportRow | undefined) => {
    if (row?.kind === "repository" && canTick(row.repository) && !busy) setTicked((t) => toggled(t, row.repository.dir));
  };
  const tickAgent = (dir: string) => !busy && setAgents((a) => toggled(a, dir));
  const act = (row: ImportRow | undefined) => (row?.kind === "folder" ? type(firstText(row.folder.dir, home)) : row?.kind === "agent" ? tickAgent(row.repository.dir) : tick(row));
  const add = async () => {
    if (!ready || !plan) return;
    setBusy(true);
    setFault("");
    try {
      const report = await core.importProjects(plan.dir, picked);
      setResult((r) => withReport(r, report));
      setTicked([]);
      setReads((n) => n + 1);
      if (report.added.length > 0) onAdded(report.added.map((p) => p.name));
      for (const p of report.added.filter((p) => agents.includes(p.dir))) {
        const answer = await core.makeAgent(p.name).catch(messageOf);
        setResult((r) => withAgent(r, p.name, answer));
        if (typeof answer !== "string" && answer.written) onAgent(answer);
      }
      setAgents([]);
    } catch (e) {
      setFault(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  const onKeyDown = (ev: KeyboardEvent) => {
    const next = moved(ev, sel + 1, rows.length + 1, "ArrowUp", "ArrowDown");
    if (next !== null) return setAt(next - 1);
    if (isKey(ev, "tick")) {
      takeKey(ev);
      return rows[sel]?.kind === "agent" ? act(rows[sel]) : tick(rows[sel]);
    }
    if (ev.key !== "Enter" || ev.repeat) return;
    const button = ev.target instanceof HTMLElement && ev.target.closest("button");
    if (button) button.click();
    else if (picked.length > 0) void add();
    else if (rows[sel]) act(rows[sel]);
    else if (result.added.length > 0) onDismiss();
  };

  const said = resultText(result);
  const firstFolder = rows.findIndex((r) => r.kind === "folder");
  const none = current && plan?.repositories.length === 0;
  return (
    <Overlay label="Import Projects" className="popup narrow import-projects" onDismiss={onDismiss} onKeyDown={onKeyDown}>
      <div className="head">
        <FolderInput />
        <strong>Import Projects</strong>
      </div>
      <label className="field">
        <Folder />
        <span className="visually-hidden">The folder that holds your repositories</span>
        <input value={folders.typed} spellCheck={false} autoComplete="off" placeholder="The folder that holds your repositories, as ~/code" onChange={(ev) => type(ev.target.value)} />
      </label>
      <p className="import-says" role="status" aria-busy={busy}>
        {said || (target ? "Tick the repositories that become Projects. Nothing is added before you say so." : "A folder starts with / or ~.")}
      </p>
      {fault && (
        <p className="import-why">
          <TriangleAlert />
          <span>{shortPaths(fault, home)}</span>
        </p>
      )}
      {result.said.map((text) => (
        <p key={text} className="import-why" role="status">
          <TriangleAlert />
          <span>{shortPaths(text, home)}</span>
        </p>
      ))}
      <div className={current || !target ? "results" : "results stale"} ref={list} onMouseDown={keepFocus}>
        {plan && plan.repositories.length > 0 && (
          <div className="import-title">
            <h3>Repositories in {shortDir(plan.dir, home)}</h3>
            {open.length > 0 && (
              <button type="button" className="btn sm" disabled={busy} onClick={() => setTicked(all ? [] : open)}>
                {all ? "Untick all" : `Tick all ${open.length}`}
              </button>
            )}
          </div>
        )}
        {none && <p className="nothing">No git repository lies directly in {shortDir(plan.dir, home)}. Pick the folder above your repositories.</p>}
        {current && error && folders.found.length === 0 && <p className="nothing error">{shortPaths(error, home)}</p>}
        {rows.map((row, i) =>
          row.kind === "repository" ? (
            <Repository key={row.repository.dir} row={row} selected={i === sel} ticked={picked.includes(row.repository.dir)} failed={result.failed[row.repository.dir]} home={home} onClick={() => (setAt(i), tick(row))} />
          ) : row.kind === "agent" ? (
            <WithAgent key={`agent ${row.repository.dir}`} name={row.repository.name} selected={i === sel} ticked={agents.includes(row.repository.dir)} onClick={() => (setAt(i), act(row))} />
          ) : (
            <div key={row.folder.dir}>
              {i === firstFolder && <h3>Other folders</h3>}
              <button type="button" tabIndex={-1} className="row" aria-current={i === sel} onClick={() => act(row)}>
                <Folder />
                <span className="name">{row.folder.label}</span>
              </button>
            </div>
          ),
        )}
      </div>
      {rows.some((r) => r.kind === "agent") && <p className="import-hint">An Agent keeps one repository: a main session that you talk to. kalfa names it after the repository; with its sync on, your other machines get it too.</p>}
      {kalfa?.stand === "old" && picked.length > 0 && <p className="import-hint">To make Agents here, kalfa needs an update: Set up booster says how.</p>}
      <div className="import-acts" onMouseDown={keepFocus}>
        {result.added.length > 0 && picked.length === 0 ? (
          <button type="button" className="btn primary" onClick={onDismiss}>
            Done
          </button>
        ) : (
          <button type="button" className="btn primary" disabled={!ready} onClick={() => void add()}>
            {picked.length > 0 ? `Add ${plural(picked.length, "Project", "Projects")}` : "Add Projects"}
          </button>
        )}
      </div>
      <footer>
        {ready ? <span>Enter adds {picked.length}</span> : rows[sel]?.kind === "folder" ? <span>Enter opens the folder</span> : null}
        <span>{keyOf("tick")} ticks</span>
        <span>Up and Down pick a row</span>
        <span>Esc closes</span>
      </footer>
    </Overlay>
  );
}

interface RepositoryProps {
  row: Extract<ImportRow, { kind: "repository" }>;
  selected: boolean;
  ticked: boolean;
  failed?: string;
  home: string;
  onClick(): void;
}

function Repository({ row: { repository: r }, selected, ticked, failed, home, onClick }: RepositoryProps) {
  const why = failed ?? r.refused;
  const Box = ticked ? SquareCheck : Square;
  return (
    <>
      <button type="button" tabIndex={-1} className="row" role="checkbox" aria-checked={ticked} aria-disabled={!canTick(r) || undefined} aria-current={selected} title={r.dir} onClick={onClick}>
        {canTick(r) ? <Box /> : <FolderGit2 />}
        <span className="name">{r.name}</span>
        <span className="where end">{r.project ? `the Project ${r.project} already` : why ? "not added" : ""}</span>
      </button>
      {why && !r.project && <p className="row-more failed">{shortPaths(why, home)}</p>}
    </>
  );
}

function WithAgent({ name, selected, ticked, onClick }: { name: string; selected: boolean; ticked: boolean; onClick(): void }) {
  const Box = ticked ? SquareCheck : Square;
  return (
    <button type="button" tabIndex={-1} className="row with-agent" role="checkbox" aria-checked={ticked} aria-current={selected} aria-label={`Make ${name} an Agent too`} onClick={onClick}>
      <Box />
      <span className="name">Make it an Agent too</span>
      <Bot />
    </button>
  );
}

function useImportPlan(core: Props["core"], dir: string, reads: number): { plan?: ImportPlan; error?: string; current: boolean } {
  const [got, setGot] = useState<{ of: string; plan?: ImportPlan; error?: string } | null>(null);
  const of = dir && JSON.stringify([dir, reads]);
  useEffect(() => {
    if (!of) return setGot(null);
    const stop = new AbortController();
    const timer = setTimeout(() => {
      core.importPlan(dir, stop.signal).then(
        (plan) => setGot({ of, plan }),
        (e: unknown) => !stop.signal.aborted && setGot({ of, error: messageOf(e) }),
      );
    }, typingPause);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [core, dir, of]);
  return { plan: got?.plan, error: got?.error, current: !!of && got?.of === of };
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
