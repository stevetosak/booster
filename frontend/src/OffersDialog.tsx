import { Check, CloudDownload, Folder, FolderGit2, X } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import type { Core, Offer, OfferPlan, Reach } from "./core";
import { shortPaths } from "./AddProject";
import { Fault } from "./AgentDialogs";
import { typingPause } from "./FolderField";
import { startDir } from "./folders";
import { toggled } from "./importRepositories";
import { keepFocus, takeKey } from "./input";
import { isKey, keyOf } from "./keys";
import { MarkTile, MarkTiles, movedInTiles } from "./MarkTiles";
import { shortDir } from "./model";
import { bringAll, bringLabel, canBring, clonedPart, hostOf, isCloning, noEdits, offerName, offerOwners, offerRows, offerSays, type OfferEdits, type OfferRow } from "./offers";
import { plural } from "./overview";
import { KeyBox } from "./popup";
import { MarkOf } from "./ProjectMark";
import { messageOf } from "./usePlan";

interface Props {
  core: Pick<Core, "offerPlan" | "takeOffer" | "stopClone" | "putOfferAway">;
  home: string;
  /** The feed's offers, with the ones that the Operator put away. */
  offers: readonly Offer[];
  /** The offer that is chosen first; none for the first one. */
  first?: string;
  onDismiss(): void;
}

const ways: { reach: Reach; name: string }[] = [
  { reach: "ssh", name: "SSH" },
  { reach: "https", name: "HTTPS" },
];

/**
 * The repositories of kalfa's Agents that are no Project on this machine, each
 * as a mark with no colour yet. Below the marks stands what the yes does with
 * the chosen one, as the core plans it: add the checkout that is there, or
 * clone, from which address and to which folder. Several that are ticked come
 * in one yes. A clone fills its mark from the bottom; it runs in the core, so it
 * goes on when the island closes. What came keeps its place and gets its colour.
 */
