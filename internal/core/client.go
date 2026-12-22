package core

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"syscall"
	"time"

	"github.com/stevetosak/booster/internal/agentstate"
	"github.com/stevetosak/booster/internal/agentwork"
	"github.com/stevetosak/booster/internal/cards"
	"github.com/stevetosak/booster/internal/cardwork"
	"github.com/stevetosak/booster/internal/overview"
	"github.com/stevetosak/booster/internal/project"
	"github.com/stevetosak/booster/internal/session"
	"github.com/stevetosak/booster/internal/shellenv"
)

// ErrNoCore means no core listens on the Unix socket.
var ErrNoCore = errors.New("no booster core is running")

// Client talks to the core over its Unix socket.
type Client struct {
	socket string
	http   *http.Client
}

func NewClient(p Paths) *Client {
	return &Client{socket: p.Socket, http: &http.Client{
		Timeout: 10 * time.Second,
		Transport: &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			var d net.Dialer
			return d.DialContext(ctx, "unix", p.Socket)
		}},
	}}
}

// Ping reports whether a core answers.
func (c *Client) Ping() error { return c.do(http.MethodGet, "/api/ping", nil, nil) }

func (c *Client) List() ([]session.Info, error) {
	var out []session.Info
	return out, c.do(http.MethodGet, "/api/sessions", nil, &out)
}

func (c *Client) Create(spec session.Spec) (session.Info, error) {
	var out session.Info
	return out, c.do(http.MethodPost, "/api/sessions", spec, &out)
}

func (c *Client) Prompt(id string, p session.Prompt) (session.Delivery, error) {
	var out session.Delivery
	return out, c.do(http.MethodPost, "/api/sessions/"+id+"/prompt", p, &out)
}

// Result says that the result of an Agent's work waits for the session, or with
// none for the Agent's main session.
func (c *Client) Result(agent, session, text string) error {
	return c.do(http.MethodPost, "/api/results", resultRequest{Agent: agent, Session: session, Text: text}, nil)
}

// DeliverNow types the first prompt that waits in the session.
func (c *Client) DeliverNow(id string) error {
	return c.do(http.MethodPost, "/api/sessions/"+url.PathEscape(id)+"/deliver", nil, nil)
}

func (c *Client) Rename(id, name string) error {
	return c.do(http.MethodPost, "/api/sessions/"+url.PathEscape(id)+"/name", renameRequest{Name: name}, nil)
}

// Show makes each open window show the session.
func (c *Client) Show(id string) error {
	return c.do(http.MethodPost, "/api/sessions/"+url.PathEscape(id)+"/show", nil, nil)
}

func (c *Client) Close(id string) error {
	return c.do(http.MethodDelete, "/api/sessions/"+id, nil, nil)
}

// CloseWhenIdle ends the session once its agent's turn has ended; Queued
// says it waits for that. finished is the work of its agent when that is done,
// else nil.
func (c *Client) CloseWhenIdle(id string, finished *session.Finish) (session.Delivery, error) {
	var body any
	if finished != nil {
		body = closeRequest{Finished: finished}
	}
	var out session.Delivery
	return out, c.do(http.MethodDelete, "/api/sessions/"+id+"?whenIdle", body, &out)
}

// RestartAgents starts the program of each agent's session again (see
// session.Backend).
func (c *Client) RestartAgents(now bool) (RestartPlan, error) {
	var out RestartPlan
	return out, c.do(http.MethodPost, "/api/restart", restartRequest{Now: now}, &out)
}

// KeepAgents takes back the restarts that have not come yet.
func (c *Client) KeepAgents() error { return c.do(http.MethodDelete, "/api/restart", nil, nil) }

func (c *Client) Projects() (project.Overview, error) {
	var out project.Overview
	return out, c.do(http.MethodGet, "/api/projects", nil, &out)
}

func (c *Client) Project(name string) (project.Detail, error) {
	var out project.Detail
	return out, c.do(http.MethodGet, "/api/projects/"+url.PathEscape(name), nil, &out)
}

// Report tells the core what the agent of a session says about itself.
func (c *Client) Report(ctx context.Context, id string, r agentstate.Report) error {
	return c.doContext(ctx, http.MethodPost, "/api/sessions/"+url.PathEscape(id)+"/agent", r, nil)
}

// ReportWork tells the core what the agent of a session says of its work.
func (c *Client) ReportWork(ctx context.Context, id string, r agentwork.Report) error {
	return c.doContext(ctx, http.MethodPost, "/api/sessions/"+url.PathEscape(id)+"/work", r, nil)
}

// AddProject registers the repository around dir, an absolute path; an empty
// name takes the main checkout's folder name.
func (c *Client) AddProject(dir, name string) (project.Project, error) {
	var out project.Project
	return out, c.do(http.MethodPost, "/api/projects", addProjectRequest{Dir: dir, Name: name}, &out)
}

// CreateProject registers the repository around dir, an absolute path, as
// AddProject does; when dir is in no repository, the core first makes the
// folder and a repository in it.
func (c *Client) CreateProject(dir, name string) (project.Project, error) {
	var out project.Project
	return out, c.do(http.MethodPost, "/api/projects", addProjectRequest{Dir: dir, Name: name, Init: true}, &out)
}

