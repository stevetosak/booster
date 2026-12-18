package cards

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"time"
)

// The form of a card and of a topic in a file of their own. A file says nothing
// of another Project than its own, unless both are shared: what a card has of one
// is an aside, which stays in the state folder.

// formNow is the form that this booster writes. A file with a later one is left
// as it is.
const formNow = 1

type (
	cardDoc struct {
		Schema int    `json:"schema,omitempty"` // of the file, so none on a part
		ID     string `json:"id"`
		// Key and Project say which Project a card is of, only where the folder of
		// the file or the card that it is a part of does not say it.
		Key     string `json:"key,omitempty"`
		Project string `json:"project,omitempty"`

		Machine     string       `json:"machine,omitempty"`
		Column      Column       `json:"column"`
		Rank        float64      `json:"rank,omitempty"`
		Approved    *time.Time   `json:"approved,omitempty"`
		ReadyOn     string       `json:"readyOn,omitempty"`
		Notes       []noteDoc    `json:"notes"`
		Title       string       `json:"title,omitempty"`
		Goal        string       `json:"goal,omitempty"`
		DoneWhen    string       `json:"doneWhen,omitempty"`
		Body        string       `json:"body,omitempty"`
		Condition   string       `json:"condition,omitempty"`
		Topic       string       `json:"topic,omitempty"` // its id
		Later       bool         `json:"later,omitempty"`
		Mark        *markDoc     `json:"mark,omitempty"`
		Yours       []Part       `json:"yours,omitempty"`
		Task        *taskDoc     `json:"task,omitempty"`
		SentBack    *sentBackDoc `json:"sentBack,omitempty"`
		PullRequest string       `json:"pullRequest,omitempty"`
		Closed      *closedDoc   `json:"closed,omitempty"`
		Joined      *joinedDoc   `json:"joined,omitempty"`
		Local       bool         `json:"local,omitempty"`
		Made        time.Time    `json:"made,omitzero"`
		MadeDay     bool         `json:"madeDay,omitempty"`
	}
	noteDoc struct {
		Text    string    `json:"text"`
		Written time.Time `json:"written"`
		Context string    `json:"context,omitempty"`
	}
	markDoc struct {
		Kind   How    `json:"kind"`
		Of     string `json:"of,omitempty"`
		Reason string `json:"reason,omitempty"`
		Proof  string `json:"proof,omitempty"`
	}
	taskDoc struct {
		Key     string `json:"key,omitempty"` // none for the card's own Project
		Project string `json:"project,omitempty"`
		ID      string `json:"id"`
	}
	sessionDoc struct {
		ID    string `json:"id"`
		Title string `json:"title,omitempty"`
	}
	sentBackDoc struct {
		Words   string     `json:"words"`
		At      time.Time  `json:"at"`
		Session sessionDoc `json:"session"`
		Task    *taskDoc   `json:"task,omitempty"`
	}
	closedDoc struct {
		How     How         `json:"how"`
		At      time.Time   `json:"at"`
		Day     bool        `json:"day,omitempty"`
		Session *sessionDoc `json:"session,omitempty"`
		Result  string      `json:"result,omitempty"`
		Verdict string      `json:"verdict,omitempty"`
		Done    string      `json:"done,omitempty"`
	}
	joinedDoc struct {
		How   Join      `json:"how"`
		Plan  bool      `json:"plan,omitempty"`
		At    time.Time `json:"at"`
		Cards []cardDoc `json:"cards"`
	}
	topicDoc struct {
		Schema  int       `json:"schema"`
		ID      string    `json:"id"`
		Key     string    `json:"key,omitempty"`
		Project string    `json:"project,omitempty"`
		Made    time.Time `json:"made"`
		Name    string    `json:"name"`
		About   string    `json:"about,omitempty"`
		Yours   []Part    `json:"yours,omitempty"`
		Local   bool      `json:"local,omitempty"`
	}
)

// aside is what a card has and its file does not say, since it is of another
// Project than the card.
type aside struct {
	// Contexts are what the window showed, by when the note was written.
	Contexts map[string]said `json:"contexts,omitempty"`
	// Titles are those of sessions, by their ids.
	Titles      map[string]said `json:"titles,omitempty"`
	Task        *Task           `json:"task,omitempty"`
	BackTask    *Task           `json:"backTask,omitempty"`
	PullRequest string          `json:"pullRequest,omitempty"`
	Result      string          `json:"result,omitempty"`
	Done        string          `json:"done,omitempty"`
	Unasked     bool            `json:"unasked,omitempty"`
}

// said is a text and the Project that it is of; none where that is not known.
type said struct {
	Text    string `json:"text"`
	Project string `json:"project,omitempty"`
}

