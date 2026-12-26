package cards

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/stevetosak/booster/internal/jsonfile"
)

// The files in the state folder of the instance.
const (
	// ownName is the folder for the cards that no other place is named for.
	ownName = "cards"
	// hereName has what belongs to this machine and to no card's file.
	hereName = "cards-here.json"
	// startsName has what became of the cards of Ready.
	startsName = "cards-starts.json"
)

// disk is where the cards are kept. It is the only part that knows in which
// files. The folders also change from outside: kalfa syncs them and moves them
// from one home to the other. So it looks at them before each change, and what it
// knows of a file is what it read of it or wrote to it last.
type disk struct {
	dir    string
	put    func(path string, b []byte) error // whole, and on the disk once it returns; it makes no folder
	files  map[string]*file                  // by their paths
	closed map[string]error                  // the folders that cannot be read
	here   hereFile
	kept   []byte // here, as its file has it
	starts Starts
	kalfa  inKalfa
	now    func() time.Time
	// wrote says that booster changed something of the Shared home since the store asked
	// last. What a look repairs in the files that a sync brought does not count: two
	// machines would answer each other for ever.
	wrote bool
}

type (
	// file is the file of a card or of a topic.
	file struct {
		folder Folder
		name   string
		info   fs.FileInfo
		raw    []byte
		card   *cardDoc // one of the two
		topic  *topicDoc
		fault  error // why it has none
		// isLast says that the card is as the file had it before it got a form that this
		// booster does not read: kalfa makes Notes of the files, and says so soon.
		isLast bool
		// written says that this core wrote it: the card that it has is at least as
		// new as a copy that somebody made of the file.
		written bool
		// isNote says that it is a Note of kalfa, whose file only that reads, and waits
		// that kalfa has not answered yet to what the Operator made of it.
		isNote, waits bool
	}
	hereFile struct {
		// Machine is the name of this machine, as it was when a card was first kept.
		Machine string `json:"machine"`
		// Sorted is when the last sort read the cards, and Missed the older ones
		// that it did not get.
		Sorted time.Time `json:"sorted,omitzero"`
		Missed []string  `json:"missed,omitempty"`
		// Taken are the ids of what came in from the files of an older booster.
		Taken  []string         `json:"taken,omitempty"`
		Asides map[string]aside `json:"asides,omitempty"`
		// Layout is the last answer to where the cards lie.
		Layout *Layout `json:"layout,omitempty"`
	}
	startsFile struct {
		Given map[string]Given `json:"given"`
		Waits map[string]Wait  `json:"waits"`
	}
)

var (
	// errOutside says that a file changed since it was read.
	errOutside = errors.New("a card changed from outside in this moment")
	// errAskFirst says that a folder is not there: whether it is to be made is
	// asked for first.
	errAskFirst = errors.New("the folder of a card is gone")
)

func newDisk(dir string) disk {
	return disk{dir: dir, put: jsonfile.PutBytesDurable, files: map[string]*file{}, closed: map[string]error{}, now: time.Now}
}

func (d *disk) path(name string) string { return filepath.Join(d.dir, name) }

func (d *disk) own() Folder { return Folder{Dir: d.path(ownName)} }

func (f *file) path() string { return filepath.Join(f.folder.Dir, f.name) }

// load reads what belongs to this machine. A file that cannot be read is kept
// beside it, and what it has starts anew.
func (d *disk) load() error {
	var starts startsFile
	err := errors.Join(d.read(hereName, &d.here), d.read(startsName, &starts), d.loadWaiting())
	d.starts = Starts{Given: starts.Given, Waits: starts.Waits}
	d.kept, _ = indented(d.here)
	if d.here.Machine == "" {
		d.here.Machine = machineName()
	}
	return err
}

// machineName is the host's name without its domain. It is taken once, so a host
// that gets another name stays the same machine.
func machineName() string {
	name, err := os.Hostname()
	if err != nil {
		log.Printf("cards: the name of this machine: %v", err)
	}
	name, _, _ = strings.Cut(strings.ToLower(name), ".")
	if name == "" {
		name = "this machine"
	}
	return name
}

