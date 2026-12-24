import { Globe, Lock } from "lucide-react";
import { useEffect, useState, type KeyboardEvent } from "react";
import type { Core, GitHubRepositories } from "./core";
import { shortDir } from "./model";
import { repositoryRows } from "./newAgentPlace";
import { dayTime } from "./overview";
import { Marked, moved } from "./popup";
import { messageOf } from "./usePlan";

/** The person's repositories on GitHub under the field that asks for one: those with the typed text in their name, and the one that the arrows chose, which the field then shows. */
export function useRepositories(core: Pick<Core, "gitHubRepositories">, on: boolean, value: string, onType: (value: string) => void) {
  const [mine, setMine] = useState<GitHubRepositories | null>(null);
  const [typed, setTyped] = useState(value);
  const [at, setAt] = useState(-1);
  useEffect(() => {
    if (!on) return;
    const stop = new AbortController();
    core.gitHubRepositories(stop.signal).then(
      (got) => !stop.signal.aborted && setMine(got),
      (e: unknown) => !stop.signal.aborted && setMine({ repositories: [], fault: messageOf(e) }),
    );
    return () => stop.abort();
  }, [core, on]);
  const rows = repositoryRows(typed, mine?.repositories ?? []);
  const select = (i: number) => {
    setAt(i);
    onType(i < 0 ? typed : rows[i].name);
  };
  return {
    rows,
    at,
    fault: mine?.fault,
    asks: !mine,
    /** The one that the typed text names is alone. */
    named: rows.length === 1 && rows[0].name === value,
    select,
    type(text: string) {
      setTyped(text);
      setAt(-1);
      onType(text);
    },
    key(ev: KeyboardEvent) {
      const next = moved(ev, at + 1, rows.length + 1, "ArrowUp", "ArrowDown");
      if (next !== null) select(next - 1);
    },
  };
}

interface Props {
  repositories: ReturnType<typeof useRepositories>;
  home: string;
  now: Date;
  onSelect(i: number): void;
}

/** The list of these repositories: whether each is private, and where it is here or when it was pushed to. */
export function RepositoryRows({ repositories: { rows, at, fault, asks }, home, now, onSelect }: Props) {
  return (
    <>
      {asks && <p className="nothing">Asks GitHub for your repositories</p>}
      {fault && <p className="nothing">{fault}</p>}
      {rows.length > 0 && <h3>Yours on GitHub</h3>}
      {rows.map((r, i) => (
        <button key={r.name} type="button" tabIndex={-1} className="row" aria-current={i === at} title={r.private ? "Private" : "Public"} onClick={() => onSelect(i)}>
          {r.private ? <Lock /> : <Globe />}
          <span className="name path">
            <bdi>
              <Marked text={r.name} marks={r.marks} />
            </bdi>
          </span>
          <span className="where end">{r.dir ? `here as ${shortDir(r.dir, home)}` : r.pushed ? `pushed ${dayTime(r.pushed, now)}` : ""}</span>
        </button>
      ))}
    </>
  );
}