func (a aside) isEmpty() bool {
	return len(a.Contexts) == 0 && len(a.Titles) == 0 && a.Task == nil && a.BackTask == nil && a.PullRequest == "" && a.Result == "" && a.Done == "" && !a.Unasked
}

func writtenKey(at time.Time) string { return at.UTC().Format(time.RFC3339Nano) }

// cardFile gives the form of a card for the folder p, and puts what stays on this
// machine in left, by the ids of the card and of what it was made of.
func (w where) cardFile(c Card, p Folder, left map[string]aside) cardDoc {
	doc := w.cardForm(c, p, left)
	doc.Schema = formNow
	doc.Key, doc.Project = w.projectIn(c.Project, p)
	return doc
}

// projectIn is how a file in the folder p says which Project it is of.
func (w where) projectIn(project string, p Folder) (key, name string) {
	h, _ := w.home(project)
	switch {
	case p.Key == "":
		return h.Key, h.Project
	case h.Key != p.Key:
		return w.projectRef(h)
	case w.sharesKey(h):
		return "", h.Project
	}
	return "", ""
}

// projectRef names a Project by its key, for which each machine has its own name.
func (w where) projectRef(h Home) (key, name string) {
	if h.Key == "" || w.sharesKey(h) {
		name = h.Project
	}
	return h.Key, name
}

func (w where) cardForm(c Card, p Folder, left map[string]aside) cardDoc {
	out := aside{Unasked: c.Unasked}
	doc := cardDoc{
		ID: c.ID, Machine: c.Machine, Column: c.Column, Rank: c.Rank, Approved: c.Approved, ReadyOn: c.ReadyOn,
		Notes: make([]noteDoc, len(c.Notes)), Title: c.Title, Goal: c.Goal, DoneWhen: c.DoneWhen,
		Topic: c.Topic, Later: c.Later, Yours: c.Yours, Local: c.Local, Body: c.Body, Condition: c.Condition, Made: c.Added, MadeDay: c.AddedDay,
	}
	for i, n := range c.Notes {
		doc.Notes[i] = noteDoc{Text: n.Text, Written: n.Written, Context: n.Context}
		if n.Context != "" && !w.kin(c.Project, n.Of) {
			doc.Notes[i].Context = ""
			put(&out.Contexts, writtenKey(n.Written), said{n.Context, n.Of})
		}
	}
	if c.Mark != nil {
		doc.Mark = new(markDoc(*c.Mark))
	}
	doc.Task, out.Task = w.taskIn(c, c.Task)
	if w.isOf(c, c.PullRequest) {
		doc.PullRequest = c.PullRequest
	} else {
		out.PullRequest = c.PullRequest
	}
	if b := c.SentBack; b != nil {
		doc.SentBack = &sentBackDoc{Words: b.Words, At: b.At, Session: w.sessionIn(c, b.Session, &out)}
		doc.SentBack.Task, out.BackTask = w.taskIn(c, &b.Task)
	}
	if e := c.Closed; e != nil {
		doc.Closed = &closedDoc{How: e.How, At: e.At, Day: e.Day, Result: e.Result, Verdict: e.Verdict, Done: e.Done}
		if e.Session != nil {
			doc.Closed.Session = new(w.sessionIn(c, *e.Session, &out))
		}
		if e.How == Accepted && c.Task != nil && !w.kin(c.Project, c.Task.Project) {
			doc.Closed.Result, doc.Closed.Done, out.Result, out.Done = "", "", e.Result, e.Done
		}
	}
	if j := c.Joined; j != nil {
		doc.Joined = &joinedDoc{How: j.How, Plan: j.Plan, At: j.At, Cards: make([]cardDoc, len(j.Cards))}
		for i, part := range j.Cards {
			doc.Joined.Cards[i] = w.cardForm(part, p, left)
			if !strings.EqualFold(part.Project, c.Project) {
				h, _ := w.home(part.Project)
				doc.Joined.Cards[i].Key, doc.Joined.Cards[i].Project = w.projectRef(h)
			}
		}
	}
	if !out.isEmpty() && left != nil {
		left[c.ID] = out
	}
	return doc
}

func put[V any](m *map[string]V, key string, v V) {
	if *m == nil {
		*m = map[string]V{}
	}
	(*m)[key] = v
}

// taskIn is the link of a card to a Task as the file has it, or as it stays on
// this machine.
func (w where) taskIn(c Card, t *Task) (in *taskDoc, out *Task) {
	switch {
	case t == nil || t.ID == "":
		return nil, nil
	case strings.EqualFold(t.Project, c.Project):
		return &taskDoc{ID: t.ID}, nil
	case !w.kin(c.Project, t.Project):
		return nil, new(*t)
	}
	h, _ := w.home(t.Project)
	doc := &taskDoc{ID: t.ID}
	doc.Key, doc.Project = w.projectRef(h)
	return doc, nil
}

