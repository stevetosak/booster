// Package cardwork shows where the work of each card stands. A card keeps only
// what it was given (package cards); whether it is in work, and whether it waits
// for the Operator, follows from its kalfa Task and that Task's session each
// time that it is asked for. So no call sets it, and nothing keeps it up to date
// by hand.
package cardwork

import (
	"cmp"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/overview"
	"github.com/stevetosak/booster/internal/session"
)

// The columns that follow from a card's work.
const (
	InWork cards.Column = "work" // its Task is open
	ForYou cards.Column = "you"  // its Task asks the Operator, or has a result
)

// Card is a card as the Board shows it.
type Card struct {
	cards.Card
	// Column is where the card shows. It hides the one that is stored, to which
	// the card comes back when the link to its Task is taken away.
	Column cards.Column `json:"column"`
	// Made says that booster made the card from a Task that no card is tied to:
	// it is kept nowhere, and it has none of the Operator's words.
	Made bool `json:"made,omitempty"`
	// Work is what is known of the Task of an open card; none without one.
	Work *Work `json:"work,omitempty"`
	// Start is what became of a card of Ready that has no Task yet.
	Start *Start `json:"start,omitempty"`
	// In is the card that this one is a part of now; none for one that stands on
	// the Board or in the archive itself.
	In string `json:"in,omitempty"`
}

// Work is where a card's Task stands.
type Work struct {
	// Name is the Task's, made from its id; none for a Task that is not known.
	Name   string `json:"name,omitempty"`
	Status string `json:"status,omitempty"` // kalfa.StatusOpen or kalfa.StatusClosed
	Branch string `json:"branch,omitempty"`
	Record string `json:"record,omitempty"` // the path of the Task Record
	// Started is when the Task was started.
	Started time.Time `json:"started,omitzero"`
	// Checkout is the folder with the Task's branch, where a new session for it
	// would start; none when no checkout has the branch.
	Checkout string `json:"checkout,omitempty"`
	// Session is the live session that works on the Task, and for a card that was
	// sent back also the one that got the words; none when no session works on it.
	Session string `json:"session,omitempty"`
	// Starter is the session of booster that started the Task for the Operator;
	// it may have ended since.
	Starter string `json:"starter,omitempty"`
	// Question is what the Task's session asks the Operator.
	Question *Question `json:"question,omitempty"`
	// Result is what the closed Task gave, until the Operator accepts it or sends
	// it back.
	Result *Result `json:"result,omitempty"`
	// Plan is how far the Plan of a card that is one is.
	Plan *overview.CardPlan `json:"plan,omitempty"`
	// Problem says why the work is not known as it is now.
	Problem string `json:"problem,omitempty"`
}

// Result is what a closed Task gave.
type Result struct {
	cards.Result
	At time.Time `json:"at"` // when the Task was closed
}

// madeID begins the id of a card that booster made. No id of a stored card has a
// colon.
const madeID = "task:"

func idOf(t overview.WorkedTask) string { return madeID + t.Project + ":" + t.ID }

func isMade(id string) bool { return strings.HasPrefix(id, madeID) }

// TaskOf gives the Task in the id of a card that booster made.
func TaskOf(id string) (project, task string, ok bool) {
	rest, ok := strings.CutPrefix(id, madeID)
	if !ok {
		return "", "", false
	}
	i := strings.LastIndex(rest, ":")
	return rest[:max(i, 0)], rest[i+1:], true
}

// now is what the work of the cards is made from, at one moment.
type now struct {
	tasks    overview.Tasks
	sessions []session.Info
	// stored are the cards of the Board, and starts what became of those of Ready.
	stored   []cards.Card
	starts   cards.Starts
	troubles map[string]trouble
	line     map[string]int
}