export function OffersDialog({ core, home, offers, first, onDismiss }: Props) {
  const rows = useRows(offers);
  const [chosen, setChosen] = useState(first ?? rows[0]?.offer.key);
  const [edits, setEdits] = useState<OfferEdits>(noEdits);
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [ticked, setTicked] = useState<readonly string[]>([]);
  /** What the core was asked to bring, by key, for the Project that it becomes. */
  const [taken, setTaken] = useState<Record<string, OfferPlan>>({});
  const [bringing, setBringing] = useState(false);
  /** The offer that the core was asked to change, until it answers. */
  const [asked, setAsked] = useState("");
  const tiles = useRef<HTMLDivElement>(null);
  // One that became a Project stays the chosen one, so that one more Enter does not take the next.
  const at = rows.findIndex((r) => r.offer.key === chosen);
  // The marks have the keys, and the folder's field once it is clicked or Tab goes there. A button that goes while it has them would take them from the island.
  useEffect(() => {
    if (document.activeElement === document.body) tiles.current?.focus({ preventScroll: true });
  });
  const { offer, isHere = false }: Partial<OfferRow> = rows[at] ?? {};
  const key = offer?.key ?? "";
  const cloning = !!offer && !isHere && isCloning(offer);

  const typed = edits.dirs[key];
  const dir = typed === undefined ? "" : /^[~/]/.test(typed.trim()) ? startDir(typed.trim(), home) : null;
  const { plan: last, error, current } = usePlan(core, key, dir, edits.reach[hostOf(key)], cloning || isHere);
  const plan = last?.key === key ? last : undefined;
  /** Until its own plan is read the one before stands there, dim, so that nothing flashes. */
  const shown = plan ?? last;
  const open = rows.filter((r) => !r.isHere && canBring(r.offer)).map((r) => r.offer.key);
  const ticks = open.filter((k) => ticked.includes(k));
  const all = open.length > 0 && ticks.length === open.length;
  const came = rows.filter((r) => r.isHere).map((r) => offerName(r.offer.key));
  /** Nothing is left to bring. */
  const isOver = isHere && open.length === 0 && !rows.some((r) => !r.isHere && isCloning(r.offer));
  const plans = usePlans(core, ticks, edits, home);
  const planned = ticks.flatMap((k) => (plans[k]?.current && plans[k].plan && !plans[k].plan.refused ? [plans[k].plan] : []));
  const canAll = !bringing && planned.length > 0 && ticks.every((k) => plans[k]?.current);
  const forget = (keys: readonly string[]) => setFailed((f) => Object.fromEntries(Object.entries(f).filter(([k]) => !keys.includes(k))));
  const tick = (k: string) => {
    if (!open.includes(k) || bringing) return;
    forget([k]);
    setTicked((t) => toggled(t, k));
  };
  const keep = (plans: readonly OfferPlan[]) => setTaken((t) => ({ ...t, ...Object.fromEntries(plans.map((p) => [p.key, p])) }));
  const bring = () => {
    if (!canAll) return;
    const keys = planned.map((p) => p.key);
    setBringing(true);
    keep(planned);
    forget(keys);
    void bringAll(core, planned).then((refused) => {
      setFailed((f) => ({ ...f, ...refused }));
      setTicked((t) => t.filter((k) => !keys.includes(k)));
      setBringing(false);
    });
  };
  const ready = ticks.length === 0 && !bringing && !!offer && !cloning && !isHere && current && !!plan && !plan.refused && asked !== key;

  /** Runs a change of the chosen offer, and keeps why it was refused. */
  const ask = (change: Promise<unknown>) => {
    setAsked(key);
    forget([key]);
    change.catch((e: unknown) => setFailed((f) => ({ ...f, [key]: messageOf(e) }))).finally(() => setAsked(""));
  };
  const take = () => {
    if (!ready) return;
    keep([plan]);
    ask(core.takeOffer({ key, way: plan.way, dir: plan.dir, reach: plan.reach }));
  };
  const choose = (i: number) => setChosen(rows[i].offer.key);
  const onKeyDown = (ev: KeyboardEvent) => {
    const inText = ev.target instanceof HTMLInputElement && (ev.key === "ArrowLeft" || ev.key === "ArrowRight");
    const next = inText ? null : movedInTiles(ev, tiles.current, at);
    if (next !== null) return choose(next);
    if (isKey(ev, "tick")) {
      takeKey(ev);
      return tick(key);
    }
    if (ev.key !== "Enter" || ev.repeat) return;
    // The island takes Enter before the control that has the focus gets it.
    const button = ev.target instanceof HTMLElement && ev.target.closest("button");
    if (button) button.click();
    else if (ticks.length > 0) bring();
    else if (isOver) onDismiss();
    else take();
  };

  const why = failed[key] ?? error ?? plan?.refused ?? offer?.clone?.failed;
  /** The yes does nothing with a ticked one that is refused, and did nothing with one that failed. */
  const isRefused = (o: Offer) => !!(ticks.includes(o.key) ? (plans[o.key]?.error ?? plans[o.key]?.plan?.refused) : (failed[o.key] ?? o.clone?.failed));
  return (
    <KeyBox label="Clone or add missing repositories" className="marks-face offers-face" onDismiss={onDismiss} onKeyDown={onKeyDown}>
      <header className="field lit">
        <CloudDownload />
        <h2>Your Agents own these</h2>
        <span role="status">{came.length > 0 ? `${came.join(", ")} ${came.length === 1 ? "is" : "are"} here now.` : "and this machine has no Project for them"}</span>
        {open.length > 1 && (
          <button type="button" className="act" disabled={bringing} onMouseDown={keepFocus} onClick={() => setTicked(all ? [] : open)}>
            {all ? "Untick all" : `Tick all ${open.length}`}
          </button>
        )}
      </header>
      <MarkTiles tiles={tiles} at={at} haveKeys>
        {rows.map(({ offer: o, isHere }, i) =>
          isHere ? (
            <MarkTile key={o.key} mark={<MarkOf name={taken[o.key]?.name ?? offerName(o.key)} plain={FolderGit2} />} name={offerName(o.key)} chosen={i === at} look="here" title={o.key} aria-label={`${offerName(o.key)}, here now`} onChoose={() => choose(i)} />
          ) : (
            <MarkTile
              key={o.key}
              mark={<MarkOf name={offerName(o.key)} plain={FolderGit2} />}
              sign={isCloning(o) ? <i className="fill" style={{ "--p": `${clonedPart(o)}%` } as CSSProperties} /> : canBring(o) && <TickBox on={ticks.includes(o.key)} not={isRefused(o)} label={`Bring ${offerName(o.key)}`} onTick={() => tick(o.key)} />}
              name={offerName(o.key)}
              small={isCloning(o) ? `${clonedPart(o)}%` : o.away ? "put away" : undefined}
              chosen={i === at}
              look={ticks.includes(o.key) ? "ticked" : o.away && !isCloning(o) ? "away" : undefined}
              title={o.key}
              aria-label={offerName(o.key)}
              onChoose={() => choose(i)}
            />
          ),
        )}
      </MarkTiles>
      {rows.length === 0 && <p className="says">Every repository of your Agents is here.</p>}
      {offer && (
        <section className="one plan" aria-label={offerName(key)}>
          <div className="place" onMouseDown={(ev) => !(ev.target instanceof HTMLInputElement) && keepFocus(ev)}>
            <label className="field small">
              <Folder />
              <span className="visually-hidden">The folder for {offerName(key)}</span>
              <input
                value={cloning || isHere ? shortDir(offer.clone?.dir ?? taken[key]?.dir ?? "", home) : (typed ?? (plan ? shortDir(plan.dir, home) : ""))}
                readOnly={cloning || isHere}
                spellCheck={false}
                autoComplete="off"
                placeholder={current && !isHere ? "A folder, as ~/Projects/app" : ""}
                onChange={(ev) => {
                  forget([key]);
                  setEdits((e) => ({ ...e, dirs: { ...e.dirs, [key]: ev.target.value } }));
                }}
              />
            </label>
            {!cloning && !isHere && shown?.reach && shown.way === "clone" && (
              <span className="ways" role="group" aria-label={`How git reaches ${hostOf(key)}`}>
                {ways.map((w) => (
                  <button key={w.reach} type="button" aria-pressed={shown.reach === w.reach} onClick={() => setEdits((e) => ({ ...e, reach: { ...e.reach, [hostOf(key)]: w.reach } }))}>
                    {w.name}
                  </button>
                ))}
              </span>
            )}
            {cloning && (
              <button type="button" className="act" disabled={asked === key} onClick={() => ask(core.stopClone(key))}>
                Stop
              </button>
            )}
          </div>
          <div className={current || cloning || isHere ? undefined : "stale"} role="status">
            {isHere ? (
              <p>
                <strong>{taken[key]?.name ?? offerName(key)}</strong> is a Project now.
              </p>
            ) : cloning ? (
              <>
                <p>
                  Clones <code>{offer.clone!.address}</code>
                </p>
                <p className="progress">{offer.clone!.progress || "Waits for the host"}</p>
              </>
            ) : (
              <>
                {dir === null ? <p>A folder starts with / or ~.</p> : shown && !shown.refused && <Says plan={shown} home={home} />}
                {why && dir !== null ? <Fault>{shortPaths(why, home)}</Fault> : <p className="owners">{offerOwners(offer)}</p>}
              </>
            )}
          </div>
        </section>
      )}
      <footer className="take" onMouseDown={keepFocus}>
        <span>{ticks.length > 0 ? `${plural(ticks.length, "repository", "repositories")} ticked` : !isOver && `${open.length > 1 ? `${keyOf("tick")} ticks several. ` : ""}A clone goes on when this closes.`}</span>
        {offer && !cloning && !isHere && ticks.length === 0 && (
          <button type="button" className="act" disabled={asked === key} title={offer.away ? "Offer it again" : "Offer it no more on this machine"} onClick={() => ask(core.putOfferAway(key, !offer.away))}>
            {offer.away ? "Take back" : "Put away"}
          </button>
        )}
        {ticks.length > 0 ? (
          <button type="button" className="act first" disabled={!canAll} onClick={bring}>
            {planned.length > 0 ? bringLabel(planned) : "Clone or add"}
            <kbd>Enter</kbd>
          </button>
        ) : isOver ? (
          <button type="button" className="act first" onClick={onDismiss}>
            Done<kbd>Enter</kbd>
          </button>
        ) : (
          offer &&
          !cloning &&
          !isHere && (
            <button type="button" className="act first" disabled={!ready} onClick={take}>
              {plan?.way === "add" ? "Add" : offer.clone?.failed ? "Clone again" : "Clone"}
              <kbd>Enter</kbd>
            </button>
          )
        )}
      </footer>
    </KeyBox>
  );
}

