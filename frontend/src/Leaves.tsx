import { cloneElement, useLayoutEffect, useRef, type ReactElement } from "react";
import { shrinkAway } from "./motion";

/** What stands in a list, whose place closes with a movement when it goes and the list stays. */
export function Leaves({ children }: { children: ReactElement }) {
  const el = useRef<HTMLElement>(null);
  useLayoutEffect(() => () => void (el.current && shrinkAway(el.current)), []);
  return cloneElement(children, { ref: el });
}
