import { createContext, useContext } from "react";
import type { Mark } from "./core";
import { colourOf } from "./marks";

/** The Projects' marks by name, for every part of the window. */
export const ProjectMarks = createContext<ReadonlyMap<string, Mark>>(new Map());

/**
 * A Project's mark: its letters on its colour, the same wherever the Project
 * shows, with its name on hover. Where the name stands beside it, named keeps
 * a screen reader from saying it twice. What is no Project, as Folders, has
 * none.
 */
export function ProjectMark({ project, named }: { project: string | undefined; named?: boolean }) {
  const mark = useContext(ProjectMarks).get(project ?? "");
  if (!mark) return null;
  const { ground, ink } = colourOf(mark);
  return (
    <span className="pmark" style={{ background: ground, color: ink }} title={project} {...(named ? { "aria-hidden": true } : { role: "img", "aria-label": project })}>
      {mark.letters}
    </span>
  );
}