/** The corner of a mark that several can be ticked with: a ring once the pointer comes, a tick, or a cross for one that the yes does not or did not bring. */
function TickBox({ on, not, label, onTick }: { on: boolean; not: boolean; label: string; onTick(): void }) {
  return (
    <span
      role="checkbox"
      aria-checked={on}
      aria-label={label}
      className={not ? "tick no" : on ? "tick" : "tick box"}
      onClick={(ev) => {
        ev.stopPropagation();
        onTick();
      }}
    >
      {not ? <X /> : on && <Check />}
    </span>
  );
}

/** What the yes does, in one sentence. */
function Says({ plan, home }: { plan: OfferPlan; home: string }) {
  const says = offerSays(plan, home);
  return (
    <p>
      {says.text} <code>{says.what}</code>
      {says.into && (
        <>
          {" into "}
          <code>{says.into}</code>
        </>
      )}{" "}
      {says.then} <strong>{says.name}</strong>.
    </p>
  );
}

/** The marks of the open island. */
function useRows(offers: readonly Offer[]): OfferRow[] {
  const [seen, setSeen] = useState({ offers, rows: offerRows([], offers) });
  if (seen.offers === offers) return seen.rows;
  const rows = offerRows(seen.rows, offers);
  setSeen({ offers, rows });
  return rows;
}

