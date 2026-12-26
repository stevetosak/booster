package cards

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"time"

	"github.com/stevetosak/booster/internal/kalfa"
)

// Where a home of kalfa holds Notes, its cards are Notes, and only kalfa reads and
// writes them. Here they stand beside the files as if each had one, so that every
// other rule of this package holds for both.
//
// A change of the Operator's is written to the state folder before kalfa gets it, and
// stays there until kalfa has answered: one that fails or gets no answer is made again,
// as what differs between the Note that they saw and what they made of it. So no word
// is lost, and no Note is there twice.

// Notes is kalfa's store of the Notes (see kalfa.Client).
type Notes interface {
	ListNotes(ctx context.Context) (kalfa.NoteList, error)
	ApplyNotes(ctx context.Context, operator bool, changes []kalfa.Change) (kalfa.NoteList, error)
}

// waitingName has the changes of the Operator's that kalfa has not answered yet.
const waitingName = "cards-waiting.json"

// Forms says which of the two homes hold Notes.
type Forms struct {
	Shared bool `json:"shared,omitempty"`
	Local  bool `json:"local,omitempty"`
}

func (f Forms) any() bool { return f.Shared || f.Local }

const (
	// The wait before kalfa is asked again after a fault, twice as long after each one.
	kalfaAgain  = time.Second
	kalfaAtMost = time.Minute
	// kalfaWait is the longest wait for one answer.
	kalfaWait = 15 * time.Second
)

// inKalfa is what the disk knows of kalfa's Notes.
type inKalfa struct {
	from    Notes // nil: every card is a file
	machine string
	notes   map[string]kalfa.Note // as kalfa has them, by name
	twice   []string              // the ids that several Notes have
	places  []kalfa.NotePlace
	forms   Forms
	says    []string
	// seen are the signs of the files when they were listed, and listed says that they
	// were, or that this kalfa has none to list.
	seen   map[string]string
	listed bool
	// tried are the signs of the homes when kalfa was asked last (see homeSigns).
	tried map[string]string
	// failed is why kalfa gave no answer, bad how often in a row, and again when it is
	// asked the next time.
	failed error
	bad    int
	again  time.Time
	// stuck is why what waits is not there yet, though kalfa may list the Notes.
	stuck error

	// own is why what lies in booster's own folder did not go to kalfa.
	own error

	waiting map[string]pending // by name
	kept    []byte             // as the file has them
}

// pending is what the Operator made of a card or a topic, for kalfa.
type pending struct {
	// Base is the Note that they changed; none for a new one.
	Base *kalfa.Note `json:"base,omitempty"`
	// Doc is the document that the card has now; none for one that is gone.
	Doc    object `json:"doc,omitempty"`
	Folder Folder `json:"folder"`
	// After are the names of what has to be there before this one goes.
	After []string `json:"after,omitempty"`
	// Fault is why kalfa does not take it.
	Fault string `json:"fault,omitempty"`
}

// The name of a card or a topic in kalfa.
func noteName(fileName string) string { return strings.TrimSuffix(fileName, ".json") }

func isTopicName(name string) bool { return topicName.MatchString(name + ".json") }

func idOf(name string) string {
	if isTopicName(name) {
		return strings.TrimPrefix(name, "topic-")
	}
	return name
}

// isNote says that what lies in the folder is a Note.
func (w where) isNote(f Folder) bool {
	if f.Dir == w.own.Dir {
		return false
	}
	if f.Shared {
		return w.Forms.Shared
	}
	return w.Forms.Local
}

// withPlaces gives the layout the places that kalfa has Notes in.
func (w where) withPlaces(places []kalfa.NotePlace) where {
	w.Homes, w.Personal = slices.Clone(w.Homes), nil
	for _, p := range places {
		f := Folder{Dir: p.Dir, Shared: p.Shared}
		switch p.Layer {
		case kalfa.LayerPersonal:
			f.Personal = true
			w.Personal = append(w.Personal, f)
		case kalfa.LayerMachine:
			if w.Rest.Dir == "" {
				w.Rest = f
			}
		default:
			f.Key = p.Key
			known := func(h Home) bool { return h.Key == p.Key }
			switch {
			case slices.ContainsFunc(w.folders(), func(o Folder) bool { return o.Dir == p.Dir }):
			case slices.ContainsFunc(w.Homes, known):
				w.Behind = append(slices.Clone(w.Behind), f)
			default:
				w.Homes = append(w.Homes, Home{Project: p.Key, Key: p.Key, Folder: f})
			}
		}
	}
	return w
}

