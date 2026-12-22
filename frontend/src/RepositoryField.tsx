import { Globe, Lock } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Core, GitHubRepositories } from "./core";
import { keepFocus } from "./input";
import { shortDir } from "./model";
import { repositoryRows } from "./newAgentPlace";
import { dayTime } from "./overview";
import { Marked, moved, useSelectedInView } from "./popup";
import { messageOf } from "./usePlan";

interface Props {
  core: Pick<Core, "gitHubRepositories">;
  home: string;
  now: Date;
  value: string;
  readOnly: boolean;
  invalid: boolean;
  onType(value: string): void;
}

export function RepositoryField({ core, home, now, value, readOnly, invalid, onType }: Props) {
  const [mine, setMine] = useState<GitHubRepositories | null>(null);
  const [typed, setTyped] = useState(value);
  const [at, setAt] = useState(-1);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const stop = new AbortController();
    core.gitHubRepositories(stop.signal).then(
      (got) => !stop.signal.aborted && setMine(got),
      (e: unknown) => !stop.signal.aborted && setMine({ repositories: [], fault: messageOf(e) }),
    );
    return () => stop.abort();
  }, [core]);
  useSelectedInView(list, at);
  const rows = repositoryRows(typed, mine?.repositories ?? []);
  const open = !readOnly && !(rows.length === 1 && rows[0].name === value);
  const choose = (i: number) => {
    setAt(i);
    onType(i < 0 ? typed : rows[i].name);
  };
  const onKeyDown = (ev: KeyboardEvent) => {
    const next = moved(ev, at + 1, rows.length + 1, "ArrowUp", "ArrowDown");
    if (next !== null) choose(next - 1);
  };
  return (
    <div className="folder-field">
      <label>
        <span>Its repository: find one of yours, or paste an address</span>
        <input
          data-first
          name="from"
          value={value}
          placeholder="owner/name"
          spellCheck={false}
          autoComplete="off"
          readOnly={readOnly}
          aria-invalid={invalid}
          onKeyDown={onKeyDown}
          onChange={(ev) => {
            setTyped(ev.target.value);
            setAt(-1);
            onType(ev.target.value);
          }}
        />
      </label>
      {open && (rows.length > 0 || mine?.fault || !mine) && (
        <div className="folder-rows results" ref={list} onMouseDown={keepFocus} aria-busy={!mine}>
          {!mine && <p className="nothing">Asks GitHub for your repositories</p>}
          {mine?.fault && <p className="nothing">{mine.fault}</p>}
          {rows.map((r, i) => (
            <button key={r.name} type="button" tabIndex={-1} className="row" aria-current={i === at} title={r.private ? "Private" : "Public"} onClick={() => choose(i)}>
              {r.private ? <Lock /> : <Globe />}
              <span className="name path">
                <bdi>
                  <Marked text={r.name} marks={r.marks} />
                </bdi>
              </span>
              <span className="where end">{r.dir ? `here as ${shortDir(r.dir, home)}` : r.pushed ? `pushed ${dayTime(r.pushed, now)}` : ""}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
