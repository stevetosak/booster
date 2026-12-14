import { X } from "lucide-react";
import type { PastSession } from "./core";
import { FinishedMark } from "./FinishedMark";
import { markNames, markOf } from "./past";

/** The mark of a past session, in the place of a state's mark. It asks nothing, so it has no colour. */
export function PastMark({ of }: { of: Pick<PastSession, "verdict"> }) {
  const mark = markOf(of);
  if (mark === "done") return <FinishedMark />;
  return mark === "unmet" ? (
    <span className="gdone" role="img" aria-label={markNames[mark]}>
      <X />
    </span>
  ) : (
    <span className="state off" role="img" aria-label={markNames[mark]} />
  );
}
