package sorter

import (
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strings"

	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/gitcli"
	"github.com/stevetosak/booster/internal/project"
)

func placeOf(name, dir string) place {
	return place{Project: name, Folder: dir, Main: project.MainLine(dir)}
}

func hasCardOf(list []cards.Card, name string) bool {
	return slices.ContainsFunc(list, func(c cards.Card) bool { return strings.EqualFold(c.Project, name) })
}

var (
	errProof = errors.New("no such commit in the finished work")
	// object is a commit as an agent names it; nothing else reaches git.
	object = regexp.MustCompile(`^[0-9a-f]{7,40}$`)
	// The two ways in which GitHub names a pull request in the commit that
	// merged it.
	mergedPull = regexp.MustCompile(`^Merge pull request #(\d+) |\(#(\d+)\)$`)
)

// proof looks up the commit that a run named and says what it is in the words
// that the Operator checks it by: the pull request and the commit. The
// Operator may confirm every mark at once, so a commit that is not in the
// finished work proves nothing.
func (p place) proof(commit string) (string, error) {
	if p.Main == "" || !object.MatchString(commit) {
		return "", errProof
	}
	git := func(args ...string) (string, error) {
		out, err := gitcli.Run(p.Folder, nil, args...)
		return strings.TrimSpace(string(out)), err
	}
	if _, err := git("merge-base", "--is-ancestor", commit, p.Main); err != nil {
		return "", errProof
	}
	const form = "--format=%h %cs %s"
	line, err := git("show", "--no-patch", form, commit)
	if err != nil {
		return "", errProof
	}
	if said := pull(line); said != "" {
		return said, nil
	}
	// A commit of a pull request: the first merge that has it, when the line
	// before that merge did not have it.
	merges, _ := git("log", "--merges", "--first-parent", "--ancestry-path", "--reverse", form, commit+".."+p.Main)
	first, _, _ := strings.Cut(merges, "\n")
	if merge, _, ok := strings.Cut(first, " "); ok && pull(first) != "" {
		if _, err := git("merge-base", "--is-ancestor", commit, merge+"^1"); err != nil {
			return pull(first), nil
		}
	}
	short, rest, _ := strings.Cut(line, " ")
	day, _, _ := strings.Cut(rest, " ")
	return fmt.Sprintf("commit %s, %s", short, day), nil
}

// pull names the pull request of a commit line "<hash> <day> <subject>", "" for
// a commit that merged none.
func pull(line string) string {
	short, rest, _ := strings.Cut(line, " ")
	day, subject, _ := strings.Cut(rest, " ")
	m := mergedPull.FindStringSubmatch(subject)
	if m == nil {
		return ""
	}
	return fmt.Sprintf("PR #%s, merged %s (%s)", m[1]+m[2], day, short)
}
