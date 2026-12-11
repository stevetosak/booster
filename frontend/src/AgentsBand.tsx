import { threadCount, type AgentsBand as Band } from "./agents";
import { StateMark } from "./StateMark";

/**
 * The Agents band of the Board: a head per kalfa Agent with its sessions as
 * marks, then every live request thread once, with its route and whose move
 * it is. Amber marks only what waits for the Operator.
 */
export function AgentsBand({ band, onShow }: { band: Band; onShow(session: string): void }) {
  return (
    <div className="agents-band">
      <div className="ag-strip">
        {band.heads.map((h) => (
          <section key={h.name} className={h.yours ? "ag-head yours" : "ag-head"} aria-label={`The Agent ${h.name}`}>
            <div className="top">
              <span className="ag-name">{h.name}</span>
              <span className="ag-meta">{threadCount(h.threads)}</span>
            </div>
            <span className="ag-meta">{h.meta}</span>
            <div className="marks">
              {h.marks.map((m) => (
                <button key={m.session.id} className="mk" type="button" title={m.tip ? `${m.tip}\nGo to the session` : "Go to the session"} onClick={() => onShow(m.session.id)}>
                  <StateMark state={m.state} />
                  {m.role && <b>{m.role}</b>}
                  {m.place}
                </button>
              ))}
              {h.marks.length === 0 && <span className="ag-none">no session</span>}
            </div>
          </section>
        ))}
      </div>
      <div className="ag-threads">
        <p className="ag-sub">Threads</p>
        {band.lines.length === 0 && <p className="ag-none">No live request thread.</p>}
        {band.lines.map((l) => (
          <button
            key={l.thread.id}
            className={l.yours ? "ag-row thr yours" : "ag-row thr"}
            type="button"
            disabled={!l.target}
            title={[l.thread.summary, l.thread.id, l.target ? "Go to the session whose move it is" : "No live session has the move"].join("\n")}
            onClick={() => l.target && onShow(l.target.id)}
          >
            <span className="route">
              {l.thread.from.agent}
              <i>→</i>
              {l.thread.to}
            </span>
            <span className="tt">{l.thread.summary}</span>
            <span className={l.yours ? "ag-pill yours" : "ag-pill"}>{l.status}</span>
            <span className="last">{l.last}</span>
            <span className="when">{l.age}</span>
          </button>
        ))}
      </div>
      {band.faults.map((f) => (
        <p className="fault" key={f}>
          {f}
        </p>
      ))}
    </div>
  );
}
