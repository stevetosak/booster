import { cardsText } from "./cards";
import type { Share } from "./core";
import { isKey, keyOf } from "./keys";
import { listed } from "./overview";
import { Overlay } from "./popup";

/**
 * Asks before the text of cards goes to the Operator's other machines, and
 * shows all of it. The yes is the key "submit": an Enter that came for the list
 * before must not give it.
 */
export function ShareDialog({ share, onAnswer }: { share: Share; onAnswer(yes: boolean): void }) {
  const { project, cards } = share;
  const several = cards.length > 1;
  const stays = [...new Set(share.leftOut ?? [])];
  return (
    <Overlay className="dialog" label="Send text to your other machines" onDismiss={() => onAnswer(false)} onKeyDown={(ev) => isKey(ev, "submit") && !ev.repeat && onAnswer(true)}>
      <h3>
        Send {several ? cardsText(cards.length) : `“${cards[0]?.name}”`} to your other machines?
      </h3>
      <p>
        The cards of {project} go there, and this is all the text that goes with {several ? "these" : "this one"}:
      </p>
      <div className="share-text" role="group" aria-label="The text that goes" tabIndex={0} data-first>
        {cards.map((c, i) => (
          <section key={i} aria-label={c.name}>
            {several && <h4>{c.name}</h4>}
            <dl>
              {c.says.map((s, i) => (
                <div key={i}>
                  <dt>{s.name}</dt>
                  <dd>{s.text}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      {stays.length > 0 && <p className="share-stays">On this machine stays: {listed(stays)}.</p>}
      <div className="dialog-actions">
        <button tabIndex={-1} className="btn" type="button" onClick={() => onAnswer(false)}>
          Keep it here (Esc)
        </button>
        <button tabIndex={-1} className="btn primary" type="button" onClick={() => onAnswer(true)}>
          Send it ({keyOf("submit")})
        </button>
      </div>
    </Overlay>
  );
}
