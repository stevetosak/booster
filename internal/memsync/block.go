package memsync

import (
	"log"
	"time"

	"github.com/stevetosak/booster/internal/jsonfile"
	"github.com/stevetosak/booster/internal/kalfa"
)

// Block is what a person has to repair before this machine syncs again. The Operator is
// told of it once, however many runs it stops and also over a restart of the core.
type Block struct {
	kalfa.SyncBlock
	// Shown says that a window had it before the Operator: the island opens for it by
	// itself only the first time.
	Shown bool `json:"shown"`
	// Notified says that the desktop told of it.
	Notified bool `json:"-"`
}

// Same says whether it is the one of that kind that began then.
func (b *Block) Same(kind string, since time.Time) bool {
	return b != nil && b.Kind == kind && b.Since.Equal(since)
}

// tooOld is the block of a machine that shares its memory with others by hand, since its
// kalfa is from before the command that booster starts. It stands until kalfa is updated,
// so it needs no time to be told from another one.
const tooOld = "This kalfa is from before the syncs that booster starts, so nothing goes to your other machines by itself"

// told is the block that the Operator was told of last, as the state folder keeps it.
type told struct {
	Kind     string    `json:"kind"`
	Since    time.Time `json:"since"`
	Shown    bool      `json:"shown"`
	Notified bool      `json:"notified"`
}

func readTold(file string) (t told) {
	if file == "" {
		return t
	}
	if _, err := jsonfile.Read(file, &t); err != nil {
		log.Printf("memory sync: what the Operator was told: %v; a block is told again", err)
		return told{}
	}
	return t
}

// Shown says that a window has a block before the Operator, who then needs no other word
// of it.
func (r *Runner) Shown(kind string, since time.Time) {
	r.tells(kind, since, func(t *told) { t.Shown = true })
}

// Notified says that the desktop told of a block.
func (r *Runner) Notified(kind string, since time.Time) {
	r.tells(kind, since, func(t *told) { t.Notified = true })
}

// tells keeps what the Operator was told of the block that stands now.
func (r *Runner) tells(kind string, since time.Time, how func(*told)) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if !r.view.Block.Same(kind, since) { // it ended meanwhile
		return
	}
	next := r.told
	if next.Kind != kind || !next.Since.Equal(since) {
		next = told{Kind: kind, Since: since}
	}
	how(&next)
	if next == r.told {
		return
	}
	r.told = next
	if r.opts.File != "" {
		if err := jsonfile.Write(r.opts.File, next); err != nil {
			log.Printf("memory sync: keep what the Operator was told: %v", err)
		}
	}
	r.publish(r.view)
}

// blockIn is what blocks the sync of a View. The lock is held.
func (r *Runner) blockIn(v View) *Block {
	var b *Block
	switch {
	case v.Sync != nil && v.Sync.Block != nil:
		b = &Block{SyncBlock: *v.Sync.Block}
	case v.Stand == Old && len(v.Machines) > 0:
		b = &Block{SyncBlock: kalfa.SyncBlock{Kind: kalfa.BlockOldKalfa, Reason: tooOld, Files: []string{}}}
	default:
		return nil
	}
	if b.Same(r.told.Kind, r.told.Since) {
		b.Shown, b.Notified = r.told.Shown, r.told.Notified
	}
	return b
}