// misses says that kalfa has Notes of a Project at a place that the layout does not
// name for it, or names as none of its own: the Project may be in another home now.
func (w where) misses(places []kalfa.NotePlace) bool {
	return slices.ContainsFunc(places, func(p kalfa.NotePlace) bool {
		i := slices.IndexFunc(w.Homes, func(h Home) bool { return h.Key == p.Key })
		if p.Layer != kalfa.LayerProject || i < 0 {
			return false
		}
		return p.Shared && !w.Homes[i].Folder.Shared || !slices.ContainsFunc(w.folders(), func(f Folder) bool { return f.Dir == p.Dir })
	})
}

// folderOfNote is where a Note lies.
func (w where) folderOfNote(n kalfa.Note) Folder {
	for _, f := range w.folders() {
		switch {
		case f.Dir == w.own.Dir, f.Shared != n.Shared:
		case n.Layer == kalfa.LayerPersonal && f.Personal,
			n.Layer == kalfa.LayerMachine && f.Dir == w.Rest.Dir,
			n.Layer == kalfa.LayerProject && f.Key == n.Key:
			return f
		}
	}
	f := Folder{Shared: n.Shared, Personal: n.Layer == kalfa.LayerPersonal}
	if n.Layer == kalfa.LayerProject {
		f.Key = n.Key
	}
	return f
}

// signs tell one state of kalfa's files from another, by their paths. booster reads
// nothing in them.
func signs(w where) map[string]string {
	out := map[string]string{}
	for _, f := range w.folders() {
		if !w.isNote(f) {
			continue
		}
		entries, _ := os.ReadDir(f.Dir)
		for _, e := range entries {
			if strings.HasPrefix(e.Name(), ".") {
				continue
			}
			if info, err := e.Info(); err == nil {
				out[filepath.Join(f.Dir, e.Name())] = fmt.Sprint(info.Size(), info.ModTime().UnixNano())
			}
		}
	}
	return out
}

// homeSigns are the signs of the Notes, of where they lie, and of the files that have
// another form than booster's. Only kalfa changes them, so a change of them is a reason to
// ask at once, whatever the wait after a fault says: a home can have another form now.
func (d *disk) homeSigns(w where) map[string]string {
	out := signs(w)
	for _, f := range w.folders() {
		out[f.Dir] = fmt.Sprint(w.isNote(f))
	}
	for path, f := range d.files {
		if errors.Is(f.fault, errNewer) && f.info != nil {
			out[path] = fmt.Sprint(f.info.Size(), f.info.ModTime().UnixNano())
		}
	}
	return out
}

// wroteNotes takes the files that kalfa wrote for booster as seen, so that the next look
// does not have them listed again: it gave what is in them. Any other change stays to
// be seen.
func (k *inKalfa) wroteNotes(names []string, before map[string]string, w where) {
	if !k.listed || !maps.Equal(before, k.seen) {
		return
	}
	now := signs(w)
	for path := range union(before, now) {
		if before[path] != now[path] && !slices.Contains(names, noteName(filepath.Base(path))) {
			return
		}
	}
	k.seen = now
}

// listing is one answer of kalfa's to what Notes there are.
type listing struct {
	// seen and homes are the signs of the files and of the homes from before the
	// question: what changes after that is not in the answer.
	seen, homes map[string]string
	list        kalfa.NoteList
	err         error
}

// before begins a listing, whose question comes next.
func (d *disk) before(w where) listing { return listing{seen: signs(w), homes: d.homeSigns(w)} }

// mayList says that something of the Notes may have changed, and that kalfa may be asked
// now.
func (d *disk) mayList(w where, force bool) bool {
	k := &d.kalfa
	if k.from == nil || d.now().Before(k.again) && maps.Equal(d.homeSigns(w), k.tried) {
		return false
	}
	return !k.listed || k.failed != nil || force || !maps.Equal(signs(w), k.seen)
}

// listNotes asks for the Notes alone.
func (d *disk) listNotes(w where) listing {
	out := d.before(w)
	ctx, cancel := context.WithTimeout(context.Background(), kalfaWait)
	defer cancel()
	out.list, out.err = d.kalfa.from.ListNotes(ctx)
	return out
}

