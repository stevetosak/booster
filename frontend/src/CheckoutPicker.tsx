import { Bot, ChevronDown, FolderGit2, GitBranch, Search } from "lucide-react";
import { Fragment, useRef, useState } from "react";
import type { CheckoutRow } from "./crew";
import { keepFocus } from "./input";
import { matchItems } from "./match";
import { Anchored, Marked, moved, useSelectedInView, type Point } from "./popup";
import { ProjectMark } from "./ProjectMark";

/** Where the button that names the checkout is, for the list that drops from it. */
export const pickerClass = "checkout-btn";

/** The button before the code room's tabs: the checkout on the screen, and the way to another one. */
export function CheckoutButton({ name, dir, open, onOpen }: { name: string; dir: string; open: boolean; onOpen(): void }) {
  return (
    <button className={`btn ${pickerClass}`} type="button" aria-haspopup="dialog" aria-expanded={open} title={`${dir}\nShow another checkout`} onMouseDown={keepFocus} onClick={onOpen}>
      <FolderGit2 />
      <span className="name">{name}</span>
      <ChevronDown />
    </button>
  );
}

interface Props {
  /** The point under the button. */
  at: Point;
  /** Whose checkouts they are. */
  of: string;
  rows: CheckoutRow[];
  /** The folder of the checkout on the screen. */
  shown: string;
  onPick(row: CheckoutRow): void;
  onDismiss(): void;
}

/**
 * The checkouts that the code room can show: each repository of the Agent with
 * its main checkout and its worktrees, found by typing. The one on the screen
 * is selected first.
 */
export function CheckoutPicker({ at, of, rows, shown, onPick, onDismiss }: Props) {
  const [query, setQuery] = useState("");
  /** The selected row; null until the keys or the pointer move it. */
  const [selected, setSelected] = useState<number | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const found = matchItems(rows, query, (r) => ({ label: r.branch, description: r.project }));
  // The matches stay under their repository: the best one's comes first.
  const projects = [...new Set(found.map((m) => m.item.project))];
  const all = projects.flatMap((p) => found.filter((m) => m.item.project === p));
  const first = query.trim() ? 0 : Math.max(0, all.findIndex((m) => m.item.dir === shown));
  const sel = Math.min(selected ?? first, all.length - 1);
  useSelectedInView(list, sel);
  const pick = (i: number) => all[i] && onPick(all[i].item);
  return (
    <Anchored
      label={`The checkouts of ${of}`}
      at={at}
      className="checkouts"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        const next = moved(ev, sel, all.length, "ArrowUp", "ArrowDown");
        if (next !== null) setSelected(next);
        else if (ev.key === "Enter") pick(sel);
      }}
    >
      <label className="field small">
        <Search />
        <span className="visually-hidden">Checkout</span>
        <input
          value={query}
          placeholder={`A checkout of ${of}`}
          spellCheck={false}
          autoComplete="off"
          onChange={(ev) => {
            setQuery(ev.target.value);
            setSelected(null);
          }}
        />
      </label>
      <div className="results" ref={list} onMouseDown={keepFocus}>
        {all.map((m, i) => (
          <Fragment key={m.item.dir}>
            {m.item.project !== all[i - 1]?.item.project && (
              <h3>
                <ProjectMark project={m.item.project} named />
                {m.item.project}
              </h3>
            )}
            <button type="button" tabIndex={-1} className="row" title={m.item.dir} aria-current={i === sel} onMouseMove={() => setSelected(i)} onClick={() => pick(i)}>
              <GitBranch />
              <span className="name">
                <Marked text={m.item.branch} marks={m.label} />
              </span>
              <span className="end">
                {m.item.agents > 0 && (
                  <span className="agents" title={m.item.agents === 1 ? "An agent runs here" : `${m.item.agents} agents run here`}>
                    <Bot />
                    {m.item.agents}
                  </span>
                )}
                {m.item.dir === shown && <span>shown</span>}
              </span>
            </button>
          </Fragment>
        ))}
        {all.length === 0 && <p className="nothing">No checkout has this name.</p>}
      </div>
    </Anchored>
  );
}
