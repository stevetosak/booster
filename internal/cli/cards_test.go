package cli

import (
	"cmp"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/cardwork"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/overview"
)

// cardCore is a core with two topics, three cards and one in the archive; it
// answers a change with the first card, and gives the path and the body of
// each.
func cardCore(t *testing.T) (socket string, changes <-chan string) {
	t.Helper()
	dir, err := os.MkdirTemp("", "cards") // short: a Unix socket path has a 108-byte limit
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	socket = filepath.Join(dir, "s")
	l, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	note := func(text string) []cards.Note {
		return []cards.Note{{Text: text, Written: time.Now().Add(-90 * time.Minute), Context: "the Board"}}
	}
	at := time.Now()
	list := []cards.Card{
		{ID: "c1", Project: "harbor", Column: cards.Inbox, Notes: note("which gate\nto use?"), Topic: "t1"},
		{ID: "c2", Project: "ledger", Column: cards.Inbox, Notes: note("last year"), Title: "Last year beside it", Goal: "A line", DoneWhen: "It shows", Yours: []cards.Part{cards.PartTitle}, Mark: &cards.Mark{Kind: cards.Duplicate, Of: "c3", Reason: "the same"}, Later: true},
		{ID: "c3", Project: "harbor", Column: cards.Ready, Notes: note("night"), Title: "Night mode", Topic: "t2"},
	}
	archive := []cards.Card{{ID: "c4", Project: "harbor", Column: cards.Done, Notes: note("tide"), Title: "The tide", Topic: "t1", Task: &cards.Task{Project: "harbor", ID: "tide-table"},
		PullRequest: "https://github.com/harbor/app/pull/4", Closed: &cards.Closed{How: cards.Accepted, At: at, Result: "merged"}, Archived: &at}}
	topics := []cards.Topic{{ID: "t1", Name: "The mail", About: "the gate"}, {ID: "t2", Name: "Looks"}}
	got := make(chan string, 1)
	srv := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var out any
		switch {
		case r.Method == http.MethodPost:
			b, _ := io.ReadAll(r.Body)
			got <- r.URL.Path + " " + string(b)
			out = list[0]
		case r.URL.Path == "/api/cards":
			out = list
		case r.URL.Path == "/api/cards/archive":
			out = archive
		case r.URL.Path == "/api/topics":
			out = topics
		case r.URL.Path == "/api/cards/c2":
			out = list[1]
		case r.URL.Path == "/api/cards/c4":
			out = archive[0]
		default:
			http.Error(w, "no such card", http.StatusNotFound)
			return
		}
		_ = json.NewEncoder(w).Encode(out)
	})}
	go func() { _ = srv.Serve(l) }()
	t.Cleanup(func() { _ = srv.Close() })
	return socket, got
}

func TestCardList(t *testing.T) {
	socket, _ := cardCore(t)
	for name, c := range map[string]struct{ args, want string }{
		"all":              {"", "c1 c2 c3"},
		"a Project":        {"-project HARBOR", "c1 c3"},
		"a column":         {"-column ready", "c3"},
		"a topic, by name": {"-topic the mail", "c1"},
		"a topic, by id":   {"-topic t2", "c3"},
		"the archive":      {"-column archive -project harbor", "c4"},
		"nothing":          {"-project ledger -column ready", ""},
	} {
		args := []string{"card", "list", "-json"}
		if c.args != "" {
			args = append(args, strings.Split(strings.Replace(c.args, "the mail", "the_mail", 1), " ")...)
		}
		for i := range args {
			args[i] = strings.Replace(args[i], "the_mail", "the mail", 1)
		}
		status, stdout, stderr := booster(t, socket, args...)
		var list []cards.Card
		if err := json.Unmarshal([]byte(stdout), &list); status != 0 || err != nil || list == nil {
			t.Fatalf("%s: status %d, %v, stderr %q", name, status, err, stderr)
		}
		var ids []string
		for _, card := range list {
			ids = append(ids, card.ID)
		}
		if got := strings.Join(ids, " "); got != c.want {
			t.Errorf("%s: %q, want %q", name, got, c.want)
		}
	}
	_, stdout, _ := booster(t, socket, "card", "list")
	for _, want := range []string{"c1  inbox   harbor   The mail  1h ago   (raw) which gate to use?\n", "Last year beside it [deferred] [duplicate c3]\n"} {
		if !strings.Contains(stdout, want) {
			t.Errorf("no %q in\n%s", want, stdout)
		}
	}
	if status, _, _ := booster(t, socket, "card", "list", "-column", "later"); status != 2 {
		t.Errorf("a column that there is not: status %d, want 2", status)
	}
}

