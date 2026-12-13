import { Check } from "lucide-react";

/** The mark of a session that finished its work and ended, in the place of a state's mark. It asks nothing, so it has no colour. */
export function FinishedMark() {
  return (
    <span className="gdone" role="img" aria-label="finished">
      <Check />
    </span>
  );
}