// takeNotes takes what kalfa answered. It gives the layout with the places that kalfa
// named; isNews says that the files are to be looked at with it.
func (d *disk) takeNotes(w where, l listing) (_ where, isNews bool) {
	k := &d.kalfa
	k.tried = l.homes
	seen, list, err := l.seen, l.list, l.err
	switch {
	case errors.Is(err, kalfa.ErrNoNotes) && !w.Forms.any(): // a kalfa from before them
		k.seen, k.listed, k.failed, k.bad = seen, true, nil, 0
		return w, false
	case err != nil:
		if k.failed == nil || !d.now().Before(k.again) { // else the wait goes on as it was
			d.fail(err)
		}
		d.showNotes(w)
		return w, true
	}
	k.machine, k.places, k.says = list.Machine, list.Places, list.Problems
	k.seen, k.listed, k.failed = seen, true, nil
	if k.stuck == nil {
		k.bad = 0
	}
	k.notes, k.twice = map[string]kalfa.Note{}, nil
	was := w.Forms
	w.Forms = Forms{}
	for _, p := range list.Places {
		if p.Form == kalfa.FormNote && p.Shared {
			w.Forms.Shared = true
		} else if p.Form == kalfa.FormNote {
			w.Forms.Local = true
		}
	}
	k.forms = w.Forms
	w = w.withPlaces(list.Places)
	for _, part := range []struct {
		list []kalfa.Note
		name func(id string) string
	}{{list.Notes, func(id string) string { return id }}, {list.Topics, func(id string) string { return "topic-" + id }}} {
		for _, n := range part.list {
			name := part.name(n.ID)
			if n.Shared && !w.Forms.Shared || !n.Shared && !w.Forms.Local {
				continue // its file is booster's
			}
			if o, there := k.notes[name]; there {
				k.twice = append(k.twice, n.ID)
				if o.Shared {
					continue
				}
			}
			k.notes[name] = n
		}
	}
	if was != w.Forms {
		k.again, k.bad = time.Time{}, 0 // what waits can go now
		log.Printf("cards: kalfa keeps the cards as Notes: shared %t, local %t", w.Forms.Shared, w.Forms.Local)
	}
	d.showNotes(w)
	return w, true
}

// fail has kalfa asked again in a while.
func (d *disk) fail(err error) {
	k := &d.kalfa
	if k.failed == nil || k.failed.Error() != err.Error() {
		log.Printf("cards: kalfa: %v", withoutWords(err))
	}
	k.failed = err
	k.again = d.now().Add(min(kalfaAgain<<min(k.bad, 10), kalfaAtMost))
	k.bad++
}

// withoutWords is a fault for the log. What kalfa refuses it says with the id of the
// card, and it can quote what it refuses.
func withoutWords(err error) error {
	if errors.Is(err, kalfa.ErrRefused) {
		return kalfa.ErrRefused
	}
	return err
}

// showNotes puts what kalfa has, and over it what waits for kalfa, beside the files.
func (d *disk) showNotes(w where) {
	maps.DeleteFunc(d.files, func(_ string, f *file) bool { return f.isNote })
	names := alias{kalfa: d.kalfa.machine, booster: d.here.Machine}
	add := func(name string, folder Folder, doc object, err error, waits bool) {
		f := &file{folder: folder, name: name + ".json", isNote: true, waits: waits, fault: err}
		if err == nil {
			b, _ := json.Marshal(doc) // it was JSON before
			f.parse(b)
		}
		key := f.path()
		if waits && !w.isNote(folder) { // the card can have its file too
			key = waitingKey(folder, f.name)
		}
		d.files[key] = f
	}
	for name, n := range d.kalfa.notes {
		if _, waits := d.kalfa.waiting[name]; !waits {
			doc, err := docOf(n, isTopicName(name), names)
			add(name, w.folderOfNote(n), doc, err, false)
		}
	}
	for name, p := range d.kalfa.waiting {
		if p.Doc != nil {
			add(name, p.Folder, p.Doc, nil, true)
		}
	}
}

// loadWaiting reads what an earlier core did not get to kalfa.
func (d *disk) loadWaiting() error {
	err := d.read(waitingName, &d.kalfa.waiting)
	for name, p := range d.kalfa.waiting { // numbers as they are written, as in a Note
		p.Doc = values(p.Doc)
		d.kalfa.waiting[name] = p
	}
	d.kalfa.kept, _ = indented(d.kalfa.waiting)
	return err
}

