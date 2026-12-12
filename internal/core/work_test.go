package core

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/agentwork"
	"github.com/stevetosak/booster/internal/session"
)

// TestTheWorkReachesTheWindow: what the hooks and the tap report comes with
// the next feed, and the written files are a request of their own.
func TestTheWorkReachesTheWindow(t *testing.T) {
	p, _, info := startCore(t)
	c := NewClient(p)
	starter, err := c.Create(session.Spec{Kind: "agent", Dir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	s, err := c.Create(session.Spec{Kind: "agent", Dir: t.TempDir(), StartedBy: starter.ID})
	if err != nil {
		t.Fatal(err)
	}
	resets := time.Now().Add(time.Hour)
	if err := c.ReportWork(context.Background(), s.ID, agentwork.Report{
		Usage:    &agentwork.Usage{Model: "Opus 5.5", Effort: "xhigh", Context: agentwork.Context{Tokens: 7}},
		Limits:   &agentwork.Limits{FiveHour: &agentwork.Window{Percent: 35, ResetsAt: resets}},
		Subagent: &agentwork.SubagentReport{Event: agentwork.Started, ID: "a1", Type: "Explore"},
		Files:    []string{"/src/b.go", "/src/a.go"},
	}); err != nil {
		t.Fatal(err)
	}

	l := listen(t, info)
	for {
		_, b, err := l.conn.Read(l.ctx)
		if err != nil {
			t.Fatalf("no feed with the work: %v", err)
		}
		var e struct {
			Limits   *agentwork.Limits
			Sessions []session.Info
		}
		if err := json.Unmarshal(b, &e); err != nil {
			t.Fatalf("%s: %v", b, err)
		}
		if len(e.Sessions) != 2 || e.Sessions[1].Usage == nil {
			continue
		}
		got := e.Sessions[1]
		if got.StartedBy != starter.ID || *got.Usage != (agentwork.Usage{Model: "Opus 5.5", Effort: "xhigh", Context: agentwork.Context{Tokens: 7}}) || len(got.Subagents) != 1 || got.FilesWritten != 2 {
			t.Errorf("the session: %s", b)
		}
		if e.Limits == nil || e.Limits.FiveHour == nil || e.Limits.FiveHour.Percent != 35 || e.Limits.SevenDay != nil {
			t.Errorf("the limits: %s", b)
		}
		break
	}

	var files struct{ Files []agentwork.File }
	if err := c.do(http.MethodGet, "/api/sessions/"+s.ID+"/files", nil, &files); err != nil || len(files.Files) != 2 || files.Files[0].Path != "/src/b.go" {
		t.Errorf("the files: %+v, %v", files, err)
	}
	for path, want := range map[string]string{"/api/sessions/none/files": "404", "/api/sessions/" + starter.ID + "/files": ""} {
		err := c.do(http.MethodGet, path, nil, nil)
		if (err == nil) != (want == "") || want == "404" && !strings.Contains(err.Error(), "no such session") {
			t.Errorf("GET %s: %v", path, err)
		}
	}
	if err := c.ReportWork(context.Background(), s.ID, agentwork.Report{Files: []string{"a.go"}}); err == nil {
		t.Error("a relative path is let through")
	}
}
