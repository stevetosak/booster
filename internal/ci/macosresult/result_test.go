package main

import (
	"errors"
	"testing"
)

func TestLastResult(t *testing.T) {
	success := func(id int64) run { return run{ID: id, Status: "completed", Conclusion: "success"} }
	failure := func(id int64) run { return run{ID: id, Status: "completed", Conclusion: "failure"} }
	cancelled := func(id int64) run { return run{ID: id, Status: "completed", Conclusion: "cancelled"} }
	running := func(id int64) run { return run{ID: id, Status: "in_progress"} }

	failed := []job{{Name: "macos", Conclusion: "failure", RunnerID: 7}}
	// As GitHub gave it for run 50282495369, attempt 1: the run is a failure.
	noRunner := []job{{Name: "macos", Conclusion: "cancelled"}}
	stopped := []job{{Name: "macos", Conclusion: "cancelled", RunnerID: 7}}

	for _, c := range []struct {
		name string
		runs []run
		jobs map[int64][]job
		want verdict
		from int64
	}{
		{"no run", nil, nil, unknown, 0},
		{"only a run in progress", []run{running(1)}, nil, unknown, 0},
		{"green", []run{success(2), failure(1)}, map[int64][]job{1: failed}, green, 2},
		{"red", []run{failure(2), success(1)}, map[int64][]job{2: failed}, red, 2},
		{"red while the next one runs", []run{running(3), failure(2), success(1)}, map[int64][]job{2: failed}, red, 2},
		{"no runner", []run{failure(2), success(1)}, map[int64][]job{2: noRunner}, missing, 2},
		{"stopped at its time limit", []run{cancelled(2), success(1)}, map[int64][]job{2: stopped}, missing, 2},
		{"cancelled before it had a job", []run{cancelled(2), success(1)}, nil, missing, 2},
		{"cancelled for a newer one that runs", []run{running(3), cancelled(2), success(1)}, nil, green, 1},
		{"cancelled for a newer one that is green", []run{success(3), cancelled(2)}, nil, green, 3},
		{"a red one under one with no answer", []run{cancelled(3), failure(2), success(1)}, map[int64][]job{2: failed}, red, 2},
		{"two with no answer: the newest", []run{cancelled(3), cancelled(2)}, nil, missing, 3},
	} {
		t.Run(c.name, func(t *testing.T) {
			got, from, err := lastResult(c.runs, func(r run) ([]job, error) { return c.jobs[r.ID], nil })
			if err != nil || got != c.want || from.ID != c.from {
				t.Fatalf("got %v of run %d, %v; want %v of run %d", got, from.ID, err, c.want, c.from)
			}
		})
	}
}

func TestLastResultSaysWhenTheJobsCannotBeRead(t *testing.T) {
	broken := errors.New("no answer")
	_, _, err := lastResult([]run{{ID: 1, Status: "completed", Conclusion: "failure"}}, func(run) ([]job, error) { return nil, broken })
	if !errors.Is(err, broken) {
		t.Fatalf("got %v", err)
	}
}

func TestOnlyABadResultFailsTheCheck(t *testing.T) {
	for result, want := range map[verdict]bool{unknown: true, green: true, red: false, missing: false} {
		if _, ok := report("main", result, run{}); ok != want {
			t.Errorf("verdict %v: ok is %v", result, ok)
		}
	}
}
