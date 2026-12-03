package recent

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"testing"
	"time"
)

func open(t *testing.T) (*Store, string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "recent.json")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	clock := time.Date(2026, 12, 2, 10, 0, 0, 0, time.UTC)
	s.now = func() time.Time { clock = clock.Add(time.Second); return clock }
	return s, path
}

func ids(l List) []string {
	var out []string
	for _, e := range l.Sessions {
		out = append(out, e.ID)
	}
	return out
}

func TestTheNewestComesFirstOnce(t *testing.T) {
	s, _ := open(t)
	for _, id := range []string{"a", "b", "a", "c"} {
		if err := s.Session(id); err != nil {
			t.Fatal(err)
		}
	}
	if got, want := ids(s.List()), []string{"c", "a", "b"}; !slices.Equal(got, want) {
		t.Errorf("sessions = %q, want %q", got, want)
	}
	_ = s.File("booster", "/w/booster", "a.go")
	_ = s.File("booster", "/w/wt", "a.go") // the same path in another checkout is another file
	_ = s.File("booster", "/w/booster/", "a.go")
	files := s.List().Files
	if len(files) != 2 || files[0].Dir != "/w/booster" || files[1].Dir != "/w/wt" {
		t.Errorf("files = %+v, want /w/booster's a.go first, then /w/wt's", files)
	}
}

func TestEachKindIsCapped(t *testing.T) {
	s, _ := open(t)
	for i := range MaxFolders + 5 {
		if err := s.Folder("/f/" + strconv.Itoa(i)); err != nil {
			t.Fatal(err)
		}
	}
	folders := s.List().Folders
	if len(folders) != MaxFolders || folders[0].Dir != "/f/"+strconv.Itoa(MaxFolders+4) {
		t.Errorf("%d folders, the first %q; want %d, the last added first", len(folders), folders[0].Dir, MaxFolders)
	}
}

func TestTheListOutlivesTheStore(t *testing.T) {
	s, path := open(t)
	_ = s.Session("a")
	_ = s.File("booster", "/w/booster", "internal/x.go")
	_ = s.Folder("/home/me")
	again, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	l := again.List()
	if len(l.Sessions) != 1 || len(l.Files) != 1 || len(l.Folders) != 1 || l.Files[0].Path != "internal/x.go" {
		t.Errorf("the list read again = %+v, want what was written", l)
	}
}

func TestABrokenFileIsKeptAside(t *testing.T) {
	path := filepath.Join(t.TempDir(), "recent.json")
	if err := os.WriteFile(path, []byte("{broken"), 0o600); err != nil {
		t.Fatal(err)
	}
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if l := s.List(); len(l.Sessions)+len(l.Files)+len(l.Folders) != 0 {
		t.Errorf("list = %+v, want empty", l)
	}
	aside, _ := filepath.Glob(path + ".bad-*")
	if len(aside) != 1 {
		t.Errorf("files kept aside: %q, want one", aside)
	}
}

func TestInvalidEntriesAreRefused(t *testing.T) {
	s, _ := open(t)
	for name, err := range map[string]error{
		"no session":        s.Session(""),
		"a relative folder": s.Folder("here"),
		"no Project":        s.File("", "/w", "a.go"),
		"a relative dir":    s.File("p", "w", "a.go"),
		"an absolute path":  s.File("p", "/w", "/a.go"),
	} {
		if !errors.Is(err, ErrInvalid) {
			t.Errorf("%s: %v, want ErrInvalid", name, err)
		}
	}
}
