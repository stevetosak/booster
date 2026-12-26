package cli

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
	"time"

	"github.com/stevetosak/booster/internal/activity"
	"github.com/stevetosak/booster/internal/agents"
	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/agentwork"
	"github.com/stevetosak/booster/internal/ask"
	"github.com/stevetosak/booster/internal/attention"
	"github.com/stevetosak/booster/internal/brief"
	"github.com/stevetosak/booster/internal/bringback"
	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/cardwork"
	"github.com/stevetosak/booster/internal/core"
	"github.com/stevetosak/booster/internal/desktop"
	"github.com/stevetosak/booster/internal/elsewhere"
	"github.com/stevetosak/booster/internal/feed"
	"github.com/stevetosak/booster/internal/gitcli"
	"github.com/stevetosak/booster/internal/github"
	"github.com/stevetosak/booster/internal/headless"
	"github.com/stevetosak/booster/internal/instance"
	"github.com/stevetosak/booster/internal/kalfa"
	"github.com/stevetosak/booster/internal/kalfasetup"
	"github.com/stevetosak/booster/internal/keeper"
	"github.com/stevetosak/booster/internal/lsp"
	"github.com/stevetosak/booster/internal/memsync"
	"github.com/stevetosak/booster/internal/naming"
	"github.com/stevetosak/booster/internal/newagent"
	"github.com/stevetosak/booster/internal/offers"
	"github.com/stevetosak/booster/internal/overview"
	"github.com/stevetosak/booster/internal/past"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/realpath"
	"github.com/stevetosak/booster/internal/recent"
	"github.com/stevetosak/booster/internal/results"
	"github.com/stevetosak/booster/internal/session"
	"github.com/stevetosak/booster/internal/session/ptyhost"
	"github.com/stevetosak/booster/internal/settings"
	"github.com/stevetosak/booster/internal/setup"
	"github.com/stevetosak/booster/internal/shellenv"
	"github.com/stevetosak/booster/internal/sorter"
	"github.com/stevetosak/booster/internal/theme"
	"github.com/stevetosak/booster/internal/transcript"
	"github.com/stevetosak/booster/internal/window"

	// Its init chooses the integrated GPU before Wails reads the environment;
	// OriginalEnviron keeps the environment as it was for the core and the
	// agents.
	"github.com/stevetosak/booster/internal/webviewgpu"
)

func runWindow(e env, args []string) error {
	flags := flag.NewFlagSet("window", flag.ContinueOnError)
	show := flags.String("session", "", "id of the session to show")
	x := flags.Int("x", -1, "absolute window x position")
	y := flags.Int("y", -1, "absolute window y position")
	if err := parse(flags, args); err != nil {
		return err
	}
	if gpu := webviewgpu.Choice(); gpu != "" {
		log.Printf("webview GL: %s", gpu)
	}
	self, err := os.Executable()
	if err != nil {
		return err
	}
	launch := core.Launch{Self: self, Env: webviewgpu.OriginalEnviron(), Unit: e.inst.CoreUnit()}
	locate := func() (core.Info, error) { return core.Ensure(e.paths(), launch) }
	info, err := locate()
	if err != nil {
		return err
	}
	log.Printf("core %d (instance %s) at %s", info.PID, e.inst.Name, info.Addr)
	if *show != "" { // a window that is open shows it; a new one is told by its page's URL
		if err := e.client().Show(*show); err != nil {
			return err
		}
	}
	return window.Run(window.Options{App: e.inst.AppName(), Page: e.page, Core: info, Locate: locate, Home: homeDir(), Session: *show, X: *x, Y: *y})
}

