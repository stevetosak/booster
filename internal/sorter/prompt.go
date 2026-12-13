package sorter

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"slices"
	"strings"
	"time"

	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/schema"
)

// system is what a run is told to do; it has nothing of a card.
//
//go:embed system.md
var system string

//go:embed answer.schema.json
var answerJSON []byte

var (
	answerChecker = schema.MustCompile("answer.schema.json", answerJSON)
	answerSchema  = oneLine(answerJSON)
)

func oneLine(doc []byte) string {
	var b bytes.Buffer
	_ = json.Compact(&b, doc) // the checker compiled it
	return b.String()
}

// The question of a run: what it gets on its standard input.
type (
	asked struct {
		Now      time.Time    `json:"now"`
		Projects []place      `json:"projects"`
		Topics   []askedTopic `json:"topics"`
		Fresh    []askedCard  `json:"fresh"`
		Others   []askedCard  `json:"others"`
	}
	askedTopic struct {
		Name   string       `json:"name"`
		About  string       `json:"about,omitempty"`
		Cards  int          `json:"cards"`
		Theirs []cards.Part `json:"theirs,omitempty"`
	}
	askedCard struct {
		ID       string       `json:"id"`
		Project  string       `json:"project"`
		Written  time.Time    `json:"written"`
		Window   string       `json:"window,omitempty"` // what it showed then
		Notes    []string     `json:"notes"`
		Title    string       `json:"title,omitempty"`
		Goal     string       `json:"goal,omitempty"`
		DoneWhen string       `json:"doneWhen,omitempty"`
		Topic    string       `json:"topic,omitempty"`
		Later    bool         `json:"later,omitempty"`
		Alone    bool         `json:"alone,omitempty"`
		Column   cards.Column `json:"column"`
		Theirs   []cards.Part `json:"theirs,omitempty"`
	}
)

func question(r cards.Reading, places []place) []byte {
	names, count := map[string]string{}, map[string]int{}
	for _, t := range r.Topics {
		names[t.ID] = t.Name
	}
	form := func(list []cards.Card) []askedCard {
		out := make([]askedCard, len(list))
		for i, c := range list {
			count[c.Topic]++
			out[i] = askedCard{
				ID: c.ID, Project: c.Project, Title: c.Title, Goal: c.Goal, DoneWhen: c.DoneWhen,
				Topic: names[c.Topic], Later: c.Later, Alone: c.Alone() && r.Takes(c), Column: c.Column, Theirs: c.Yours,
			}
			for j, n := range c.Notes {
				if j == 0 { // the newest
					out[i].Written, out[i].Window = n.Written, n.Context
				}
				out[i].Notes = append(out[i].Notes, n.Text)
			}
		}
		return out
	}
	q := asked{Now: r.At, Projects: append([]place{}, places...), Topics: []askedTopic{}, Fresh: form(r.Fresh), Others: form(r.Others)}
	for _, t := range r.Topics {
		q.Topics = append(q.Topics, askedTopic{Name: t.Name, About: t.About, Cards: count[t.ID], Theirs: t.Yours})
	}
	b, _ := json.Marshal(q) // it has only texts, numbers and times
	return b
}

// answer is what a run says, in the form of answer.schema.json.
type answer struct {
	Cards []struct {
		ID        string `json:"id"`
		Title     string `json:"title"`
		Goal      string `json:"goal"`
		DoneWhen  string `json:"doneWhen"`
		Topic     string `json:"topic"`
		Later     bool   `json:"later"`
		Duplicate *struct {
			Of     string `json:"of"`
			Reason string `json:"reason"`
		} `json:"duplicate"`
		Built *struct {
			Project string `json:"project"`
			Commit  string `json:"commit"`
			Reason  string `json:"reason"`
		} `json:"built"`
	} `json:"cards"`
	Topics []struct {
		Name  string `json:"name"`
		About string `json:"about"`
	} `json:"topics"`
}

// namesOne says whether the answer is about the cards that were asked for.
func (a answer) namesOne(fresh []cards.Card) bool {
	return slices.ContainsFunc(fresh, func(c cards.Card) bool { return a.has(c.ID) })
}

func (a answer) has(id string) bool {
	for _, c := range a.Cards {
		if c.ID == id {
			return true
		}
	}
	return false
}

// sorting is the answer as package cards takes it: for a card that is not new
// only its topic, and "built" only with a proof that was looked up here.
// unproven counts those that had none.
func (a answer) sorting(r cards.Reading, places []place) (out cards.Sorting, unproven int) {
	out = cards.Sorting{Kind: r.Kind, At: r.At, About: map[string]string{}}
	for _, c := range a.Cards {
		f := cards.Found{Card: c.ID, Topic: c.Topic}
		i := slices.IndexFunc(r.Fresh, func(card cards.Card) bool { return card.ID == c.ID })
		if i < 0 {
			out.Cards = append(out.Cards, f)
			continue
		}
		f.Title, f.Goal, f.DoneWhen, f.Later = c.Title, c.Goal, c.DoneWhen, c.Later
		switch {
		case c.Built != nil:
			// What stays here has its proof from its own Project alone: one day that
			// may go to the other machines, with the mark.
			if p, ok := placeNamed(places, c.Built.Project); ok && (r.Shared || strings.EqualFold(p.Project, r.Fresh[i].Project)) {
				if proof, err := p.proof(c.Built.Commit); err == nil {
					f.Mark = &cards.Mark{Kind: cards.Built, Reason: c.Built.Reason, Proof: proof}
					break
				}
			}
			unproven++
		case c.Duplicate != nil:
			f.Mark = &cards.Mark{Kind: cards.Duplicate, Of: c.Duplicate.Of, Reason: c.Duplicate.Reason}
		}
		out.Cards = append(out.Cards, f)
	}
	for _, t := range a.Topics {
		out.About[t.Name] = t.About
	}
	return out, unproven
}

func placeNamed(places []place, name string) (place, bool) {
	i := slices.IndexFunc(places, func(p place) bool { return strings.EqualFold(p.Project, name) })
	if i < 0 {
		return place{}, false
	}
	return places[i], true
}
