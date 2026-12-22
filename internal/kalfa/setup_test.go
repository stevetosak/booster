package kalfa

import (
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func TestAnAgentIsAddedAndRemoved(t *testing.T) {
	boats := Agent{Name: "boats", Store: "github.com/acme/boats", Repositories: []string{"github.com/acme/boats"}, Systems: []string{}}
	const said = `{"schema":2,"action":"add","written":true,"agent":{"name":"boats","store":"github.com/acme/boats","systems":[]},"registry":"/r","shared":true,"notes":["one"]}`
	for args, run := range map[string]func(*Client) (AgentChange, error){
		"agents add /code/boats --json":                        func(c *Client) (AgentChange, error) { return c.AddAgent(ctx, "/code/boats", "", false) },
		"agents add /code/boats --name boats --dry-run --json": func(c *Client) (AgentChange, error) { return c.AddAgent(ctx, "/code/boats", "boats", true) },
		"agents remove boats --json":                           func(c *Client) (AgentChange, error) { return c.RemoveAgent(ctx, "boats", false) },
	} {
		got, err := run(prints(t, args, said))
		if want := (AgentChange{Written: true, Agent: boats, Shared: true, Notes: []string{"one"}}); err != nil || !reflect.DeepEqual(got, want) {
			t.Errorf("%s: %+v, %v, want %+v", args, got, err, want)
		}
	}
}

func TestARefusalIsNoFault(t *testing.T) {
	c := fake(t, `echo '{"schema":2,"action":"remove","written":false,"refused":{"reason":"live-threads","message":"it has live threads","threads":["r-1"]}}'
echo "kalfa agents remove: it has live threads" >&2; exit 1`)
	got, err := c.RemoveAgent(ctx, "boats", false)
	if want := (&Refusal{Reason: "live-threads", Message: "it has live threads", Threads: []string{"r-1"}}); err != nil || got.Written || !reflect.DeepEqual(got.Refused, want) {
		t.Errorf("remove: %+v, %v", got, err)
	}
	if _, err := fake(t, `echo "kalfa: the disk is full" >&2; exit 1`).SwitchModule(ctx, "docs", true, false); err == nil || !strings.Contains(err.Error(), "the disk is full") {
		t.Errorf("a failure with no document: %v", err)
	}
}

func TestNamesAreCheckedBeforeKalfaRuns(t *testing.T) {
	ran := filepath.Join(t.TempDir(), "ran")
	c := fake(t, `: > "`+ran+`"`)
	for _, name := range []string{"--name", "-x", "Boats", "a b", "a;b", "a\nb"} {
		if _, err := c.AddAgent(ctx, "/code/boats", name, false); err == nil {
			t.Errorf("add took the name %q", name)
		}
		if _, err := c.RemoveAgent(ctx, name, false); err == nil {
			t.Errorf("remove took the name %q", name)
		}
		if _, err := c.SwitchModule(ctx, name, true, false); err == nil {
			t.Errorf("the switch took the name %q", name)
		}
	}
	if _, err := c.AddAgent(ctx, "--name=x", "", false); err == nil {
		t.Error("add took a folder that is no whole path")
	}
	if _, err := os.Stat(ran); !os.IsNotExist(err) {
		t.Errorf("kalfa ran: %v", err)
	}
}

func TestTheModulesAndTheHarnesses(t *testing.T) {
	c := prints(t, "setup modules --json", `{"schema":2,"modules":[{"name":"sync","folder":"/m","on":["default"],"default":true,"setup":{"done":false,"command":"kalfa sync init"}},{"name":"meter","folder":"/m","on":[],"default":false,"advice":{"recommended":true,"why":"It counts."}}],"unknown":[{"name":"old","by":"machine"}],"problems":[]}`)
	modules, unknown, err := c.Modules(ctx)
	if err != nil || len(modules) != 2 || !*modules[0].Default || modules[0].Setup.Command != "kalfa sync init" || modules[1].Advice.Why != "It counts." || !reflect.DeepEqual(unknown, []UnknownModule{{Name: "old", By: "machine"}}) {
		t.Errorf("the Modules: %+v, %+v, %v", modules, unknown, err)
	}
	c = prints(t, "setup doctor --json", `{"schema":2,"version":"1","harnesses":[{"name":"claude","settings":"/s","installed":true,"changes":[]}]}`)
	if got, err := c.Harnesses(ctx); err != nil || !reflect.DeepEqual(got, []Harness{{Name: "claude", Settings: "/s", Installed: true, Changes: []string{}}}) {
		t.Errorf("the harnesses: %+v, %v", got, err)
	}
}

func TestAnOlderKalfaIsNamedSo(t *testing.T) {
	older := fake(t, `case "$1 $2" in
"setup modules") echo '{"schema":2,"modules":[{"name":"docs","folder":"/m","on":[]}],"problems":[]}' ;;
"setup doctor") echo "kalfa setup doctor: Unknown option '--json'" >&2; exit 2 ;;
*) echo "kalfa $1: there is no command '$2'" >&2; exit 2 ;;
esac`)
	for what, run := range map[string]func() error{
		"add":     func() error { _, err := older.AddAgent(ctx, "/code", "", true); return err },
		"remove":  func() error { _, err := older.RemoveAgent(ctx, "boats", true); return err },
		"switch":  func() error { _, err := older.SwitchModule(ctx, "docs", true, true); return err },
		"modules": func() error { _, _, err := older.Modules(ctx); return err },
		"doctor":  func() error { _, err := older.Harnesses(ctx); return err },
	} {
		if err := run(); !errors.Is(err, ErrOld) {
			t.Errorf("%s: %v, want ErrOld", what, err)
		}
	}
}

func TestTheCheckoutOfABuild(t *testing.T) {
	root := t.TempDir()
	program := filepath.Join(root, "dist", "kalfa.mjs")
	for _, dir := range []string{"dist", ".git", "bin"} {
		if err := os.Mkdir(filepath.Join(root, dir), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(program, []byte("#!/bin/sh\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(root, "bin", "kalfa")
	if err := os.Symlink(program, link); err != nil {
		t.Fatal(err)
	}
	real, err := filepath.EvalSymlinks(root)
	if err != nil {
		t.Fatal(err)
	}
	if got := (&Client{Command: link}).Checkout(); got != real {
		t.Errorf("the checkout: %q, want %q", got, real)
	}
	if got := fake(t, "").Checkout(); got != "" {
		t.Errorf("a kalfa in no checkout: %q", got)
	}
}

func TestAModuleThatIsOffIsNoFault(t *testing.T) {
	off := fake(t, `echo "kalfa agents request: the Module agents is off here" >&2; exit 1`)
	if threads, problems, err := off.Requests(ctx, t.TempDir()); err != nil || len(threads)+len(problems) != 0 {
		t.Errorf("the threads: %v, %v, %v", threads, problems, err)
	}
	if said, err := off.Nudge(ctx, t.TempDir()); err != nil || said != "" {
		t.Errorf("the nudge: %q, %v", said, err)
	}
}
