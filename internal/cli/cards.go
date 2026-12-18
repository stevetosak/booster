package cli

import (
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"os"
	"slices"
	"strings"
	"text/tabwriter"
	"time"

	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/cardwork"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/overview"
)

// archiveColumn is what -column takes for the cards that have left Done.
const archiveColumn = "archive"

// cardGuide stands over the commands in booster card's usage text, which is
// where an agent learns them.
const cardGuide = `The cards of booster's Board, for agents. A card is a note of the Operator's
that grows into work: an agent gives it a title, a goal, a Done when and a
topic, and links the Task and the pull request that it became.

The columns are inbox (what the Operator wrote down), ready (what the Operator
said yes to: start work on no other card by yourself), work (its Task is open),
you (its Task asks the Operator, or is closed with a result for them) and done;
a closed card goes to the archive after two weeks. In booster's window, and
nowhere else, the Operator alone moves a card to ready, closes it, accepts its
result or sends it back, puts it back or deletes it.

booster gives a card that comes to ready to the main session of the Agent that
owns its Project, as a prompt; "start" in -json says how far that is. Where its
work needs the result of another card, or changes the same files as work that
runs, the card may wait: booster card wait -for <other card> -reason "<why>"
<id>. It is given again, also to a session that has it already, when the other
one has its result or is closed. Nobody has to remember it.

A card may be made of others, which the Operator merged, or be a whole topic that
is one Plan: they are under "joined", each as it was. The Plan of such a card is
a part of the repository's Plan page with the card's title as its heading, and
the card shows how many of its steps are done, through the Task it is tied to.

Nobody moves a card to work or you: it stands there by its kalfa Task and that
Task's session ("work" in -json). So tie a card to its Task as soon as you start
that: booster card link -task <Task> <id>. A card that was sent back has the
Operator's words: start a new Task for them and tie the card to it. A card whose
id begins with task: is an open Task that no card is tied to; it takes no change
and goes away with its session.

The Operator's own words, under "notes" in -json, never change. What else they
gave a card is in its "yours" (title, goal, doneWhen, place, mark), and a change
of that is refused with nothing changed: leave that flag out. Cards are private:
quote none in a commit, a pull request or a log.

`

func cardCommands() []command {
	return []command{
		{"list", "[-project P] [-column C] [-topic T] [-json]", "list the cards of the Board; -column inbox, ready, work, you, done or archive; -topic: a name or an id", runCardList},
		{"show", "[-json] <id>", "print one card whole, with the Operator's words and where its work stands; also one of the archive", runCardShow},
		{"topics", "[-json]", "list the topics, what each is about and how many open cards it has", runCardTopics},
		{"shape", "[flags] <id>", "say what an open card is: -title, -goal, -done-when, -topic, -later, -duplicate-of or -built (booster card shape -h)", runCardShape},
		{"wait", "-for ID -reason WHY <id>", "say that a card of ready waits for another card, which may be one of a Task (task:…); it is given again when that one has its result or is closed; -for \"\" takes it back", runCardWait},
		{"link", "[-task ID [-task-project P]] [-pr URL] <id>", "tie a card, also a closed one, to its kalfa Task and its pull request; an empty value takes the link away", runCardLink},
	}
}

func runCard(e env, args []string) error {
	const prog = "booster card"
	if len(args) == 0 || args[0] == "help" || args[0] == "-h" || args[0] == "-help" || args[0] == "--help" {
		to, err := io.Writer(os.Stdout), error(nil)
		if len(args) == 0 {
			to, err = os.Stderr, errUsage
		}
		fmt.Fprint(to, cardGuide)
		usage(to, prog, cardCommands())
		return err
	}
	return dispatch(prog, cardCommands(), e, args[0], args[1:])
}

func runCardList(e env, args []string) error {
	flags := flag.NewFlagSet("card list", flag.ContinueOnError)
	project := flags.String("project", "", "only the cards of this Project")
	column := flags.String("column", "", "only this column: inbox, ready, work, you, done, or archive for what has left done (without it: all but the archive)")
	topic := flags.String("topic", "", "only the cards of this topic, by its name or its id")
	asJSON := flags.Bool("json", false, "print the cards as one JSON array, each whole")
	if err := parse(flags, args); err != nil {
		return err
	}
	columns := []string{"", string(cards.Inbox), string(cards.Ready), string(cardwork.InWork), string(cardwork.ForYou), string(cards.Done), archiveColumn}
	if flags.NArg() != 0 || !slices.Contains(columns, *column) {
		return usageError("usage: booster card list [-project P] [-column inbox|ready|work|you|done|archive] [-topic T] [-json]")
	}
	c := e.client()
	topics, err := c.Topics()
	if err != nil {
		return err
	}
	read := c.Cards
	if *column == archiveColumn {
		read = c.ArchivedCards
	}
	list, err := read()
	if err != nil {
		return err
	}
	list = slices.DeleteFunc(list, func(c cardwork.Card) bool {
		return *project != "" && !strings.EqualFold(c.Project, *project) ||
			*column != "" && *column != archiveColumn && string(c.Column) != *column ||
			*topic != "" && c.Topic != *topic && !strings.EqualFold(topicName(topics, c.Topic), *topic)
	})
	if *asJSON {
		return printJSON(list)
	}
	printCards(os.Stdout, list, topics, time.Now())
	return nil
}

