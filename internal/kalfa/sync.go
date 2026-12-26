package kalfa

import (
	"context"
	"fmt"
	"slices"
	"strconv"
	"time"
)

// The memory sync between the Operator's machines (kalfa's ADR 0004). kalfa does it;
// booster only says when (internal/memsync).

// The states of a sync. Only SyncBlocked needs a person; a later run repairs the
// others by itself.
const (
	SyncInStep  = "in-step" // the last run came to its end, and nothing waits here
	SyncWaiting = "waiting" // something waits here for the next run
	SyncOffline = "offline" // the remote did not answer
	SyncBlocked = "blocked" // see Sync.Block
)

// The kinds of a block that booster has a way out of, and the one that it does not know.
const (
	BlockOldKalfa = "old-kalfa" // the memory is newer than this kalfa
	BlockMerge    = "merge"     // two machines changed one text
	BlockOther    = "other"
)

var (
	syncStates = []string{SyncInStep, SyncWaiting, SyncOffline, SyncBlocked}
	blockKinds = []string{BlockOldKalfa, BlockMerge, "secret", "file", "remote", "name", "settings", BlockOther}
)

// Sync is how this machine stands with the Operator's others.
type Sync struct {
	State string `json:"state"`
	// Reason is why it is offline or something waits, where kalfa knows; a block has its
	// own.
	Reason string `json:"reason,omitempty"`
	Busy   bool   `json:"busy"` // a sync goes on now
	// Synced is when a sync came to its end last, Tried when one was tried, and Taken
	// when one brought something here; nil for never.
	Synced  *time.Time `json:"synced,omitempty"`
	Tried   *time.Time `json:"tried,omitempty"`
	Taken   *time.Time `json:"taken,omitempty"`
	Waiting int        `json:"waiting"` // the commits that wait here
	// Block is what a person has to repair; nil unless the state is SyncBlocked. The
	// window gets it with what it knows of it (memsync.Block).
	Block *SyncBlock `json:"-"`
	// OldKalfaOn are the other machines whose kalfa is too old for what they would get.
	OldKalfaOn []string `json:"oldKalfaOn"`
	// CodeHeld are the checkouts here whose unfinished code does not go to the others,
	// whatever the state is.
	CodeHeld []HeldCode `json:"codeHeld"`
}

// HeldCode is a checkout whose unfinished code stays on this machine.
type HeldCode struct {
	Project string `json:"project"` // the key of its repository
	Path    string `json:"path"`
	Branch  string `json:"branch,omitempty"`
	Task    string `json:"task,omitempty"` // the open one of that branch
	Reason  string `json:"reason"`         // a line that names no secret
}

// SyncBlock is why a sync cannot go on. Kind and Since name it: both stay the same for
// as long as the same thing blocks, also over a restart.
type SyncBlock struct {
	Kind   string    `json:"kind"`
	Reason string    `json:"reason"`
	WayOut string    `json:"wayOut,omitempty"` // what a person does, where the reason does not say it
	Since  time.Time `json:"since"`
	Files  []string  `json:"files"`
}

// SyncAnswer is what kalfa says of the sync.
type SyncAnswer struct {
	Syncs bool // whether this machine syncs at all; if not, the rest is empty
	Sync
	Changed []string // the paths that the run changed here
}

// SyncAsk is how a run is to be.
type SyncAsk struct {
	// Code has unfinished code go too, after the memory.
	Code bool
	// Limit is how long the run may take, with the wait for one of another process.
	// kalfa counts whole seconds, and at least one.
	Limit time.Duration
}

// syncGrace is how long after its limit a run is given to end by itself.
const syncGrace = 5 * time.Second

// RunSync has kalfa do one sync, and gives how the machine stands after it.
func (c *Client) RunSync(ctx context.Context, ask SyncAsk) (SyncAnswer, error) {
	limit := max(ask.Limit.Truncate(time.Second), time.Second)
	args := []string{"sync", "run", "--json", "--limit", strconv.Itoa(int(limit / time.Second))}
	if ask.Code {
		args = append(args, "--code")
	}
	return c.sync(ctx, limit+syncGrace, args)
}

