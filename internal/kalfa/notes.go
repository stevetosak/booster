package kalfa

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

// The Notes: kalfa's one form of work that has no Task yet (its ADR 0006). booster's
// cards and topics are Notes wherever kalfa says so, and then only kalfa reads and
// writes their files.

// LayerMachine is the place of a Note of a folder in no repository, or of nothing.
const LayerMachine Layer = "machine"

// FormNote is the form of a place in which kalfa writes Notes. Before it come the
// card files, which booster writes itself.
const FormNote = 2

// Fields are the fields of a Note as kalfa printed them: the texts of times and the
// block of booster go through as they are, and numbers are json.Number.
type Fields map[string]any

// Note is a Note or a topic.
type Note struct {
	ID string
	// Version names the text of its file: a change says on which one it was made.
	Version string
	NotePlace
	Fields Fields
}

// NotePlace is a folder for Notes.
type NotePlace struct {
	Layer Layer `json:"layer"`
	// Key is the one of the project; in the place of no project only where the Note
	// itself says it.
	Key    string `json:"key"`
	Shared bool   `json:"shared"`
	Dir    string `json:"dir"` // none on a Note
	Form   int    `json:"form"`
	// Folders are those that ListNotesOf was asked for and whose project has its Notes
	// here.
	Folders []string `json:"folders"`
}

// NoteList is every Note and topic that this machine has.
type NoteList struct {
	// Machine is kalfa's name of this machine, as in `ready` and `made`.
	Machine       string
	Notes, Topics []Note
	Places        []NotePlace
	Problems      []string
}

// Change is one change of a Note or a topic, as kalfa's contract has it.
type Change map[string]any

var (
	// ErrNoNotes says that this kalfa is from before the Notes.
	ErrNoNotes = errors.New("this kalfa knows no Notes yet")
	// ErrNoFolders says that this kalfa does not tell the places of folders with its
	// Notes: Client.Notes does.
	ErrNoFolders = errors.New("this kalfa names no places of folders with its Notes")
	// ErrRefused says that kalfa does not make a change, however often it is asked.
	ErrRefused = errors.New("kalfa refused it")
)

// NoteConflict says that Notes changed, or went, since the version that a change was
// made on. Nothing was written.
type NoteConflict struct {
	IDs []string // topic-<id> for a topic
}

func (e *NoteConflict) Error() string {
	return "it changed in kalfa in this moment: " + strings.Join(e.IDs, ", ")
}

// conflictCode is the exit code of a conflict.
const conflictCode = 3

// outside is a folder in no repository: a run in a project that other machines have
// is refused what stays here.
const outside = string(filepath.Separator)

// ListNotes gives every Note and topic, the closed ones too.
func (c *Client) ListNotes(ctx context.Context) (NoteList, error) {
	return c.listNotes(ctx)
}

// folderOption names a folder to ListNotesOf.
const folderOption = "--folder"

// ListNotesOf is ListNotes with the place of the project in each folder among the
// places (see PlaceOf). Every folder has one, also one that is gone or in no
// repository.
func (c *Client) ListNotesOf(ctx context.Context, folders ...string) (NoteList, error) {
	p := programOf(c.command())
	if isWithout, known := c.folderless.get(p); known && isWithout {
		return NoteList{}, ErrNoFolders
	}
	var args []string
	for _, f := range folders {
		args = append(args, folderOption+"="+f)
	}
	out, err := c.listNotes(ctx, args...)
	var ended *exitError
	if errors.Is(err, ErrNoNotes) || errors.As(err, &ended) && strings.Contains(ended.says, "Unknown option '"+folderOption+"'") {
		c.folderless.set(p, true)
		return NoteList{}, ErrNoFolders
	}
	return out, err
}

// PlaceOf is the place of the project in a folder that the list was asked for.
func (l NoteList) PlaceOf(folder string) (NotePlace, bool) {
	i := slices.IndexFunc(l.Places, func(p NotePlace) bool { return slices.Contains(p.Folders, filepath.Clean(folder)) })
	if i < 0 {
		return NotePlace{}, false
	}
	return l.Places[i], true
}

func (c *Client) listNotes(ctx context.Context, more ...string) (NoteList, error) {
	args := append([]string{"planner", "note", "list", "--everywhere", "--all"}, more...)
	stdout, err := c.exec(ctx, outside, nil, append(args, "--json")...)
	if errors.Is(err, errUnknown) {
		return NoteList{}, ErrNoNotes
	}
	if err != nil {
		return NoteList{}, err
	}
	out, err := readNotes(stdout, "planner note list")
	if err != nil {
		return NoteList{}, err
	}
	for _, p := range out.Places {
		if !filepath.IsAbs(p.Dir) {
			return NoteList{}, fmt.Errorf("kalfa planner note list named %q, which is no whole path", p.Dir)
		}
	}
	return out, nil
}