func runCore(e env, args []string) error {
	flags := flag.NewFlagSet("core", flag.ContinueOnError)
	nudge := flags.Bool("nudge", e.inst.Name == instance.Main, "nudge the kalfa Agents that have not taken a request when the Overview is read (default: in the main instance only)")
	sortAfter := flags.Duration("sort-after", sortAfter(e.inst), "how long after the last new note an agent sorts Inbox by itself, 0 for never (default: 5m in the main instance, never in any other, since each sort takes some of the Operator's Claude plan)")
	nameSessions := flags.Bool("name-sessions", e.inst.Name == instance.Main, "name the main sessions by the Operator's prompts, with a run of a small model (default: in the main instance only, since each run takes a little of the Operator's Claude plan)")
	briefSessions := flags.Bool("brief-sessions", e.inst.Name == instance.Main, "say what each session is about, with a run of a small model after each turn of an agent (default: in the main instance only, since each run takes a little of the Operator's Claude plan)")
	cardPlaces := flags.Bool("kalfa-places", e.inst.Name == instance.Main, "keep the cards at the places that kalfa names for their Projects (default: in the main instance only, since any other one would write to the Operator's memory)")
	startSyncs := flags.Bool("syncs", e.inst.Name == instance.Main, "start kalfa's memory sync with the Operator's other machines (default: in the main instance only, since any other one would send and change the Operator's memory)")
	if err := parse(flags, args); err != nil {
		return err
	}
	if (*cardPlaces || *startSyncs) && !e.inst.OwnsData() {
		return fmt.Errorf("the instance %s has no data folder of its own: -kalfa-places and -syncs need an XDG_DATA_HOME beside the Operator's", e.inst.Name)
	}
	config, err := e.inst.ConfigDir()
	if err != nil {
		return err
	}
	state, err := e.inst.StateDir()
	if err != nil {
		return err
	}
	environ := childEnviron(e.inst, webviewgpu.OriginalEnviron())
	self, err := os.Executable()
	if err != nil {
		return err
	}
	files, err := agents.Write(state, self, environ)
	if err != nil {
		return err
	}
	projects := project.NewRegistry(filepath.Join(config, "projects.json"))
	var host *ptyhost.Host // the feed reads it once it runs
	var feeds *feed.Feed
	var sorts *sorter.Sorter
	var gives *cardwork.Giver
	var names *naming.Namer
	var tasks *overview.Overview
	var briefs *brief.Briefer
	var notifications *desktop.Notifications
	kalfaCLI := &kalfa.Client{Env: gitcli.WithoutRepoEnv(environ)}
	var places cards.Places // none: the cards stay in the state folder
	if *cardPlaces {
		places = cardwork.Places{Projects: projects.List, List: kalfaCLI.ListNotesOf, Notes: kalfaCLI.Notes, All: kalfaCLI.AllNotes}
	}
	kept := cards.New(state, places, func() {
		feeds.Changed()
		sorts.Changed()
		gives.Wake()
	})
	if *cardPlaces {
		kept.UseNotes(kalfaCLI)
	}
	var srv *core.Server // set before the first sync, and before the first click
	syncing := memsync.Options{
		Window: func() bool { return srv.HasWindow() },
		Took: func(paths []string) {
			kept.Look()
			tasks.TookIn(paths)
		},
		File: filepath.Join(state, "sync-told.json"),
	}
	comes := elsewhere.Options{
		Ended: func(project string) { // the click took in what the machines sent, and says no paths
			syncing.Took(nil)
			tasks.TookIn([]string{"projects/" + project + "/tasks"})
		},
	}
	if *startSyncs {
		syncing.Kalfa, comes.Kalfa = kalfaCLI, kalfaCLI
	}
	syncs, away := memsync.New(syncing), elsewhere.New(comes)
	kept.OnShared(func() { syncs.Say(memsync.Card) })
	recents, err := recent.Open(filepath.Join(state, "recent.json"))
	if err != nil {
		return err
	}
	missing, err := offers.Open(offers.Options{
		File:     filepath.Join(state, "offers.json"),
		Agents:   func() []kalfa.Agent { return tasks.KnownAgents() },
		Projects: projects,
		Home:     homeDir(),
		Env:      environ,
		OnChange: func() { feeds.Changed() },
		OnAdded: func() {
			feeds.Refresh()
			kept.Look()  // kalfa may name another place for its cards
			gives.Wake() // a card may wait for the Agent whose repository came
		},
	})
	if err != nil {
		return err
	}
	waiting, err := results.Open(filepath.Join(state, "results.json"), func() { feeds.Changed() })
	if err != nil {
		return err
	}
	prefs, err := settings.Open(filepath.Join(config, "settings.json"))
	if err != nil {
		return err
	}
	defer prefs.Close()
	themes, err := theme.Open(filepath.Join(config, "themes"))
	if err != nil {
		return err
	}
	defer themes.Close()
	sorts = sorter.New(sorter.Options{
		Cards:    kept,
		Projects: projects.Overview,
		After:    *sortAfter,
		On:       func() bool { return settings.Get[bool](prefs, "inbox.sort") },
		Choice: func() headless.Choice {
			return headless.Choice{Model: settings.Get[string](prefs, "inbox.sortModel"), Effort: settings.Get[string](prefs, "inbox.sortEffort")}
		},
		Env:      environ,
		Dir:      e.paths().Sort,
		OnChange: func() { feeds.Changed() },
	})
	did, err := activity.Open(filepath.Join(state, "activity.json"))
	if err != nil {
		return err
	}
	did.OnChange = func() { feeds.Changed() }
	ended := past.Open(filepath.Join(state, "past-sessions.jsonl"))
	transcripts := transcript.New(environ)
	live := func() []session.Info { return host.List() }
	tasks = overview.New(overview.Sources{
		Kalfa:    kalfaCLI,
		Projects: projects.Overview,
		Sessions: live,
		Linked:   kept.Linked,
		Plans:    kept.Plans,
		OnTasks: func() {
			feeds.Changed()
			gives.Wake() // a card may wait for a Task that is closed now
			names.Changed()
		},
		OnAgents: func() {
			feeds.Changed() // the registry may name a repository that is not here
			gives.Wake()
			names.Changed() // a thread names its session, and is in no view
		},
		Home:     homeDir(),
		Nudge:    *nudge,
		Activity: did,
		Past:     ended,
	})
	deck := cardwork.New(kept, cardwork.Sources{Sessions: live, Projects: projects.Overview, Tasks: tasks.Tasks, Spell: kalfaCLI.Spell})
	feeds = feed.New(feed.Sources{Sessions: live, Finished: did.Finished, Projects: projects.Overview, Cards: deck.Cards, Topics: deck.Topics, CardProblems: deck.Problems, Sort: sorts.State, Results: waiting.Waiting, Offers: missing.List, Limits: func() *agentwork.Limits { return host.Limits() }, Notices: func() *feed.NoticeFault { return notifications.Fault() }})
	names = naming.New(naming.Options{
		Sessions:  live,
		WorkNames: deck.WorkNames,
		Set:       func(id, name string) { host.SetWorkName(id, name) },
		On:        func() bool { return *nameSessions && settings.Get[bool](prefs, "sessions.names") },
		Limits:    func() *agentwork.Limits { return host.Limits() },
		Env:       environ,
		Dir:       e.paths().Names,
	})
	briefs = brief.New(brief.Options{
		Sessions: live,
		Work: func(s session.Info) brief.Work {
			all, _ := projects.Overview() // with none known the folder names the repository
			return brief.WorkIn(tasks.Tasks(live(), all.Projects), all.Projects, s)
		},
		Said: func(ctx context.Context, s session.Info) (transcript.End, error) {
			return transcripts.End(ctx, s.Kind, s.Agent)
		},
		Set: func(id string, b *session.Brief) {
			if !host.SetBrief(id, b) { // it ended meanwhile
				did.SetBrief(id, b)
				ended.SetBrief(id, b)
			}
		},
		On:     func() bool { return *briefSessions && settings.Get[bool](prefs, "sessions.briefs") },
		Limits: func() *agentwork.Limits { return host.Limits() },
		Env:    environ,
		Dir:    e.paths().Names,
	})
	var keep *keeper.Keeper // set before the first program starts
	show := func(id string) {
		if desktop.ClickOpensApp {
			srv.Show(id)
			return
		}
		openWindow(e.inst, self, id)
	}
	notifications = desktop.New(e.inst.AppName(), func(about attention.Subject) {
		switch {
		case about.Session != "":
			show(about.Session)
		case about.Sync:
			openWindow(e.inst, self, "") // its island opens for the block by itself
		default:
			go openMain(about.Agent, keep, notifications, show)
		}
	}, feeds.Changed)
	host = ptyhost.New(ptyhost.Options{
		Scrollback: func() int { return settings.Get[int](prefs, "terminal.scrollback") },
		Programs:   programs(files),
		Env:        environ,
		Socket:     e.paths().Socket,
		StateFile:  filepath.Join(state, "sessions.json"),
		OnChange: func() {
			feeds.Changed()
			gives.Wake()
		},
		OnTyped:    func(id, key string) { gives.Typed(id, key) },
		TaskClosed: func(info session.Info) bool { return tasks.TaskClosed(info) },
		OnEnd: func(info session.Info, closed bool) {
			tasks.Ended(info, did.Ended(info).Ended)
			keep.Ended(info, closed)
			if info.Waiting != nil {
				notifications.Show(attention.NotDelivered(info))
			}
		},
		OnPrompt: func(id string) {
			if err := waiting.Given(id, host.List()); err != nil {
				log.Printf("results: those given to session %s: %v", id, err)
			}
		},
		OnReport: func(id string, r agentstate.Report, own bool) {
			names.Heard(id, r, own)
			briefs.Heard(id, r)
		},
	})
	keep = keeper.New(keeper.Sources{
		Agents:   registry(kalfaCLI),
		Projects: projects.Overview,
		Sessions: host.List,
		Due:      host.DueMains,
		Drop:     host.DropMain,
		Start:    host.Create,
	}, keeper.Options{})
	gives = cardwork.NewGiver(deck, cardwork.GiverSources{
		Owner:      tasks.Owner,
		KnownOwner: tasks.KnownOwner,
		Open: func(ctx context.Context, agent string) (session.Info, error) {
			return keep.OpenFor(ctx, agent, session.Size{}, "the Operator moved a card to Ready")
		},
		Sessions: host.List,
		Prompt:   host.Prompt,
		Withdraw: host.Withdraw,
		OnChange: feeds.Changed,
	})
	watcher := attention.New(notifications, func(id string) {
		if err := waiting.Saw(id, host.List()); err != nil {
			log.Printf("results: those seen in session %s: %v", id, err)
		}
	})
	kalfas := kalfasetup.New(kalfasetup.Options{Kalfa: kalfaCLI, Projects: projects, Changed: tasks.AgentChanged, Env: environ, Updated: func() { syncs.Say(memsync.Update) }})
	tools := setup.NewTools(environ, renewPath)
	steps, err := setup.Open(setup.Options{
		File:     filepath.Join(state, "setup.json"),
		Projects: projects,
		Offers:   missing.List,
		Worked:   func() bool { return anyAgent(host.List(), ended.All()) },
		Tools:    tools,
		Kalfa:    kalfas.State,
		Agents:   tasks.Agents,
	})
	if err != nil {
		return err
	}
	srv, err = core.Listen(core.Config{
		Paths:      e.paths(),
		Backend:    host,
		Projects:   projects,
		Offers:     missing,
		Setup:      steps,
		Kalfa:      kalfas,
		NewAgent:   newagent.New(newagent.Options{Projects: projects, Kalfa: kalfaCLI, GitHub: &github.Client{Env: environ}, Offers: missing, MakeAgent: kalfas.MakeAgent, Open: keep.OpenNew, Lives: keep.Lives, Env: environ}),
		Overview:   tasks,
		Keeper:     keep,
		Feed:       feeds,
		Cards:      deck,
		Sorter:     sorts,
		Results:    waiting,
		Activity:   did,
		Past:       ended,
		Returns:    bringback.New(bringback.Sources{Past: ended.Find, Sessions: live, Projects: projects.Overview, HasConversation: transcripts.Has, Start: host.BringBack}),
		Recent:     recents,
		Settings:   prefs,
		Themes:     themes,
		ConfigDir:  config,
		Focus:      watcher.Focus,
		PageOrigin: window.PageOrigin,
		Servers:    lsp.NewPool(lsp.Languages(), environ),
		Asker: ask.New(ask.Options{Env: environ, Choice: func() headless.Choice {
			return headless.Choice{Model: settings.Get[string](prefs, "ask.model"), Effort: settings.Get[string](prefs, "ask.effort")}
		}}),
		Transcripts: transcripts,
		Briefs:      briefs,
		Syncs:       syncs,
		Elsewhere:   away,
		BeforeStop:  gives.Stop,
		Harnesses:   tools.Harnesses,
	})
	if err != nil {
		return err
	}
	// After Listen: the core's lock makes this core the only one that writes the
	// cards.
	if err := deck.Load(); err != nil {
		return err
	}
	// After Listen too, and before a session can end.
	if added, known := ended.TakeOver(did.Sessions(), func(s past.Session) string {
		return transcripts.Began(s.Kind, s.Dir, s.Started, s.Ended)
	}); added > 0 {
		log.Printf("past sessions: took over %d from the activity log, %d with their transcript", added, known)
	}
	// Before Restore starts the first program.
	outliveTerminal()
	// Restore after Listen: the core's lock makes this core the only one
	// that starts the saved sessions again.
	started, errs := host.Restore()
	for _, err := range errs {
		log.Printf("restore: %v", err)
	}
	for _, s := range started {
		if s.KalfaRole == kalfa.RoleMain {
			log.Printf("started %s's main session %s in %s: it was open when the last core stopped", s.KalfaAgent, s.ID, s.Dir)
		}
	}
	log.Printf("core %d (instance %s) restored %d sessions", os.Getpid(), e.inst.Name, len(started))
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	views, unsubscribe := feeds.Subscribe()
	defer unsubscribe()
	go feeds.Run(ctx)
	go missing.Sweep()       // after Listen: the core's lock
	go tasks.SettlePast(ctx) // after TakeOver
	go keep.Run(ctx)         // after Restore, which says which main sessions could not start
	gives.Start()            // after Restore too, which says which prompts still wait
	go watcher.Run(ctx, views)
	go attention.TellSync(ctx, notifications, syncs)
	go syncs.Run(ctx) // after Listen: only one core of an instance syncs
	go away.Follow(ctx, syncs)
	if holdsSleep(e.inst) {
		go syncs.HoldSleep(ctx)
	}
	go deck.Run(ctx)
	sorted := make(chan struct{})
	go func() {
		defer close(sorted)
		sorts.Run(ctx)
	}()
	toName, noMoreNames := feeds.Subscribe()
	defer noMoreNames()
	named := make(chan struct{})
	go func() {
		defer close(named)
		names.Run(ctx, toName)
	}()
	briefed := make(chan struct{})
	go func() {
		defer close(briefed)
		briefs.Run(ctx) // after Restore: a session with no brief gets one
	}()
	go follow(ctx, prefs, func() {
		sorts.Changed()
		names.Changed()
		briefs.Changed()
	})
	go notifications.Run(ctx)
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)
	go func() { <-sig; srv.Stop() }()
	log.Printf("core %d (instance %s) listening: %s", os.Getpid(), e.inst.Name, srv)
	desktop.Main(srv.Serve)
	stop()
	<-sorted // a sort that runs ends with the core
	<-named  // and so do a run for a name
	<-briefed
	log.Printf("core %d stopped", os.Getpid())
	return nil
}