func (d *disk) saveWaiting(waiting map[string]pending) error {
	b, err := indented(waiting)
	if err != nil {
		return err
	}
	if len(waiting) > 0 || len(d.kalfa.waiting) > 0 {
		if !reflect.DeepEqual(b, d.kalfa.kept) {
			if err := d.writeOwn(waitingName, b); err != nil {
				return err
			}
		}
	}
	d.kalfa.waiting, d.kalfa.kept = waiting, b
	return nil
}

// folder is where a card or a topic goes by a change, which would have it in to. From
// one home to the other, and out of booster's own folder, only the Operator takes a
// Note; what waits in that folder goes by itself, since they wrote it.
func (how saving) folder(base *state, id string, to Folder) Folder {
	at, lies := base.at[id]
	w := base.where
	isOwn := at.Dir == w.own.Dir
	switch {
	case !lies, how.by == Operator, !w.isNote(at) && !w.isNote(to), how.quiet && isOwn:
		return to
	case isOwn, at.Shared != to.Shared:
		return at
	}
	return to
}

// parted tells the files of a change from what it makes of the Notes, and from what
// comes to them out of booster's own folder.
func (d *disk) parted(all []entry, w where, how saving) (files []entry, notes, own map[string]pending) {
	notes, own = map[string]pending{}, map[string]pending{}
	for _, e := range all {
		name := noteName(e.name)
		isHeld := d.isWithoutNotes(name, w)
		switch {
		case isHeld && how.quiet: // it shows with what waits, which is no change
		case isHeld && (how.by != Operator || d.isItem(name, w)): // an agent's is refused
			notes[name] = d.pendingOf(e)
		case !w.isNote(e.folder):
			files = append(files, e)
		case !how.quiet:
			notes[name] = d.pendingOf(e)
		case e.from != nil && e.from.folder.Dir == w.own.Dir:
			own[name] = d.pendingOf(e)
		}
	}
	return files, notes, own
}

// goneNotes adds to a batch the Notes that the Operator's change takes away: of cards
// that are deleted, that became part of another one, or that have a file now. What only
// waits, and has no file yet, is no such card.
func (d *disk) goneNotes(base, next *state, batch map[string]pending) {
	var after []string
	for name, p := range batch {
		if p.Doc != nil {
			after = append(after, name)
		}
	}
	slices.Sort(after)
	for _, f := range d.files {
		folder, stays := next.lies(f)
		if !f.isNote || f.fault != nil || stays && next.where.isNote(folder) || !stays && !base.had(next, f.id()) {
			continue
		}
		if stays && (d.isWithoutNotes(noteName(f.name), next.where) || len(d.byFile(f.name)) == 0) {
			continue
		}
		p := d.pendingOf(entry{name: f.name, folder: f.folder})
		p.Doc, p.After = nil, after
		batch[noteName(f.name)] = p
	}
}

// putOwn brings to kalfa what waits in booster's own folder. It stays there until
// kalfa has it.
func (d *disk) putOwn(batch map[string]pending, w where) {
	d.kalfa.own = nil
	if len(batch) == 0 || d.kalfa.failed != nil {
		return
	}
	if _, err := d.send(batch, w, true); err != nil {
		d.kalfa.own = d.answered(err)
		log.Printf("cards: what waits in booster's own folder does not go to kalfa: %v", withoutWords(err))
	}
}

// pendingOf gives what an entry makes of a Note.
func (d *disk) pendingOf(e entry) pending {
	name := noteName(e.name)
	p := pending{Doc: e.doc, Folder: e.folder}
	if was, waits := d.kalfa.waiting[name]; waits {
		p.Base = was.Base
	} else if n, there := d.kalfa.notes[name]; there {
		p.Base = &n
	}
	return p
}

