import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Core, Project, Session } from "./core";
import { keptElement } from "./Kept";
import type { Platform } from "./platform";
import { TerminalPool } from "./pool";
import { followSession, HomeShell, keep, placeLabel, placeOfShell, shellTabs, shownShell, type ShellShown, type ShellTab } from "./shells";
import { setCurrentLook, type AttachedTerminal, type AttachState, type TerminalLook } from "./terminal";

interface Options {
  core: Core;
  platform: Platform;
  /** The running shells; null until the core sent what is open. */
  shells: readonly Session[] | null;
  projects: readonly Project[];
  home: string;
  /** The place of the session on the screen. */
  followed: string;
  /** The view is on the screen. */
  open: boolean;
  onError(message: string): void;
}

/** The terminal of the shell on the screen; the same object for the window's life. */
export interface ShellTerminals {
  /** None while the view is folded, or shows no shell. */
  shown(): AttachedTerminal | undefined;
  hasKeys(): boolean;
  /** Gives the shown shell the keys; false when none shows. */
  focus(): boolean;
  setLook(look: TerminalLook): void;
}

export interface Shells {
  terminals: ShellTerminals;
  /** Where the terminals draw themselves. */
  stage: HTMLElement;
  attach: AttachState | undefined;
  tabs: ShellTab[];
  shown: ShellShown;
  /** The shown place's name. */
  label: string;
  /** A shell starts in the shown place. */
  starting: boolean;
  /** The view is to take the keys, and has no shell that can: its offer of one takes them. */
  wantsKeys: boolean;
  onKeysTaken(): void;
  /** The shown shell takes the keys, or the offer of one. */
  takeKeys(): void;
  /** Keeps a shell and gives it the keys; the home folder's starts when none runs. */
  pick(tab: Pick<ShellTab, "place" | "shell">): void;
  /** Follows the session on the screen, or keeps the shell that shows now. */
  follow(yes: boolean): void;
  /** Opens a shell in the shown place, which has none, with the keys. */
  start(): void;
  /** Follows the session on the screen and shows the shell of its checkout, opened when none runs, with the keys. */
  openHere(): void;
}

/** How long a start shows after the core answered, in ms, when the shell does not come with the core's next message. */
const startShows = 2000;

/**
 * The shells of the Shells view. A shell gets its terminal the first time the
 * view shows it, and keeps it: so a view that stays folded attaches nothing,
 * and a switch between shells restores nothing. A shell that shows because
 * the session on the screen changed leaves the keys where they are.
 */
export function useShells({ core, platform, shells, projects, home, followed, open, onError }: Options): Shells {
  const [stage] = useState(() => keptElement("terminals"));
  const [homeShell] = useState(() => new HomeShell());
  const [pick, setPick] = useState(followSession);
  const [attach, setAttach] = useState<Record<string, AttachState>>({});
  /** The place where a shell starts now. */
  const [starting, setStarting] = useState<string | null>(null);
  /** The place whose shell is to take the keys once it shows. */
  const [keysFor, setKeysFor] = useState<string | null>(null);
  const [homeReady, setHomeReady] = useState(true);
  const pool = useRef<TerminalPool | null>(null);
  /** The shells that the view showed: they have a terminal. */
  const seen = useRef(new Set<string>());

  const live = useMemo(() => shells ?? [], [shells]);
  const tabs = useMemo(() => shellTabs(live, projects, home), [live, projects, home]);
  const shown = useMemo(() => shownShell(pick, followed, live, home), [pick, followed, live, home]);
  const { place, kept } = shown;
  const id = open ? (shown.shell?.id ?? null) : null;

  useEffect(() => {
    const p = new TerminalPool(stage, core, platform, (id, s) => setAttach((all) => ({ ...all, [id]: s })));
    pool.current = p;
    return () => p.dispose();
  }, [stage, core, platform]);

  useLayoutEffect(() => {
    if (id) seen.current.add(id);
    pool.current?.sync(live.map((s) => s.id).filter((i) => seen.current.has(i)), id, false);
  }, [live, id]);

  // After the terminals: the shell that the Operator asked for takes the keys once it shows, unless another place shows by then.
  useLayoutEffect(() => {
    if (keysFor === null) return;
    if (keysFor === place && !id) return;
    if (keysFor === place) pool.current?.shown()?.focus();
    setKeysFor(null);
  }, [keysFor, place, id]);

  // A kept place whose last shell ended gives way for good.
  useEffect(() => {
    if (pick.kept !== null && !kept) setPick((p) => ({ ...p, kept: null }));
  }, [pick.kept, kept]);

  const startIn = useCallback(
    (dir: string) => {
      setStarting(dir);
      const ended = () => setStarting((now) => (now === dir ? null : now));
      core.shellOf(dir, pool.current!.measure()).then(
        () => setTimeout(ended, startShows),
        (e: unknown) => {
          ended();
          onError(e instanceof Error ? e.message : String(e));
        },
      );
    },
    [core, onError],
  );

  const homeRuns = live.some((s) => placeOfShell(s) === home);
  const looked = open && place === home;
  const known = shells !== null;
  useLayoutEffect(() => {
    if (!known) return;
    if (homeShell.due(homeRuns, looked, Date.now())) startIn(home);
    setHomeReady(homeShell.ready);
  }, [known, homeShell, homeRuns, looked, home, startIn]);

  const terminals = useMemo<ShellTerminals>(
    () => ({
      shown: () => pool.current?.shown(),
      hasKeys: () => pool.current?.shown()?.hasKeys() ?? false,
      focus: () => {
        const t = pool.current?.shown();
        t?.focus();
        return t !== undefined;
      },
      setLook: (look) => (pool.current ? pool.current.setLook(look) : setCurrentLook(look)),
    }),
    [],
  );

  const pickTab = useCallback((tab: Pick<ShellTab, "place" | "shell">) => {
    setPick((p) => keep(p, tab));
    setKeysFor(tab.place);
  }, []);
  const follow = useCallback((yes: boolean) => setPick((p) => (yes ? { ...p, kept: null } : keep(p, shown))), [shown]);
  const takeKeys = useCallback(() => setKeysFor(place), [place]);
  const onKeysTaken = useCallback(() => setKeysFor(null), []);
  const openIn = useCallback(
    (dir: string) => {
      setKeysFor(dir);
      if (!live.some((s) => placeOfShell(s) === dir)) startIn(dir);
    },
    [live, startIn],
  );
  const openHere = useCallback(() => {
    follow(true);
    openIn(followed);
  }, [follow, openIn, followed]);

  const runs = shown.shell !== null;
  return {
    terminals,
    stage,
    attach: id ? attach[id] : undefined,
    tabs,
    shown,
    label: placeLabel(place, projects, home),
    starting: !runs && (starting === place || (place === home && homeReady)),
    wantsKeys: keysFor === place,
    onKeysTaken,
    takeKeys,
    pick: pickTab,
    follow,
    start: () => openIn(place),
    openHere,
  };
}
