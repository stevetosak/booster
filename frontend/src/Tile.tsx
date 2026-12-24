import { ProjectMark } from "./ProjectMark";
import { StateMark } from "./StateMark";

/** The mark of an Agent or a Project, with the state of its main session in the corner that it leaves free. */
export function Tile({ name, project, state }: { name: string; project?: string; state?: string }) {
  return (
    <span className={state ? "tile lit" : "tile"}>
      <ProjectMark project={project} named={project === name} plain={name} />
      {state && <StateMark state={state} bare />}
    </span>
  );
}