func (w where) sessionIn(c Card, s Session, out *aside) sessionDoc {
	if s.Title == "" || w.kin(c.Project, s.Project) {
		return sessionDoc{ID: s.ID, Title: s.Title}
	}
	put(&out.Titles, s.ID, said{s.Title, s.Project})
	return sessionDoc{ID: s.ID}
}

// isOf says that the address of a pull request may stand in a card's file: it is
// of no other Project that is known here.
func (w where) isOf(c Card, address string) bool {
	key := repositoryOf(address)
	return key == "" || !slices.ContainsFunc(w.Homes, func(h Home) bool { return h.Key == key && !w.kin(c.Project, h.Project) })
}

// repositoryOf is the key of the repository of a pull request: the host, the
// owner and the name in its address.
func repositoryOf(address string) string {
	u, err := url.Parse(address)
	if err != nil {
		return ""
	}
	path := strings.Split(strings.Trim(u.Path, "/"), "/")
	if u.Host == "" || len(path) < 2 {
		return ""
	}
	return strings.ToLower(u.Hostname() + "/" + path[0] + "/" + path[1])
}

// card reads a card from its file in the folder p, with what stays on this machine.
func (w where) card(doc cardDoc, p Folder, left map[string]aside) Card {
	project := w.projectOf(doc.Key, doc.Project)
	if p.Key != "" {
		project = w.named(p.Key, doc.Project)
	}
	return w.cardOf(doc, project, left)
}

// projectOf is the name of a Project that a file tells by its key or its name.
func (w where) projectOf(key, name string) string {
	if key == "" {
		return name
	}
	if here := w.named(key, name); here != key || name == "" {
		return here
	}
	return name
}

func (w where) cardOf(doc cardDoc, project string, left map[string]aside) Card {
	own := left[doc.ID]
	c := Card{
		ID: doc.ID, Project: project, Machine: doc.Machine, Column: doc.Column, Rank: doc.Rank, Approved: doc.Approved, ReadyOn: doc.ReadyOn,
		Notes: make([]Note, len(doc.Notes)), Title: doc.Title, Goal: doc.Goal, DoneWhen: doc.DoneWhen,
		Topic: doc.Topic, Later: doc.Later, Yours: slices.Clone(doc.Yours), PullRequest: doc.PullRequest, Unasked: own.Unasked, Local: doc.Local,
		Body: doc.Body, Condition: doc.Condition, Added: doc.Made, AddedDay: doc.MadeDay,
	}
	for i, n := range doc.Notes {
		c.Notes[i] = Note{Text: n.Text, Written: n.Written, Context: n.Context}
		if n.Context != "" {
			c.Notes[i].Of = project
		} else if s, ok := own.Contexts[writtenKey(n.Written)]; ok {
			c.Notes[i].Context, c.Notes[i].Of = s.Text, s.Project
		}
	}
	if doc.Mark != nil {
		c.Mark = new(Mark(*doc.Mark))
	}
	if c.PullRequest == "" {
		c.PullRequest = own.PullRequest
	}
	c.Task = w.task(doc.Task, project, own.Task)
	if b := doc.SentBack; b != nil {
		c.SentBack = &SentBack{Words: b.Words, At: b.At, Session: own.session(b.Session, project)}
		if t := w.task(b.Task, project, own.BackTask); t != nil {
			c.SentBack.Task = *t
		}
	}
	if e := doc.Closed; e != nil {
		c.Closed = &Closed{How: e.How, At: e.At, Day: e.Day, Result: e.Result, Verdict: e.Verdict, Done: e.Done}
		if e.Session != nil {
			c.Closed.Session = new(own.session(*e.Session, project))
		}
		if e.How == Accepted && e.Result == "" && e.Done == "" {
			c.Closed.Result, c.Closed.Done = own.Result, own.Done
		}
	}
	if j := doc.Joined; j != nil {
		c.Joined = &Joined{How: j.How, Plan: j.Plan, At: j.At, Cards: make([]Card, len(j.Cards))}
		for i, part := range j.Cards {
			of := project
			if part.Key != "" || part.Project != "" {
				of = w.projectOf(part.Key, part.Project)
			}
			c.Joined.Cards[i] = w.cardOf(part, of, left)
		}
	}
	return c
}

func (w where) task(doc *taskDoc, project string, own *Task) *Task {
	switch {
	case doc == nil:
		return copied(own)
	case doc.Key != "" || doc.Project != "":
		project = w.projectOf(doc.Key, doc.Project)
	}
	return &Task{Project: project, ID: doc.ID}
}

