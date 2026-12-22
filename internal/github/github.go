package github

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/stevetosak/booster/internal/gitcli"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/shellenv"
)

const Host = "github.com"

var (
	ErrMissing   = errors.New("gh, the program of GitHub, is not on this machine")
	ErrLoggedOut = errors.New("gh has no login for this folder")
	ErrNotFound  = errors.New("GitHub does not show it to this login")
)

type Client struct {
	Command string
	Env     []string

	mu      sync.Mutex
	answers map[string]answer
}

type answer struct {
	at   time.Time
	text []byte
	err  error
}

type Repository struct {
	Owner     string
	Name      string
	IsPrivate bool
	IsEmpty   bool
	Branch    string
	Entries   []string
	Texts     map[string]string
	PushedAt  time.Time
}

func (r Repository) FullName() string { return r.Owner + "/" + r.Name }

func (r Repository) Key() string { return Key(r.Owner, r.Name) }

func Key(owner, name string) string {
	return Host + "/" + strings.ToLower(owner) + "/" + strings.ToLower(name)
}

func Check(owner, name string) error {
	for _, part := range []string{owner, name} {
		if err := CheckName(part); err != nil {
			return err
		}
	}
	return nil
}

func CheckName(name string) error {
	if _, ok := project.ParseKey(Key("owner", name)); !ok || strings.HasSuffix(strings.ToLower(name), ".git") {
		return fmt.Errorf("%q is no name on GitHub: letters, digits, dashes, dots and underscores, and a letter or a digit first", name)
	}
	return nil
}

var notNamed = regexp.MustCompile(`[^A-Za-z0-9._-]+`)

func NameFor(folder string) string {
	name := strings.TrimLeft(notNamed.ReplaceAllString(folder, "-"), "-.")
	return strings.TrimRight(name[:min(len(name), 100)], "-.")
}

var fullName = regexp.MustCompile(`^[^/\s:@]+/[^/\s:@]+$`)

func Parse(text string) (owner, name string, err error) {
	text = strings.TrimRight(strings.TrimSpace(text), "/")
	short := strings.TrimPrefix(text, Host+"/")
	if !fullName.MatchString(short) {
		key := project.KeyFromRemote(text)
		r, ok := project.ParseKey(key)
		if !ok {
			return "", "", fmt.Errorf("%q names no repository: write owner/name, or paste its address", text)
		}
		if r.Host != Host {
			return "", "", fmt.Errorf("%s is not GitHub. Clone it yourself, and make the Agent from its folder", r.Host)
		}
		short = r.Owner + "/" + r.Name
	}
	owner, name, _ = strings.Cut(strings.TrimSuffix(short, ".git"), "/")
	return owner, name, Check(owner, name)
}

const viewerQuery = `query($name:String!){viewer{login repository(name:$name,followRenames:false){name owner{login} isPrivate isEmpty}}}`

func (c *Client) Viewer(ctx context.Context, dir, name string, fresh bool) (login string, there *Repository, err error) {
	if err := CheckName(name); err != nil {
		return "", nil, err
	}
	var doc struct {
		Viewer struct {
			Login      string
			Repository *repositoryDoc
		}
	}
	if err := c.query(ctx, dir, fresh, &doc, viewerQuery, "name="+name); err != nil && !errors.Is(err, ErrNotFound) {
		return "", nil, err
	}
	if err := CheckName(doc.Viewer.Login); err != nil {
		return "", nil, fmt.Errorf("gh names no login that booster can read: %w", err)
	}
	return doc.Viewer.Login, doc.Viewer.Repository.repository(), nil
}

var setupTexts = []string{".gitignore", "AGENTS.md", "CLAUDE.md", "kalfa.yaml"}