// holdsSleep says whether the machine's sleep waits for the instance's core. A trial of
// another instance than the main one must not keep the Operator's laptop awake, so it
// needs a system bus of its own.
func holdsSleep(inst instance.Instance) bool {
	return inst.Name == instance.Main || os.Getenv("DBUS_SYSTEM_BUS_ADDRESS") != ""
}

// sortAfter is how long after the last new note an instance sorts Inbox by
// itself. Another instance than the main one is for a test of booster, often
// with copied notes, and must not spend the Operator's Claude plan on them.
func sortAfter(inst instance.Instance) time.Duration {
	if inst.Name != instance.Main {
		return 0
	}
	return sorter.After
}

// follow calls changed after each change of the settings until ctx ends.
func follow(ctx context.Context, prefs *settings.Store, changed func()) {
	states, stop := prefs.Subscribe()
	defer stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-states:
			changed()
		}
	}
}

// registry reads kalfa's Agent registry for the keeper and logs the faults
// kalfa found in it.
func registry(c *kalfa.Client) func(context.Context) ([]kalfa.Agent, error) {
	return func(ctx context.Context) ([]kalfa.Agent, error) {
		agents, problems, err := c.Agents(ctx, homeDir())
		for _, p := range problems {
			log.Printf("keeper: kalfa's registry: %s", p)
		}
		return agents, err
	}
}