// putNotes gives kalfa what a change makes of the Notes. What the Operator changed
// waits for it: nil says that it is there or waits.
//
// isUnsure says that the batch moves words to a Project whose place is not known as of
// now: it waits until kalfa says where that is.
func (d *disk) putNotes(batch map[string]pending, w where, how saving, isUnsure bool) error {
	if len(batch) == 0 {
		return nil
	}
	k := &d.kalfa
	if how.by != Operator {
		for name := range batch {
			if _, waits := k.waiting[name]; waits {
				return ErrWaits
			}
		}
		if err := cmp.Or(k.failed, k.stuck); err != nil {
			return err
		}
		_, err := d.send(batch, w, false)
		return d.answered(err)
	}
	before := k.waiting
	next := maps.Clone(before)
	if next == nil {
		next = map[string]pending{}
	}
	maps.Copy(next, batch)
	if err := d.saveWaiting(next); err != nil {
		return err
	}
	// kalfa finds a card by its id in both homes, so what has a file in the one goes
	// from there before it comes to the other. What it says is safe by now.
	left, err := d.leaveFiles(batch, w)
	undo := func() error {
		for _, f := range left {
			if err := d.write(f.folder, f.name, f.raw); err != nil {
				return err // what waits still has it
			}
		}
		err := d.saveWaiting(before)
		d.showNotes(w)
		return err
	}
	if err != nil {
		return errors.Join(undo(), err)
	}
	d.showNotes(w)
	if how.shown != nil {
		how.shown()
	}
	if isUnsure && k.answers() {
		d.waitForPlace()
	}
	if !k.answers() { // it is made when kalfa answers again (see sendWaiting)
		return nil
	}
	if batch = w.forKalfa(batch); len(batch) == 0 {
		return nil
	}
	sent, err := d.send(batch, w, true)
	if err == nil {
		return nil
	}
	err = d.answered(err)
	isFinal := errors.Is(err, errOutside) || errors.Is(err, kalfa.ErrRefused)
	switch {
	case isFinal && sent == 0:
		if fault := undo(); fault != nil {
			return fault
		}
		return err
	case errors.Is(err, kalfa.ErrRefused):
		d.refuse(slices.Collect(maps.Keys(batch)), err)
		d.showNotes(w)
		return err
	}
	d.kalfa.stuck = err // some of it is there, and the rest follows, or kalfa gave no answer
	return nil
}

// A change names a Project by its key, and kalfa puts the Note in the home that the
// Project has in that moment. So one that rests on an older answer could bring words to
// the other machines that the Operator gave to a Project of this one: it goes only on an
// answer of now.

// errNoPlace says that kalfa has to name the place of a Project first.
var errNoPlace = errors.New("kalfa did not say where the Projects lie now")

// answers says that nothing holds up what goes to kalfa.
func (k *inKalfa) answers() bool { return k.failed == nil && k.stuck == nil }

// goesByKey says that a change takes a Note to a Project of this machine, or makes one
// there.
func (d *disk) goesByKey(name string, p pending) bool {
	if p.Doc == nil || p.Folder.Key == "" || p.Folder.Shared {
		return false
	}
	now, there := d.kalfa.notes[name]
	return !there || now.Shared || now.Layer != kalfa.LayerProject || now.Key != p.Folder.Key
}

func (d *disk) anyByKey(batch map[string]pending) bool {
	for name, p := range batch {
		if d.goesByKey(name, p) {
			return true
		}
	}
	return false
}

// movesByKey is anyByKey for words that were there before the change. New ones are
// written for where the Project is.
func (d *disk) movesByKey(base, next *state, batch map[string]pending) bool {
	for name, p := range batch {
		if d.goesByKey(name, p) && base.hasWordsOf(next, name) {
			return true
		}
	}
	return false
}

// hasWordsOf says that a card or a topic of the next state, or a part of it, is in this
// one.
func (s *state) hasWordsOf(next *state, name string) (has bool) {
	if isTopicName(name) {
		_, err := s.topic(idOf(name))
		return err == nil
	}
	if c, err := next.card(name); err == nil {
		c.each(func(part *Card) {
			old, _ := s.anywhere(part.ID)
			has = has || old != nil
		})
	}
	return has
}

// waitsForPlace says that it is time to send what waits for the place of a Project.
func (d *disk) waitsForPlace(w where) bool {
	if d.kalfa.from == nil || d.now().Before(d.kalfa.again) {
		return false
	}
	for name, p := range w.forKalfa(d.kalfa.waiting) {
		if p.Fault == "" && d.goesByKey(name, p) {
			return true
		}
	}
	return false
}

func (d *disk) waitForPlace() {
	d.fail(errNoPlace)
	d.kalfa.stuck = errNoPlace
}