const repositoryQuery = `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){name owner{login} isPrivate isEmpty defaultBranchRef{name}
root:object(expression:"HEAD:"){...on Tree{entries{name}}}
t0:object(expression:"HEAD:.gitignore"){...on Blob{text}}
t1:object(expression:"HEAD:AGENTS.md"){...on Blob{text}}
t2:object(expression:"HEAD:CLAUDE.md"){...on Blob{text}}
t3:object(expression:"HEAD:kalfa.yaml"){...on Blob{text}}}}`

func (c *Client) Repository(ctx context.Context, dir, owner, name string, fresh bool) (Repository, error) {
	if err := Check(owner, name); err != nil {
		return Repository{}, err
	}
	var doc struct{ Repository *repositoryDoc }
	if err := c.query(ctx, dir, fresh, &doc, repositoryQuery, "owner="+owner, "name="+name); err != nil {
		return Repository{}, err
	}
	if doc.Repository == nil {
		return Repository{}, ErrNotFound
	}
	r := doc.Repository.repository()
	return *r, Check(r.Owner, r.Name)
}

const mineQuery = `query{viewer{repositories(first:100,ownerAffiliations:[OWNER,COLLABORATOR,ORGANIZATION_MEMBER],affiliations:[OWNER,COLLABORATOR,ORGANIZATION_MEMBER],isArchived:false,orderBy:{field:PUSHED_AT,direction:DESC}){nodes{name owner{login} isPrivate isEmpty pushedAt}}}}`

func (c *Client) Mine(ctx context.Context, dir string) ([]Repository, error) {
	var doc struct {
		Viewer struct {
			Repositories struct{ Nodes []*repositoryDoc }
		}
	}
	if err := c.query(ctx, dir, false, &doc, mineQuery); err != nil {
		return nil, err
	}
	out := []Repository{}
	for _, n := range doc.Viewer.Repositories.Nodes {
		if r := n.repository(); r != nil && Check(r.Owner, r.Name) == nil {
			out = append(out, *r)
		}
	}
	return out, nil
}

func (c *Client) Create(ctx context.Context, dir, owner, name string) error {
	if err := Check(owner, name); err != nil {
		return err
	}
	_, err := c.run(ctx, dir, "repo", "create", owner+"/"+name, "--private")
	return err
}

func (c *Client) Reach(ctx context.Context, dir string) project.Reach {
	said, err := c.run(ctx, dir, "config", "get", "git_protocol", "--host", Host)
	if err == nil && strings.TrimSpace(string(said)) == string(project.ReachSSH) {
		return project.ReachSSH
	}
	return project.ReachHTTPS
}

type repositoryDoc struct {
	Name             string
	Owner            struct{ Login string }
	IsPrivate        bool
	IsEmpty          bool
	PushedAt         *time.Time
	DefaultBranchRef *struct{ Name string }
	Root             *struct{ Entries []struct{ Name string } }
	T0, T1, T2, T3   *struct{ Text *string }
}

func (d *repositoryDoc) repository() *Repository {
	if d == nil {
		return nil
	}
	r := &Repository{Owner: d.Owner.Login, Name: d.Name, IsPrivate: d.IsPrivate, IsEmpty: d.IsEmpty, Texts: map[string]string{}}
	if d.PushedAt != nil {
		r.PushedAt = *d.PushedAt
	}
	if d.DefaultBranchRef != nil {
		r.Branch = d.DefaultBranchRef.Name
	}
	if d.Root != nil {
		for _, e := range d.Root.Entries {
			if filepath.Base(e.Name) == e.Name && e.Name != ".git" && filepath.IsLocal(e.Name) {
				r.Entries = append(r.Entries, e.Name)
			}
		}
	}
	for i, t := range []*struct{ Text *string }{d.T0, d.T1, d.T2, d.T3} {
		if t != nil && t.Text != nil {
			r.Texts[setupTexts[i]] = *t.Text
		}
	}
	return r
}

const answerLives = 20 * time.Second