// outliveTerminal keeps the core running when the terminal that started it
// closes. It catches SIGHUP and does not ignore it: a child inherits an
// ignored signal, so a session's programs would outlive their tab.
func outliveTerminal() {
	signal.Notify(make(chan os.Signal, 1), syscall.SIGHUP)
}

// openWindow starts a window on a session; when one is open, that one comes to
// the front instead.
func openWindow(inst instance.Instance, self, id string) {
	cmd := exec.Command(self, "window", "-session", id)
	cmd.Env = append(webviewgpu.OriginalEnviron(), inst.ChildEnv()...)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true} // the window outlives the core
	if err := cmd.Start(); err != nil {
		log.Printf("open the window: %v", err)
		return
	}
	go func() { _ = cmd.Wait() }()
}

// openMain shows the Agent's main session, and starts that one when none runs. A
// failure is told as a notice, since there is no window to say it.
func openMain(agent string, keep *keeper.Keeper, notifier attention.Notifier, show func(session string)) {
	info, err := keep.Open(context.Background(), agent, session.Size{})
	if err != nil {
		log.Printf("open the Agent %s: %v", agent, err)
		notifier.Show(attention.Notice{Title: agent, Body: err.Error(), Urgent: true})
		return
	}
	show(info.ID)
}

// childEnviron is the environment of the core's children (the sessions, the
// Ask runs, the language servers, kalfa): the Operator's, and on top of it what
// the instance adds, whatever the login shell says. git and ripgrep get the
// core's own environment, so the addition goes there too.
func childEnviron(inst instance.Instance, environ []string) []string {
	added := inst.ChildEnv()
	for _, kv := range added {
		name, value, _ := strings.Cut(kv, "=")
		_ = os.Setenv(name, value)
	}
	return append(operatorEnviron(environ), added...)
}