func (c *Client) RemoveProject(name string) error {
	return c.do(http.MethodDelete, "/api/projects/"+url.PathEscape(name), nil, nil)
}

// MoveProject puts a Project at place to of the list, counted from 0.
func (c *Client) MoveProject(name string, to int) error {
	return c.do(http.MethodPost, "/api/projects/"+url.PathEscape(name)+"/move", moveProjectRequest{To: to}, nil)
}

// Overview is the Overview; refresh reads every Project again, whatever the age
// of what the core has. The core bounds each kalfa run, and many may queue, so
// only ctx bounds the call.
func (c *Client) Overview(ctx context.Context, refresh bool) (overview.View, error) {
	path := "/api/overview"
	if refresh {
		path += "?refresh=1"
	}
	slow := *c
	slow.http = &http.Client{Transport: c.http.Transport}
	var out overview.View
	return out, slow.doContext(ctx, http.MethodGet, path, nil, &out)
}

// Cards gives the cards of the Board, column by column.
func (c *Client) Cards() ([]cardwork.Card, error) {
	var out []cardwork.Card
	return out, c.do(http.MethodGet, "/api/cards", nil, &out)
}

// ArchivedCards gives the cards that have left Done, the last closed first.
func (c *Client) ArchivedCards() ([]cardwork.Card, error) {
	var out []cardwork.Card
	return out, c.do(http.MethodGet, "/api/cards/archive", nil, &out)
}

// Card gives one card, also from the archive.
func (c *Client) Card(id string) (cardwork.Card, error) {
	var out cardwork.Card
	return out, c.do(http.MethodGet, "/api/cards/"+url.PathEscape(id), nil, &out)
}

func (c *Client) Topics() ([]cards.Topic, error) {
	var out []cards.Topic
	return out, c.do(http.MethodGet, "/api/topics", nil, &out)
}

// ShapeCard changes an open card as an agent asks, all of it or nothing.
func (c *Client) ShapeCard(id string, sh cards.Shape) (cardwork.Card, error) {
	var out cardwork.Card
	return out, c.do(http.MethodPost, "/api/cards/"+url.PathEscape(id)+"/shape", sh, &out)
}

// LinkCard ties a card to the work that it became.
func (c *Client) LinkCard(id string, l cards.Links) (cardwork.Card, error) {
	var out cardwork.Card
	return out, c.do(http.MethodPost, "/api/cards/"+url.PathEscape(id)+"/links", l, &out)
}

// WaitCard says that a card of Ready waits for the card other, and why; with ""
// for other it waits for none.
func (c *Client) WaitCard(id, other, reason string) (cardwork.Card, error) {
	var out cardwork.Card
	return out, c.do(http.MethodPost, "/api/cards/"+url.PathEscape(id)+"/wait", waitRequest{For: other, Reason: reason}, &out)
}

// ImportProjects registers each repository in dir, an absolute path, once; an
// empty dir is the folder where the Projects of this machine lie.
func (c *Client) ImportProjects(dir string) (project.ImportReport, error) {
	var out project.ImportReport
	return out, c.do(http.MethodPost, "/api/projects/import", importRequest{Dir: dir}, &out)
}

func (c *Client) Shutdown() error { return c.do(http.MethodPost, "/api/shutdown", nil, nil) }

func (c *Client) do(method, path string, in, out any) error {
	return c.doContext(context.Background(), method, path, in, out)
}

func (c *Client) doContext(ctx context.Context, method, path string, in, out any) error {
	var body io.Reader
	if in != nil {
		b, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, "http://core"+path, body)
	if err != nil {
		return err
	}
	resp, err := c.http.Do(req)
	if errors.Is(err, syscall.ENOENT) || errors.Is(err, syscall.ECONNREFUSED) {
		return fmt.Errorf("%w (no listener on %s)", ErrNoCore, c.socket)
	}
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		msg, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		return fmt.Errorf("%s %s: %s", method, path, bytes.TrimSpace(msg))
	}
	if out == nil {
		return nil
	}
	return json.NewDecoder(resp.Body).Decode(out)
}

// startTimeout bounds each wait of Ensure: for the unit of a core that stops
// or starts, and for the core it starts. The core first runs the login shell
// when it starts outside a terminal.
const startTimeout = shellenv.Timeout + 5*time.Second

// Ensure returns the running core's Info, and first starts a detached core
// as l says when none answers.
func Ensure(p Paths, l Launch) (Info, error) {
	c := NewClient(p)
	answers := func() bool { return c.Ping() == nil }
	if answers() {
		return ReadInfo(p)
	}
	switch ok, err := l.settle(answers, time.Now().Add(startTimeout)); {
	case ok:
		return ReadInfo(p)
	case err != nil:
		return Info{}, fmt.Errorf("%w; see %s", err, p.Log)
	}
	if err := p.ensureDir(); err != nil {
		return Info{}, err
	}
	logf, err := os.OpenFile(p.Log, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		return Info{}, err
	}
	defer logf.Close()
	if err := l.start(logf); err != nil {
		return Info{}, err
	}

	deadline := time.Now().Add(startTimeout)
	for time.Now().Before(deadline) {
		if answers() {
			return ReadInfo(p)
		}
		time.Sleep(50 * time.Millisecond)
	}
	return Info{}, errors.New("the core did not answer in time; see " + p.Log)
}