// printCards prints one line per card.
func printCards(w io.Writer, list []cardwork.Card, topics []cards.Topic, now time.Time) {
	if len(list) == 0 {
		fmt.Fprintln(w, "No cards.")
		return
	}
	tw := tabwriter.NewWriter(w, 0, 0, 2, ' ', 0)
	fmt.Fprintln(tw, "ID\tCOLUMN\tPROJECT\tTOPIC\tWRITTEN\tCARD")
	for _, c := range list {
		written := ""
		if len(c.Notes) > 0 {
			written = age(now.Sub(c.Notes[0].Written)) + " ago"
		}
		fmt.Fprintf(tw, "%s\t%s\t%s\t%s\t%s\t%s\n", c.ID, c.Column, c.Project, topicName(topics, c.Topic), written, cardLine(c))
	}
	_ = tw.Flush()
}

// cardLine is a card in one line: its title, or on a raw note the start of the
// Operator's words, what is said of it, and where its work stands.
func cardLine(c cardwork.Card) string {
	name := c.Title
	if name == "" && len(c.Notes) > 0 {
		name = "(raw) " + strings.Join(strings.Fields(c.Notes[0].Text), " ")
	}
	line := clip(name)
	if c.Later {
		line += " [deferred]"
	}
	if c.Mark != nil && c.Closed == nil {
		line += " [" + strings.TrimSpace(string(c.Mark.Kind)+" "+c.Mark.Of) + "]"
	}
	if c.Joined != nil {
		line += " [" + joinedLine(*c.Joined) + "]"
	}
	if stands := workLine(c); stands != "" {
		line += " [" + stands + "]"
	}
	return line
}

// workLine says in a few words where the work of a card stands; "" for one with
// no work.
func workLine(c cardwork.Card) string {
	w := c.Work
	if c.Start != nil {
		return clip(c.Start.Text())
	}
	if w == nil {
		return ""
	}
	var parts []string
	if w.Plan != nil {
		parts = append(parts, planLine(*w.Plan))
	}
	if c.SentBack != nil {
		parts = append(parts, "sent back")
	}
	switch {
	case w.Question != nil:
		parts = append(parts, clip(w.Question.Text()))
	case w.Result != nil:
		parts = append(parts, "Done when: "+w.Result.Verdict)
	case w.Name == "":
		parts = append(parts, w.Problem)
	case w.Session == "":
		parts = append(parts, "no session works on it")
	}
	return strings.Join(parts, ", ")
}

// joinedLine says what a card was made of.
func joinedLine(j cards.Joined) string {
	switch {
	case j.How == cards.ByTopic:
		return fmt.Sprintf("a topic as one Plan, steps: %d", len(j.Cards))
	case j.Plan:
		return fmt.Sprintf("a Plan of %d cards", len(j.Cards))
	}
	return fmt.Sprintf("made of %d cards", len(j.Cards))
}

func planLine(p overview.CardPlan) string {
	of := ""
	if p.Part == "" {
		of = " of the whole page" // it has no part with the card's title
	}
	return fmt.Sprintf("%d of %d steps done%s", p.Done, p.Total, of)
}

func topicName(topics []cards.Topic, id string) string {
	i := slices.IndexFunc(topics, func(t cards.Topic) bool { return t.ID == id })
	if i < 0 {
		return ""
	}
	return topics[i].Name
}

func runCardShow(e env, args []string) error {
	flags := flag.NewFlagSet("card show", flag.ContinueOnError)
	asJSON := flags.Bool("json", false, "print the card as JSON")
	if err := parse(flags, args); err != nil {
		return err
	}
	if flags.NArg() != 1 {
		return usageError("usage: booster card show [-json] <id>")
	}
	c, err := e.client().Card(flags.Arg(0))
	if err != nil {
		return err
	}
	if *asJSON {
		return printJSON(c)
	}
	topics, err := e.client().Topics()
	if err != nil {
		return err
	}
	printCard(os.Stdout, c, topics)
	return nil
}