// operatorEnviron is environ, the environment the core got, or the login
// shell's when the core was not started through a terminal. The core finds
// programs by its own PATH, so that one follows.
func operatorEnviron(environ []string) []string {
	if shellenv.FromTerminal(environ) {
		return environ
	}
	resolved, err := shellenv.Resolve(environ, shellenv.Timeout)
	if err != nil {
		log.Printf("the login shell's environment: %v; the core's children get its own", err)
		return environ
	}
	log.Printf("not started through a terminal: the core's children get the login shell's environment")
	_ = os.Setenv("PATH", shellenv.Get(resolved, "PATH"))
	return resolved
}

func renewPath() {
	if err := shellenv.Renew(webviewgpu.OriginalEnviron(), shellenv.Timeout); err != nil {
		log.Printf("the login shell's PATH, read again: %v", err)
	}
}

func anyAgent(live []session.Info, ended []past.Session) bool {
	return slices.ContainsFunc(live, func(s session.Info) bool { return s.Kind != session.KindShell }) ||
		slices.ContainsFunc(ended, func(s past.Session) bool { return s.Kind != session.KindShell })
}

// programs are the session kinds. Claude Code takes a new session id with
// --session-id and refuses one that has a conversation, which --resume
// takes; pi takes --session-id for both. Each agent loads what makes it report
// its state, and pi writes its program status without asking for support.
// What stands in the input shows on Claude Code's screen, and pi reports it.
// Both take a first prompt as their last argument; pi reads one that begins
// with @ as a file unless -- comes before it.
func programs(files agents.Files) map[session.Kind]ptyhost.Program {
	shell := os.Getenv("SHELL")
	if shell == "" {
		shell = "/bin/bash"
	}
	return map[session.Kind]ptyhost.Program{
		session.KindClaude: {Argv: []string{"claude", "--settings", files.ClaudeSettings}, Start: []string{"--session-id", "{id}"}, Resume: []string{"--resume", "{id}"}, Prompt: []string{"{prompt}"}, Source: agentstate.Titles, Input: ptyhost.InputClaude, Aside: agents.ClaudeAside},
		session.KindPi:     {Argv: []string{"pi", "--extension", files.PiExtension}, Start: []string{"--session-id", "{id}"}, Prompt: []string{"--", "{prompt}"}, Env: []string{"PI_PROGRAM_STATUS=1"}, Source: agentstate.Programs, Input: ptyhost.InputReported, Aside: agents.PiAside},
		session.KindShell:  {Argv: []string{shell, "-l"}},
	}
}