func (c *Client) query(ctx context.Context, dir string, fresh bool, doc any, query string, values ...string) error {
	args := []string{"api", "graphql", "--hostname", Host, "--raw-field", "query=" + query}
	for _, v := range values {
		args = append(args, "--raw-field", v)
	}
	of := strings.Join(append([]string{dir}, args...), "\x00")
	c.mu.Lock()
	known, ok := c.answers[of]
	c.mu.Unlock()
	if fresh || !ok || time.Since(known.at) > answerLives {
		text, err := c.run(ctx, dir, args...)
		if ctx.Err() != nil {
			return ctx.Err()
		}
		known = answer{at: time.Now(), text: text, err: err}
		c.keep(of, known)
	}
	var says struct {
		Data   json.RawMessage
		Errors []struct{ Type, Message string }
	}
	if json.Unmarshal(known.text, &says) != nil || len(says.Data) == 0 {
		if known.err != nil {
			return known.err
		}
		return errors.New("gh answers in a form that booster cannot read")
	}
	for _, e := range says.Errors {
		if e.Type != "NOT_FOUND" {
			return fmt.Errorf("GitHub says: %s", oneLine(e.Message))
		}
	}
	if err := json.Unmarshal(says.Data, doc); err != nil {
		return fmt.Errorf("gh answers in a form that booster cannot read: %w", err)
	}
	if len(says.Errors) > 0 {
		return ErrNotFound
	}
	return nil
}

func (c *Client) keep(of string, a answer) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for k, old := range c.answers {
		if time.Since(old.at) > answerLives {
			delete(c.answers, k)
		}
	}
	if c.answers == nil {
		c.answers = map[string]answer{}
	}
	if a.err == nil || len(a.text) > 0 {
		c.answers[of] = a
	}
}

const (
	runLimit      = 20 * time.Second
	loggedOutCode = 4
)

func (c *Client) run(ctx context.Context, dir string, args ...string) ([]byte, error) {
	name := c.Command
	if name == "" {
		name = "gh"
	}
	path, err := exec.LookPath(name)
	if err != nil {
		return nil, ErrMissing
	}
	environ := shellenv.Current(c.Env)
	if environ == nil {
		environ = os.Environ()
	}
	ctx, cancel := context.WithTimeout(ctx, runLimit)
	defer cancel()
	cmd := exec.CommandContext(ctx, path, args...)
	cmd.Dir = dir
	cmd.Env = append(gitcli.WithoutRepoEnv(environ), "GH_HOST="+Host, "GH_PROMPT_DISABLED=1", "GH_NO_UPDATE_NOTIFIER=1", "NO_COLOR=1")
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	cmd.Cancel = func() error { return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
	cmd.WaitDelay = time.Second
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr
	err = cmd.Run()
	says := clean(stderr.String())
	switch {
	case err == nil:
		return stdout.Bytes(), nil
	case errors.Is(ctx.Err(), context.DeadlineExceeded):
		return nil, fmt.Errorf("GitHub did not answer within %s", runLimit)
	case cmd.ProcessState != nil && cmd.ProcessState.ExitCode() == loggedOutCode, strings.Contains(says, "HTTP 401"):
		return nil, ErrLoggedOut
	case says == "":
		return stdout.Bytes(), fmt.Errorf("gh %s: %w", args[0], err)
	}
	return stdout.Bytes(), errors.New(says)
}

const saidLimit = 600

var escapes = regexp.MustCompile(`\x1b\[[0-9;?]*[A-Za-z]`)

func clean(text string) string {
	text = strings.TrimSpace(strings.Map(func(r rune) rune {
		if r < ' ' && r != '\n' || r == 0x7f {
			return -1
		}
		return r
	}, escapes.ReplaceAllString(strings.ToValidUTF8(text, ""), "")))
	if r := []rune(text); len(r) > saidLimit {
		return string(r[:saidLimit-1]) + "…"
	}
	return text
}

func oneLine(text string) string { return strings.Join(strings.Fields(clean(text)), " ") }
