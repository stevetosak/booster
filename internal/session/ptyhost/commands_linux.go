package ptyhost

import (
	"fmt"
	"os"
	"strconv"
	"strings"
)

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

// argsOf are the arguments of a process, each with a NUL after it; "" when the
// system does not show them.
func argsOf(pid int) string {
	args, _ := os.ReadFile(fmt.Sprintf("/proc/%d/cmdline", pid))
	return string(args)
}
