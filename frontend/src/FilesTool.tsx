import { ChevronDown, ChevronRight, File, LocateFixed, PanelLeftClose } from "lucide-react";
import { treeRows, type CheckoutState } from "./code";
import { keepFocus } from "./input";

interface Props {
  checkout: CheckoutState;
  /** Which checkout: its branch, or its folder. */
  place: string;
  onOpen(path: string): void;
  onFolder(folder: string): void;
  /** Shows the open file in the tree. */
  onReveal(): void;
  onFold(): void;
}

/**
 * The Files tool window: every file of the checkout on disk, folders first,
 * with the ones git ignores dimmed. A click opens a file, or opens and folds
 * a folder; the keys stay with the editor.
 */
export function FilesTool({ checkout, place, onOpen, onFolder, onReveal, onFold }: Props) {
  const { tree, active } = checkout;
  const top = tree.entries[""];
  const rows = treeRows(tree);
  return (
    <section aria-label="Files">
      <header>
        <h2>Files</h2>
        <span className="place" title={place}>
          {place}
        </span>
        <button className="icon-btn" type="button" title="Show the open file" disabled={!active} onClick={onReveal}>
          <LocateFixed />
          <span className="visually-hidden">Show the open file</span>
        </button>
        <button className="icon-btn" type="button" aria-expanded={true} title="Fold Files (Ctrl+Shift+2)" onClick={onFold}>
          <PanelLeftClose />
          <span className="visually-hidden">Fold Files</span>
        </button>
      </header>
      <div className="scroll tree" onMouseDown={keepFocus}>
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
                  className="row"
                  type="button"
                  style={{ paddingLeft: `calc(var(--space-xs) + var(--space-md) * ${row.depth})` }}
                  aria-current={row.path === active}
                  aria-expanded={row.dir ? row.open : undefined}
                  title={row.ignored ? `${row.path}\nIgnored by git` : row.path}
                  onClick={() => (row.dir ? onFolder(row.path) : onOpen(row.path))}
                >
                  {row.dir ? row.open ? <ChevronDown /> : <ChevronRight /> : <File />}
                  <span className={row.ignored ? "name ignored" : "name"}>{row.name}</span>
                  {row.loading && <span className="end">…</span>}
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
    </section>
  );
}