func runList(e env, args []string) error {
	flags := flag.NewFlagSet("list", flag.ContinueOnError)
	asJSON := flags.Bool("json", false, "print the sessions as one JSON array, for other programs")
	if err := parse(flags, args); err != nil {
		return err
	}
	list, err := e.client().List()
	if err != nil {
		return err
	}
	if *asJSON {
		if list == nil {
			list = []session.Info{}
		}
		return json.NewEncoder(os.Stdout).Encode(list)
	}
	for _, s := range list {
		fmt.Printf("%s  %-6s  %3dx%-3d  clients %d  %s  %q", s.ID, s.Kind, s.Size.Cols, s.Size.Rows, s.Clients, s.Dir, s.Called())
		if s.Shown != nil {
			fmt.Printf("  %s", shownText(*s.Shown, time.Now()))
		}
		if s.Agent != "" {
			fmt.Printf("  agent %s", s.Agent)
		}
		if s.KalfaAgent != "" {
			fmt.Printf("  for %s", s.KalfaAgent)
			if s.KalfaRole != "" {
				fmt.Printf(" (%s)", s.KalfaRole)
			}
		}
		if s.StartedBy != "" {
			fmt.Printf("  started by %s", s.StartedBy)
		}
		fmt.Println()
	}
	return nil
}