func (d *disk) read(name string, into any) error {
	_, err := jsonfile.Read(d.path(name), into)
	if err == nil {
		return nil
	}
	aside := fmt.Sprintf("%s.bad-%d", d.path(name), time.Now().Unix())
	if err := os.Rename(d.path(name), aside); err != nil {
		return fmt.Errorf("%s cannot be read (%s): %w", d.path(name), fault(err), err)
	}
	log.Printf("cards: %s cannot be read: %s; it is kept as %s and starts empty", d.path(name), fault(err), aside)
	reflect.ValueOf(into).Elem().SetZero() // what was read of it before the fault
	return nil
}

// fault says why a file cannot be read, with nothing of what is in it: the
// cards are the Operator's private text, and encoding/json's own words quote it.
func fault(err error) string {
	var syntax *json.SyntaxError
	var kind *json.UnmarshalTypeError
	var path *fs.PathError
	switch {
	case errors.As(err, &syntax):
		return fmt.Sprintf("no JSON at byte %d", syntax.Offset)
	case errors.As(err, &kind):
		return fmt.Sprintf("a value of another type at byte %d", kind.Offset)
	case errors.As(err, &path):
		return path.Error()
	}
	return "a value in another form"
}

// look reads the folders again, and the files in them that are not as they were.
// gone says that one is there no more. What lies where kalfa keeps Notes is kalfa's.
func (d *disk) look(w where) (changed, gone bool) {
	there := map[string]bool{}
	for path, f := range d.files {
		there[path] = f.isNote
	}
	folders := slices.DeleteFunc(w.folders(), w.isNote)
	was := d.closed
	d.closed = map[string]error{}
	for _, folder := range folders {
		entries, err := os.ReadDir(folder.Dir)
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			d.closed[folder.Dir] = err // what is known of its files stays
			for path, f := range d.files {
				there[path] = there[path] || f.folder.Dir == folder.Dir
			}
			continue
		}
		for _, e := range entries {
			if !cardName.MatchString(e.Name()) && !topicName.MatchString(e.Name()) {
				continue
			}
			info, err := e.Info()
			if err != nil || !info.Mode().IsRegular() {
				continue
			}
			path := filepath.Join(folder.Dir, e.Name())
			there[path] = true
			f := d.files[path]
			switch {
			case f == nil || !sameFile(f.info, info):
				now := readFile(folder, e.Name(), info)
				now.keepLast(f)
				d.files[path], changed = now, true
			case f.folder != folder:
				f.folder, changed = folder, true
			}
		}
	}
	for path := range d.files {
		if !there[path] {
			delete(d.files, path)
			changed, gone = true, true
		}
	}
	return changed || len(was) != len(d.closed), gone
}

// sameFile says that a file was not written since: a write puts another file in
// its place, or at least changes its time.
func sameFile(a, b fs.FileInfo) bool {
	return os.SameFile(a, b) && a.Size() == b.Size() && a.ModTime().Equal(b.ModTime())
}

func readFile(folder Folder, name string, info fs.FileInfo) *file {
	f := &file{folder: folder, name: name, info: info}
	b, err := os.ReadFile(f.path())
	if err != nil {
		f.fault = errors.New(fault(err))
		return f
	}
	f.parse(b)
	return f
}

// keepLast has a file whose form is newer now show what it had before.
func (f *file) keepLast(before *file) {
	if before == nil || before.isNote || !before.isShown() || !errors.Is(f.fault, errNewer) {
		return
	}
	f.raw, f.card, f.topic, f.isLast = before.raw, before.card, before.topic, true
}

// isShown says that the file has a card or a topic for the Board.
func (f *file) isShown() bool { return f.fault == nil || f.isLast }

func (f *file) parse(b []byte) {
	f.raw = b
	if id, ok := f.isTopic(); ok {
		var doc topicDoc
		if f.fault = readDoc(b, id, &doc); f.fault == nil {
			f.topic = &doc
		}
		return
	}
	var doc cardDoc
	if f.fault = readDoc(b, f.id(), &doc); f.fault == nil {
		f.card = &doc
	}
}

func (f *file) isTopic() (id string, ok bool) {
	m := topicName.FindStringSubmatch(f.name)
	if m == nil {
		return "", false
	}
	return m[1], true
}

func (f *file) id() string {
	if id, ok := f.isTopic(); ok {
		return id
	}
	return strings.TrimSuffix(f.name, ".json")
}

