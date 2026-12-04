import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";

/** An element the window makes once, for a widget that draws itself: the terminals, the editor. */
export function keptElement(className: string): HTMLDivElement {
  const el = document.createElement("div");
  el.className = className;
  return el;
}

interface Props {
  /** The kept element, which goes in before the children, so that they draw over it. */
  element: HTMLElement;
  className: string;
  style?: CSSProperties;
  children?: ReactNode;
}

/**
 * A box that holds a kept element. The element outlives the box: a region
 * that draws again after a fault gets the same terminals and editor back.
 */
export function Kept({ element, className, style, children }: Props) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    box.current?.prepend(element);
    return () => element.remove();
  }, [element]);
  return (
    <div ref={box} className={className} style={style}>
      {children}
    </div>
  );
}