// TestTheWorkOfACardInWords: what the list and one card say of each state.
func TestTheWorkOfACardInWords(t *testing.T) {
	at := time.Date(2026, 12, 1, 12, 0, 0, 0, time.Local)
	task := &cards.Task{Project: "harbor", ID: "feat-gate"}
	card := func(work cardwork.Work) cardwork.Card {
		return cardwork.Card{Card: cards.Card{ID: "c1", Project: "harbor", Title: "The gate", Task: task}, Column: cardwork.InWork, Work: &work}
	}
	known := cardwork.Work{Name: "Gate", Status: kalfa.StatusOpen, Checkout: "/src/gate"}
	with := func(change func(*cardwork.Work)) cardwork.Work {
		w := known
		change(&w)
		return w
	}
	back := card(with(func(w *cardwork.Work) { w.Status, w.Session = kalfa.StatusClosed, "s2" }))
	back.SentBack = &cards.SentBack{Words: "it squeaks", At: at, Session: cards.Session{ID: "s2"}, Task: *task}
	for name, c := range map[string]struct {
		card cardwork.Card
		line string
		rows []string
	}{
		"at work":    {card(with(func(w *cardwork.Work) { w.Session = "s1" })), "The gate", []string{"column    work", "session   s1", "checkout  /src/gate"}},
		"no session": {card(known), "The gate [no session works on it]", []string{"session   none works on it"}},
		"a question": {card(with(func(w *cardwork.Work) {
			w.Session, w.Question = "s1", &cardwork.Question{Words: "asks:", What: "Which gate?"}
		})), "The gate [asks: Which gate?]", []string{"question  asks: Which gate?"}},
		"a result": {card(with(func(w *cardwork.Work) {
			w.Status, w.Result = kalfa.StatusClosed, &cardwork.Result{Result: cards.Result{Verdict: "holds", Proof: "PR #4", Done: "It opens."}, At: at}
		})), "The gate [Done when: holds]", []string{"result    2026-12-01 12:00 holds: PR #4", "done      It opens."}},
		"sent back": {back, "The gate [sent back]", []string{"sent back  2026-12-01 12:00 to session s2: it squeaks", "session    s2"}},
		"a Plan": {card(with(func(w *cardwork.Work) {
			w.Session, w.Plan = "s1", &overview.CardPlan{Path: "docs/plan.md", Title: "The app", Part: "2. Gates", Done: 2, Total: 5}
		})), "The gate [2 of 5 steps done]", []string{"plan      2 of 5 steps done: docs/plan.md, 2. Gates"}},
		"a Plan with no part yet": {card(with(func(w *cardwork.Work) {
			w.Session, w.Plan = "s1", &overview.CardPlan{Path: "docs/plan.md", Title: "The app", Done: 37, Total: 43}
		})), "The gate [37 of 43 steps done of the whole page]", []string{"plan      37 of 43 steps done of the whole page: docs/plan.md"}},
		"no Task": {card(cardwork.Work{Problem: "no such Task: gone"}), "The gate [no such Task: gone]", []string{"problem  no such Task: gone"}},
	} {
		if got := cardLine(c.card); got != c.line {
			t.Errorf("%s: %q, want %q", name, got, c.line)
		}
		var out strings.Builder
		printCard(&out, c.card, nil)
		for _, want := range c.rows {
			if !strings.Contains(out.String(), want+"\n") {
				t.Errorf("%s: no %q in\n%s", name, want, out.String())
			}
		}
	}
}

