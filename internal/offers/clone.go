package offers

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
	"time"

	"github.com/stevetosak/booster/internal/gitcli"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/shellenv"
)

// A clone goes into a folder of its own beside the place where the checkout is
// to be, and moves there once it is whole. So there is never half a checkout
// under the real name, whatever ends the clone, and a folder that came there in
// the meantime is not touched. The folder's name is booster's, and a lock on it
// says that its core lives: what a core that was killed left is taken away at
// the next start or the next clone there.
const tempPrefix = ".booster-clone-"

// errStopped is why a clone that the Operator stopped ended.
var errStopped = errors.New("stopped; nothing of it is left")

// cloning is a clone that runs or ended. The lock of its Offers guards it.
type cloning struct {
	state  Clone
	ended  bool
	told   time.Time // when the window last heard of its progress
	cancel context.CancelFunc
	done   chan struct{} // closed once nothing of it runs
}

// begin starts the clone that p says.
func (o *Offers) begin(p Plan) error {
	ctx, cancel := context.WithCancel(context.Background())
	c := &cloning{state: Clone{Address: p.Address, Dir: p.Dir, Started: time.Now().UTC()}, cancel: cancel, done: make(chan struct{})}
	o.mu.Lock()
	defer o.mu.Unlock()
	last := o.clones[p.Key]
	switch {
	case o.stopped:
		cancel()
		return fmt.Errorf("%w: the core stops", project.ErrConflict)
	case last != nil && !last.ended:
		cancel()
		return fmt.Errorf("%w: %s is cloned already", project.ErrConflict, p.Key)
	}
	o.clones[p.Key] = c
	log.Printf("offers: cloning %s from %s to %s", p.Key, p.Address, p.Dir)
	go o.run(ctx, c, p)
	o.changed()
	return nil
}

// run clones and adds the Project, and keeps why that failed.
func (o *Offers) run(ctx context.Context, c *cloning, p Plan) {
	defer close(c.done)
	defer c.cancel()
	err := o.slot(ctx, c)
	if err == nil {
		err = o.bring(ctx, c, p)
		<-o.slots
	}
	if err != nil && ctx.Err() != nil {
		err = errStopped
	}
	o.mu.Lock()
	c.ended = true
	if err != nil {
		c.state.Failed = err.Error()
	}
	o.mu.Unlock()
	o.changed()
	if err != nil {
		log.Printf("offers: %s is not cloned: %s", p.Key, strings.ReplaceAll(err.Error(), "\n", " | "))
		return
	}
	log.Printf("offers: %s is cloned to %s and is the Project %s now", p.Key, p.Dir, p.Name)
	o.added()
}

const waits = "Waits for another clone to end"

