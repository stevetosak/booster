package cardwork

import (
	"fmt"
	"strings"

	"github.com/stevetosak/booster/internal/cards"
)

// The texts that a main session gets of the cards of Ready. They begin with what
// holds for each card, since booster shows how a prompt that waits begins, also
// in a notice on the desktop.

// startPrompt is what the main session of an Agent gets with a card: all that the
// card says, what the Operator's yes is for, and the way to a Task.
func (d *Deck) startPrompt(c cards.Card) string {
	_, starts := d.Store.Board()
	var b strings.Builder
	line := func(format string, args ...any) { fmt.Fprintf(&b, format+"\n", args...) }

	over, waited := starts.Waits[c.ID]
	again, asked := d.book.askedFor(c.ID)
	switch {
	case waited && over.Over:
		line("Start the work of a card of booster's Board that waited for another one.\n")
		line("The other card is %s. It has its result, is closed or was taken apart, so see first what came of it: booster card show %s", over.For, quoted(over.For))
	case asked && again != nil:
		line("Start the work of a card of booster's Board, also though it waits for another one.\n")
		line("It waited for the card %s (%s). The Operator has it given now all the same.", again.For, again.Reason)
	case asked:
		line("Start the work of a card of booster's Board that the Operator has given again.\n")
		line("If work for it runs already, start none: tie the card to that Task.")
	default:
		line("Start the work of a card of booster's Board: the Operator moved it to Ready.")
	}
	line("\nThe move to Ready is the Operator's yes to this work, and to nothing that asks for a yes of its own: a payment, a change of infrastructure, a secret.")
	b.WriteString("\n" + d.cardText(c) + "\n")
	step := 0
	next := func(format string, args ...any) { step++; line("%d. "+format, append([]any{step}, args...)...) }
	next("Look first that the yes still holds: booster card show %s has the column ready and no task. Else start nothing.", c.ID)
	switch {
	case c.Goal == "" && c.DoneWhen == "":
		next("It has no goal and no Done when yet. Look at the code, then write both on the card, with a title where it has none: booster card shape -title \"…\" -goal \"…\" -done-when \"…\" %s", c.ID)
	case c.Goal == "":
		next("It has no goal yet. Look at the code, then write it on the card: booster card shape -goal \"…\" %s", c.ID)
	case c.DoneWhen == "":
		next("It has no Done when yet. Look at the code, then write it on the card: booster card shape -done-when \"…\" %s", c.ID)
	}
	if c.IsPlan() {
		next("Start the work as one piece, as you start any work that the Operator asks for: an orchestrator (%s) where it has several parts, else a worker. Its first work is to write the Plan in the Plan page of the repository: a part whose heading is the card's title, with %s as its steps, in the order in which they are to be done. The card shows how many steps of that part are done.", d.command("agents orchestrator --plan <the Plan page>"), planSteps(c))
	} else {
		next("Start the work as you start any work that the Operator asks for: a worker (%s), or an orchestrator (%s) where it has several parts. Its goal has the card's id and the Operator's words that count.", d.command("agents worker"), d.command("agents orchestrator"))
	}
	next("Tie the card to the Task at once: booster card link -task <Task> %s. From then on the card shows where the work stands.", c.ID)
	line("\nAsk the Operator first only where you cannot understand the card. Where the work needs the result of another card, or changes the same files as work that runs now, it may wait: booster card wait -for <the other card> -reason \"<why>\" %s. You get the card again when the other one has its result or is closed, so keep no note of it.", c.ID)
	return strings.TrimSpace(b.String())
}

// command is a command of kalfa, such as "agents worker", by the name that it has here.
func (d *Deck) command(name string) string {
	if d.src.Spell == nil {
		return "kalfa " + name
	}
	return d.src.Spell(name)
}

func (b *book) askedFor(id string) (ended *cards.Wait, asked bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	ended, asked = b.asked[id]
	return ended, asked
}

func planSteps(c cards.Card) string {
	if c.Joined.How == cards.ByTopic {
		return "the cards above"
	}
	return "what the words above ask for"
}

// cardText is all that a card says, for an agent to read. A Plan of a topic has
// its cards one by one.
func (d *Deck) cardText(c cards.Card) string {
	var b strings.Builder
	fmt.Fprintf(&b, "The card %s, of the Project %s", c.ID, c.Project)
	if c.Joined != nil && c.Joined.How == cards.ByTopic {
		about := ""
		for _, t := range d.Store.Topics() {
			if t.ID == c.Topic && t.About != "" {
				about = " (" + t.About + ")"
			}
		}
		fmt.Fprintf(&b, ". It is a whole topic%s as one Plan of %s.\n", about, count(len(c.Joined.Cards), "card"))
		b.WriteString(shapeText(c))
		elsewhere := false
		for i, part := range c.Joined.Cards {
			fmt.Fprintf(&b, "\nCard %d of %d: %s", i+1, len(c.Joined.Cards), part.ID)
			if part.Project != c.Project {
				fmt.Fprintf(&b, ", of the Project %s", part.Project)
				elsewhere = true
			}
			b.WriteString("\n" + shapeText(part) + wordsText(part))
		}
		if elsewhere {
			b.WriteString("\nWhat is of another Agent's Project goes to that Agent as a request.\n")
		}
		return b.String()
	}
	if c.IsPlan() {
		b.WriteString(". Its work is one Plan")
	}
	if c.Joined != nil {
		fmt.Fprintf(&b, ". The Operator made it of %s", count(len(c.Joined.Cards), "card"))
	}
	b.WriteString(".\n" + shapeText(c) + wordsText(c))
	return b.String()
}

func shapeText(c cards.Card) string {
	var b strings.Builder
	for _, part := range [][2]string{{"Title", c.Title}, {"Goal", c.Goal}, {"Done when", c.DoneWhen}, {"Text", c.Body}} {
		if part[1] != "" {
			fmt.Fprintf(&b, "%s: %s\n", part[0], part[1])
		}
	}
	return b.String()
}

func wordsText(c cards.Card) string {
	var b strings.Builder
	for _, n := range c.Notes {
		if strings.TrimSpace(n.Text) != "" {
			fmt.Fprintf(&b, "The Operator's words, of %s:\n%s\n", n.Written.Local().Format("2006-01-02 15:04"), indented(n.Text))
		}
	}
	return b.String()
}

// indented sets the Operator's words apart from what booster says.
func indented(text string) string {
	return "    " + strings.ReplaceAll(strings.TrimSpace(text), "\n", "\n    ")
}

func count(n int, what string) string {
	if n == 1 {
		return "1 " + what
	}
	return fmt.Sprintf("%d %ss", n, what)
}

// quoted is an id as a shell takes it: one that booster made has a Project's
// name in it, which may have a space.
func quoted(id string) string {
	if !strings.ContainsAny(id, " '\"$`\\") {
		return id
	}
	return "'" + strings.ReplaceAll(id, "'", `'\''`) + "'"
}

// gonePrompt tells a session that a card that it has is not to start.
func gonePrompt(id, why string) string {
	return fmt.Sprintf(`Start no work for a card of booster's Board that you were given: the Operator's yes to it is gone.

The card is %[1]s: %[2]s. If you started work for it already, tell the Operator which, and ask whether it goes on. Else there is nothing to do.`, id, why)
}