// TestTheStartOfACardInWords: what the list and one card say of each card of
// Ready, and of one that was made of others.
func TestTheStartOfACardInWords(t *testing.T) {
	at := time.Date(2026, 12, 1, 12, 0, 0, 0, time.Local)
	to := &cards.Session{ID: "s1", Title: "pilot"}
	for name, c := range map[string]struct {
		start cardwork.Start
		line  string
		row   string // "" where it is the line
	}{
		"given":   {cardwork.Start{State: cardwork.StartGiven, Session: to, At: at}, "given to session s1", "given to session s1, since 2026-12-01 12:00"},
		"ended":   {cardwork.Start{State: cardwork.StartGiven, Session: to, At: at, Ended: true}, "given to session s1, which has ended", "given to session s1, which has ended, since 2026-12-01 12:00"},
		"queued":  {cardwork.Start{State: cardwork.StartQueued, Session: to, At: at}, "waits for its turn in session s1", "waits for its turn in session s1, since 2026-12-01 12:00"},
		"now":     {cardwork.Start{State: cardwork.StartLine}, "goes to its Agent now", ""},
		"next":    {cardwork.Start{State: cardwork.StartLine, Before: 1}, "goes to its Agent after the card before it", ""},
		"in line": {cardwork.Start{State: cardwork.StartLine, Before: 4}, "goes to its Agent after the 4 cards before it", ""},
		"waits":   {cardwork.Start{State: cardwork.StartWaits, For: "c2", ForName: "The lock", Reason: "the same files", Since: at}, "waits for c2 (The lock): the same files", ""},
		"failed":  {cardwork.Start{State: cardwork.StartFailed, Reason: "no Agent owns the Project harbor"}, "not given: no Agent owns the Project harbor", ""},
	} {
		card := cardwork.Card{Card: cards.Card{ID: "c1", Project: "harbor", Title: "The gate"}, Column: cards.Ready, Start: &c.start}
		if got, want := cardLine(card), "The gate ["+c.line+"]"; got != want {
			t.Errorf("%s: %q, want %q", name, got, want)
		}
		var out strings.Builder
		printCard(&out, card, nil)
		if want := "start    " + cmp.Or(c.row, c.line) + "\n"; !strings.Contains(out.String(), want) {
			t.Errorf("%s: no %q in\n%s", name, want, out.String())
		}
	}

	parts := []cards.Card{{ID: "c2", Project: "harbor", Title: "The lock"}, {ID: "c3", Project: "ledger", Notes: []cards.Note{{Text: "a raw\none"}}}}
	for _, c := range []struct {
		joined cards.Joined
		line   string
	}{
		{cards.Joined{How: cards.ByMerge, Cards: parts}, "made of 2 cards"},
		{cards.Joined{How: cards.ByMerge, Plan: true, Cards: parts}, "a Plan of 2 cards"},
		{cards.Joined{How: cards.ByTopic, Plan: true, Cards: parts}, "a topic as one Plan, steps: 2"},
	} {
		card := cardwork.Card{Card: cards.Card{ID: "c1", Project: "harbor", Title: "Gates", Joined: &c.joined}, Column: cards.Ready}
		if got, want := cardLine(card), "Gates ["+c.line+"]"; got != want {
			t.Errorf("%q, want %q", got, want)
		}
		var out strings.Builder
		printCard(&out, card, nil)
		if want := "made of  c2  harbor  The lock\n         c3  ledger  a raw one\n"; !strings.Contains(out.String(), want) {
			t.Errorf("no %q in\n%s", want, out.String())
		}
	}
	var out strings.Builder
	printCard(&out, cardwork.Card{Card: parts[0], Column: cards.Ready, In: "c1"}, nil)
	if !strings.Contains(out.String(), "part of  c1, and changed only there\n") {
		t.Errorf("a part:\n%s", out.String())
	}
}

func TestCardShowAndTopics(t *testing.T) {
	socket, _ := cardCore(t)
	_, stdout, _ := booster(t, socket, "card", "show", "c2")
	for _, want := range []string{"goal            A line\n", "done when       It shows\n", "marked          duplicate c3: the same\n", "the Operator's  title\n", "while the window showed the Board:\n\nlast year\n"} {
		if !strings.Contains(stdout, want) {
			t.Errorf("no %q in\n%s", want, stdout)
		}
	}
	_, stdout, _ = booster(t, socket, "card", "show", "c4")
	for _, want := range []string{"column        archive\n", "task          tide-table (harbor)\n", "(accepted)\n", "result        merged\n"} {
		if !strings.Contains(stdout, want) {
			t.Errorf("no %q in\n%s", want, stdout)
		}
	}
	if status, _, stderr := booster(t, socket, "card", "show", "nope"); status != 1 || !strings.Contains(stderr, "no such card") {
		t.Errorf("an unknown card: status %d, %q", status, stderr)
	}
	if _, stdout, _ = booster(t, socket, "card", "topics"); !strings.Contains(stdout, "t1  1      The mail  the gate\n") {
		t.Errorf("topics:\n%s", stdout)
	}
}