// SyncState gives how the machine stands by its own files, with no network.
func (c *Client) SyncState(ctx context.Context) (SyncAnswer, error) {
	return c.sync(ctx, defaultTimeout, []string{"sync", "state", "--json"})
}

// OtherMachines are the names of the Operator's machines that share the memory with this
// one; none where it does not sync. A kalfa from before RunSync knows them too.
func (c *Client) OtherMachines(ctx context.Context) ([]string, error) {
	stdout, err := c.runFor(ctx, defaultTimeout, outside, nil, "sync", "machines", "--json")
	switch {
	case isOff(err, "sync"):
		return nil, nil
	case err != nil:
		return nil, orOld(err)
	}
	var doc struct {
		Syncs    bool `json:"syncs"`
		Machines []struct {
			Name string `json:"name"`
			Here bool   `json:"here"`
		} `json:"machines"`
	}
	if err := read(stdout, &doc, "sync machines"); err != nil || !doc.Syncs {
		return nil, err
	}
	var names []string
	for _, m := range doc.Machines {
		if !m.Here {
			names = append(names, m.Name)
		}
	}
	return names, nil
}

func (c *Client) sync(ctx context.Context, limit time.Duration, args []string) (SyncAnswer, error) {
	stdout, err := c.runFor(ctx, limit, outside, nil, args...)
	switch {
	case isOff(err, "sync"):
		return SyncAnswer{}, nil
	case err != nil:
		return SyncAnswer{}, orOld(err)
	}
	return readSync(stdout, "sync "+args[1])
}

func readSync(stdout []byte, what string) (SyncAnswer, error) {
	var doc struct {
		Syncs   bool       `json:"syncs"`
		State   string     `json:"state"`
		Reason  string     `json:"reason"`
		Busy    bool       `json:"busy"`
		Synced  *time.Time `json:"synced"`
		Tried   *time.Time `json:"tried"`
		Taken   *time.Time `json:"taken"`
		Waiting int        `json:"waiting"`
		Block   *struct {
			Kind   string    `json:"kind"`
			Reason string    `json:"reason"`
			WayOut string    `json:"way-out"`
			Since  time.Time `json:"since"`
			Files  []string  `json:"files"`
		} `json:"block"`
		OldKalfaOn []string   `json:"old-kalfa-on"`
		CodeHeld   []HeldCode `json:"code-held"`
		Changed    []string   `json:"changed"`
	}
	if err := read(stdout, &doc, what); err != nil || !doc.Syncs {
		return SyncAnswer{}, err
	}
	if !slices.Contains(syncStates, doc.State) {
		return SyncAnswer{}, fmt.Errorf("kalfa %s says the state %q, which this booster does not know", what, doc.State)
	}
	out := SyncAnswer{Syncs: true, Changed: doc.Changed, Sync: Sync{
		State: doc.State, Reason: doc.Reason, Busy: doc.Busy, Synced: doc.Synced, Tried: doc.Tried, Taken: doc.Taken, Waiting: doc.Waiting,
		OldKalfaOn: append([]string{}, doc.OldKalfaOn...), CodeHeld: append([]HeldCode{}, doc.CodeHeld...), // in JSON a list is never null
	}}
	if doc.State != SyncBlocked {
		return out, nil
	}
	if doc.Block == nil {
		return SyncAnswer{}, fmt.Errorf("kalfa %s says that the sync is blocked, and not by what", what)
	}
	b := *doc.Block
	if !slices.Contains(blockKinds, b.Kind) {
		b.Kind = BlockOther
	}
	out.Block = &SyncBlock{Kind: b.Kind, Reason: b.Reason, WayOut: b.WayOut, Since: b.Since, Files: append([]string{}, b.Files...)}
	return out, nil
}
