import { ChevronDown, ChevronRight, File, LocateFixed } from "lucide-react";
import { treeRows, type CheckoutState } from "./code";
import { keepFocus } from "./input";
import { ViewFrame, type FrameOf } from "./Slots";
import { isDimmed } from "./written";
import { OrderBar, OrderButton, WrittenMark, type Writes } from "./WrittenOrder";

interface Props {
  frame: FrameOf;
  checkout: CheckoutState;
  writes: Writes;
  onOpen(path: string): void;
  onFolder(folder: string): void;
  /** Shows the open file in the tree. */
  onReveal(): void;
}

/**
 * The Files view: every file of the checkout on disk, folders first, with the
 * ones git ignores dimmed, and a mark on the file that an agent wrote last. A
 * click opens a file in the code room, or opens and folds a folder; the keys
 * stay where they are.
 */
export function FilesTool({ frame, checkout, writes, onOpen, onFolder, onReveal }: Props) {
  const { tree, active } = checkout;
  const top = tree.entries[""];
  const rows = treeRows(tree);
  return (
    <ViewFrame
      view="files"
      frame={frame}
      acts={
        <>
          <OrderButton writes={writes} />
          <button className="icon-btn" type="button" title="Show the open file" disabled={!active} onClick={onReveal}>
            <LocateFixed />
            <span className="visually-hidden">Show the open file</span>
          </button>
        </>
      }
    >
      <OrderBar writes={writes} />
      <div className="scroll file-tree" onMouseDown={keepFocus}>
        {tree.errors[""] ? (
          <p className="tree-note">The files cannot be read: {tree.errors[""]}</p>
        ) : !top ? (
          <p className="tree-note">Reading the files…</p>
        ) : rows.length === 0 ? (
          <p className="tree-note">No files.</p>
        ) : (
          <ul>
            {rows.map((row) => (
              <li key={row.path}>
                <button
                  className={isDimmed(writes.order, row.path) ? "row unwritten" : "row"}
                  type="button"
                  style={{ paddingLeft: `calc(var(--space-xs) + var(--space-md) * ${row.depth})` }}
                  aria-current={row.path === active}
                  aria-expanded={row.dir ? row.open : undefined}
                  title={row.ignored ? `${row.path}\nIgnored by git` : row.path}
                  onClick={() => (row.dir ? onFolder(row.path) : onOpen(row.path))}
                >
                  {row.dir ? row.open ? <ChevronDown /> : <ChevronRight /> : <File />}
                  <span className={row.ignored ? "name ignored" : "name"}>{row.name}</span>
                  <WrittenMark writes={writes} path={row.path} />
                  {row.loading && <span className="end">…</span>}
                  {writes.order?.numbers.has(row.path) && <span className="wnum">{writes.order.numbers.get(row.path)}</span>}
                </button>
                {row.error && (
                  <p className="tree-note" style={{ paddingLeft: `calc(var(--space-xs) + var(--space-md) * ${row.depth + 1})` }}>
                    {row.error}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </ViewFrame>
  );
}
