import { CloudDownload, Folder, FolderGit2, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Core, Offer, OfferPlan, Reach } from "./core";
import { shortPaths } from "./AddProject";
import { typingPause } from "./FolderField";
import { startDir } from "./folders";
import { keepFocus } from "./input";
import { shortDir } from "./model";
import { hostOf, isCloning, noEdits, offerName, offerSays, offerState, type OfferEdits } from "./offers";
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
 * clone runs in the core, so it goes on when the popup closes.
 */
export function OffersPopup({ core, home, offers, first, onDismiss }: Props) {
  const rows = [...offers.filter((o) => !o.away), ...offers.filter((o) => o.away)];
  const firstAway = rows.findIndex((o) => o.away);
  const [chosen, setChosen] = useState(first ?? rows[0]?.key);
  const [edits, setEdits] = useState<OfferEdits>(noEdits);
  const [failed, setFailed] = useState<{ key: string; error: string } | null>(null);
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
  const ready = !!offer && !cloning && current && !!plan && !plan.refused && asked !== key;

  /** Runs a change of the chosen offer, and keeps why it was refused. */
  const ask = (change: Promise<unknown>) => {
    setAsked(key);
    setFailed(null);
    change.catch((e: unknown) => setFailed({ key, error: messageOf(e) })).finally(() => setAsked(""));
  };
  const take = () => ready && ask(core.takeOffer({ key, way: plan.way, dir: plan.dir, reach: plan.reach }));
  const choose = (i: number) => {
    setChosen(rows[i].key);
    setFailed(null);
  };
  const onKeyDown = (ev: KeyboardEvent) => {
    const next = moved(ev, at < 0 && ev.key === "ArrowUp" ? 0 : at, rows.length, "ArrowUp", "ArrowDown");
    if (next !== null) return choose(next);
    if (ev.key !== "Enter" || ev.repeat) return;
    // The popup takes Enter before the control that has the focus gets it.
    const button = ev.target instanceof HTMLElement && ev.target.closest("button");
    if (button) button.click();
    else take();
  };

  const why = failed?.key === key ? failed.error : (error ?? plan?.refused ?? offer?.clone?.failed);
  return (
    <Overlay label="Repositories that are not here" className="popup narrow offers" onDismiss={onDismiss} onKeyDown={onKeyDown}>
      <div className="head">
        <CloudDownload />
        <strong>Repositories that are not here</strong>
      </div>
      <p className="offer-lead" role="status">
        {came ? `${came} is here now.` : "Your Agents own them, and booster has no Project for them on this machine."}
      </p>
      <div className="results" ref={list} tabIndex={-1} onMouseDown={keepFocus}>
        {rows.length === 0 && <p className="nothing">Every repository of your Agents is here.</p>}
        {rows.map((o, i) => (
          <div key={o.key}>
            {i === firstAway && <h3>Put away</h3>}
            <button type="button" tabIndex={-1} className="row" aria-current={i === at} title={o.key} onClick={() => choose(i)}>
              <FolderGit2 />
              <span className="name">{offerName(o.key)}</span>
              <span className="where">{o.key.slice(0, o.key.lastIndexOf("/"))}</span>
              <span className={o.clone?.failed ? "where end offer-failed" : "where end"}>{offerState(o)}</span>
            </button>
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
              onChange={(ev) => setEdits((e) => ({ ...e, dirs: { ...e.dirs, [key]: ev.target.value } }))}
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
                <button type="button" className="btn primary" disabled={!ready} onClick={take}>
                  {plan?.way === "add" ? "Add" : offer.clone?.failed ? "Clone again" : "Clone"}
                </button>
              </>
            )}
          </div>
        </section>
      )}
      <footer>
        {ready && <span>{plan.way === "add" ? "Enter adds" : "Enter clones"}</span>}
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

/** The name of the last offer that became a Project while the popup is open. */
function useCame(offers: readonly Offer[]): string {
  const before = useRef(offers);
  const [came, setCame] = useState("");
  useEffect(() => {
    const gone = before.current.find((o) => !offers.some((x) => x.key === o.key));
    before.current = offers;
    if (gone) setCame(offerName(gone.key));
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

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