// byName gives the files that can be read by their names; two with one name are
// the same card in two folders.
func (d *disk) byName() map[string][]*file {
	out := map[string][]*file{}
	for _, path := range slices.Sorted(maps.Keys(d.files)) {
		if f := d.files[path]; f.isShown() {
			out[f.name] = append(out[f.name], f)
		}
	}
	return out
}

// latest is the one of several files with the same card that counts: the one that
// was written last, and of equal ones the one that lies where it belongs.
func (w where) latest(same []*file) *file {
	return slices.MaxFunc(same, func(a, b *file) int {
		right := w.weight(a.folder) - w.weight(b.folder)
		switch {
		case a.isNote != b.isNote: // the file was there first
			if a.isNote {
				return 1
			}
			return -1
		case a.isNote:
			return right
		case reflect.DeepEqual(a.says(), b.says()):
			return right
		case w.leaves(a, b):
			return 1
		case w.leaves(b, a):
			return -1
		}
		if c := a.info.ModTime().Compare(b.info.ModTime()); c != 0 {
			return c
		}
		return right
	})
}

// leaves says that from is a file of this core's, and to the copy that kalfa made
// of it when it took the Project to the shared home: kalfa removes what it copied
// as it was, so what is still there changed after that.
func (w where) leaves(from, to *file) bool {
	return from.written && !from.folder.Shared && to.folder.Shared && from.folder.Key == to.folder.Key
}

// says is what a file says, apart from how it names its Project.
func (f *file) says() map[string]any {
	out := parsed(f.raw)
	delete(out, "key")
	delete(out, "project")
	return out
}

// mend ends the moves of files that were cut short, so that each card is in one
// folder. Of two in the shared home it takes none away: a sync may be at work
// there.
func (d *disk) mend(w where) (changed bool) {
	for _, same := range d.byName() {
		if len(same) < 2 {
			continue
		}
		f := w.latest(same)
		for _, o := range same {
			switch {
			case o == f, o.isNote, f.waits, o.folder.Shared && f.folder.Shared:
				continue
			case w.leaves(f, o):
				if d.write(o.folder, o.name, f.raw) != nil || d.remove(f) != nil {
					continue
				}
			case d.remove(o) != nil:
				continue
			}
			changed = true
		}
	}
	return changed
}

// state makes the state of what the files say.
func (d *disk) state(w where, now time.Time) state {
	s := state{
		where: w, at: map[string]Folder{}, machine: d.here.Machine, sorted: d.here.Sorted,
		missed: setOf(d.here.Missed), taken: setOf(d.here.Taken), starts: d.starts.clone(), waits: map[string]bool{},
	}
	var list []Card
	parts := map[string]bool{}
	for _, same := range d.byName() {
		f := w.latest(same)
		s.at[f.id()] = f.folder
		if f.topic != nil {
			s.topics = append(s.topics, w.topic(*f.topic, f.folder))
			continue
		}
		c := w.card(*f.card, f.folder, d.here.Asides)
		s.waits[c.ID] = f.waits
		list = append(list, c)
		c.each(func(p *Card) { parts[p.ID] = parts[p.ID] || p.ID != c.ID })
	}
	for _, c := range list {
		if parts[c.ID] { // a merge or its undo is half way here, or in a sync
			delete(s.at, c.ID)
			continue
		}
		s.board = append(s.board, c)
	}
	slices.SortFunc(s.board, compareReady)
	slices.SortFunc(s.topics, func(a, b Topic) int {
		if c := a.Made.Compare(b.Made); c != 0 {
			return c
		}
		return strings.Compare(a.ID, b.ID)
	})
	s.archiveDue(now)
	return s
}

func setOf(list []string) map[string]bool {
	out := map[string]bool{}
	for _, id := range list {
		out[id] = true
	}
	return out
}

// entry is a card or a topic that gets a file.
type entry struct {
	folder Folder
	name   string
	doc    map[string]any
	from   *file // the file that it has now; nil for none
	plain  bool  // what is not known in that file does not go along
	same   bool  // the file is so already
}

// saving is how a change is written.
type saving struct {
	asked bool // where the cards lie is known as of now
	tried bool // it was asked for this change, also when no answer came
	by    By
	// quiet says that the change is of what this machine keeps alone, so that no Note is
	// written for it.
	quiet bool
	// shown runs when what the Operator changed is safe in the state folder, before
	// kalfa has it.
	shown func()
}

