package kalfa

import "time"

// The types mirror kalfa's src/cli/json.ts, the contract of its --json
// output; a field booster does not use is left out.

// The numbers of the document shape this package reads. They differ only in
// that an Agent of schemaStoreOnly may have no `repositories`; what the document
// has decides how it is read, never its number.
const (
	schemaFirst     = 1
	schemaStoreOnly = 2
)

// Task is one Task Record.
type Task struct {
	ID   string `json:"id"`
	Goal string `json:"goal"`
	// DoneWhen is its finish line; none for a Task from before kalfa asked for
	// one.
	DoneWhen string    `json:"doneWhen,omitempty"`
	Status   string    `json:"status"` // StatusOpen or StatusClosed
	Branch   string    `json:"branch,omitempty"`
	Plan     string    `json:"plan,omitempty"` // the Plan's path from the repository root
	Started  string    `json:"started"`        // a day, YYYY-MM-DD
	Closed   string    `json:"closed,omitempty"`
	Record   string    `json:"record"` // the Task Record's absolute path
	Updated  time.Time `json:"updated"`
	Next     string    `json:"next,omitempty"`
	// Thread is the request thread whose work a worker's Task does, and
	// Starter the session that started a worker for the Operator's own work.
	Thread  string       `json:"thread,omitempty"`
	Starter *HostSession `json:"starter,omitempty"`
	// Session is the orchestrator or the worker that has the Task as its own,
	// the last one when it was started again, also after the close. Such a Task
	// has no branch; an older kalfa, and any other Task, gives none.
	Session *HostSession `json:"session,omitempty"`
	// SectionTitles are the titles of its closed Sections, the first first;
	// the last one says what was done last.
	SectionTitles []string `json:"sectionTitles,omitempty"`
	// StartedAt and ClosedAt are the moments of those days, and SectionTimes
	// has when each Section was closed, beside SectionTitles. An older kalfa
	// gives none of them, and a newer one leaves out, or nil, what an older
	// one did not write down.
	StartedAt    *time.Time   `json:"startedAt,omitempty"`
	ClosedAt     *time.Time   `json:"closedAt,omitempty"`
	SectionTimes []*time.Time `json:"sectionTimes,omitempty"`
	// Moved says that the Task went on on another machine of the Operator's; nil for any
	// other one, and from an older kalfa.
	Moved *Moved `json:"moved,omitempty"`
}

// Moved is where a Task is now that a session here had.
type Moved struct {
	To string `json:"to"` // the machine
	// Since is when it went there, by that machine's clock; nil for a Task that is closed
	// and where kalfa does not know it.
	Since *time.Time `json:"since,omitempty"`
	// Session is the one here that had it.
	Session HostSession `json:"session"`
}

const (
	StatusOpen   = "open"
	StatusClosed = "closed"
)

// Progress counts a Plan's or a part's steps.
type Progress struct {
	Done  int `json:"done"`
	Total int `json:"total"` // done and open; a dropped step does not count
}

// Step names a Plan's next step.
type Step struct {
	Label   string `json:"label"`
	Line    int    `json:"line"`
	SubItem *Step  `json:"subItem,omitempty"`
}

// Plan is one Plan page.
type Plan struct {
	Path     string   `json:"path"`
	Title    string   `json:"title"`
	Status   string   `json:"status"`
	Progress Progress `json:"progress"`
	Next     *Step    `json:"next,omitempty"`
	// Parts are the groups of steps under a heading each, in the page's order.
	Parts []PlanPart `json:"parts,omitempty"`
}

// PlanPart is one part of a Plan page.
type PlanPart struct {
	Group    string   `json:"group"` // its heading
	Progress Progress `json:"progress"`
}

// The statuses of a Plan; kalfa's are these and "abandoned".
const (
	PlanProposed = "proposed"
	PlanActive   = "active"
	PlanDone     = "done"
)

// Open says that work on the Plan is still to come, as kalfa counts it.
func (p Plan) Open() bool { return p.Status == PlanProposed || p.Status == PlanActive }

// Deferred is work the Operator named and has not taken on.
type Deferred struct {
	ID        string `json:"id"`
	Summary   string `json:"summary"`
	Created   string `json:"created"`
	Condition string `json:"condition,omitempty"` // only reported; it never starts the work
}

// Layer names a layer of kalfa's Memory home.
type Layer string

const (
	LayerProject  Layer = "project"
	LayerPersonal Layer = "personal"
)

// Agent is one kalfa Agent of the registry (kalfa agents list).
type Agent struct {
	Name string `json:"name"`
	// Store is the project key of the Agent's own repository, where its main
	// session runs; empty for an Agent that has none yet.
	Store string `json:"store,omitempty"`
	// Repositories are the project keys of the repositories it owns. For a
	// document without the key, Client.Agents gives the Store as the only one.
	Repositories []string `json:"repositories"`
	Systems      []string `json:"systems"` // the live systems it owns
}

// HostSession is a session in its host, as a request thread names it.
type HostSession struct {
	Host string `json:"host"` // booster or herdr
	ID   string `json:"id"`
}

// Request is one request thread between two Agents (kalfa agents request list).
type Request struct {
	ID      string `json:"id"`
	Summary string `json:"summary"`
	From    struct {
		Agent   string       `json:"agent"`
		Session *HostSession `json:"session,omitempty"`
	} `json:"from"`
	To     string `json:"to"`
	Status string `json:"status"` // open, taken, question or answered while it lives, then done or dropped
	// Hops is its place in its chain of requests, 1 for the first.
	Hops  int    `json:"hops"`
	Waits string `json:"waits,omitempty"` // WaitsOperator while the Operator must release it
	// Release is the command by which they do, on a thread that waits for it. booster
	// fills it in, by the name that this kalfa has for it.
	Release string       `json:"release,omitempty"`
	Taker   *HostSession `json:"taker,omitempty"` // the session that took it
	// Sessions are the request sessions kalfa started for the thread, the
	// last one of each side.
	Sessions *struct {
		Asker    *HostSession `json:"asker,omitempty"`
		Receiver *HostSession `json:"receiver,omitempty"`
	} `json:"sessions,omitempty"`
	Created time.Time `json:"created"`
	// Last is what happened last, by whom and when, without its text.
	Last struct {
		Verb string    `json:"verb"`
		By   string    `json:"by"` // an Agent's name, or ByOperator
		At   time.Time `json:"at"`
	} `json:"last"`
}

// Live says that an Agent still has a move to make on the thread.
func (r Request) Live() bool { return r.Status != "done" && r.Status != "dropped" }

const (
	WaitsOperator = "operator"
	ByOperator    = "operator"
	// HostBooster names booster as a session's host.
	HostBooster = "booster"
)

// NotesPlace is the folder for the notes of one project. kalfa names it and keeps
// what is in it; the files are booster's.
type NotesPlace struct {
	Key string `json:"key"` // of the project; none for what belongs to no repository
	Dir string `json:"dir"`
	// Shared says that every machine of the Operator's that syncs gets the folder.
	Shared bool `json:"shared"`
}
