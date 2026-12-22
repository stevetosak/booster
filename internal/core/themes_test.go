package core

import (
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"github.com/stevetosak/booster/internal/files"
	"github.com/stevetosak/booster/internal/theme"
)

func TestThemesReachTheWindowAndMakeWritesOne(t *testing.T) {
	const ships = 6 // the themes that ship with booster
	dir := coreDir(t)
	p, _, info := startCoreAt(t, dir, func(any, string) {})
	l := listen(t, info)
	l.until("the presets at once", func(e event) bool { return e.Type == "themes" && len(e.Themes) == ships })

	var made struct{ ID, Path string }
	if code := call(t, p, http.MethodPost, "/api/themes", makeThemeRequest{From: "plum", Name: "Night"}, &made); code != http.StatusOK || made.ID != "night" || made.Path != "themes/night.json" {
		t.Fatalf("POST a theme: %d %+v", code, made)
	}
	l.until("the new theme", func(e event) bool { return e.Type == "themes" && len(e.Themes) == ships+1 })
	if code := call(t, p, http.MethodPost, "/api/themes", makeThemeRequest{From: "nowhere", Name: "X"}, nil); code != http.StatusNotFound {
		t.Errorf("POST a theme from no theme: %d, want 404", code)
	}

	var st theme.State
	if code := call(t, p, http.MethodGet, "/api/themes", nil, &st); code != http.StatusOK || st.Themes[ships].ID != "night" {
		t.Fatalf("GET the themes: %d %+v", code, st.Themes)
	}
}

func TestTheSettingsPlaceReadsAndSavesOnlyItsFiles(t *testing.T) {
	dir := coreDir(t)
	p, _, _ := startCoreAt(t, dir, func(any, string) {})

	// No settings file yet: the editor starts from nothing and makes it.
	if code := call(t, p, http.MethodGet, "/api/config/file?path=settings.json", nil, nil); code != http.StatusNotFound {
		t.Fatalf("GET a settings file that is not there: %d, want 404", code)
	}
	var f files.File
	if code := call(t, p, http.MethodPut, "/api/config/file?path=settings.json", saveRequest{Text: `{"editor.autosave": false}`}, &f); code != http.StatusOK {
		t.Fatalf("PUT the settings file: %d", code)
	}
	if code := call(t, p, http.MethodPut, "/api/config/file?path=settings.json", saveRequest{Text: `{}`, Base: "old"}, nil); code != http.StatusConflict {
		t.Errorf("PUT over a changed file: %d, want 409", code)
	}
	var got files.File
	if code := call(t, p, http.MethodGet, "/api/config/file?path=settings.json", nil, &got); code != http.StatusOK || got.Version != f.Version {
		t.Errorf("GET the settings file: %d %+v", code, got)
	}
	if err := os.WriteFile(filepath.Join(dir, "projects.json"), []byte(`[]`), 0o600); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"projects.json", "themes/../projects.json", "../settings.json", "themes/a/b.json", "/etc/passwd"} {
		if code := call(t, p, http.MethodGet, "/api/config/file?path="+path, nil, nil); code != http.StatusBadRequest {
			t.Errorf("GET %s: %d, want 400", path, code)
		}
	}
}