// ApplyNotes makes the changes, all or none, and gives the Notes and the topics as
// they are then. operator says that the Operator made them.
func (c *Client) ApplyNotes(ctx context.Context, operator bool, changes []Change) (NoteList, error) {
	doc, err := json.Marshal(map[string]any{"schema": schemaStoreOnly, "changes": changes})
	if err != nil {
		return NoteList{}, err
	}
	args := []string{"planner", "note", "apply", "--json"}
	if operator {
		args = append(args, "--operator")
	}
	stdout, err := c.exec(ctx, outside, doc, args...)
	var ended *exitError
	switch {
	case errors.Is(err, errUnknown):
		return NoteList{}, ErrNoNotes
	case errors.As(err, &ended) && ended.code == conflictCode:
		var doc struct {
			Conflicts []struct {
				ID string `json:"id"`
			} `json:"conflicts"`
		}
		if err := read(ended.stdout, &doc, ended.what); err != nil {
			return NoteList{}, err
		}
		out := &NoteConflict{}
		for _, one := range doc.Conflicts {
			out.IDs = append(out.IDs, one.ID)
		}
		return NoteList{}, out
	case errors.As(err, &ended) && ended.code == 1 && namesAChange(ended.says, changes):
		return NoteList{}, fmt.Errorf("%w: %s", ErrRefused, ended.says)
	case err != nil:
		return NoteList{}, err
	}
	return readNotes(stdout, "planner note apply")
}

// aChange is how kalfa begins the reason why one change cannot be made: with the
// place of the change in the document.
var aChange = regexp.MustCompile(`^changes\.\d+: `)

// namesAChange says that a refusal is about one of the changes. Any other one is about
// the home, such as a lock that is held or a conflict of git in it, and passes.
func namesAChange(says string, changes []Change) bool {
	if aChange.MatchString(says) {
		return true
	}
	for _, c := range changes {
		name := c.Name()
		if rest, ok := strings.CutPrefix(says, name); ok && (strings.HasPrefix(rest, ":") || strings.HasPrefix(rest, " ")) {
			return true
		}
	}
	return false
}

// Name is the id of the Note that the change is of, or topic-<id>.
func (c Change) Name() string {
	if add, ok := c["add"].(map[string]any); ok {
		id, _ := add["id"].(string)
		return id
	}
	if id, ok := c["topic"].(string); ok {
		return "topic-" + id
	}
	for _, verb := range []string{"change", "remove"} {
		if id, ok := c[verb].(string); ok {
			return id
		}
	}
	return ""
}

func readNotes(stdout []byte, what string) (NoteList, error) {
	var doc struct {
		Machine  string            `json:"machine"`
		Notes    []json.RawMessage `json:"notes"`
		Topics   []json.RawMessage `json:"topics"`
		Places   []NotePlace       `json:"places"`
		Problems []string          `json:"problems"`
	}
	if err := read(stdout, &doc, what); err != nil {
		return NoteList{}, err
	}
	out := NoteList{Machine: doc.Machine, Places: doc.Places, Problems: doc.Problems}
	for _, part := range []struct {
		from []json.RawMessage
		to   *[]Note
	}{{doc.Notes, &out.Notes}, {doc.Topics, &out.Topics}} {
		for _, raw := range part.from {
			n, err := ReadNote(raw)
			if err != nil {
				return NoteList{}, fmt.Errorf("kalfa %s: a Note in another form", what)
			}
			*part.to = append(*part.to, n)
		}
	}
	return out, nil
}

// MarshalJSON gives a Note as kalfa printed it.
func (n Note) MarshalJSON() ([]byte, error) { return json.Marshal(n.Fields) }

// UnmarshalJSON reads one that kalfa printed.
func (n *Note) UnmarshalJSON(b []byte) (err error) {
	*n, err = ReadNote(b)
	return err
}

// ReadNote reads a Note that kalfa printed.
func ReadNote(b []byte) (Note, error) {
	var head struct {
		ID      string `json:"id"`
		Version string `json:"version"`
		NotePlace
	}
	if err := json.Unmarshal(b, &head); err != nil {
		return Note{}, err
	}
	if head.ID == "" || head.Version == "" {
		return Note{}, errors.New("it has no id or no version")
	}
	d := json.NewDecoder(bytes.NewReader(b))
	d.UseNumber()
	out := Note{ID: head.ID, Version: head.Version, NotePlace: head.NotePlace}
	err := d.Decode(&out.Fields)
	return out, err
}
