package cards

import "testing"

// TestAFolderThatIsGone: kalfa names the place with no Project for it. What it had
// stays where it is and stays its own, and what is new goes where kalfa says.
func TestAFolderThatIsGone(t *testing.T) {
	for _, shared := range []bool{false, true} {
		h := newHomes(t)
		name := "ledger"
		if shared {
			name = "harbor"
		}
		s := h.store("state")
		a, b := h.add(s, name, "one"), h.add(s, name, "two")
		for _, id := range []string{a.ID, b.ID} {
			must(t)(s.Shape(id, Shape{TopicName: new("Books")}))
		}
		was := h.of(name)
		files := asJSON(t, h.all())
		var key string
		for i, p := range h.projects {
			if p.name == name {
				key, h.projects[i].key = p.key, ""
			}
		}
		h.known = []Home{{Project: key, Key: key, Folder: was}} // kalfa notes --all has it
		s = again(t, s)
		for _, id := range []string{a.ID, b.ID} {
			if c := must(t)(s.Get(id)); c.Project != name || c.Topic == "" {
				t.Errorf("a card of it: %+v", c)
			}
		}
		if now := asJSON(t, h.all()); now != files {
			t.Errorf("the files changed:\n%s\nwant\n%s", now, files)
		}
		must(t)(s.Edit(a.ID, Edit{Title: new("changed")}))
		h.lies("a card that was there", nameOfCard(a.ID), was)
		c := h.add(s, name, "three")
		h.lies("a new one", nameOfCard(c.ID), h.rest())
		s = again(t, s)
		if c := must(t)(s.Get(c.ID)); c.Project != name {
			t.Errorf("the new one is of %s", c.Project)
		}
		for i, p := range h.projects {
			if p.name == name {
				h.projects[i].key = key
			}
		}
		h.known = nil
		look(t, s)
		want := was
		if shared {
			want = h.rest() // nobody said yes to it
		}
		h.lies("once the folder is back", nameOfCard(c.ID), want)
	}
}
