import { CloudDownload, Folder, FolderGit2, Square, SquareCheck, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Core, Offer, OfferPlan, Reach } from "./core";
import { shortPaths } from "./AddProject";
import { typingPause } from "./FolderField";
import { startDir } from "./folders";
import { toggled } from "./importRepositories";
import { keepFocus, takeKey } from "./input";
import { isKey, keyOf } from "./keys";
import { shortDir } from "./model";
import { bringAll, bringLabel, canBring, hostOf, isCloning, noEdits, offerMore, offerName, offerSays, offerState, type OfferEdits } from "./offers";
import { plural } from "./overview";
import { moved, Overlay, useSelectedInView } from "./popup";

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
 * The repositories of kalfa's Agents that are no Project on this machine. For
 * the chosen one a line says what the yes does, as the core plans it: add the
 * checkout that is there, or clone, from which address and to which folder. A
 * Several that are ticked come in one yes, each with its plan in its row. A
 * clone runs in the core, so it goes on when the popup closes.
 */
export function OffersPopup({ core, home, offers, first, onDismiss }: Props) {
  const rows = [...offers.filter((o) => !o.away), ...offers.filter((o) => o.away)];
  const firstAway = rows.findIndex((o) => o.away);
  const [chosen, setChosen] = useState(first ?? rows[0]?.key);
  const [edits, setEdits] = useState<OfferEdits>(noEdits);
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [ticked, setTicked] = useState<readonly string[]>([]);
  const [bringing, setBringing] = useState(false);
  /** The offer that the core was asked to change, until it answers. */
  const [asked, setAsked] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  // When the chosen one becomes a Project none is chosen, so that one more Enter does not take the next.
  const at = rows.findIndex((o) => o.key === chosen);
  useSelectedInView(list, at);
  const came = useCame(offers);
  // The field has the keys, or the list while no offer is chosen. A button that goes while it has them would take them from the popup.
  useEffect(() => {
    const on = document.activeElement;
    if (on === document.body || on === list.current) (field.current ?? list.current)?.focus();
  });
  const offer: Offer | undefined = rows[at];
  const key = offer?.key ?? "";
  const cloning = !!offer && isCloning(offer);

  const typed = edits.dirs[key];
  const dir = typed === undefined ? "" : /^[~/]/.test(typed.trim()) ? startDir(typed.trim(), home) : null;
  const { plan, error, current } = usePlan(core, key, dir, edits.reach[hostOf(key)], cloning);
  const ticks = rows.filter((o) => canBring(o) && ticked.includes(o.key)).map((o) => o.key);
  const open = rows.filter(canBring).map((o) => o.key);
  const all = open.length > 0 && ticks.length === open.length;
  const plans = usePlans(core, ticks, edits, home);
  const planned = ticks.flatMap((k) => (plans[k]?.current && plans[k].plan && !plans[k].plan.refused ? [plans[k].plan] : []));
  const canAll = !bringing && planned.length > 0 && ticks.every((k) => plans[k]?.current);
  const forget = (keys: readonly string[]) => setFailed((f) => Object.fromEntries(Object.entries(f).filter(([k]) => !keys.includes(k))));
  const tick = (o: Offer | undefined) => {
    if (!o || !canBring(o) || bringing) return;
    forget([o.key]);
    setTicked((t) => toggled(t, o.key));
  };
  const bring = () => {
    if (!canAll) return;
    const keys = planned.map((p) => p.key);
    setBringing(true);
    forget(keys);
    void bringAll(core, planned).then((refused) => {
      setFailed((f) => ({ ...f, ...refused }));
      setTicked((t) => t.filter((k) => !keys.includes(k)));
      setBringing(false);
    });
  };
  const ready = ticks.length === 0 && !bringing && !!offer && !cloning && current && !!plan && !plan.refused && asked !== key;

  /** Runs a change of the chosen offer, and keeps why it was refused. */
  const ask = (change: Promise<unknown>) => {
    setAsked(key);
    forget([key]);
    change.catch((e: unknown) => setFailed((f) => ({ ...f, [key]: messageOf(e) }))).finally(() => setAsked(""));
  };
  const take = () => ready && ask(core.takeOffer({ key, way: plan.way, dir: plan.dir, reach: plan.reach }));
  const choose = (i: number) => setChosen(rows[i].key);
  const onKeyDown = (ev: KeyboardEvent) => {
    const next = moved(ev, at < 0 && ev.key === "ArrowUp" ? 0 : at, rows.length, "ArrowUp", "ArrowDown");
    if (next !== null) return choose(next);
    if (isKey(ev, "tick")) {
      takeKey(ev);
      return tick(offer);
    }
    if (ev.key !== "Enter" || ev.repeat) return;
    // The popup takes Enter before the control that has the focus gets it.
    const button = ev.target instanceof HTMLElement && ev.target.closest("button");
    if (button) button.click();
    else if (ticks.length > 0) bring();
    else take();
  };

  const why = failed[key] ?? error ?? plan?.refused ?? offer?.clone?.failed;
  return (
    <Overlay label="Clone or add missing repositories" className="popup narrow offers" onDismiss={onDismiss} onKeyDown={onKeyDown}>
      <div className="head">
        <CloudDownload />
        <strong>Clone or add missing repositories</strong>
        {open.length > 1 && (
          <button type="button" className="btn sm offer-all" disabled={bringing} onMouseDown={keepFocus} onClick={() => setTicked(all ? [] : open)}>
            {all ? "Untick all" : `Tick all ${open.length}`}
          </button>
        )}
      </div>
      <p className="offer-lead" role="status">
        {came.length > 0 ? `${came.join(", ")} ${came.length === 1 ? "is" : "are"} here now.` : "Your Agents own them, and this machine has no Project for them. Pick one, or tick several to bring them together."}
      </p>
      <div className="results" ref={list} tabIndex={-1} onMouseDown={keepFocus}>
        {rows.length === 0 && <p className="nothing">Every repository of your Agents is here.</p>}
        {rows.map((o, i) => (
          <div key={o.key}>
            {i === firstAway && <h3>Put away</h3>}
            <button type="button" tabIndex={-1} className="row" aria-current={i === at} title={o.key} onClick={() => choose(i)}>
              {canBring(o) ? (
                <span
                  className="offer-tick"
                  role="checkbox"
                  aria-checked={ticks.includes(o.key)}
                  aria-label={`Bring ${offerName(o.key)}`}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    tick(o);
                  }}
                >
                  {ticks.includes(o.key) ? <SquareCheck /> : <Square />}
                </span>
              ) : (
                <FolderGit2 />
              )}
              <span className="name">{offerName(o.key)}</span>
              <span className="where">{o.key.slice(0, o.key.lastIndexOf("/"))}</span>
              <span className={o.clone?.failed ? "where end offer-failed" : "where end"}>{offerState(o)}</span>
            </button>
            {i !== at && <More offer={o} ticked={ticks.includes(o.key)} plan={plans[o.key]?.plan} error={failed[o.key] ?? plans[o.key]?.error} home={home} />}
          </div>
        ))}
      </div>
      {offer && (
        <section className="offer-chosen" aria-label={offerName(key)}>
          <label className="field small">
            <Folder />
            <span className="visually-hidden">The folder for {offerName(key)}</span>
            <input
              ref={field}
              value={cloning ? shortDir(offer.clone!.dir, home) : (typed ?? (plan && plan.key === key ? shortDir(plan.dir, home) : ""))}
              readOnly={cloning}
              spellCheck={false}
              autoComplete="off"
              placeholder="A folder, as ~/Projects/app"
              onChange={(ev) => {
                forget([key]);
                setEdits((e) => ({ ...e, dirs: { ...e.dirs, [key]: ev.target.value } }));
              }}
            />
          </label>
          <div className={current || cloning ? "offer-says" : "offer-says stale"} role="status">
            {cloning ? (
              <>
                <p>
                  Clones <code>{offer.clone!.address}</code>
                </p>
                <p className="offer-progress">{offer.clone!.progress || "Waits for the host"}</p>
              </>
            ) : (
              <>
                {dir === null ? <p>A folder starts with / or ~.</p> : plan && !plan.refused && <Says plan={plan} home={home} />}
                {why && dir !== null && (
                  <p className="offer-why">
                    <TriangleAlert />
                    <span>{shortPaths(why, home)}</span>
                  </p>
                )}
              </>
            )}
          </div>
          <div className="offer-acts" onMouseDown={keepFocus}>
            {!cloning && plan?.reach && plan.way === "clone" && (
              <span className="offer-reach" role="group" aria-label={`How git reaches ${hostOf(key)}`}>
                {ways.map((w) => (
                  <button key={w.reach} type="button" aria-pressed={plan.reach === w.reach} onClick={() => setEdits((e) => ({ ...e, reach: { ...e.reach, [hostOf(key)]: w.reach } }))}>
                    {w.name}
                  </button>
                ))}
              </span>
            )}
            {cloning ? (
              <button type="button" className="btn" disabled={asked === key} onClick={() => ask(core.stopClone(key))}>
                Stop
              </button>
            ) : (
              <>
                <button type="button" className="btn" disabled={asked === key} title={offer.away ? "Offer it again" : "Offer it no more on this machine"} onClick={() => ask(core.putOfferAway(key, !offer.away))}>
                  {offer.away ? "Take back" : "Put away"}
                </button>
                {ticks.length === 0 && (
                  <button type="button" className="btn primary" disabled={!ready} onClick={take}>
                    {plan?.way === "add" ? "Add" : offer.clone?.failed ? "Clone again" : "Clone"}
                  </button>
                )}
              </>
            )}
          </div>
        </section>
      )}
      {ticks.length > 0 && (
        <div className="offer-acts offer-batch" onMouseDown={keepFocus}>
          <span>{plural(ticks.length, "repository", "repositories")} ticked</span>
          <button type="button" className="btn primary" disabled={!canAll} onClick={bring}>
            {planned.length > 0 ? bringLabel(planned) : "Clone or add"}
          </button>
        </div>
      )}
      <footer>
        {ready && <span>{plan.way === "add" ? "Enter adds" : "Enter clones"}</span>}
        {canAll && <span>Enter brings the ticked ones</span>}
        {offer && canBring(offer) && <span>{keyOf("tick")} ticks</span>}
        <span>Up and Down pick a repository</span>
        <span>{cloning ? "Esc closes, the clone goes on" : "Esc closes"}</span>
      </footer>
    </Overlay>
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