// save writes what differs between the state that the files have and the next one.
// A topic is written before its cards. A card gets its new file before it loses the
// old one, and one that is made of others is written before those lose theirs; state
// shows what is there twice then as one. What stays on this machine of a card is written before the card, and
// what says that the change is done after it.
func (d *disk) save(base, next *state, how saving) error {
	asked := how.asked
	all, left := d.entries(base, next, how)
	entries, notes, own := d.parted(all, next.where, how)
	before := d.here
	before.Asides = maps.Clone(d.here.Asides)
	if before.Asides == nil {
		before.Asides = map[string]aside{}
	}
	maps.Copy(before.Asides, left)
	if err := d.saveHere(before); err != nil {
		return err
	}
	if !reflect.DeepEqual(next.starts, d.starts) {
		b, err := indented(startsFile{Given: next.starts.Given, Waits: next.starts.Waits})
		if err != nil {
			return err
		}
		if err := d.writeOwn(startsName, b); err != nil {
			return err
		}
		d.starts = next.starts.clone()
	}
	if !asked && !how.tried && (movesFiles(base, next, entries) || d.kalfa.answers() && (d.movesByKey(base, next, notes) || d.movesByKey(base, next, own))) {
		return errAskFirst
	}
	for _, e := range entries { // before the first one is written, since the change begins anew then
		if err := d.mayWrite(e, asked); err != nil {
			return err
		}
	}
	for _, e := range entries {
		if err := d.saveEntry(e, asked); err != nil {
			return err
		}
		d.wrote = d.wrote || e.folder.Shared && !how.quiet
	}
	if how.by == Operator {
		if err := d.tookFiles(entries, next.where); err != nil {
			return err
		}
		d.goneNotes(base, next, notes)
	} else {
		d.ownPart(notes)
	}
	isUnsure := !asked && d.movesByKey(base, next, notes)
	if err := d.putNotes(notes, next.where, how, isUnsure); err != nil {
		return err
	}
	if asked || !d.movesByKey(base, next, own) {
		d.putOwn(own, next.where)
	}
	if err := d.sweep(base, next, all, notes, how.quiet); err != nil {
		return err
	}
	was := map[string]bool{}
	base.every(func(c, _ *Card) { was[c.ID] = true })
	for id, a := range before.Asides { // of cards that are not there now, and may come again
		if _, has := left[id]; !has && !was[id] {
			left[id] = a
		}
	}
	return d.saveHere(hereFile{Machine: next.machine, Sorted: next.sorted, Missed: idsOf(next.missed), Taken: idsOf(next.taken), Asides: left, Layout: &next.where.Layout})
}

func idsOf(set map[string]bool) []string { return slices.Sorted(maps.Keys(set)) }

func (d *disk) saveHere(h hereFile) error {
	b, err := indented(h)
	if err != nil || bytes.Equal(b, d.kept) {
		return err
	}
	if err := d.writeOwn(hereName, b); err != nil {
		return err
	}
	d.here, d.kept = h, b
	return nil
}

// writeOwn writes a file of the state folder.
func (d *disk) writeOwn(name string, b []byte) error {
	if err := os.MkdirAll(d.dir, 0o700); err != nil {
		return err
	}
	return d.put(d.path(name), b)
}

// movesFiles says that words which were there before the change come to the folder of a
// Project of this machine. It can have gone to the others since the last answer, also
// where its old folder is still there (see goesByKey for the Notes).
func movesFiles(base, next *state, entries []entry) bool {
	return slices.ContainsFunc(entries, func(e entry) bool {
		isNew := e.from == nil || e.from.folder.Dir != e.folder.Dir
		return isNew && e.folder.Key != "" && !e.folder.Shared && base.hasWordsOf(next, noteName(e.name))
	})
}

// indented is a document as a person can read it.
func indented(v any) ([]byte, error) {
	b, err := json.MarshalIndent(v, "", "  ")
	return append(b, '\n'), err
}