func runNew(e env, args []string) error {
	flags := flag.NewFlagSet("new", flag.ContinueOnError)
	kind := flags.String("kind", string(session.KindShell), "claude, pi or shell")
	dir := flags.String("dir", homeDir(), "working folder")
	agent := flags.String("agent", "", "the kalfa Agent the session works for")
	role := flags.String("role", "", "the session's role for its Agent: "+kalfa.RoleNames())
	prompt := flags.String("prompt", "", "the agent's first prompt")
	if err := parse(flags, args); err != nil {
		return err
	}
	abs, err := filepath.Abs(*dir)
	if err != nil {
		return err
	}
	info, err := e.client().Create(session.Spec{Kind: session.Kind(*kind), Dir: abs, KalfaAgent: *agent, KalfaRole: *role, StartedBy: e.callingSession(), Prompt: *prompt})
	if err != nil {
		return err
	}
	fmt.Println(info.ID)
	return nil
}

func runPrompt(e env, args []string) error {
	flags := flag.NewFlagSet("prompt", flag.ContinueOnError)
	submit := flags.Bool("submit", true, "press Enter after the prompt")
	now := flags.Bool("now", false, "type it at once, also while the agent works or asks")
	ifReady := flags.Bool("if-ready", false, "type it only when the agent can take it at once, else drop it, say why on stderr and exit with status 3")
	if err := parse(flags, args); err != nil {
		return err
	}
	if flags.NArg() != 2 || *now && *ifReady {
		return usageError("usage: booster prompt [-submit=false] [-now | -if-ready] <id> <text | ->")
	}
	text, err := textOf(flags.Arg(1))
	if err != nil {
		return err
	}
	delivery, err := e.client().Prompt(flags.Arg(0), session.Prompt{Text: text, Submit: *submit, WhenIdle: !*now, IfReady: *ifReady})
	switch {
	case err != nil:
		return err
	case delivery.NotReady != "":
		fmt.Fprintf(os.Stderr, "not ready: %s\n", delivery.NotReady)
		return errNotReady
	case delivery.Queued && *ifReady:
		return errors.New("the running core is older than -if-ready and queued the prompt: the agent gets it as its next turn")
	case delivery.Queued:
		fmt.Println("queued: the agent gets it as its next turn")
	}
	return nil
}

