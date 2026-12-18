package cards

import (
	"maps"
	"reflect"
	"slices"
	"time"

	"github.com/stevetosak/booster/internal/kalfa"
)

// A card as a Note of kalfa (kalfa's ADR 0006), and back. Where kalfa keeps Notes,
// booster turns each one into the document that a card's file would have, so that all
// the rules of what a file says hold for both. This is the mirror of what kalfa does
// when it reads a card file as a Note.
//
// The fields of the board alone stand in the Note's block `booster`, which kalfa keeps
// and does not read. Texts of times go through as they are: what this machine keeps of
// a card, and whether an agent got it, is found by them.

// blockNow is the form of the block that this booster writes; one with a later form is
// left as it is.
const blockNow = 1

type object = map[string]any

// The states of a Note.
const (
	stateInbox    = "inbox"
	stateDeferred = "deferred"
	stateReady    = "ready"
	stateDone     = "done"
	stateDropped  = "dropped"
)

func isClosedState(state any) bool { return state == stateDone || state == stateDropped }

const (
	// restOfBlock has in a document the fields of the block that this booster does not
	// know.
	restOfBlock = "restOfBlock"
	// readyOn is no field of a Note that can be set: what differs in it asks for the
	// yes anew on this machine.
	readyOn = "readyOn"
)

// asIs are the fields with the same name and the same form in both, and ofBoard those
// that stand in the block so.
var (
	asIs    = []string{"title", "goal", "doneWhen", "topic", "body", "condition"}
	ofBoard = []string{"project", "rank", "local", "pullRequest", "mark", "sentBack", "joined"}
	// inBlock are all the fields of the block, and inCard and inTopic those of a
	// document.
	inBlock = append([]string{"schema", "taskProject", "contexts", "markRefused", "closed", "unknown"}, ofBoard...)
	inCard  = slices.Concat(asIs, ofBoard, []string{"schema", "id", "key", "column", "later", "notes", "yours", "task", "approved", "readyOn", "closed", "machine", "made", "madeDay", restOfBlock})
	inTopic = []string{"schema", "id", "key", "project", "local", "made", "name", "about", "yours", restOfBlock}
)

func sub(of object, name string) object {
	out, _ := of[name].(object)
	return out
}

func list(of object, name string) []any {
	out, _ := of[name].([]any)
	return out
}

// copyTo copies the fields that are there.
func copyTo(to, from object, names ...string) {
	for _, name := range names {
		if v := from[name]; v != nil {
			to[name] = v
		}
	}
}

// putField sets a field that says something.
func putField(to object, name string, v any) {
	if v == nil {
		return
	}
	if r := reflect.ValueOf(v); (r.Kind() == reflect.Map || r.Kind() == reflect.Slice) && r.Len() == 0 {
		return
	}
	to[name] = v
}

// others are the fields of an object with other names than these.
func others(of object, names []string) object {
	out := object{}
	for name, v := range of {
		if !slices.Contains(names, name) {
			out[name] = v
		}
	}
	return out
}

// alias gives kalfa's name of a machine as booster calls it: each takes the name of
// this one for itself, and they can differ.
type alias struct{ kalfa, booster string }

func (a alias) of(machine any) any {
	if machine != nil && machine == a.kalfa {
		return a.booster
	}
	return machine
}

