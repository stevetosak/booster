package newagent

import (
	"fmt"
	"path"
	"slices"
	"strconv"
	"strings"

	"github.com/stevetosak/booster/internal/gitcli"
)

type head struct {
	branch     string
	isBorn     bool
	isDetached bool
}

func headOf(dir string) head {
	branch, err := gitcli.Run(dir, nil, "symbolic-ref", "--short", "--quiet", "HEAD")
	_, unborn := gitcli.Run(dir, nil, "rev-parse", "--verify", "--quiet", "HEAD^{commit}")
	return head{branch: strings.TrimSpace(string(branch)), isBorn: unborn == nil, isDetached: err != nil}
}

func commitsOf(dir string) (int, error) {
	said, err := gitcli.Run(dir, nil, "rev-list", "--count", "HEAD")
	if err != nil {
		return 0, err
	}
	return strconv.Atoi(strings.TrimSpace(string(said)))
}

func branchesOf(dir string) ([]string, error) {
	said, err := gitcli.Run(dir, nil, "for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads")
	return strings.Fields(string(said)), err
}

func changedIn(dir string) ([]string, error) {
	said, err := gitcli.Run(dir, nil, "status", "--porcelain", "--no-renames", "--untracked-files=all", "-z")
	var files []string
	for _, line := range parted(said) {
		if len(line) > 3 {
			files = append(files, line[3:])
		}
	}
	return files, err
}

func suspectsIn(dir string) ([]string, error) {
	ever, err := gitcli.Run(dir, nil, "log", "--format=", "--name-only", "--no-renames", "--diff-filter=A", "--diff-merges=first-parent", "-z", "HEAD")
	if err != nil {
		return nil, err
	}
	now, err := gitcli.Run(dir, nil, "ls-tree", "-r", "--name-only", "--full-tree", "-z", "HEAD")
	if err != nil {
		return nil, err
	}
	here := map[string]bool{}
	for _, file := range parted(now) {
		here[file] = true
	}
	var found, gone []string
	for _, file := range parted(ever) {
		switch {
		case !isSuspect(file):
		case here[file]:
			found = append(found, file)
		default:
			gone = append(gone, file+" (in an older commit)")
		}
	}
	slices.Sort(found)
	slices.Sort(gone)
	return append(slices.Compact(found), slices.Compact(gone)...), nil
}

func parted(said []byte) []string {
	return strings.FieldsFunc(string(said), func(r rune) bool { return r == 0 || r == '\n' })
}

var (
	suspectNames    = []string{".env", ".envrc", ".git-credentials", ".htpasswd", ".netrc", ".pgpass", ".pypirc", "credentials", "id_dsa", "id_ecdsa", "id_ed25519", "id_rsa"}
	suspectStems    = []string{"credential", "credentials", "secret", "secrets", "service-account", "serviceaccount"}
	suspectEndings  = []string{".jks", ".kdbx", ".key", ".keystore", ".ovpn", ".p12", ".pem", ".pfx", ".ppk", ".tfstate", ".tfvars"}
	dataEndings     = []string{".env", ".ini", ".json", ".properties", ".toml", ".txt", ".yaml", ".yml"}
	harmlessEndings = []string{".dist", ".example", ".sample", ".template"}
)

func isSuspect(file string) bool {
	name := strings.ToLower(path.Base(file))
	ending := path.Ext(name)
	switch {
	case slices.Contains(harmlessEndings, ending):
		return false
	case slices.Contains(suspectNames, name), strings.HasPrefix(name, ".env."), slices.Contains(suspectEndings, ending):
		return true
	}
	return slices.Contains(dataEndings, ending) && slices.Contains(suspectStems, strings.TrimSuffix(name, ending))
}

const fewAre = 4

func few(names []string) string {
	if len(names) <= fewAre+1 {
		return listed(names)
	}
	return listed(append(slices.Clone(names[:fewAre]), fmt.Sprintf("%d more", len(names)-fewAre)))
}
