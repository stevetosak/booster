import { FileCode, FileMinus, FilePlus, PanelLeftClose, RotateCw } from "lucide-react";
import { Fragment } from "react";
import { changeRows } from "./changes";
import type { ChangedFile, Changes } from "./core";
import { keepFocus } from "./input";

interface Props {
  /** The changes of the checkout on the screen; null until the core sent them. */
  changes: Changes | null;
  /** The agents that run in the checkout. */
  agents: string[];
  /** The file whose review is on the screen. */
  reviewing: string | null;
  onReview(path: string): void;
  onRefresh(): void;
  onFold(): void;
}

/**
 * The Changes tool window: the files of the checkout that changed since its
 * base, with the lines they add and remove; a click opens the file's review.
 * In a worktree the base is where its branch left the main one; in the main
 * checkout the list holds what is not committed.
 */
export function ChangesTool({ changes, agents, reviewing, onReview, onRefresh, onFold }: Props) {
  const main = changes !== null && !changes.since;
  return (
    <section aria-label="Changes">
      <header>
        <h2>Changes</h2>
        <button className="icon-btn" type="button" title="Read the changes again" onClick={onRefresh}>
          <RotateCw />
          <span className="visually-hidden">Read the changes again</span>
        </button>
        <button className="icon-btn" type="button" aria-expanded={true} title="Fold Changes (Ctrl+Shift+3)" onClick={onFold}>
          <PanelLeftClose />
          <span className="visually-hidden">Fold Changes</span>
        </button>
      </header>
      <div className="scroll file-tree" onMouseDown={keepFocus}>
        {changes === null ? (
          <p className="tree-note">Reading the changes…</p>
        ) : changes.error ? (
          <p className="tree-note">The changes cannot be read: {changes.error}</p>
        ) : (
          <>
            <p className="changes-head">
              {main ? "Not committed" : <>Since <strong>{changes.since}</strong></>}
              {agents.length > 0 && (
                <>
                  , by the {agents.length === 1 ? "session" : "sessions"}{" "}
                  {agents.map((name, i) => (
                    <Fragment key={i}>
                      {i > 0 && (i === agents.length - 1 ? " and " : ", ")}
                      <strong>{name}</strong>
                    </Fragment>
                  ))}
                </>
              )}
            </p>
            {changes.files.length === 0 ? (
              <div className="empty-state">
                <strong>{main ? "Nothing that is not committed." : "No changes in this worktree."}</strong>
                <span>When an agent edits a file, it shows here, ready to review.</span>
              </div>
            ) : (
              <ul>
                {changeRows(changes).map(({ file, name, folder }) => (
                  <li key={file.path}>
                    <button className="row change" type="button" aria-current={file.path === reviewing} title={`${file.path}\n${statusNames[file.status]}`} onClick={() => onReview(file.path)}>
                      <StatusIcon status={file.status} />
                      <span className={`name ${file.status}`}>{name}</span>
                      {folder && <span className="dir">{folder}</span>}
                      <span className="end">
                        {file.binary ? (
                          "binary"
                        ) : (
                          <>
                            {file.added > 0 && <span className="add">+{file.added}</span>}
                            {file.removed > 0 && <span className="del">-{file.removed}</span>}
                          </>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </section>
  );
}

export const statusNames: Record<ChangedFile["status"], string> = {
  modified: "Changed",
  added: "New, in git's index",
  untracked: "New, not in git's index yet",
  removed: "Removed",
};

export function StatusIcon({ status }: { status: ChangedFile["status"] }) {
  if (status === "removed") return <FileMinus />;
  if (status === "modified") return <FileCode />;
  return <FilePlus />;
}
