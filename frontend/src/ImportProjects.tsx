import { Folder, FolderGit2 } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { shortPaths } from "./AddProject";
import { Fault } from "./AgentDialogs";
import type { AgentChange, Core, ImportPlan, Importable } from "./core";
import { typingPause, useFolders } from "./FolderField";
import { firstText, startDir } from "./folders";
import { canTick, hereAlready, importRows, noResult, pickedIn, resultText, toggled, withAgent, withReport, type ImportRow } from "./importRepositories";
import { keepFocus, takeKey } from "./input";
import { agentGives } from "./kalfa";
import { isKey, keyOf } from "./keys";
import { MarkTile, MarkTiles, movedInTiles, No, Tick } from "./MarkTiles";
import { shortDir } from "./model";
import { plural } from "./overview";
import { KeyBox } from "./popup";
import { MarkOf, ProjectMark } from "./ProjectMark";
import { Switch } from "./Switch";
import { useKalfa } from "./useKalfa";
import { messageOf } from "./usePlan";

interface Props {
  core: Pick<Core, "folders" | "recent" | "addProject" | "importPlan" | "importProjects" | "kalfa" | "makeAgent">;
  home: string;
  first: string;
  onAdded(names: string[]): void;
  onAgent(change: AgentChange): void;
  onDismiss(): void;
}

