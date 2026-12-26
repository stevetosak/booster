package cards

import (
	"cmp"
	"errors"
	"maps"
	"path/filepath"
	"reflect"
	"slices"
)

// A home can go back to files while a change of the Operator's waits for kalfa (kalfa
// planner note migrate --back). kalfa takes no Note there any more, so what waits comes
// to the files, by the same rules as any card. It is forgotten only once it is there.

// isWithoutNotes says that something waits for a home whose cards are files now.
func (d *disk) isWithoutNotes(name string, w where) bool {
	p, waits := d.kalfa.waiting[name]
	return waits && !w.isNote(p.Folder)
}

// byFile are the files with that name, also in booster's own folder.
func (d *disk) byFile(fileName string) []*file {
	return slices.DeleteFunc(d.byName()[fileName], func(f *file) bool { return f.isNote })
}

// filesOf are the files with the name that count as the card's: what lies in booster's
// own folder has yet to come to its place.
func (d *disk) filesOf(name string, w where) []*file {
	return slices.DeleteFunc(d.byFile(name+".json"), func(f *file) bool { return f.folder.Dir == w.own.Dir })
}

// isItem says that what waits is of a deferred item, which only a home with Notes shows
// as a card: kalfa keeps it in a file of its own until then, and the change waits.
func (d *disk) isItem(name string, w where) bool {
	p := d.kalfa.waiting[name]
	if isTopicName(name) || p.Base == nil {
		return false
	}
	return !cardName.MatchString(name+".json") || len(list(object(p.Base.Fields), "words")) == 0 && len(d.filesOf(name, w)) == 0
}

// hasToFile says that something waits that can come to a file now: kalfa said just now
// that its home has no Notes.
func (d *disk) hasToFile(w where) bool {
	k := &d.kalfa
	if k.from == nil || !k.listed || k.failed != nil || d.now().Before(k.again) {
		return false
	}
	for name, p := range k.waiting {
		switch {
		case w.isNote(p.Folder):
			if p.Doc != nil && len(d.filesOf(name, w)) > 0 {
				return true
			}
		case !d.isItem(name, w) && (p.Doc == nil || !p.isUnasked(p.Folder)):
			return true
		}
	}
	return false
}

// isUnasked says that a file in the folder would bring words to the other machines that
// the Operator was not asked about: they changed a card of this one, and then its Project
// went, or kalfa did not take the change.
func (p pending) isUnasked(to Folder) bool {
	return to.Shared && (!p.Folder.Shared || p.Fault != "" && p.Base != nil && !p.Base.Shared)
}

// fileWaiting writes what waits for a home that has files now. isKnown says that the
// layout is an answer of now, without which no words get a new place.
func (d *disk) fileWaiting(w where, isKnown bool) (changed bool) {
	k := &d.kalfa
	var err, unknown error
	for _, name := range batchOrder(k.waiting) {
		p := k.waiting[name]
		switch {
		case w.isNote(p.Folder):
			err = d.leaveForNote(name, p, w)
		case d.isItem(name, w):
			continue
		case p.Doc == nil:
			if slices.ContainsFunc(p.After, func(o string) bool { return k.waiting[o].Doc != nil }) {
				continue // its words are nowhere else yet
			}
			err = d.unfile(name, p, w)
		case !isKnown:
			unknown = errPlaces // a deletion needs no place
			continue
		default:
			err = d.fileOne(name, p, w)
		}
		if err != nil {
			break
		}
		changed = true
	}
	switch err = cmp.Or(err, unknown); {
	case err != nil:
		k.listed = false
		d.fail(err)
		k.stuck = err
	case !d.unsent(w):
		k.stuck = nil
	}
	d.showNotes(w)
	return changed
}

var errPlaces = errors.New("where the cards lie is not known now")

// leaveForNote takes away the files of what is to be a Note in the other home, with
// what they say beside it.
func (d *disk) leaveForNote(name string, p pending, w where) error {
	files := d.filesOf(name, w)
	if p.Doc == nil || len(files) == 0 {
		return nil
	}
	if p.Base != nil {
		p.Doc = d.onFile(name, p, w.latest(files))
		if err := d.waitsAs(name, &p); err != nil {
			return err
		}
	}
	_, err := d.leaveFiles(map[string]pending{name: p}, w)
	return err
}

// unfile removes the files of what the Operator deleted, or made a part of another card,
// in the home where it was. One in the other home is where it went.
func (d *disk) unfile(name string, p pending, w where) error {
	for _, f := range d.filesOf(name, w) {
		if f.folder.Shared != p.Folder.Shared {
			continue
		}
		if err := d.remove(f); err != nil {
			return err
		}
		d.wrote = d.wrote || f.folder.Shared
	}
	return d.waitsAs(name, nil)
}

