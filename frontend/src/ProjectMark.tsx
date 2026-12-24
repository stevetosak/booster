import type { LucideIcon } from "lucide-react";
import { createContext, useContext } from "react";
import type { Mark } from "./core";
import { colourOf, lettersOf } from "./marks";

/** The Projects' marks by name, for every part of the window. */
export const ProjectMarks = createContext<ReadonlyMap<string, Mark>>(new Map());

/**
 * A Project's mark: its letters on its colour, the same wherever the Project
 * shows, with its name on hover. Where the name stands beside it, named keeps
 * a screen reader from saying it twice. What is no Project, as Folders, has
 * none, or the first letters of plain without a colour, where a mark must stand.
 */
export function ProjectMark({ project, named, plain }: { project: string | undefined; named?: boolean; plain?: string }) {
  const mark = useContext(ProjectMarks).get(project ?? "");
  if (!mark) return plain ? <span className="pmark plain" aria-hidden="true">{plain.slice(0, 2)}</span> : null;
  const { ground, ink } = colourOf(mark);
  return (
    <span className="pmark" style={{ backgroundColor: ground, color: ink }} title={project} {...(named ? { "aria-hidden": true } : { role: "img", "aria-label": project })}>
      {mark.letters}
    </span>
  );
}

/**
 * The mark of a name that stands beside it: its Project's, or for a repository
 * that is none yet the letters that it most likely gets, with no colour. With no
 * name yet it is a sign.
 */
export function MarkOf({ name, plain: Plain }: { name: string; plain: LucideIcon }) {
  const isProject = useContext(ProjectMarks).has(name);
  if (isProject) return <ProjectMark project={name} named />;
  if (!name) return <Plain />;
  return (
    <span className="pmark blank" aria-hidden="true">
      {lettersOf(name)}
    </span>
  );
}