function More({ offer, ticked, plan, error, home }: { offer: Offer; ticked: boolean; plan?: OfferPlan; error?: string; home: string }) {
  const more = offerMore(offer, ticked, plan, error, home);
  return more && <p className={more.failed ? "row-more failed" : "row-more"}>{shortPaths(more.text, home)}</p>;
}

/** The names of the offers that became Projects while the popup is open. */
function useCame(offers: readonly Offer[]): string[] {
  const before = useRef(offers);
  const [came, setCame] = useState<string[]>([]);
  useEffect(() => {
    const gone = before.current.filter((o) => !offers.some((x) => x.key === o.key));
    before.current = offers;
    if (gone.length > 0) setCame((c) => [...c, ...gone.map((o) => offerName(o.key))]);
  }, [offers]);
  return came;
}

/**
 * The core's plan for an offer, read after a pause in the typing; current while
 * it is the plan of what stands in the popup. An empty folder has the core
 * propose one, and null is no folder yet. A clone that ends changes the plan.
 */
function usePlan(core: Props["core"], key: string, dir: string | null, reach: Reach | undefined, cloning: boolean): { plan?: OfferPlan; error?: string; current: boolean } {
  const [got, setGot] = useState<{ of: string; key: string; plan?: OfferPlan; error?: string } | null>(null);
  const of = key && dir !== null && !cloning ? JSON.stringify([key, dir, reach]) : "";
  useEffect(() => {
    if (!of) return;
    setGot((g) => (g?.key === key ? { ...g, of: "" } : null));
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
  return { plan: got?.plan, error: got?.error, current: !!of && got?.of === of };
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

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
