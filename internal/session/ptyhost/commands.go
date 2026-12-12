package ptyhost

import (
	"cmp"
	"errors"
	"fmt"
	"os"
	"slices"
	"strconv"
	"strings"
	"unicode"

	"github.com/stevetosak/booster/internal/session"
)

// maxLine is how many characters of a command line a Command keeps.
const maxLine = 200

// process is a process as /proc/<pid>/stat has it.
type process struct {
	pid, parent, group, session int
	// foreground is the foreground process group of its terminal, -1 for none.
	foreground int
	state      rune
	name       string
}

func (p process) ended() bool { return p.state == 'Z' || p.state == 'X' }

// job is a command of a shell: how it runs, and the process that stands for
// it, the zero process when the system shows none.
type job struct {
	process
	how session.CommandState
}

// commands are the commands that run in the session's shell now.
func (s *ptySession) commands() ([]session.Command, error) {
	all, err := processes()
	if err != nil {
		return nil, err
	}
	jobs, err := jobsOf(s.cmd.Process.Pid, all)
	if err != nil {
		return nil, err
	}
	var out []session.Command
	for _, j := range jobs {
		out = append(out, session.Command{Line: j.line(), State: j.how})
	}
	return out, nil
}

// jobsOf finds the commands of a shell among all processes: the one in the
// foreground first, then the others by their pid. A shell with a prompt starts
// each command in a process group of its own and gives that group the terminal
// while it waits for it, so the foreground group is the shell's own only at
// the prompt. A child that left the shell's session has no part in its
// terminal and is no command of it any more.
func jobsOf(shell int, all []process) ([]job, error) {
	i := slices.IndexFunc(all, func(p process) bool { return p.pid == shell })
	if i < 0 {
		return nil, fmt.Errorf("the system does not show the shell's process %d", shell)
	}
	own, foreground := all[i].group, all[i].foreground
	if foreground <= 0 {
		return nil, errors.New("the shell has no terminal any more")
	}
	groups := map[int]process{} // each group's leader, or another process of it once the leader ended
	for _, p := range all {
		child := p.parent == shell && p.session == shell
		if p.ended() || p.group == own || p.group != foreground && !child {
			continue
		}
		if _, ok := groups[p.group]; !ok || p.pid == p.group {
			groups[p.group] = p
		}
	}
	var jobs []job
	if foreground != own {
		jobs = append(jobs, job{groups[foreground], session.CommandForeground})
		delete(groups, foreground)
	}
	waiting := len(jobs)
	for _, p := range groups {
		how := session.CommandBackground
		if p.state == 'T' {
			how = session.CommandStopped
		}
		jobs = append(jobs, job{p, how})
	}
	slices.SortFunc(jobs[waiting:], func(a, b job) int { return cmp.Compare(a.pid, b.pid) })
	return jobs, nil
}

// line is the job's command line on one line of at most maxLine characters,
// the program's name when it has none, and "" when the system shows no process.
func (j job) line() string {
	if j.pid == 0 {
		return ""
	}
	args, _ := os.ReadFile(fmt.Sprintf("/proc/%d/cmdline", j.pid)) // a NUL ends each one
	line := strings.Join(strings.FieldsFunc(string(args), func(r rune) bool { return unicode.IsSpace(r) || !unicode.IsPrint(r) }), " ")
	if line == "" {
		return j.name
	}
	if r := []rune(line); len(r) > maxLine {
		return string(r[:maxLine-1]) + "…"
	}
	return line
}

// processes are the processes that the system shows.
func processes() ([]process, error) {
	entries, err := os.ReadDir("/proc")
	if err != nil {
		return nil, err
	}
	var all []process
	for _, e := range entries {
		if _, err := strconv.Atoi(e.Name()); err != nil {
			continue
		}
		stat, err := os.ReadFile("/proc/" + e.Name() + "/stat")
		if err != nil {
			continue // it ended meanwhile
		}
		if p, err := parseStat(string(stat)); err == nil {
			all = append(all, p)
		}
	}
	return all, nil
}

// parseStat reads the start of a stat line, "pid (name) state parent group
// session terminal foreground", whose name may hold spaces and brackets.
func parseStat(stat string) (process, error) {
	open, end := strings.Index(stat, " ("), strings.LastIndex(stat, ") ")
	if open < 0 || end < open {
		return process{}, fmt.Errorf("no process in %q", stat)
	}
	p := process{name: stat[open+2 : end]}
	var terminal int
	if _, err := fmt.Sscan(stat[:open], &p.pid); err != nil {
		return process{}, err
	}
	_, err := fmt.Sscanf(stat[end+2:], "%c %d %d %d %d %d", &p.state, &p.parent, &p.group, &p.session, &terminal, &p.foreground)
	return p, err
}