// docOf gives the document of a Note's card, or of a topic. One whose block a newer
// booster wrote gives errNewer.
func docOf(n kalfa.Note, isTopic bool, names alias) (object, error) {
	f := object(n.Fields)
	block := sub(f, "booster")
	if form, _ := block["schema"].(interface{ Int64() (int64, error) }); form != nil {
		if v, err := form.Int64(); err != nil || v > blockNow {
			return nil, errNewer
		}
	}
	doc := maps.Clone(sub(block, "unknown"))
	if doc == nil {
		doc = object{}
	}
	doc["schema"], doc["id"] = formNow, n.ID
	if n.Layer != kalfa.LayerProject {
		copyTo(doc, f, "key")
	}
	copyTo(doc, block, "project", "local")
	if rest := others(block, inBlock); len(rest) > 0 {
		doc[restOfBlock] = rest
	}
	yours := slices.Clone(list(f, "yours"))
	if isTopic {
		copyTo(doc, f, "name", "about")
		putField(doc, "made", moment(f["made"]))
		putField(doc, "yours", yours)
		return doc, nil
	}
	copyTo(doc, f, asIs...)
	copyTo(doc, block, ofBoard...)
	if block["markRefused"] == true {
		yours = append(yours, string(PartMark))
	}
	putField(doc, "yours", yours)
	switch state := f["state"]; {
	case state == stateDeferred:
		doc["column"], doc["later"] = string(Inbox), true
	case isClosedState(state):
		doc["column"] = string(Done)
	default:
		doc["column"] = state
	}
	contexts := sub(block, "contexts")
	notes := []any{}
	for _, w := range list(f, "words") {
		if w, ok := w.(object); ok {
			note := maps.Clone(w)
			if at, ok := w["written"].(string); ok {
				putField(note, "context", contexts[at])
			}
			notes = append(notes, note)
		}
	}
	doc["notes"] = notes
	if task := sub(f, "task"); task != nil {
		task = maps.Clone(task)
		putField(task, "project", block["taskProject"])
		doc["task"] = task
	}
	if ready := sub(f, "ready"); ready != nil {
		putField(doc, "approved", moment(ready["at"]))
		putField(doc, "readyOn", names.of(ready["machine"]))
	}
	if closed := sub(f, "closed"); closed != nil {
		end := maps.Clone(sub(block, "closed"))
		if end == nil {
			end = object{}
		}
		copyTo(end, closed, "result")
		putField(end, "at", moment(closed["at"]))
		if _, ok := dayOf(closed["at"]); ok {
			end["day"] = true
		}
		if end["how"] == nil { // it was closed in kalfa and not on the Board
			end["how"] = string(InKalfa)
			if f["state"] == stateDropped {
				end["how"] = string(Dropped)
			}
		}
		doc["closed"] = end
	}
	made := sub(f, "made")
	putField(doc, "made", moment(made["at"]))
	if _, ok := dayOf(made["at"]); ok {
		doc["madeDay"] = true
	}
	putField(doc, "machine", names.of(made["machine"]))
	return doc, nil
}

// moment gives a time as a file has it: for a day alone, where it begins here.
func moment(v any) any {
	if at, ok := dayOf(v); ok {
		return at.Format(time.RFC3339)
	}
	return v
}

// dayOf reads a time of kalfa's that is a day alone, as what it made of an old deferred
// item has it. That stays so in the Note, since no change names these times.
func dayOf(v any) (begin time.Time, ok bool) {
	day, _ := v.(string)
	at, err := time.ParseInLocation(time.DateOnly, day, time.Local)
	return at, err == nil
}

// fieldsOf gives what a Note with this document has, of all that booster can set. The
// yes, the moments and the machine are kalfa's to write.
func fieldsOf(doc object, isTopic bool) object {
	out, block := object{}, object{}
	copyTo(block, doc, "project", "local")
	maps.Copy(block, sub(doc, restOfBlock))
	if isTopic {
		copyTo(out, doc, "name", "about")
		putField(out, "yours", doc["yours"])
		putField(block, "unknown", others(doc, inTopic))
		return withBlock(out, block)
	}
	copyTo(out, doc, asIs...)
	copyTo(block, doc, ofBoard...)
	unknown := others(doc, inCard)
	closed := sub(doc, "closed")
	how := closed["how"]
	switch column := doc["column"]; {
	case closed != nil && (how == string(Duplicate) || how == string(Dropped)): // its work is in another one, or is not to be done
		out["state"] = stateDropped
	case closed != nil:
		out["state"] = stateDone
	case column == string(Inbox) && doc["later"] == true:
		out["state"] = stateDeferred
	default:
		out["state"] = column
	}
	if doc["later"] == true && out["state"] != stateDeferred {
		unknown["later"] = true // so that one that comes back from Done is for later again
	}
	if closed != nil {
		copyTo(out, closed, "result")
		end := others(closed, []string{"at", "day", "result"})
		if how == string(Dropped) || how == string(InKalfa) {
			delete(end, "how")
		}
		putField(block, "closed", end)
	}
	var words, yours []any
	contexts := object{}
	for _, n := range list(doc, "notes") {
		if n, ok := n.(object); ok {
			words = append(words, object{"text": n["text"], "written": n["written"]})
			if at, ok := n["written"].(string); ok && n["context"] != nil {
				contexts[at] = n["context"]
			}
		}
	}
	putField(out, "words", words)
	putField(block, "contexts", contexts)
	for _, part := range list(doc, "yours") {
		if part == string(PartMark) {
			block["markRefused"] = true
			continue
		}
		yours = append(yours, part)
	}
	putField(out, "yours", yours)
	if task := sub(doc, "task"); task != nil {
		link := object{}
		copyTo(link, task, "id", "key")
		out["task"] = link
		putField(block, "taskProject", task["project"])
	}
	if out["state"] == stateReady {
		copyTo(out, doc, readyOn)
	}
	putField(block, "unknown", unknown)
	return withBlock(out, block)
}