// keepBack keeps on this machine what waits for a Project that went to the others
// meanwhile: the Operator was not asked about these words. What kalfa does not have
// there lies at the place with no Project, until they choose the Project again; a change
// of a Note that went waits until they make it again. fileWaiting does so for the files.
func (d *disk) keepBack(w where) (changed bool) {
	next := maps.Clone(d.kalfa.waiting)
	for name, p := range w.forKalfa(next) {
		i := slices.IndexFunc(w.Homes, func(h Home) bool { return h.Key == p.Folder.Key && h.Folder.Shared })
		if i < 0 || !d.goesByKey(name, p) {
			continue
		}
		if d.kalfa.notes[name].Shared {
			p.Folder, p.Fault = w.Homes[i].Folder, "its Project goes to your other machines now"
		} else {
			p.Doc = maps.Clone(p.Doc)
			if p.Doc["key"] = p.Folder.Key; p.Doc["project"] == nil {
				p.Doc["project"] = w.Homes[i].Project
			}
			p.Folder = w.Rest
		}
		next[name], changed = p, true
	}
	if !changed {
		return false
	}
	if err := d.saveWaiting(next); err != nil {
		log.Printf("cards: what waits for kalfa: %v", err)
		return false
	}
	d.showNotes(w)
	return true
}

// leaveFiles takes away the files of what becomes a Note.
func (d *disk) leaveFiles(batch map[string]pending, w where) (left []*file, err error) {
	for _, path := range slices.Sorted(maps.Keys(d.files)) {
		f := d.files[path]
		if p, moves := batch[noteName(f.name)]; !moves || p.Doc == nil || f.isNote || f.folder.Dir == w.own.Dir {
			continue
		}
		if err := d.remove(f); err != nil {
			return left, err
		}
		left = append(left, f)
	}
	return left, nil
}

// answered reads what came of an apply.
func (d *disk) answered(err error) error {
	var conflict *kalfa.NoteConflict
	switch {
	case err == nil, errors.Is(err, kalfa.ErrRefused):
		return err
	case errors.As(err, &conflict):
		d.kalfa.listed = false
		return errOutside
	}
	d.kalfa.listed = false // it may be there all the same
	d.fail(err)
	return err
}

// refuse keeps why kalfa does not take what waits. It is tried again with the next
// change of the card.
func (d *disk) refuse(names []string, err error) {
	next := maps.Clone(d.kalfa.waiting)
	for _, name := range names {
		if p, waits := next[name]; waits {
			p.Fault = strings.TrimPrefix(err.Error(), kalfa.ErrRefused.Error()+": ")
			next[name] = p
		}
	}
	if err := d.saveWaiting(next); err != nil {
		log.Printf("cards: what waits for kalfa: %v", err)
	}
}

// sendWaiting gives kalfa what waits, on the Notes as they are now. changed says that
// something is another thing than before.
// asked says that the layout is an answer of now.
func (d *disk) sendWaiting(w where, asked bool) (changed bool) {
	k := &d.kalfa
	batch := map[string]pending{}
	for name, p := range w.forKalfa(k.waiting) {
		if p.Fault == "" {
			batch[name] = p
		}
	}
	if len(batch) == 0 && !d.unsent(w) {
		k.stuck = nil
	}
	if len(batch) == 0 || k.failed != nil || d.now().Before(k.again) {
		return false
	}
	if !asked && d.anyByKey(batch) {
		d.waitForPlace()
		return true
	}
	_, err := d.send(batch, w, true)
	if errors.Is(err, kalfa.ErrRefused) && len(batch) > 1 { // each alone, so that one holds up no other
		for _, name := range batchOrder(batch) {
			p, waits := k.waiting[name]
			if !waits || slices.ContainsFunc(p.After, func(o string) bool { _, waits := k.waiting[o]; return waits }) {
				continue
			}
			if _, err = d.send(map[string]pending{name: p}, w, true); errors.Is(err, kalfa.ErrRefused) {
				d.refuse([]string{name}, err)
			} else if err != nil {
				break
			}
		}
	} else if errors.Is(err, kalfa.ErrRefused) {
		d.refuse(slices.Collect(maps.Keys(batch)), err)
	}
	k.stuck = nil
	if err = d.answered(err); errors.Is(err, errOutside) {
		d.fail(err) // in a moment, on a new list
	}
	if err != nil && !errors.Is(err, kalfa.ErrRefused) {
		k.stuck = err
	}
	d.showNotes(w)
	return true
}

// batchOrder are the names of a batch: topics, then cards, then what goes.
func batchOrder(batch map[string]pending) []string {
	rank := func(name string) int {
		switch p := batch[name]; {
		case p.Doc == nil:
			return 2
		case isTopicName(name):
			return 0
		}
		return 1
	}
	return slices.SortedFunc(maps.Keys(batch), func(a, b string) int {
		return cmp.Or(cmp.Compare(rank(a), rank(b)), strings.Compare(a, b))
	})
}