func (o *Offers) slot(ctx context.Context, c *cloning) error {
	select {
	case o.slots <- struct{}{}:
		return nil
	default:
	}
	o.progress(c, waits)
	select {
	case o.slots <- struct{}{}:
		o.progress(c, "")
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// enter is one step for all clones: the sweep of one must not come between the
// new folder and the lock of another.
func (o *Offers) enter(parent string) (string, *os.File, error) {
	o.folders.Lock()
	defer o.folders.Unlock()
	made, err := makeFolder(parent)
	for _, dir := range made {
		o.made[dir] = true
	}
	if err != nil {
		return "", nil, err
	}
	sweep(parent)
	return lockedTemp(parent)
}

func (o *Offers) leave(parent string) {
	o.folders.Lock()
	defer o.folders.Unlock()
	for dir := parent; o.made[dir]; dir = filepath.Dir(dir) {
		if err := os.Remove(dir); err != nil && !errors.Is(err, os.ErrNotExist) {
			return
		}
		delete(o.made, dir)
	}
}

// bring clones the repository, puts the checkout at its place and adds the
// Project.
func (o *Offers) bring(ctx context.Context, c *cloning, p Plan) error {
	parent := filepath.Dir(p.Dir)
	defer o.leave(parent)
	temp, lock, err := o.enter(parent)
	if err != nil {
		return err
	}
	defer lock.Close()
	defer os.RemoveAll(temp)

	checkout := filepath.Join(temp, filepath.Base(p.Dir)) // git makes it, with the modes of any other clone
	if err := o.git(ctx, c, temp, p.Address, checkout); err != nil {
		return err
	}
	if key := project.Key(checkout); key != p.Key {
		return fmt.Errorf("git rewrites the address %s (url.<base>.insteadOf in its configuration), so the checkout would be %s and not %s", p.Address, key, p.Key)
	}
	if ctx.Err() != nil {
		return ctx.Err()
	}
	// Mkdir takes the place only where nothing is, and the checkout then takes
	// that of our own empty folder; a rename alone would also take the place of
	// an empty folder that is not ours. The system renames only over an empty
	// one, and os.Rename over none.
	if err := os.Mkdir(p.Dir, 0o755); err != nil {
		if errors.Is(err, os.ErrExist) {
			return fmt.Errorf("%s came there in the meantime and is not touched", p.Dir)
		}
		return err
	}
	if err := syscall.Rename(checkout, p.Dir); err != nil {
		_ = os.Remove(p.Dir)
		return fmt.Errorf("the checkout cannot move to %s: %w", p.Dir, err)
	}
	if _, err := o.opts.Projects.Add(p.Dir, p.Name); err != nil {
		return fmt.Errorf("the clone is whole at %s, but it is no Project: %w", p.Dir, err)
	}
	return nil
}

// git runs git clone. It has no terminal, so git and ssh cannot ask in one that
// nobody sees: what would be asked is then an error with a reason.
func (o *Offers) git(ctx context.Context, c *cloning, dir, address, checkout string) error {
	// A key is of the remote that is named origin, whatever the Operator's git
	// names the one of a clone.
	cmd := exec.CommandContext(ctx, "git", "clone", "--progress", "--origin", "origin", "--", address, checkout)
	environ := shellenv.Current(o.opts.Env)
	if environ == nil {
		environ = os.Environ()
	}
	cmd.Dir = dir
	cmd.Env = append(gitcli.WithoutRepoEnv(environ), "GIT_TERMINAL_PROMPT=0", "GIT_ASKPASS=", "SSH_ASKPASS_REQUIRE=never")
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	// The whole group ends, git's own ssh too; what they wrote is ours to remove.
	cmd.Cancel = func() error { return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
	cmd.WaitDelay = time.Second
	says := &saying{line: func(s string) { o.progress(c, s) }}
	cmd.Stderr = says
	err := cmd.Run()
	// An ssh that stays for the next connection (ControlPersist) can hold the pipe.
	if errors.Is(err, exec.ErrWaitDelay) && cmd.ProcessState.Success() {
		err = nil
	}
	if err == nil {
		return nil
	}
	if reason := says.reason(checkout, c.state.Dir); reason != "" {
		return errors.New(reason)
	}
	return fmt.Errorf("git clone: %w", err)
}

// progressEvery is the least time between two changes that only tell how far a
// clone is: the feed goes whole to the window at each change.
const progressEvery = 500 * time.Millisecond

func (o *Offers) progress(c *cloning, line string) {
	o.mu.Lock()
	c.state.Progress = line
	due := time.Since(c.told) >= progressEvery
	if due {
		c.told = time.Now()
	}
	o.mu.Unlock()
	if due {
		o.changed()
	}
}

// Stop ends the clone of a repository and returns once nothing of it is left.
func (o *Offers) Stop(key string) error {
	o.mu.Lock()
	c := o.clones[key]
	o.mu.Unlock()
	if c == nil {
		return fmt.Errorf("%w: no clone of %q runs", project.ErrNotFound, key)
	}
	c.cancel()
	<-c.done
	return nil
}

// Close stops every clone and lets none start any more.
func (o *Offers) Close() {
	o.mu.Lock()
	o.stopped = true
	var running []*cloning
	for _, c := range o.clones {
		running = append(running, c)
	}
	o.mu.Unlock()
	for _, c := range running {
		c.cancel()
	}
	for _, c := range running {
		<-c.done
	}
}

// Sweep takes away what a core that was killed left of its clones beside the
// Projects.
func (o *Offers) Sweep() {
	overview, err := o.opts.Projects.Overview()
	if err != nil {
		return
	}
	o.folders.Lock()
	defer o.folders.Unlock()
	for _, parent := range parents(overview.Projects) {
		sweep(parent)
	}
}

// sweep takes away the folders of clones in parent whose core does not live.
func sweep(parent string) {
	entries, _ := os.ReadDir(parent)
	for _, e := range entries {
		if !strings.HasPrefix(e.Name(), tempPrefix) {
			continue
		}
		dir := filepath.Join(parent, e.Name())
		lock, err := lockFolder(dir)
		if err != nil {
			continue // another core clones there, or it is no folder
		}
		if err := os.RemoveAll(dir); err != nil {
			log.Printf("offers: %s is left of a clone and stays: %v", dir, err)
		} else {
			log.Printf("offers: %s was left of a clone that did not end, and is gone", dir)
		}
		_ = lock.Close()
	}
}

// lockedTemp makes a folder for a clone in parent; the lock holds until it is
// closed or the core ends.
func lockedTemp(parent string) (string, *os.File, error) {
	dir, err := os.MkdirTemp(parent, tempPrefix+"*")
	if err != nil {
		return "", nil, err
	}
	lock, err := lockFolder(dir)
	if err != nil {
		_ = os.Remove(dir)
		return "", nil, err
	}
	return dir, lock, nil
}

func lockFolder(dir string) (*os.File, error) {
	f, err := os.OpenFile(dir, os.O_RDONLY|syscall.O_DIRECTORY|syscall.O_NOFOLLOW, 0)
	if err != nil {
		return nil, err
	}
	if err := syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		_ = f.Close()
		return nil, err
	}
	return f, nil
}

// makeFolder makes dir with its parents, and gives the ones that were not there,
// the deepest first.
func makeFolder(dir string) (made []string, err error) {
	for at := dir; ; at = filepath.Dir(at) {
		if _, err := os.Stat(at); !errors.Is(err, os.ErrNotExist) || filepath.Dir(at) == at {
			break
		}
		made = append(made, at)
	}
	return made, os.MkdirAll(dir, 0o755)
}

// saying reads what git says on stderr: its progress, whose lines git writes
// over one another, and its messages.
type saying struct {
	line     func(string) // gets each line of the progress
	part     []byte       // a line that did not end yet
	over     bool         // the last line was written over, so the next one is of the progress too
	messages []string
}

// maxLine and maxMessages bound what a host can have the core keep.
const (
	maxLine     = 300
	maxMessages = 8
)

func (s *saying) Write(b []byte) (int, error) {
	for rest := b; len(rest) > 0; {
		i := bytes.IndexAny(rest, "\r\n")
		if i < 0 {
			s.keep(rest)
			break
		}
		s.keep(rest[:i])
		s.end(rest[i] == '\r')
		rest = rest[i+1:]
	}
	return len(b), nil
}

func (s *saying) keep(b []byte) {
	if room := maxLine - len(s.part); room > 0 {
		s.part = append(s.part, b[:min(room, len(b))]...)
	}
}

// percent is in each line of git's progress that counts to an end.
var percent = regexp.MustCompile(`\b\d{1,3}% \(\d+/\d+\)`)

// end takes the line that stands in part; over says that the next one is
// written over it.
func (s *saying) end(over bool) {
	text := clean(string(s.part))
	s.part = s.part[:0]
	progress := over || s.over || percent.MatchString(text)
	s.over = over
	switch {
	case text == "":
	case progress:
		s.line(text)
	default:
		if s.messages = append(s.messages, text); len(s.messages) > maxMessages {
			s.messages = s.messages[1:]
		}
	}
}

// reason is what git said beside its progress. Its first line only names the
// folder that it clones to; from and to put the place that the Operator knows in
// the others.
func (s *saying) reason(from, to string) string {
	_, _ = s.Write([]byte("\n"))
	if len(s.messages) > 0 && strings.Contains(s.messages[0], from) && !strings.Contains(s.messages[0], "fatal: ") {
		s.messages = s.messages[1:]
	}
	return strings.ReplaceAll(strings.Join(s.messages, "\n"), from, to)
}

// escapes are a terminal's, which a host can send.
var escapes = regexp.MustCompile(`\x1b\[[0-9;]*[A-Za-z]`)

// clean is a line with nothing in it that only a terminal reads.
func clean(line string) string {
	return strings.TrimSpace(strings.Map(func(r rune) rune {
		if r < ' ' || r == 0x7f {
			return -1
		}
		return r
	}, escapes.ReplaceAllString(strings.ToValidUTF8(line, ""), "")))
}
