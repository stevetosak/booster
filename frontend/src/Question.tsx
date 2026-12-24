import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Caller, type CallerOf } from "./IslandFaces";
import { KeyBox } from "./popup";

interface Props extends CallerOf {
  /** What a screen reader says of it: "End the session". */
  label: string;
  /** What the yes does, or what has been done, as a sign at the mark. */
  sign: LucideIcon;
  /** What it is about, and whose that is. */
  name: string;
  of?: string;
  asks: string;
  /** The yes in its own words: "End it". */
  yes: string;
  /** The yes can be given now. */
  ready?: boolean;
  /** The no in its own words; null where there is nothing to refuse. */
  no?: string | null;
  onYes(): void;
  onDismiss(): void;
  /** What the yes costs, below the question. */
  children?: ReactNode;
}

/**
 * A question of the window in the island, as a call: whom or what it is about,
 * the question, and what the yes costs. It has the light of its action, red for
 * a yes that cannot be taken back. Enter gives the yes, and one that is still
 * held from the list before does not.
 */
export function Question({ label, project, plain, sign: Sign, name, of, asks, yes, ready = true, no = "Keep it", onYes, onDismiss, children }: Props) {
  const say = () => ready && onYes();
  return (
    <KeyBox label={label} className="call" onDismiss={onDismiss} onKeyDown={(ev) => ev.key === "Enter" && !ev.repeat && say()}>
      <Caller project={project} plain={plain}>
        <span className="sign">
          <Sign />
        </span>
      </Caller>
      <div className="says">
        <h2>
          <span className="name">{name}</span>
          {of && <span className="of">{of}</span>}
        </h2>
        <p className="asked">{asks}</p>
      </div>
      <div className="take">
        {no !== null && (
          <button className="act" type="button" tabIndex={-1} onClick={onDismiss}>
            {no}
            <kbd>Esc</kbd>
          </button>
        )}
        <button className="act first" type="button" tabIndex={-1} disabled={!ready} onClick={say}>
          {yes}
          <kbd>Enter</kbd>
        </button>
      </div>
      {children && <div className="price">{children}</div>}
    </KeyBox>
  );
}