// entries are the files that the next state needs and that are not there so, with
// all that stays on this machine of its cards. After a new answer each file is
// compared: what was of no Project when it was written may be of another one now.
func (d *disk) entries(base, next *state, how saving) (out []entry, left map[string]aside) {
	asked := how.asked
	left = map[string]aside{}
	add := func(id, name string, folder Folder, doc any, plain bool) entry {
		e := entry{folder: folder, name: name, doc: values(doc), plain: plain}
		if at, ok := base.at[id]; ok {
			e.from = d.files[filepath.Join(at.Dir, name)]
		}
		e.doc, e.same = e.whole(next.where, d.here.Asides)
		out = append(out, e)
		return e
	}
	for _, t := range next.topics {
		folder := how.folder(base, t.ID, next.folderOfTopic(t))
		old, _ := base.topic(t.ID)
		if old != nil && base.at[t.ID] == folder && reflect.DeepEqual(*old, t) {
			continue
		}
		add(t.ID, nameOfTopic(t.ID), folder, next.where.topicFile(t, folder), old != nil && old.Project != t.Project)
	}
	for _, list := range [][]Card{next.board, next.archive} {
		for _, c := range list {
			folder := how.folder(base, c.ID, next.folderOf(c))
			old, _ := base.card(c.ID)
			same := old != nil && base.at[c.ID] == folder && reflect.DeepEqual(*old, c)
			if same && (!asked || next.where.isNote(folder) || d.isWithoutNotes(c.ID, next.where)) {
				c.each(func(p *Card) {
					if a, ok := d.here.Asides[p.ID]; ok {
						left[p.ID] = a
					}
				})
				continue
			}
			doc := next.where.cardFile(c, folder, left)
			e := add(c.ID, nameOfCard(c.ID), folder, doc, old != nil && !strings.EqualFold(old.Project, c.Project))
			next.where.keepBeside(c, e, left)
		}
	}
	return slices.DeleteFunc(out, func(e entry) bool { return e.same }), left
}

// whole gives the document of the entry with what its file has beside it and this
// booster does not know; same says that the file is so already.
func (e entry) whole(w where, left map[string]aside) (doc map[string]any, same bool) {
	if e.from == nil || e.plain {
		return e.doc, false
	}
	has := parsed(e.from.raw)
	var would, read any
	if t := e.from.topic; t != nil {
		would, read = w.topicFile(w.topic(*t, e.from.folder), e.from.folder), *t
	} else {
		would, read = w.cardFile(w.card(*e.from.card, e.from.folder, left), e.from.folder, nil), *e.from.card
	}
	was, _ := withRead(values(would), values(read)).(map[string]any)
	doc = keepUnknown(has, was, e.doc)
	return doc, e.from.folder.Dir == e.folder.Dir && reflect.DeepEqual(doc, has)
}

// mayMake says that a folder that is not there may be made: a Project may have left
// it, so only after an answer of now.
func (d *disk) mayMake(f Folder, asked bool) bool { return asked || f == d.own() }

// mayWrite refuses an entry whose folder is gone, or whose file is not as it was
// read.
func (d *disk) mayWrite(e entry, asked bool) error {
	if _, err := os.Stat(e.folder.Dir); errors.Is(err, fs.ErrNotExist) && !d.mayMake(e.folder, asked) {
		return errAskFirst
	}
	return d.asKnown(filepath.Join(e.folder.Dir, e.name))
}

// saveEntry writes the file of one entry.
func (d *disk) saveEntry(e entry, asked bool) error {
	b, err := indented(e.doc)
	if err != nil {
		return err
	}
	if d.mayMake(e.folder, asked) {
		if err := os.MkdirAll(e.folder.Dir, 0o700); err != nil {
			return err
		}
	}
	return d.write(e.folder, e.name, b)
}

func (d *disk) write(folder Folder, name string, b []byte) error {
	f := &file{folder: folder, name: name, written: true}
	if err := d.asKnown(f.path()); err != nil {
		return err
	}
	if err := d.put(f.path(), b); err != nil {
		return err
	}
	info, err := os.Lstat(f.path())
	if err != nil {
		return err
	}
	f.info = info
	f.parse(b)
	d.files[f.path()] = f
	return nil
}

// asKnown refuses a file that is not as it was read, and one of which only the last card
// is known.
func (d *disk) asKnown(path string) error {
	info, err := os.Lstat(path)
	f := d.files[path]
	switch {
	case err != nil && !errors.Is(err, fs.ErrNotExist):
		return err
	case (err == nil) != (f != nil), f != nil && (f.isLast || !sameFile(f.info, info)):
		return errOutside
	}
	return nil
}

