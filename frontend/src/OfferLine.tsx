import { CloudDownload } from "lucide-react";
import type { Offer } from "./core";
import { offersLine } from "./offers";

export interface OfferLineProps {
  /** The repositories of kalfa's Agents that are no Project here, with the ones that the Operator put away. */
  offers: readonly Offer[];
  /** Opens the offers, with that one chosen. */
  onOffer(key: string): void;
}

/**
 * The quiet line at the foot of the Agents and the Projects views: how many
 * repositories of kalfa's Agents can be cloned or added to this machine, or how a clone of one
 * goes. A click opens the offers; with none there is no line.
 */
export function OfferLine({ offers, onOffer }: OfferLineProps) {
  const line = offersLine(offers);
  if (!line) return null;
  return (
    <ul className="rail">
      <li>
        <button className={line.cloning ? "row offer-line cloning" : "row offer-line"} type="button" data-nav title="Repositories of your Agents that are no Project on this machine" onClick={() => onOffer(line.key)}>
          <CloudDownload />
          <span className="name">{line.text}</span>
        </button>
      </li>
    </ul>
  );
}
