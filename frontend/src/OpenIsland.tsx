import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { keepFocus } from "./input";
import { openShape, pillShape, type Shape } from "./islandPlace";
import { fadeOut } from "./motion";

/** What the island opens for. Each has a light and a form of its own (styles/faces.css), so that it is known before a word of it is read. */
export type IslandAction = "search" | "note" | "session" | "question" | "done" | "end" | "project" | "send" | "share" | "restart" | "recent" | "find" | "add" | "agent" | "work";

/** What a face can ask of the island that it is in. */
interface Asks {
  light(colour: string | null): void;
  hold(holds: boolean): void;
}

const IslandAsks = createContext<Asks>({ light() {}, hold() {} });

/** Gives the open island the light of what is chosen in it, where that says the colour and not the action; none is a plain light. */
export function useIslandLight(colour: string | null): void {
  const { light } = useContext(IslandAsks);
  useLayoutEffect(() => {
    light(colour);
    return () => light(null);
  }, [light, colour]);
}

/** Keeps the island open while what it does still runs: a click beside it dismisses nothing then. */
export function useIslandHold(holds: boolean): void {
  const { hold } = useContext(IslandAsks);
  useLayoutEffect(() => {
    hold(holds);
    return () => hold(false);
  }, [hold, holds]);
}

/** What is open in the island. */
export interface Open {
  /** Another one takes the place of this one. */
  key: string;
  action: IslandAction;
  face: ReactNode;
  /** It is the Operator's and has the keys: the window under it goes dim, and a click there dismisses it. */
  modal?: { onDismiss(): void };
  /** It came by itself, and leaves after so many ms in which the window has the focus and the pointer is not on it. */
  leaves?: { after: number; onLeave(): void };
}

interface Props {
  /** The island at rest, which the open one grows from and becomes again. */
  pill: RefObject<HTMLElement>;
  /** Where the lights run that come to it. */
  lights: RefObject<SVGSVGElement>;
  /** None while it is at rest. */
  open: Open | null;
}

/** After the pointer went from it, what came by itself stays this long, in ms. */
const afterPointer = 1200;

/**
 * The open island: the black pill grows into what it asks or what the Operator
 * asks of it, and becomes the pill again. It lies over the window, so nothing
 * in the strip moves for it, and the pill stays in its place below.
 */
export function OpenIsland({ pill, lights, open }: Props) {
  const layer = useRef<HTMLDivElement>(null);
  const shape = useRef<HTMLDivElement>(null);
  const face = useRef<HTMLDivElement>(null);
  const gone = useRef<HTMLDivElement>(null);
  const atRest = useRef(true);
  const key = open?.key ?? null;

  useLayoutEffect(() => {
    const el = shape.current!;
    const from = () => pill.current?.getBoundingClientRect() ?? new DOMRect(innerWidth / 2, 9, 0, 36);
    /** The bead goes along with the island's end. */
    const place = (s: Shape) => {
      Object.assign(el.style, { left: `${s.x}px`, top: `${s.y}px`, width: `${s.width}px`, height: `${s.height}px` });
      el.style.setProperty("--round", `${s.radius}px`);
      pill.current?.parentElement?.style.setProperty("--bead-shift", `${Math.max(0, s.x + s.width - from().right)}px`);
    };
    if (key === null) {
      if (!atRest.current) place(pillShape(from()));
      atRest.current = true;
      return;
    }
    if (atRest.current && getComputedStyle(el).opacity === "0") {
      // It begins as the pill of now, with no way from where it was last; one that still closes turns round where it is.
      el.style.transition = "none";
      place(pillShape(from()));
      void el.offsetWidth;
      el.style.transition = "";
    }
    atRest.current = false;
    const box = face.current!;
    const fit = () => place(openShape(from(), { width: box.offsetWidth, height: box.offsetHeight }, innerWidth));
    fit();
    const sizes = new ResizeObserver(fit);
    sizes.observe(box);
    sizes.observe(document.documentElement);
    return () => sizes.disconnect();
  }, [key, pill]);

  useLeaving(shape, key, open?.leaves);

  const held = useRef(false);
  const asks = useMemo<Asks>(() => ({ light: (colour) => layer.current?.style.setProperty("--light", colour), hold: (holds) => void (held.current = holds) }), []);
  /** What closes keeps its light on the shape until that is the pill again. */
  const light = useRef<IslandAction>();
  if (open) light.current = open.action;

  return (
    <div ref={layer} className="island-layer">
      <div
        className={open?.modal ? "scrim on" : "scrim"}
        onMouseDown={(ev) => {
          keepFocus(ev);
          if (!held.current) open?.modal?.onDismiss();
        }}
      />
      <svg ref={lights} className="lights" aria-hidden="true" />
      <div ref={shape} className={open ? "open-island on" : "open-island"} data-action={light.current} role={open && !open.modal ? "status" : undefined}>
        <div className="inside">
          {open && (
            <Face key={open.key} action={open.action} box={face} gone={gone}>
              <IslandAsks.Provider value={asks}>{open.face}</IslandAsks.Provider>
            </Face>
          )}
          <div ref={gone} className="gone" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}

/** One thing that is open. When it goes, a picture of it fades, since the shape still shrinks then. */
function Face({ action, box, gone, children }: { action: IslandAction; box: RefObject<HTMLDivElement>; gone: RefObject<HTMLDivElement>; children: ReactNode }) {
  useLayoutEffect(() => {
    const el = box.current!;
    return () => fadeOut(el, gone.current);
  }, [box, gone]);
  return (
    <div ref={box} className="face" data-action={action}>
      {children}
    </div>
  );
}

/** Lets what came by itself leave. In a window without the focus nobody has seen it, so its time begins with the focus. */
function useLeaving(shape: RefObject<HTMLElement>, key: string | null, leaves: Open["leaves"]): void {
  const now = useRef(leaves);
  now.current = leaves;
  const after = leaves?.after;
  useEffect(() => {
    if (after === undefined) return;
    let timer = 0;
    const wait = (ms: number) => {
      clearTimeout(timer);
      timer = window.setTimeout(end, ms);
    };
    const end = () => {
      if (shape.current?.matches(":hover, :focus-within")) wait(afterPointer);
      else now.current?.onLeave();
    };
    const start = () => wait(after);
    const stop = () => clearTimeout(timer);
    if (document.hasFocus()) start();
    window.addEventListener("focus", start);
    window.addEventListener("blur", stop);
    return () => {
      stop();
      window.removeEventListener("focus", start);
      window.removeEventListener("blur", stop);
    };
  }, [shape, key, after]);
}
