package main

// run is one run of the workflow macos.yml, as GitHub's API gives it.
type run struct {
	ID         int64  `json:"id"`
	HeadSHA    string `json:"head_sha"`
	Status     string `json:"status"`
	Conclusion string `json:"conclusion"`
	URL        string `json:"html_url"`
}

// job is one job of a run. Its RunnerID is 0 when GitHub had no runner for it.
type job struct {
	Name       string `json:"name"`
	Conclusion string `json:"conclusion"`
	RunnerID   int64  `json:"runner_id"`
}

func (j job) red() bool {
	return j.RunnerID != 0 && (j.Conclusion == "failure" || j.Conclusion == "timed_out")
}

type verdict int

const (
	// unknown: no run has ended yet.
	unknown verdict = iota
	green
	// red: a job ran and failed.
	red
	// missing: the newest run ended with no answer: it was cancelled, reached its
	// time limit, or got no runner. No newer run is on its way.
	missing
)

// lastResult finds what macOS says of a branch, from its runs, newest first. A
// run in progress says nothing yet, but it will answer for those before it that
// ended with no answer. A red run stays the answer until a green one follows.
func lastResult(runs []run, jobsOf func(run) ([]job, error)) (verdict, run, error) {
	result, from := unknown, run{}
	answered := false
	for _, r := range runs {
		if r.Status != "completed" {
			answered = true
			continue
		}
		if r.Conclusion == "success" {
			if result == missing {
				return result, from, nil
			}
			return green, r, nil
		}
		jobs, err := jobsOf(r)
		if err != nil {
			return unknown, r, err
		}
		for _, j := range jobs {
			if j.red() {
				return red, r, nil
			}
		}
		if !answered {
			result, from = missing, r
			answered = true
		}
	}
	return result, from, nil
}
