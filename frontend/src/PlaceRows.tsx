import { ChartGantt, NotebookPen } from "lucide-react";
import { keyOf } from "./keys";
import { plural } from "./overview";

/** A place of every Project, which has a row of its own. */
export type SharedPlace = "overview" | "notes";

/** The first rows of the Agents and the Projects views, and where they lead. */
export interface PlaceRowsProps {
  /** The place on the screen; null for another one. */
  place: SharedPlace | null;
  /** The open notes of every Project. */
  openNotes: number;
  onPlace(to: SharedPlace): void;
}

/** The rows of the places that are of every Project: the Overview, and Notes with the count of the open ones. */
export function PlaceRows({ place, openNotes, onPlace }: PlaceRowsProps) {
  return (
    <ul className="rail">
      <li>
        <button className="row" type="button" data-nav aria-current={place === "overview"} onClick={() => onPlace("overview")}>
          <ChartGantt />
          <span className="name">Overview</span>
          <kbd className="end">{keyOf("overview")}</kbd>
        </button>
      </li>
      <li>
        <button className="row" type="button" data-nav aria-current={place === "notes"} title={`Notes (${keyOf("notes")})`} onClick={() => onPlace("notes")}>
          <NotebookPen />
          <span className="name">Notes</span>
          {openNotes > 0 && (
            <span className="end" title={plural(openNotes, "open note", "open notes")}>
              {openNotes}
            </span>
          )}
        </button>
      </li>
    </ul>
  );
}
