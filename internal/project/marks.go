package project

import (
	"fmt"
	"iter"
	"log"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/stevetosak/booster/internal/jsonfile"
)

// Mark tells a Project from the others without its name: letters that no
// other Project has, on a colour. A Project gets it once and keeps it.
type Mark struct {
	Letters string `json:"letters"`
	Colour  int    `json:"colour"` // its place among the page's colours, from 0
}

// markColours is how many colours frontend/src/marks.ts has.
const markColours = 12

// marksName is the marks' file, beside projects.json. It is not a field in
// there, because an older booster drops a field that it does not know when it
// writes the list.
const marksName = "project-marks.json"

const marksVersion = 1

type marksFile struct {
	Version int        `json:"version"`
	Marks   []keptMark `json:"marks"`
}

// keptMark is the mark of a Project. It stays when the Project leaves the
// list, so the Project has it again when it comes back.
type keptMark struct {
	Name string `json:"name"`
	Dir  string `json:"dir"`
	Mark
}

// marks gives each Project's mark, and first stores one for each that has
// none. With a fault in the file there are no marks: the file stays as it is,
// and a mark that is not stored could change. Called with r.mu held.
func (r *Registry) marks(projects []Project) []*Mark {
	out, err := giveMarks(filepath.Join(filepath.Dir(r.path), marksName), projects)
	fault := ""
	if err != nil {
		out, fault = make([]*Mark, len(projects)), err.Error()
	}
	if fault != r.marksFault && fault != "" {
		log.Printf("project: the Projects show no marks: %s", fault)
	}
	r.marksFault = fault
	return out
}

func giveMarks(path string, projects []Project) ([]*Mark, error) {
	f := marksFile{Version: marksVersion}
	if _, err := jsonfile.Read(path, &f); err != nil {
		return nil, err
	}
	if f.Version != marksVersion {
		return nil, fmt.Errorf("%s: version %d, this booster reads version %d", path, f.Version, marksVersion)
	}
	before := slices.Clone(f.Marks)
	out := make([]*Mark, len(projects))
	for i, p := range projects {
		k := &f.Marks[f.give(p, projects)]
		k.Name, k.Dir = p.Name, p.Dir
		mark := k.Mark
		out[i] = &mark
	}
	if slices.Equal(before, f.Marks) {
		return out, nil
	}
	return out, jsonfile.WriteDurable(path, f)
}

// give finds the place of a Project's mark: the one of its main checkout, else
// the one of its name that no other Project has now, as after a move of the
// checkout, else a new one.
func (f *marksFile) give(p Project, projects []Project) int {
	if i := slices.IndexFunc(f.Marks, func(k keptMark) bool { return k.Dir == p.Dir }); i >= 0 {
		return i
	}
	if i := slices.IndexFunc(f.Marks, func(k keptMark) bool {
		return strings.EqualFold(k.Name, p.Name) && !slices.ContainsFunc(projects, func(q Project) bool { return q.Dir == k.Dir })
	}); i >= 0 {
		return i
	}
	f.Marks = append(f.Marks, keptMark{Mark: Mark{Letters: f.freeLetters(p.Name), Colour: f.freeColour()}})
	return len(f.Marks) - 1
}

// freeLetters are the best letters for a name that no Project has, nor had.
func (f *marksFile) freeLetters(name string) string {
	for letters := range lettersOf(name) {
		if !slices.ContainsFunc(f.Marks, func(k keptMark) bool { return k.Letters == letters }) {
			return letters
		}
	}
	panic("unreachable: lettersOf has no end")
}

// freeColour is the colour given the least times, the first of several.
func (f *marksFile) freeColour() int {
	uses := make([]int, markColours)
	for _, k := range f.Marks {
		if k.Colour >= 0 && k.Colour < markColours { // a later booster may have more
			uses[k.Colour]++
		}
	}
	return slices.Index(uses, slices.Min(uses))
}

var (
	newHump = regexp.MustCompile(`(\p{Ll})(\p{Lu})`)
	word    = regexp.MustCompile(`[\p{L}\p{N}]+`)
)

// spareLetters follow a name's first letter once its own letters are taken.
const spareLetters = "23456789abcdefghijklmnopqrstuvwxyz"

// lettersOf gives the letters that a name can have, the best first: the first
// ones of its two first words, else its first two, then its first with each
// later one, then with a spare one. It has no end.
func lettersOf(name string) iter.Seq[string] {
	var words [][]rune
	for _, w := range word.FindAllString(strings.ToLower(newHump.ReplaceAllString(name, "$1 $2")), -1) {
		words = append(words, []rune(w))
	}
	if len(words) == 0 {
		words = [][]rune{{'?'}}
	}
	first := string(words[0][0])
	return func(yield func(string) bool) {
		if len(words) > 1 && !yield(first+string(words[1][0])) {
			return
		}
		for _, letter := range string(slices.Concat(words...)[1:]) + spareLetters {
			if !yield(first + string(letter)) {
				return
			}
		}
		for n := 10; yield(first + strconv.Itoa(n)); n++ {
		}
	}
}