// keepBeside puts in left what a card has and its file does not say. cardFile names what
// may not stand there; but what stayed on this machine once also stays out of a file that
// did not change there, when its Project goes to the other machines meanwhile.
func (w where) keepBeside(c Card, e entry, left map[string]aside) {
	var doc cardDoc
	b, err := json.Marshal(e.doc)
	if err != nil || json.Unmarshal(b, &doc) != nil {
		return // it is written as it is
	}
	says := map[string]Card{}
	read := w.card(doc, e.folder, left)
	read.each(func(p *Card) { says[p.ID] = *p })
	c.each(func(p *Card) {
		if now, there := says[p.ID]; there {
			out := left[p.ID]
			if out.add(*p, now); !out.isEmpty() {
				left[p.ID] = out
			}
		}
	})
}

// add takes what a card has and the same one as it is read does not.
func (a *aside) add(has, read Card) {
	for i, n := range has.Notes {
		if n.Context != "" && i < len(read.Notes) && read.Notes[i].Context == "" {
			put(&a.Contexts, writtenKey(n.Written), said{n.Context, n.Of})
		}
	}
	title := func(has, read Session) {
		if has.Title != "" && read.Title == "" {
			put(&a.Titles, has.ID, said{has.Title, has.Project})
		}
	}
	if has.Task != nil && read.Task == nil {
		a.Task = copied(has.Task)
	}
	if read.PullRequest == "" {
		a.PullRequest = has.PullRequest
	}
	if b, r := has.SentBack, read.SentBack; b != nil && r != nil {
		title(b.Session, r.Session)
		if b.Task.ID != "" && r.Task.ID == "" {
			a.BackTask = copied(&b.Task)
		}
	}
	if e, r := has.Closed, read.Closed; e != nil && r != nil {
		if e.Session != nil && r.Session != nil {
			title(*e.Session, *r.Session)
		}
		if e.How == Accepted && r.Result == "" && r.Done == "" {
			a.Result, a.Done = e.Result, e.Done
		}
	}
}

func (a aside) session(doc sessionDoc, project string) Session {
	s := Session{ID: doc.ID, Title: doc.Title}
	if s.Title != "" {
		s.Project = project
	} else if t, ok := a.Titles[doc.ID]; ok {
		s.Title, s.Project = t.Text, t.Project
	}
	return s
}

// topicFile gives the form of a topic for the place p.
func (w where) topicFile(t Topic, p Folder) topicDoc {
	doc := topicDoc{Schema: formNow, ID: t.ID, Made: t.Made, Name: t.Name, About: t.About, Yours: t.Yours, Local: t.Local}
	if t.Project != "" {
		doc.Key, doc.Project = w.projectIn(t.Project, p)
	}
	return doc
}

func (w where) topic(doc topicDoc, p Folder) Topic {
	t := Topic{ID: doc.ID, Made: doc.Made, Name: doc.Name, About: doc.About, Yours: slices.Clone(doc.Yours), Local: doc.Local, Project: w.projectOf(doc.Key, doc.Project)}
	if p.Key != "" {
		t.Project = w.named(p.Key, doc.Project)
	}
	return t
}

// The names of the files. An id has letters and digits alone, so no card has the
// name of a topic's file.
var (
	cardName  = regexp.MustCompile(`^([0-9A-Za-z]+)\.json$`)
	topicName = regexp.MustCompile(`^topic-([0-9A-Za-z]+)\.json$`)
	anID      = regexp.MustCompile(`^[0-9A-Za-z]+$`)
)

func nameOfCard(id string) string  { return id + ".json" }
func nameOfTopic(id string) string { return "topic-" + id + ".json" }

// What is wrong with a file, in words that have nothing of what is in it.
var (
	errNewer = errors.New("a newer booster wrote it")
	errForm  = errors.New("it has not the form of a card")
)

// readDoc reads a card's or a topic's file.
func readDoc(b []byte, id string, into any) error {
	var head struct {
		Schema int    `json:"schema"`
		ID     string `json:"id"`
	}
	if err := json.Unmarshal(b, &head); err != nil {
		return errors.New(fault(err))
	}
	if head.Schema > formNow {
		return errNewer
	}
	if head.ID != id {
		return fmt.Errorf("%w: its id is not its name", errForm)
	}
	if err := json.Unmarshal(b, into); err != nil {
		return errors.New(fault(err))
	}
	if c, ok := into.(*cardDoc); ok && !slices.Contains([]Column{Inbox, Ready, Done}, c.Column) {
		return fmt.Errorf("%w: it stands in no column", errForm)
	}
	return nil
}

// values is a document as JSON has it, to compare and to change it field by field.
func values(doc any) map[string]any {
	b, err := json.Marshal(doc)
	if err != nil {
		return nil
	}
	return parsed(b)
}

func parsed(b []byte) map[string]any {
	d := json.NewDecoder(bytes.NewReader(b))
	d.UseNumber() // as it is written
	var out map[string]any
	if d.Decode(&out) != nil {
		return nil
	}
	return out
}