/**
 * The core's plan for an offer, read after a pause in the typing; current while
 * it is the plan of what stands in the island. An empty folder has the core
 * propose one, and null is no folder yet. A clone that ends changes the plan.
 */
function usePlan(core: Props["core"], key: string, dir: string | null, reach: Reach | undefined, cloning: boolean): { plan?: OfferPlan; error?: string; current: boolean } {
  const [got, setGot] = useState<{ of: string; key: string; plan?: OfferPlan; error?: string } | null>(null);
  const of = key && dir !== null && !cloning ? JSON.stringify([key, dir, reach]) : "";
  useEffect(() => {
    if (!of) return;
    setGot((g) => g && { ...g, of: "" });
    const stop = new AbortController();
    const timer = setTimeout(
      () => {
        core.offerPlan(key, dir!, reach, stop.signal).then(
          (plan) => setGot({ of, key, plan }),
          (e: unknown) => !stop.signal.aborted && setGot({ of, key, error: messageOf(e) }),
        );
      },
      dir ? typingPause : 0,
    );
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [core, of]);
  return { plan: got?.plan, error: got?.key === key ? got.error : undefined, current: !!of && got?.of === of };
}

interface Planned {
  of: string;
  current: boolean;
  plan?: OfferPlan;
  error?: string;
}

/** The core's plans for the ticked offers, by key, with the folder and the way to the host as they were edited. */
function usePlans(core: Props["core"], keys: readonly string[], edits: OfferEdits, home: string): Record<string, Planned> {
  const [got, setGot] = useState<Record<string, Omit<Planned, "current">>>({});
  const asks = keys.map((key) => {
    const typed = edits.dirs[key]?.trim();
    const dir = typed === undefined ? "" : /^[~/]/.test(typed) ? startDir(typed, home) : null;
    const reach = edits.reach[hostOf(key)];
    return { key, dir, reach, of: JSON.stringify([key, dir, reach]) };
  });
  const wanted = asks.map((a) => a.of).join();
  useEffect(() => {
    const stop = new AbortController();
    const timer = setTimeout(() => {
      for (const { key, dir, reach, of } of asks) {
        if (got[key]?.of === of) continue;
        const put = (p: Pick<Planned, "plan" | "error">) => !stop.signal.aborted && setGot((g) => ({ ...g, [key]: { of, ...p } }));
        if (dir === null) put({ error: "A folder starts with / or ~." });
        else
          core.offerPlan(key, dir, reach, stop.signal).then(
            (plan) => put({ plan }),
            (e: unknown) => put({ error: messageOf(e) }),
          );
      }
    }, typingPause);
    // An unticked offer is planned anew when it is ticked again: the disk may have changed.
    setGot((g) => Object.fromEntries(Object.entries(g).filter(([key]) => keys.includes(key))));
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [core, wanted]);
  return Object.fromEntries(asks.map(({ key, of }) => [key, { ...got[key], of, current: got[key]?.of === of }]));
}