// TestCardShapeAndLink: what the core gets for each command line, and what
// reaches it not at all.
func TestCardShapeAndLink(t *testing.T) {
	for name, c := range map[string]struct {
		args []string
		want string // the path and the body; "" for a wrong command line
	}{
		"a whole shape": {[]string{"shape", "-title", "The gate", "-goal", "g", "-done-when", "d", "-topic", "Mail", "-topic-about", "a", "c1"},
			`/api/cards/c1/shape {"title":"The gate","goal":"g","doneWhen":"d","topicName":"Mail","topicAbout":"a"}`},
		"out of a topic":     {[]string{"shape", "-topic", "", "c1"}, `/api/cards/c1/shape {"topicName":""}`},
		"later":              {[]string{"shape", "-later", "c1"}, `/api/cards/c1/shape {"later":true}`},
		"no longer later":    {[]string{"shape", "-later=false", "c1"}, `/api/cards/c1/shape {"later":false}`},
		"a duplicate":        {[]string{"shape", "-duplicate-of", "c3", "-reason", "the same", "c1"}, `/api/cards/c1/shape {"mark":{"kind":"duplicate","of":"c3","reason":"the same"}}`},
		"built":              {[]string{"shape", "-built", "-reason", "r", "-proof", "PR #4", "c1"}, `/api/cards/c1/shape {"mark":{"kind":"built","reason":"r","proof":"PR #4"}}`},
		"unmark":             {[]string{"shape", "-unmark", "c1"}, `/api/cards/c1/shape {"unmark":true}`},
		"both marks":         {[]string{"shape", "-built", "-duplicate-of", "c3", "-reason", "r", "c1"}, ""},
		"a reason alone":     {[]string{"shape", "-reason", "r", "c1"}, ""},
		"no flag":            {[]string{"shape", "c1"}, ""},
		"no card":            {[]string{"shape", "-title", "x"}, ""},
		"a Task":             {[]string{"link", "-task", "feat-gate", "c1"}, `/api/cards/c1/links {"task":{"project":"","id":"feat-gate"}}`},
		"a Task elsewhere":   {[]string{"link", "-task", "feat-gate", "-task-project", "ledger", "c1"}, `/api/cards/c1/links {"task":{"project":"ledger","id":"feat-gate"}}`},
		"a pull request":     {[]string{"link", "-pr", "https://github.com/harbor/app/pull/4", "c1"}, `/api/cards/c1/links {"pullRequest":"https://github.com/harbor/app/pull/4"}`},
		"a link taken away":  {[]string{"link", "-task", "", "c1"}, `/api/cards/c1/links {"task":{"project":"","id":""}}`},
		"no link":            {[]string{"link", "c1"}, ""},
		"a Project alone":    {[]string{"link", "-task-project", "ledger", "-pr", "https://x.org/1", "c1"}, ""},
		"a wait":             {[]string{"wait", "-for", "c3", "-reason", "the same files", "c1"}, `/api/cards/c1/wait {"for":"c3","reason":"the same files"}`},
		"no wait any more":   {[]string{"wait", "-for", "", "c1"}, `/api/cards/c1/wait {"for":"","reason":""}`},
		"a wait for no why":  {[]string{"wait", "-for", "c3", "c1"}, ""},
		"a wait for nothing": {[]string{"wait", "-reason", "r", "c1"}, ""},
		"no such command":    {[]string{"ready", "c1"}, ""},
		"the Operator's own": {[]string{"close", "c1"}, ""},
	} {
		t.Run(name, func(t *testing.T) {
			socket, changes := cardCore(t)
			status, _, stderr := booster(t, socket, append([]string{"card"}, c.args...)...)
			got := ""
			select {
			case got = <-changes:
			default:
			}
			want := 0
			if c.want == "" {
				want = 2
			}
			if status != want || got != c.want {
				t.Errorf("status %d, the core got %s; want %d, %s\n%s", status, got, want, c.want, stderr)
			}
		})
	}
}

// TestCardHelp: the usage text is where an agent learns the rules.
func TestCardHelp(t *testing.T) {
	status, stdout, _ := booster(t, "", "card", "help")
	if status != 0 {
		t.Errorf("status %d", status)
	}
	for _, want := range []string{"the Operator alone moves a card to ready", "Nobody moves a card to work or you", "Cards are private", "  shape [flags] <id>", "  link ", "  wait -for ID -reason WHY <id>", "booster gives a card that comes to ready"} {
		if !strings.Contains(stdout, want) {
			t.Errorf("no %q in\n%s", want, stdout)
		}
	}
	if status, _, stderr := booster(t, "", "card"); status != 2 || !strings.Contains(stderr, "Usage: booster card") {
		t.Errorf("no command: status %d, %q", status, stderr)
	}
}
