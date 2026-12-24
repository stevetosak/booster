import { createContext, useContext, useEffect, useState, type CSSProperties } from "react";
import { WindowFrame } from "./frame";
import { WindowGlass } from "./windowGlass";

/** The glass of the window that the page is in. Without one, what floats has the plain ground. */
export const GlassOfWindow = createContext(new WindowGlass(new WindowFrame(), async () => ""));

/**
 * The picture of the window's glass for a box that floats over the page and is a
 * piece of that glass (.of-glass in styles/glass.css), asked for again for each
 * thing that the box shows, since what lies behind the window changes. None
 * before the first answer, which takes some ms.
 */
export function useGlass(shows: unknown): string | undefined {
  const glass = useContext(GlassOfWindow);
  const [picture, setPicture] = useState(glass.picture);
  useEffect(() => {
    let isOver = false;
    void glass.renew().then((newest) => isOver || setPicture(newest));
    return () => {
      isOver = true;
    };
  }, [glass, shows]);
  return picture;
}

/** Such a box is not seen before it has its picture, or it would show another ground first. It is there all the same, so it can have the keys. */
export const seenWith = (picture: string | undefined): CSSProperties | undefined => (picture === undefined ? { opacity: 0 } : undefined);

/** Puts such a box at its place in the window. The picture is of the whole window, and lies in the box where the glass itself is. */
export function putOnGlass(box: HTMLElement, { left, top }: { left: number; top: number }, picture: string | undefined): void {
  box.style.left = `${left}px`;
  box.style.top = `${top}px`;
  box.style.setProperty("--at", `${-left}px ${-top}px`);
  box.style.setProperty("--picture", picture ? `url("${picture}")` : "none");
}
