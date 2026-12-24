import { Laptop } from "lucide-react";
import { cardsText } from "./cards";
import { CardWays } from "./CardWays";
import type { Share } from "./core";
import { keepFocus } from "./input";
import { isKey, keyOf } from "./keys";
import { KeyBox } from "./popup";

/**
 * Asks before the text of cards goes to the Operator's other machines, and
 * shows all of it. The yes is the key "submit": an Enter that came for the list
 * before must not give it.
 */
export function ShareDialog({ share, onAnswer }: { share: Share; onAnswer(yes: boolean): void }) {
  const { project, cards } = share;
  const several = cards.length > 1;
  const stays = [...new Set(share.leftOut ?? [])];
  const paper = (
    <div className="paper said" role="group" aria-label="The text that goes" tabIndex={0} data-first>
      {cards.map((c, i) => (
        <section key={i} aria-label={c.name}>
          {several && <h3>{c.name}</h3>}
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
  );
  return (
    <KeyBox className="share-face" label="Send text to your other machines" onDismiss={() => onAnswer(false)} onKeyDown={(ev) => isKey(ev, "submit") && !ev.repeat && onAnswer(true)}>
      <header>
        <h2>Send {several ? `these ${cardsText(cards.length)}` : "this card"} to your other machines?</h2>
        <p>
          The cards of {project} go there. This is all the text that goes with {several ? "these" : "this one"}.
        </p>
      </header>
      <CardWays paper={paper} at={0}>
        <p className="machines" data-takes>
          <Laptop />
          <span>Your other machines</span>
        </p>
      </CardWays>
      <footer className="take" onMouseDown={keepFocus}>
        <span>{stays.length > 0 && `Stays on this machine: ${stays.join("; ")}.`}</span>
        <button className="act" type="button" tabIndex={-1} onClick={() => onAnswer(false)}>
          Keep it here
          <kbd>Esc</kbd>
        </button>
        <button className="act first" type="button" tabIndex={-1} onClick={() => onAnswer(true)}>
          Send it
          <kbd>{keyOf("submit")}</kbd>
        </button>
      </footer>
    </KeyBox>
  );
}
