package kalfa

import "time"

// The types mirror kalfa's src/cli/json.ts, the contract of its --json
// output; a field booster does not use is left out.

// schema is the number of the document shape this package reads.
const schema = 1

// Task is one Task Record.
type Task struct {
	ID      string    `json:"id"`
	Goal    string    `json:"goal"`
	Status  string    `json:"status"` // StatusOpen or StatusClosed
	Branch  string    `json:"branch,omitempty"`
	Plan    string    `json:"plan,omitempty"` // the Plan's path from the repository root
	Started string    `json:"started"`
	Closed  string    `json:"closed,omitempty"` // a day, YYYY-MM-DD
	Record  string    `json:"record"`           // the Task Record's absolute path
	Updated time.Time `json:"updated"`
	Next    string    `json:"next,omitempty"`
	// SectionTitles are the titles of its closed Sections, the first first;
	// the last one says what was done last.
	SectionTitles []string `json:"sectionTitles,omitempty"`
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
}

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

// Agent is one kalfa Agent of the registry (kalfa agent list).
type Agent struct {
	Name string `json:"name"`
	// Store is the project key of the Agent's own repository, where its main
	// session runs; empty for an Agent that has none yet.
	Store        string   `json:"store,omitempty"`
	Repositories []string `json:"repositories"`
}
