import { StickyNote, Trash2 } from "lucide-react";
import { nameOf } from "./cards";
import type { Card } from "./core";
import { RedQuestion } from "./RedQuestion";

/** Asks before a closed card goes for good. */
export function DeleteCard({ card, onDelete, onDismiss }: { card: Card; onDelete(): void; onDismiss(): void }) {
  const notes = card.notes.length;
  return (
    <RedQuestion label="Delete the card" plain={StickyNote} sign={Trash2} name={nameOf(card)} of={card.project} asks="Delete this card for good?" yes="Delete it" onYes={onDelete} onDismiss={onDismiss}>
      <p>
        {notes > 1 ? `Its ${notes} notes go` : "Your words go"} with it, and nothing brings {notes > 1 ? "them" : "it"} back. In the archive it costs nothing to keep.
      </p>
    </RedQuestion>
  );
}