func withBlock(out, block object) object {
	if len(block) > 0 {
		block["schema"] = blockNow
		out["booster"] = block
	}
	return values(out) // numbers and lists as JSON has them, to compare
}

// settable are the fields of a Note that booster can set, as fieldsOf gives them.
func settable(n kalfa.Note, isTopic bool, names alias) object {
	f := object(n.Fields)
	out := object{}
	if isTopic {
		copyTo(out, f, "name", "about", "booster")
		putField(out, "yours", f["yours"])
		return out
	}
	copyTo(out, f, asIs...)
	copyTo(out, f, "state", "task", "booster")
	copyTo(out, sub(f, "closed"), "result")
	if f["state"] == stateReady {
		putField(out, readyOn, names.of(sub(f, "ready")["machine"]))
	}
	putField(out, "words", f["words"])
	putField(out, "yours", f["yours"])
	return out
}

// changes gives the fields that are to be set so that a Note that has now gets what
// the change from base to want made. What another one changed in the meantime stays,
// but where both changed the same field. nil takes a field away.
func changes(base, want, now object) object {
	out := object{}
	for name := range union(base, want) {
		if name == "booster" {
			continue
		}
		if !reflect.DeepEqual(base[name], want[name]) && !reflect.DeepEqual(now[name], want[name]) {
			out[name] = want[name]
		}
	}
	// The block is written whole, so a change of one of its fields keeps the others.
	was, will, has := sub(base, "booster"), sub(want, "booster"), sub(now, "booster")
	block := maps.Clone(has)
	if block == nil {
		block = object{}
	}
	for name := range union(was, will) {
		switch {
		case reflect.DeepEqual(was[name], will[name]):
		case will[name] == nil:
			delete(block, name)
		default:
			block[name] = will[name]
		}
	}
	if len(others(block, []string{"schema"})) == 0 {
		block = nil
	}
	switch {
	case reflect.DeepEqual(block, has), len(block) == 0 && len(has) == 0:
	case block == nil:
		out["booster"] = nil
	default:
		block["schema"] = blockNow
		out["booster"] = block
	}
	return out
}

func union[V any](a, b map[string]V) map[string]bool {
	out := map[string]bool{}
	for name := range a {
		out[name] = true
	}
	for name := range b {
		out[name] = true
	}
	return out
}

// partsIn are the parts that the Operator can give a card or a topic, as a change
// touches them.
func partsIn(set object) []string {
	var out []string
	for _, part := range []Part{PartTitle, PartGoal, PartDoneWhen, PartName, PartAbout} {
		if _, ok := set[string(part)]; ok {
			out = append(out, string(part))
		}
	}
	_, topic := set["topic"]
	if state, ok := set["state"]; topic || ok && (state == stateDeferred || state == stateInbox) {
		out = append(out, string(PartPlace))
	}
	return out
}

// fitting makes the fields that differ a change that kalfa takes: without what has no
// meaning in the state that the Note gets, and with what is the Operator's said
// outright, since kalfa would find it by itself otherwise.
func fitting(set, base, want object, isTopic, operator bool) object {
	if !isTopic {
		if set["condition"] != nil && want["state"] != stateDeferred {
			delete(set, "condition")
		}
		if !isClosedState(want["state"]) {
			delete(set, "result")
		}
		if on, ok := set[readyOn]; ok {
			delete(set, readyOn)
			if on != nil && operator && base["state"] == stateReady && want["state"] == stateReady {
				set["state"] = stateReady
			}
		}
	}
	if !operator {
		delete(set, "yours")
	} else if len(partsIn(set)) > 0 {
		set["yours"] = want["yours"]
	}
	return set
}