// send makes a batch in kalfa, with as few documents as it takes, and gives how many
// of them it made.
func (d *disk) send(batch map[string]pending, w where, operator bool) (sent int, err error) {
	docs, done := d.documents(batch, w, operator)
	if operator {
		if err := d.took(done); err != nil {
			return 0, err
		}
	}
	for _, doc := range docs {
		ctx, cancel := context.WithTimeout(context.Background(), kalfaWait)
		before, wasShared := signs(w), d.anyShared(doc)
		list, err := d.kalfa.from.ApplyNotes(ctx, operator, doc)
		cancel()
		if err != nil {
			d.showNotes(w)
			return sent, err
		}
		sent++
		for _, n := range list.Notes {
			d.kalfa.notes[n.ID] = n
		}
		for _, n := range list.Topics {
			d.kalfa.notes["topic-"+n.ID] = n
		}
		d.wrote = d.wrote || wasShared || d.anyShared(doc)
		var names []string
		for _, c := range doc {
			names = append(names, c.Name())
			if c["remove"] != nil {
				delete(d.kalfa.notes, c.Name())
			}
		}
		d.kalfa.wroteNotes(names, before, w)
		if operator {
			if err := d.took(names); err != nil {
				return sent, err
			}
		}
	}
	d.showNotes(w)
	return sent, nil
}

// anyShared says that one of the Notes that the changes are of lies in the Shared home.
func (d *disk) anyShared(doc []kalfa.Change) bool {
	return slices.ContainsFunc(doc, func(c kalfa.Change) bool { return d.kalfa.notes[c.Name()].Shared })
}

// took forgets what waited and is in kalfa now.
func (d *disk) took(names []string) error {
	next := maps.Clone(d.kalfa.waiting)
	for _, name := range names {
		delete(next, name)
	}
	return d.saveWaiting(next)
}

// documents are the changes of a batch on the Notes as they are now, in the order in
// which they are made; done names what is so already. A document is made whole or not
// at all, so there is one for a home. A move from one home to the other goes alone:
// topics before the cards that name them. What goes after something in the other home
// goes last.
func (d *disk) documents(batch map[string]pending, w where, operator bool) (docs [][]kalfa.Change, done []string) {
	var topics, cards [][]kalfa.Change
	first, last := map[bool][]kalfa.Change{}, map[bool][]kalfa.Change{}
	for _, name := range batchOrder(batch) {
		p := batch[name]
		now, there := d.kalfa.notes[name]
		if p.Doc == nil {
			switch {
			case !there:
				done = append(done, name)
			case slices.ContainsFunc(p.After, func(o string) bool { a, ok := batch[o]; return ok && a.Folder.Shared != now.Shared }):
				last[now.Shared] = append(last[now.Shared], kalfa.Change{"remove": name, "base": now.Version})
			default:
				first[now.Shared] = append(first[now.Shared], kalfa.Change{"remove": name, "base": now.Version})
			}
			continue
		}
		change := d.changeOf(name, p, now, there, operator)
		switch {
		case change == nil:
			done = append(done, name)
		case !there || now.Shared == p.Folder.Shared:
			first[p.Folder.Shared] = append(first[p.Folder.Shared], change)
		case isTopicName(name):
			topics = append(topics, []kalfa.Change{change})
		default:
			cards = append(cards, []kalfa.Change{change})
		}
	}
	docs = topics
	for _, shared := range []bool{false, true} {
		if len(first[shared]) > 0 {
			docs = append(docs, first[shared])
		}
	}
	docs = append(docs, cards...)
	for _, shared := range []bool{false, true} {
		if len(last[shared]) > 0 {
			docs = append(docs, last[shared])
		}
	}
	return docs, done
}

// unsent says that something waits that can go to kalfa, or to a file.
func (d *disk) unsent(w where) bool {
	for name, p := range d.kalfa.waiting {
		isHeld := d.isWithoutNotes(name, w) && (d.isItem(name, w) || slices.ContainsFunc(p.After, func(o string) bool { return d.kalfa.waiting[o].Fault != "" }))
		if p.Fault == "" && !isHeld {
			return true
		}
	}
	return false
}