func (d *disk) remove(f *file) error {
	if err := d.asKnown(f.path()); err != nil {
		return err
	}
	if err := jsonfile.RemoveDurable(f.path()); err != nil {
		return err
	}
	delete(d.files, f.path())
	return nil
}

// sweep takes the files away that the next state does not have: of cards that are
// deleted, that became part of another one, or that lie in another folder now.
func (d *disk) sweep(base, next *state, entries []entry, notes map[string]pending, quiet bool) error {
	waits := false // kalfa has not all of the change yet
	for name := range notes {
		p, there := d.kalfa.waiting[name]
		waits = waits || there && next.where.isNote(p.Folder)
	}
	written := map[string]bool{}
	for _, e := range entries {
		written[e.name] = true
	}
	for _, path := range slices.Sorted(maps.Keys(d.files)) {
		f := d.files[path]
		folder, stays := next.lies(f)
		switch {
		case f.isNote, stays && folder.Dir != f.folder.Dir && !d.isElsewhere(f), !stays && waits && base.joins(next, f.id()):
			continue // its words are nowhere else yet
		case f.fault != nil, stays && folder.Dir == f.folder.Dir, stays && !written[f.name], !stays && !base.had(next, f.id()):
			continue
		}
		err := d.remove(f)
		if c, _ := next.anywhere(f.id()); err != nil && c == nil && !stays {
			return err
		}
		if err != nil { // the card is in another file too, which counts
			log.Printf("cards: %s is still there: %v", path, err)
			continue
		}
		d.wrote = d.wrote || f.folder.Shared && !quiet
	}
	return nil
}

// isElsewhere says that another file or a Note has the card, and no change of it waits.
func (d *disk) isElsewhere(f *file) bool {
	for _, o := range d.files {
		if o != f && o.name == f.name && o.fault == nil && !o.waits {
			return true
		}
	}
	return false
}

// joins says that a card became a part of another one, or that its parts became cards.
func (s *state) joins(next *state, id string) bool {
	if _, holder := next.part(id); holder != nil {
		return true
	}
	c, err := s.card(id)
	return err == nil && c.Joined != nil
}

// lies is the folder for the file of a card or a topic of the state.
func (s *state) lies(f *file) (folder Folder, ok bool) {
	if id, topic := f.isTopic(); topic {
		t, err := s.topic(id)
		if err != nil {
			return Folder{}, false
		}
		return s.folderOfTopic(*t), true
	}
	c, err := s.card(f.id())
	if err != nil {
		return Folder{}, false
	}
	return s.folderOf(*c), true
}

// had says that what is gone in the next state was in this one: as a card or a
// topic, or as a part of a card that is gone with it.
func (s *state) had(next *state, id string) bool {
	if _, ok := s.at[id]; ok {
		return true
	}
	_, holder := s.part(id)
	if holder == nil {
		return false
	}
	_, err := next.card(holder.ID)
	return err != nil
}

// hasFaults says that a file or a folder cannot be read.
func (d *disk) hasFaults() bool {
	return len(d.faults()) > 0 || d.kalfa.from != nil && (!d.kalfa.listed || d.kalfa.failed != nil || len(d.kalfa.says) > 0)
}

// faults names the files and the folders that cannot be read.
func (d *disk) faults() []string {
	var out []string
	for _, dir := range slices.Sorted(maps.Keys(d.closed)) {
		out = append(out, fmt.Sprintf("the cards in %s cannot be read: %s", dir, fault(d.closed[dir])))
	}
	for _, path := range slices.Sorted(maps.Keys(d.files)) {
		f := d.files[path]
		if f.isLast && d.kalfa.failed != nil {
			continue // it is said that the cards are as they were
		}
		if err := f.fault; err != nil {
			out = append(out, fmt.Sprintf("the card in %s cannot be read: %v", path, err))
		}
	}
	return out
}

// unfinished is the name that jsonfile gives a file until it is whole.
var unfinished = regexp.MustCompile(`^\.(topic-)?[0-9A-Za-z]+\.json-[0-9]+$`)

// clean takes away what a core that was stopped left of a write.
func clean(folders []Folder) {
	for _, f := range folders {
		entries, _ := os.ReadDir(f.Dir)
		for _, e := range entries {
			if unfinished.MatchString(e.Name()) {
				_ = os.Remove(filepath.Join(f.Dir, e.Name()))
			}
		}
	}
}