/**
 * Adds several repositories of one folder as Projects: each is a mark with no
 * colour yet, and a click or the key "tick" lights those that become one. Below
 * the marks stand the Projects that lie there already, the other folders to go
 * into, and one line for the chosen mark, with the switch that makes it an
 * Agent too. The path above them has the keys, and the arrows go from it into
 * the marks and back.
 */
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
  const choices = useRef<HTMLDivElement>(null);
  const tiles = useRef<HTMLDivElement>(null);
  const typed = folders.typed.trim();
  const target = /^[~/]/.test(typed) ? startDir(typed, home) : "";
  const { plan, error, current } = useImportPlan(core, target, reads);

  const picked = pickedIn(plan, ticked);
  const rows = importRows(plan, folders.found, result.added);
  const sel = Math.min(at, rows.length - 1);
  const chosen: ImportRow | undefined = rows[sel];
  const here = hereAlready(plan, result.added);
  const open = (plan?.repositories ?? []).filter(canTick).map((r) => r.dir);
  const all = open.length > 0 && picked.length === open.length;
  const ready = current && !busy && picked.length > 0;
  const alsoAgents = kalfa?.stand === "ready" ? picked.filter((dir) => agents.includes(dir)) : [];

  const type = (text: string) => {
    folders.type(text);
    setAt(-1);
    setFault("");
  };
  const tick = (row: ImportRow | undefined) => {
    if (row?.kind === "repository" && canTick(row.repository) && !busy) setTicked((t) => toggled(t, row.repository.dir));
  };
  const act = (row: ImportRow) => (row.kind === "folder" ? type(firstText(row.folder.dir, home)) : tick(row));
  const add = async () => {
    if (!ready || !plan) return;
    setBusy(true);
    setFault("");
    try {
      const report = await core.importProjects(plan.dir, picked);
      setResult((r) => withReport(r, report));
      setTicked([]);
      setAt(-1);
      setReads((n) => n + 1);
      if (report.added.length > 0) onAdded(report.added.map((p) => p.name));
      for (const p of report.added.filter((p) => alsoAgents.includes(p.dir))) {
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
  const isOver = result.added.length > 0 && picked.length === 0;
  const onKeyDown = (ev: KeyboardEvent) => {
    const next = movedInTiles(ev, choices.current, sel, true);
    if (next !== null) return setAt(next);
    if (isKey(ev, "tick")) {
      takeKey(ev);
      return tick(chosen);
    }
    if (ev.key !== "Enter" || ev.repeat) return;
    const button = ev.target instanceof HTMLElement && ev.target.closest("button");
    if (button) button.click();
    else if (picked.length > 0) void add();
    else if (chosen) act(chosen);
    else if (isOver) onDismiss();
  };

  const names = (dirs: readonly string[]) => dirs.map((dir) => plan?.repositories.find((r) => r.dir === dir)?.name ?? dir);
  const said = resultText(result);
  return (
    <KeyBox label="Import Projects" className="marks-face import-face" onDismiss={onDismiss} onKeyDown={onKeyDown}>
      <label className="field lit">
        <Folder />
        <span className="visually-hidden">The folder that holds your repositories</span>
        <input value={folders.typed} spellCheck={false} autoComplete="off" placeholder="The folder that holds your repositories" onChange={(ev) => type(ev.target.value)} />
        {open.length > 0 && (
          <button type="button" className="act" disabled={busy} onMouseDown={keepFocus} onClick={() => setTicked(all ? [] : open)}>
            {all ? "Untick all" : `Tick all ${open.length}`}
          </button>
        )}
      </label>
      <div ref={choices} className={current || !target ? "choices" : "choices stale"}>
        <MarkTiles tiles={tiles} at={sel}>
          {rows.map((row, i) => row.kind === "repository" && <Repository key={row.repository.dir} repository={row.repository} chosen={i === sel} ticked={picked.includes(row.repository.dir)} failed={!!result.failed[row.repository.dir]} onChoose={() => (setAt(i), tick(row))} />)}
        </MarkTiles>
        {here.length > 0 && (
          <p className="line">
            Here already
            {here.map((name) => (
              <span key={name}>
                <ProjectMark project={name} />
              </span>
            ))}
          </p>
        )}
        {rows.some((r) => r.kind === "folder") && (
          <div className="line" onMouseDown={keepFocus}>
            Other folders
            {rows.map(
              (row, i) =>
                row.kind === "folder" && (
                  <button key={row.folder.dir} type="button" tabIndex={-1} className="chip" aria-current={i === sel} onClick={() => act(row)}>
                    <Folder />
                    {row.folder.label.slice(row.folder.label.lastIndexOf("/") + 1)}
                  </button>
                ),
            )}
          </div>
        )}
      </div>
      {current && error && folders.found.length === 0 && <Fault>{shortPaths(error, home)}</Fault>}
      {current && plan && !rows.some((r) => r.kind === "repository") && (
        <p className="says">{here.length > 0 ? `Every repository in ${shortDir(plan.dir, home)} is a Project already.` : `No git repository lies directly in ${shortDir(plan.dir, home)}. Pick the folder above your repositories.`}</p>
      )}
      {[fault, ...result.said].filter(Boolean).map((text) => (
        <Fault key={text}>{shortPaths(text, home)}</Fault>
      ))}
      {rows.some((r) => r.kind === "repository") && (
        <div className="one" onMouseDown={keepFocus}>
          {!chosen && <span>{open.length > 0 ? "Tick the repositories that become Projects." : result.added.length > 0 ? "Nothing is left to add here." : "None of these can become a Project."}</span>}
          {chosen?.kind === "folder" && (
            <>
              <b>{chosen.folder.label}</b>
              <span>Enter opens the folder</span>
            </>
          )}
          {chosen?.kind === "repository" && (
            <>
              <b>{chosen.repository.name}</b>
              <Where repository={chosen.repository} failed={result.failed[chosen.repository.dir]} home={home} />
              {picked.includes(chosen.repository.dir) && kalfa?.stand === "ready" && (
                <Switch on={agents.includes(chosen.repository.dir)} disabled={busy} label={`Make ${chosen.repository.name} an Agent too`} onSwitch={() => setAgents((a) => toggled(a, chosen.repository.dir))}>
                  <span title={agentGives}>Make it an Agent too</span>
                </Switch>
              )}
            </>
          )}
        </div>
      )}
      <footer className="take" onMouseDown={keepFocus}>
        <span role="status" aria-busy={busy}>
          {!target ? "A folder starts with / or ~." : said || (alsoAgents.length > 0 ? `${names(alsoAgents).join(" and ")} ${alsoAgents.length === 1 ? "becomes an Agent" : "become Agents"} too. With kalfa's sync on, your other machines get ${alsoAgents.length === 1 ? "it" : "them"} too.` : `${keyOf("tick")} ticks. Nothing is added before you say so.`)}
          {kalfa?.stand === "old" && picked.length > 0 && " To make Agents here, kalfa needs an update: Set up booster says how."}
        </span>
        {isOver ? (
          <button type="button" className="act first" onClick={onDismiss}>
            Done<kbd>Enter</kbd>
          </button>
        ) : (
          <button type="button" className="act first" disabled={!ready} onClick={() => void add()}>
            {picked.length > 0 ? `Add ${plural(picked.length, "Project", "Projects")}` : "Add Projects"}
            <kbd>Enter</kbd>
          </button>
        )}
      </footer>
    </KeyBox>
  );
}

interface RepositoryProps {
  repository: Importable;
  chosen: boolean;
  ticked: boolean;
  /** It was not added at the last yes. */
  failed: boolean;
  onChoose(): void;
}

function Repository({ repository: r, chosen, ticked, failed, onChoose }: RepositoryProps) {
  return (
    <MarkTile
      mark={<MarkOf name={r.project ?? r.name} plain={FolderGit2} />}
      sign={ticked ? <Tick /> : (failed || r.refused) && <No />}
      name={r.name}
      chosen={chosen}
      look={r.project ? "here" : ticked ? "ticked" : r.refused ? "away" : undefined}
      title={r.dir}
      role="checkbox"
      aria-label={r.project ? `${r.name}, added` : r.name}
      aria-checked={ticked}
      aria-disabled={!canTick(r) || undefined}
      onChoose={onChoose}
    />
  );
}

/** Where a repository lies, or why it is no Project. */
function Where({ repository, failed, home }: { repository: Importable; failed?: string; home: string }) {
  const why = failed ?? repository.refused;
  return why ? <span className="not">Not added: {shortPaths(why, home)}</span> : <span>{shortDir(repository.dir, home)}</span>;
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
