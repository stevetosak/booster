import { CloudDownload, FolderInput, FolderPlus, Plus } from "lucide-react";
import type { Offer } from "./core";
import { keepFocus } from "./input";
import { keyOf } from "./keys";
import type { Group } from "./model";
import { offersLine } from "./offers";

interface Props {
  group: Pick<Group, "name" | "project">;
  hasProjects: boolean;
  offers: readonly Offer[];
  onNew(): void;
  onImport(): void;
  onAdd(): void;
  onOffer(key: string): void;
}

export function EmptyRoom({ group, hasProjects, offers, onNew, onImport, onAdd, onOffer }: Props) {
  const missing = offersLine(offers);
  return (
    <div className="empty-state whole">
      {!hasProjects && (
        <>
          <strong>No Projects yet.</strong>
          <span>A Project is a git repository on this machine. Pick a folder, and tick the repositories in it that you work on.</span>
          <button className="btn primary" type="button" onMouseDown={keepFocus} onClick={onImport}>
            <FolderInput />
            Import Projects
          </button>
          <button className="btn" type="button" onMouseDown={keepFocus} onClick={onAdd}>
            <FolderPlus />
            Add one Project
          </button>
          {missing && (
            <button className="btn" type="button" onMouseDown={keepFocus} onClick={() => onOffer(missing.key)}>
              <CloudDownload />
              {missing.text}
            </button>
          )}
        </>
      )}
      <strong>No sessions in {group.name}.</strong>
      <span>{group.project ? `${keyOf("new")} starts an agent in one of its checkouts.` : `${keyOf("new")} starts an agent in a folder outside every Project.`}</span>
      <button className={hasProjects ? "btn primary" : "btn"} type="button" onMouseDown={keepFocus} onClick={onNew}>
        <Plus />
        New session
      </button>
    </div>
  );
}