func printCard(w io.Writer, c cardwork.Card, topics []cards.Topic) {
	tw := tabwriter.NewWriter(w, 0, 0, 2, ' ', 0)
	row := func(name, value string) {
		if value != "" {
			fmt.Fprintf(tw, "%s\t%s\n", name, value)
		}
	}
	row("card", c.ID)
	row("project", c.Project)
	column := string(c.Column)
	if c.Archived != nil {
		column = archiveColumn
	}
	row("column", column)
	if c.In != "" {
		row("part of", c.In+", and changed only there")
	}
	row("topic", topicName(topics, c.Topic))
	if c.Later {
		row("deferred", "yes")
	}
	row("title", c.Title)
	row("goal", c.Goal)
	row("done when", c.DoneWhen)
	if m := c.Mark; m != nil {
		row("marked", strings.TrimSpace(string(m.Kind)+" "+m.Of)+": "+strings.TrimSpace(m.Reason+" "+m.Proof))
	}
	if s := c.Start; s != nil {
		text := s.Text()
		if s.Session != nil {
			text += ", since " + minute(s.At)
		}
		row("start", text)
	}
	if c.Task != nil {
		row("task", c.Task.ID+" ("+c.Task.Project+")")
	}
	row("pull request", c.PullRequest)
	if work := c.Work; work != nil {
		row("session", work.Session)
		if work.Session == "" && work.Status == kalfa.StatusOpen {
			row("session", "none works on it")
		}
		row("checkout", work.Checkout)
		if p := work.Plan; p != nil {
			row("plan", planLine(*p)+": "+strings.TrimSuffix(p.Path+", "+p.Part, ", "))
		}
		if work.Question != nil {
			row("question", work.Question.Text())
		}
		if r := work.Result; r != nil {
			row("result", minute(r.At)+" "+r.Verdict+": "+r.Proof)
			row("done", r.Done)
		}
		row("problem", work.Problem)
	}
	if back := c.SentBack; back != nil {
		row("sent back", minute(back.At)+" to session "+back.Session.ID+": "+back.Words)
	}
	if end := c.Closed; end != nil {
		at := minute(end.At)
		if end.Day {
			at = end.At.Local().Format(time.DateOnly)
		}
		row("closed", at+" ("+string(end.How)+")")
		if end.Session != nil {
			row("sent to", end.Session.ID+" "+end.Session.Title)
		}
		row("result", strings.TrimPrefix(end.Verdict+": "+end.Result, ": "))
		row("done", end.Done)
	}
	if len(c.Yours) > 0 {
		row("the Operator's", strings.Join(partNames(c.Yours), ", "))
	}
	if c.Joined != nil {
		for i, part := range c.Joined.Cards {
			name := "made of"
			if i > 0 {
				name = " "
			}
			row(name, strings.Join([]string{part.ID, part.Project, part.Name()}, "  "))
		}
	}
	_ = tw.Flush()
	for _, n := range c.Notes {
		fmt.Fprintf(w, "\nThe Operator's note, written %s", minute(n.Written))
		if n.Context != "" {
			fmt.Fprintf(w, " while the window showed %s", n.Context)
		}
		fmt.Fprintf(w, ":\n\n%s\n", n.Text)
	}
}

func minute(t time.Time) string { return t.Local().Format("2006-01-02 15:04") }

func partNames(parts []cards.Part) []string {
	names := make([]string, len(parts))
	for i, p := range parts {
		names[i] = string(p)
	}
	return names
}

func runCardTopics(e env, args []string) error {
	flags := flag.NewFlagSet("card topics", flag.ContinueOnError)
	asJSON := flags.Bool("json", false, "print the topics as one JSON array")
	if err := parse(flags, args); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return usageError("usage: booster card topics [-json]")
	}
	topics, err := e.client().Topics()
	if err != nil {
		return err
	}
	if *asJSON {
		return printJSON(topics)
	}
	list, err := e.client().Cards()
	if err != nil {
		return err
	}
	printTopics(os.Stdout, topics, list)
	return nil
}

func printTopics(w io.Writer, topics []cards.Topic, list []cardwork.Card) {
	if len(topics) == 0 {
		fmt.Fprintln(w, "No topics.")
		return
	}
	tw := tabwriter.NewWriter(w, 0, 0, 2, ' ', 0)
	fmt.Fprintln(tw, "ID\tCARDS\tNAME\tABOUT")
	for _, t := range topics {
		open := 0
		for _, c := range list {
			if c.Topic == t.ID && c.Closed == nil {
				open++
			}
		}
		fmt.Fprintf(tw, "%s\t%d\t%s\t%s\n", t.ID, open, t.Name, t.About)
	}
	_ = tw.Flush()
}