// show gives a stored card with its work.
func (n now) show(c cards.Card) Card {
	out := Card{Card: c, Column: c.Column, Start: n.startOf(c)}
	if c.Task == nil || c.Closed != nil {
		return out
	}
	t, err := n.tasks.Find(c.Task.Project, c.Task.ID)
	switch {
	case errors.Is(err, overview.ErrNoTask) && n.starts.Elsewhere(c): // and its Record too
		out.Column, out.Work = InWork, &Work{Problem: "its work is on the machine " + c.ReadyOn}
		return out
	case errors.Is(err, overview.ErrNoTask):
		out.Work = &Work{Problem: err.Error()}
		return out
	case err != nil: // the link says that the work began
		out.Column, out.Work = InWork, &Work{Problem: err.Error()}
		return out
	}
	out.Work = workOf(t)
	if t.Status == kalfa.StatusOpen {
		out.Column = columnOf(t)
		return out
	}
	switch back := c.SentBack; {
	case t.Closing == nil:
		out.Column, out.Work.Problem = InWork, "its result is not read yet"
	case back != nil && back.Task == *c.Task && !t.ClosedMoment().After(back.At):
		out.Column = columnOf(t)
		if out.Work.Session == "" && n.lives(back.Session.ID) {
			out.Work.Session = back.Session.ID
		}
	default:
		out.Column, out.SentBack = ForYou, nil
		out.Work.Question = nil
		out.Work.Result, out.Work.Problem = resultOf(t), cmp.Or(t.Closing.Err, out.Work.Problem)
	}
	return out
}

func (n now) lives(id string) bool {
	return slices.ContainsFunc(n.sessions, func(s session.Info) bool { return s.ID == id })
}

// columnOf is where a card with work to do stands. Only a question of the Task's
// own session waits for the Operator.
func columnOf(t overview.WorkedTask) cards.Column {
	if t.Session != nil && overview.Waits(*t.Session) {
		return ForYou
	}
	return InWork
}

func workOf(t overview.WorkedTask) *Work {
	w := &Work{Name: t.Name(), Status: t.Status, Branch: t.Branch, Record: t.Record, Started: t.StartedMoment(), Checkout: t.Checkout, Plan: t.Plan}
	if t.Starter != nil && t.Starter.Host == kalfa.HostBooster {
		w.Starter = t.Starter.ID
	}
	if t.Session != nil {
		w.Session = t.Session.ID
		if overview.Waits(*t.Session) {
			w.Question = questionOf(*t.Session, t.Checkout)
		}
	}
	if t.Fault != "" {
		w.Problem = fmt.Sprintf("this is how it was when kalfa answered last: %s", t.Fault)
	}
	return w
}

func resultOf(t overview.WorkedTask) *Result {
	verdict, proof := kalfa.Answer(t.Closing.Text(kalfa.PartDoneWhen))
	return &Result{At: t.ClosedMoment(), Result: cards.Result{Verdict: string(verdict), Proof: proof, Done: t.Closing.Text(kalfa.PartDone)}}
}

// made gives a card for each open Task with a live session that no open card of
// the Board is tied to.
func (n now) made() []Card {
	var out []Card
	for _, t := range n.tasks.Live() {
		if !slices.ContainsFunc(n.stored, func(c cards.Card) bool { return c.Closed == nil && isTask(c.Task, t) }) {
			out = append(out, makeCard(t))
		}
	}
	return out
}

func isTask(link *cards.Task, t overview.WorkedTask) bool {
	return link != nil && link.ID == t.ID && strings.EqualFold(link.Project, t.Project)
}

func makeCard(t overview.WorkedTask) Card {
	column := columnOf(t)
	return Card{
		Card: cards.Card{
			ID: idOf(t), Project: t.Project, Column: column, Title: t.Name(), Goal: t.Goal, DoneWhen: t.DoneWhen,
			Notes: []cards.Note{}, // in JSON a list is never null
			Task:  &cards.Task{Project: t.Project, ID: t.ID},
		},
		Column: column, Made: true, Work: workOf(t),
	}
}

// list gives the cards of the Board column by column: those of the stored
// columns in their own order, In work with the last started first, and For you
// with the questions before the results: the one that waits the longest first,
// and then the last result first.
func (n now) list() []Card {
	out := make([]Card, 0, len(n.stored)) // in JSON a list is never null
	for _, c := range n.stored {
		out = append(out, n.show(c))
	}
	out = append(out, n.made()...)
	order := []cards.Column{cards.Inbox, cards.Ready, InWork, ForYou, cards.Done}
	slices.SortStableFunc(out, func(a, b Card) int {
		if c := cmp.Compare(slices.Index(order, a.Column), slices.Index(order, b.Column)); c != 0 {
			return c
		}
		switch a.Column {
		case InWork:
			return b.Work.Started.Compare(a.Work.Started)
		case ForYou:
			return compareForYou(*a.Work, *b.Work)
		}
		return 0
	})
	return out
}

func compareForYou(a, b Work) int {
	switch {
	case a.Question != nil && b.Question != nil:
		return a.Question.Since.Compare(b.Question.Since)
	case a.Question != nil:
		return -1
	case b.Question != nil:
		return 1
	}
	return b.Result.At.Compare(a.Result.At)
}
