import { cloneElement, useLayoutEffect, useRef, type ReactElement } from "react";
import { shrinkAway } from "./motion";

/** What goes with a movement while what it stood in stays: in a list its place closes, unless by says how else. */
export function Leaves({ children, by = shrinkAway }: { children: ReactElement; by?(el: HTMLElement): void }) {
  const el = useRef<HTMLElement>(null);
  const goes = useRef(by);
  goes.current = by;
  useLayoutEffect(() => () => void (el.current && goes.current(el.current)), []);
  return cloneElement(children, { ref: el });
}