// changeOf is the change that makes a Note what it is to be; nil when it is so.
func (d *disk) changeOf(name string, p pending, now kalfa.Note, there, operator bool) kalfa.Change {
	topic := isTopicName(name)
	names := alias{kalfa: d.kalfa.machine, booster: d.here.Machine}
	want := fieldsOf(p.Doc, topic)
	place := placeOf(p.Folder, p.Doc)
	if !there { // it is new, or it went and the Operator wrote on it since
		set := fitting(changes(object{}, want, object{}), object{}, want, topic, operator)
		maps.Copy(set, place)
		maps.DeleteFunc(set, func(_ string, v any) bool { return v == nil })
		if topic {
			return kalfa.Change{"topic": idOf(name), "set": set}
		}
		set["id"] = name
		return kalfa.Change{"add": set}
	}
	base := object{}
	if p.Base != nil {
		base = settable(*p.Base, topic, names)
	}
	set := fitting(changes(base, want, settable(now, topic, names)), base, want, topic, operator)
	if !reflect.DeepEqual(place, placeOfNote(now)) && (p.Base == nil || !reflect.DeepEqual(place, placeOfNote(*p.Base))) {
		maps.Copy(set, place)
	}
	if len(set) == 0 {
		return nil
	}
	verb := "change"
	if topic {
		verb, name = "topic", idOf(name)
	}
	return kalfa.Change{verb: name, "base": now.Version, "set": set}
}

// placeOf names the place of a Note as a change does: by its project, or by a layer
// with the project in the Note itself.
func placeOf(f Folder, doc object) object {
	switch {
	case f.Key != "":
		return object{"key": f.Key}
	case f.Personal:
		return object{"layer": string(kalfa.LayerPersonal), "key": doc["key"]}
	}
	return object{"layer": string(kalfa.LayerMachine), "key": doc["key"]}
}

func placeOfNote(n kalfa.Note) object {
	var key any
	if n.Key != "" {
		key = n.Key
	}
	if n.Layer == kalfa.LayerProject {
		return object{"key": key}
	}
	return object{"layer": string(n.Layer), "key": key}
}

// ownPart leaves out of an agent's batch the cards of which the change touches what
// the Operator gave them: that follows from the rules of this package, as when a topic
// is of another kind now, and the Operator's next change makes it.
func (d *disk) ownPart(batch map[string]pending) {
	for name, p := range batch {
		now, there := d.kalfa.notes[name]
		if !there {
			continue
		}
		if now.Shared != p.Folder.Shared {
			delete(batch, name)
			continue
		}
		change := d.changeOf(name, p, now, true, false)
		if change == nil {
			delete(batch, name)
			continue
		}
		yours := list(object(now.Fields), "yours")
		for _, part := range partsIn(change["set"].(object)) {
			if slices.Contains(yours, any(part)) {
				delete(batch, name)
				break
			}
		}
	}
}

// noteFaults are what the Operator should know of kalfa's Notes.
func (d *disk) noteFaults(now *state) []string {
	k := &d.kalfa
	out := slices.Clone(k.says)
	for _, id := range k.twice {
		out = append(out, fmt.Sprintf("kalfa has two Notes with the id %s: the Board shows one of them", id))
	}
	if errors.Is(k.own, kalfa.ErrRefused) {
		out = append(out, fmt.Sprintf("a card waits in booster's own folder, and %v", k.own))
	}
	waits, items := 0, 0
	for _, name := range slices.Sorted(maps.Keys(k.waiting)) {
		p := k.waiting[name]
		if d.isWithoutNotes(name, now.where) && d.isItem(name, now.where) {
			items++
			continue
		}
		if p.Fault == "" {
			waits++
			continue
		}
		called := "a card"
		if t, err := now.topic(idOf(name)); isTopicName(name) && err == nil {
			called = "the topic “" + t.Name + "”"
		} else if c, err := now.card(name); err == nil {
			called = "the card “" + c.Name() + "”"
		}
		out = append(out, fmt.Sprintf("your change of %s is kept here, and kalfa does not take it: %s. Change it again to try it once more", called, p.Fault))
	}
	if items > 0 {
		out = append(out, fmt.Sprintf("%s until kalfa keeps the cards as Notes again, and nothing is lost: a deferred item has no card file", changesWait(items)))
	}
	switch why := cmp.Or(k.failed, k.stuck); {
	case why != nil && waits > 0:
		out = append(out, fmt.Sprintf("%s for kalfa, and nothing is lost: %v", changesWait(waits), why))
	case why != nil:
		out = append(out, fmt.Sprintf("the cards show as kalfa had them last: %v", why))
	}
	return out
}

func changesWait(n int) string {
	if n == 1 {
		return "1 change of yours waits"
	}
	return fmt.Sprintf("%d changes of yours wait", n)
}