// fileOne writes the file of a card or a topic that waits.
func (d *disk) fileOne(name string, p pending, w where) error {
	files := d.filesOf(name, w)
	var has *file
	if len(files) > 0 {
		has = w.latest(files)
	}
	to := d.placeNow(&p, has, w)
	if p.isUnasked(to) {
		if p.Folder = to; p.Fault == "" {
			p.Fault = "its Project goes to your other machines now"
		}
		return d.waitsAs(name, &p)
	}
	if w.isNote(to) {
		p.Folder = to
		return d.waitsAs(name, &p)
	}
	e := entry{folder: to, name: name + ".json", doc: d.onFile(name, p, has)}
	if has == nil || has.folder.Dir != to.Dir || !reflect.DeepEqual(e.doc, parsed(has.raw)) {
		if err := d.saveEntry(e, true); err != nil {
			return err
		}
		d.wrote = d.wrote || to.Shared
	}
	for _, f := range files {
		if f.folder.Dir != to.Dir {
			if err := d.remove(f); err != nil {
				return err
			}
		}
	}
	if n, there := d.kalfa.notes[name]; there { // in the other home, which it left
		return d.waitsAs(name, &pending{Base: &n, Folder: w.folderOfNote(n)})
	}
	return d.waitsAs(name, nil)
}

// placeNow is the folder for the file of what waits. What the Operator did not move stays
// where it is. The place that they gave it can be gone since, or its Project went to the
// other machines: then it lies at the place with no Project, until they choose again.
func (d *disk) placeNow(p *pending, has *file, w where) Folder {
	isMoved := p.Base == nil || p.Base.Shared != p.Folder.Shared || !reflect.DeepEqual(placeOf(p.Folder, p.Doc), placeOfNote(*p.Base))
	if has != nil && !isMoved {
		return has.folder
	}
	i := slices.IndexFunc(w.Homes, func(h Home) bool { return h.Key != "" && h.Key == p.Folder.Key })
	went := i >= 0 && w.Homes[i].Folder.Shared && !p.Folder.Shared
	folders := w.folders()
	if at := slices.IndexFunc(folders, func(f Folder) bool { return f.Dir == p.Folder.Dir }); at >= 0 && !went {
		return folders[at]
	}
	if p.Folder.Key != "" {
		p.Doc = maps.Clone(p.Doc)
		p.Doc["key"] = p.Folder.Key
		if p.Doc["project"] == nil && i >= 0 {
			p.Doc["project"] = w.Homes[i].Project
		}
	}
	if p.Folder.Shared { // it was to go there, and its Project left
		p.Folder = w.Rest
	}
	return w.Rest
}

// onFile gives the document of what waits for a file: the one that is there, with what
// the Operator changed on the Note that they saw.
func (d *disk) onFile(name string, p pending, has *file) object {
	doc := values(p.Doc)
	if has == nil || p.Base == nil {
		delete(doc, restOfBlock) // no field of a file
		return doc
	}
	base, err := docOf(*p.Base, isTopicName(name), alias{kalfa: d.kalfa.machine, booster: d.here.Machine})
	if err != nil {
		return doc
	}
	out, was := parsed(has.raw), values(base)
	for field := range union(was, doc) {
		switch {
		case reflect.DeepEqual(was[field], doc[field]):
		case doc[field] == nil:
			delete(out, field)
		default:
			out[field] = doc[field]
		}
	}
	return out
}

// waitsAs keeps what waits under a name, or with nil forgets it.
func (d *disk) waitsAs(name string, p *pending) error {
	next := maps.Clone(d.kalfa.waiting)
	if delete(next, name); p != nil {
		next[name] = *p
	}
	return d.saveWaiting(next)
}

// tookFiles forgets what waited for a home with files, of the cards that the Operator's
// change has just written there.
func (d *disk) tookFiles(entries []entry, w where) error {
	var names []string
	for _, e := range entries {
		if name := noteName(e.name); d.isWithoutNotes(name, w) {
			names = append(names, name)
		}
	}
	if len(names) == 0 {
		return nil
	}
	err := d.took(names)
	d.showNotes(w)
	return err
}

// forKalfa is the part of a batch that kalfa can take.
func (w where) forKalfa(batch map[string]pending) map[string]pending {
	out := map[string]pending{}
	for name, p := range batch {
		if w.isNote(p.Folder) {
			out[name] = p
		}
	}
	return out
}

// waitingKey is where the disk keeps what waits, beside the file of the same card.
func waitingKey(folder Folder, name string) string {
	return filepath.Join(folder.Dir, name) + "?waits"
}