// textOf is the text that an argument gives: itself, or with "-" what stdin
// has.
func textOf(arg string) (string, error) {
	if arg != "-" {
		return arg, nil
	}
	b, err := io.ReadAll(os.Stdin)
	return strings.TrimRight(string(b), "\n"), err
}

func runResult(e env, args []string) error {
	flags := flag.NewFlagSet("result", flag.ContinueOnError)
	agent := flags.String("agent", "", "the kalfa Agent whose work ended")
	id := flags.String("session", "", "id of the session that started the work; without it, or when it does not live, the result waits for the Agent's main session")
	if err := parse(flags, args); err != nil {
		return err
	}
	if flags.NArg() != 1 || *agent == "" {
		return usageError("usage: booster result -agent <name> [-session <id>] <text | ->")
	}
	text, err := textOf(flags.Arg(0))
	if err != nil {
		return err
	}
	return e.client().Result(*agent, *id, text)
}

func runRename(e env, args []string) error {
	if len(args) != 2 {
		return usageError("usage: booster rename <id> <name>")
	}
	return e.client().Rename(args[0], args[1])
}

func runClose(e env, args []string) error {
	flags := flag.NewFlagSet("close", flag.ContinueOnError)
	idle := flags.Bool("idle", false, "end it once its agent's turn has ended and no background task runs, also when the session closes itself")
	task := flags.String("finished", "", "id of the kalfa Task that the session's agent did: its work is done, so its row stays in the Agents tree, with the text, until the Operator has seen the result")
	if err := parse(flags, args); err != nil {
		return err
	}
	const usage = "usage: booster close [-idle] <id>, or booster close -idle -finished <task> <id> <text | ->"
	var finished *session.Finish
	switch {
	case *task == "" && flags.NArg() == 1:
	case *task != "" && *idle && flags.NArg() == 2:
		text, err := textOf(flags.Arg(1))
		if err != nil {
			return err
		}
		finished = &session.Finish{Task: *task, Text: text}
	default:
		return usageError(usage)
	}
	if !*idle {
		return e.client().Close(flags.Arg(0))
	}
	delivery, err := e.client().CloseWhenIdle(flags.Arg(0), finished)
	if err != nil {
		return err
	}
	if delivery.Queued {
		fmt.Println("queued: the session ends when its agent's turn has ended")
	}
	return nil
}

func runStop(e env, args []string) error {
	if len(args) != 0 {
		return usageError("usage: booster stop")
	}
	return e.client().Shutdown()
}

// homeDir is the home folder by its real path, as the sessions' folders are.
func homeDir() string {
	home, err := os.UserHomeDir()
	if err != nil {
		return "/"
	}
	return realpath.Or(home)
}