func runCardShape(e env, args []string) error {
	flags := flag.NewFlagSet("card shape", flag.ContinueOnError)
	var sh cards.Shape
	textFlag(flags, &sh.Title, "title", "what it is, in one line")
	textFlag(flags, &sh.Goal, "goal", "what changes, in two or three lines, after a look at the code")
	textFlag(flags, &sh.DoneWhen, "done-when", "how the Operator sees that it is finished")
	textFlag(flags, &sh.TopicName, "topic", "the name of its topic; one that no topic has makes a new one, so look at booster card topics first; \"\" for none")
	textFlag(flags, &sh.TopicAbout, "topic-about", "with -topic: what that topic is about, in a few words")
	flags.BoolFunc("later", "an idea, not for now: only when the Operator says so; -later=false takes it back", func(s string) error {
		later := s != "false"
		sh.Later = &later
		return nil
	})
	of := flags.String("duplicate-of", "", "the id of the card that says the same; with -reason")
	built := flags.Bool("built", false, "it is built already; with -reason and -proof")
	reason := flags.String("reason", "", "why it is a duplicate or built, for the Operator to confirm")
	proof := flags.String("proof", "", "what shows that it is built: a pull request, a Task, a commit")
	flags.BoolVar(&sh.Unmark, "unmark", false, "take away a -duplicate-of or -built that was wrong")
	flags.Usage = func() {
		fmt.Fprintln(flags.Output(), "Usage: booster card shape [flags] <id>\n\nChanges what the flags name, all of it or nothing. A text of - is read from stdin.")
		flags.PrintDefaults()
	}
	if err := parse(flags, args); err != nil {
		return err
	}
	if flags.NArg() != 1 || flags.NFlag() == 0 || *of != "" && *built {
		return usageError("usage: booster card shape [flags] <id>, with at least one flag and not both -duplicate-of and -built (booster card shape -h)")
	}
	switch {
	case *of != "":
		sh.Mark = &cards.Mark{Kind: cards.Duplicate, Of: *of, Reason: *reason, Proof: *proof}
	case *built:
		sh.Mark = &cards.Mark{Kind: cards.Built, Reason: *reason, Proof: *proof}
	case *reason != "" || *proof != "":
		return usageError("-reason and -proof go with -duplicate-of or -built")
	}
	c, err := e.client().ShapeCard(flags.Arg(0), sh)
	if err != nil {
		return err
	}
	fmt.Printf("shaped %s: %s\n", c.ID, cardLine(c))
	return nil
}

// textFlag is a flag whose absence differs from an empty value.
func textFlag(flags *flag.FlagSet, into **string, name, usage string) {
	flags.Func(name, usage, func(s string) error {
		s, err := textOf(s)
		*into = &s
		return err
	})
}

func runCardWait(e env, args []string) error {
	flags := flag.NewFlagSet("card wait", flag.ContinueOnError)
	var other *string
	textFlag(flags, &other, "for", "the id of the card whose result it needs, or whose work changes the same files; \"\" when it waits for none any more")
	reason := flags.String("reason", "", "why, for the Operator to read")
	if err := parse(flags, args); err != nil {
		return err
	}
	if flags.NArg() != 1 || other == nil || (*other == "") != (*reason == "") {
		return usageError("usage: booster card wait -for ID -reason WHY <id>, or -for \"\" <id> to take it back")
	}
	c, err := e.client().WaitCard(flags.Arg(0), *other, *reason)
	if err != nil {
		return err
	}
	if c.Start == nil { // its work began meanwhile
		fmt.Printf("%s does not wait\n", c.ID)
		return nil
	}
	fmt.Printf("%s %s\n", c.ID, c.Start.Text())
	return nil
}

func runCardLink(e env, args []string) error {
	flags := flag.NewFlagSet("card link", flag.ContinueOnError)
	var task *string
	var links cards.Links
	textFlag(flags, &task, "task", "the id of the kalfa Task that the card became")
	project := flags.String("task-project", "", "the Project whose repository keeps the Task (the card's own)")
	textFlag(flags, &links.PullRequest, "pr", "the address of the pull request, https://…")
	if err := parse(flags, args); err != nil {
		return err
	}
	if flags.NArg() != 1 || task == nil && (links.PullRequest == nil || *project != "") {
		return usageError("usage: booster card link [-task ID [-task-project P]] [-pr URL] <id>, with at least one link")
	}
	if task != nil {
		links.Task = &cards.Task{ID: *task, Project: *project}
	}
	c, err := e.client().LinkCard(flags.Arg(0), links)
	if err != nil {
		return err
	}
	fmt.Printf("linked %s\n", c.ID)
	return nil
}

func printJSON(v any) error {
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	return enc.Encode(v)
}
