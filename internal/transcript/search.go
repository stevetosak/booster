package transcript

import (
	"context"
	"errors"
	"log"
	"regexp"
	"slices"
	"sync"
	"time"

	"github.com/stevetosak/booster/internal/search"
	"github.com/stevetosak/booster/internal/session"
)

// Source is a session whose transcript is searched.
type Source struct {
	Session string // booster's id of it
	Kind    session.Kind
	Agent   string // the agent's own session id
}

// Hit is a turn that holds the text.
type Hit struct {
	Session string    `json:"session"`
	Turn    int       `json:"turn"` // its place in what Read gives, from 0
	Who     Who       `json:"who"`
	At      time.Time `json:"at,omitzero"`
	// Text is the turn on one line, cut around the first match; a cut end
	// shows as "…".
	Text string `json:"text"`
	// Ranges are the matches in Text as [start, end) in UTF-16 code units, the
	// page's string offsets.
	Ranges [][2]int `json:"ranges"`
}

// Found are the hits, the last said first.
type Found struct {
	Hits []Hit `json:"hits"`
	More bool  `json:"more"` // there are more than the limit
}

// The part of a turn that a hit shows, in bytes, and how much of it comes
// before the match: the row of a hit has room for about a hundred characters,
// and the match must be among them.
const (
	hitText = 240
	hitLead = 40
)

// Search gives the turns that hold query, at most limit of them. The case and
// the white space do not count. A session with no transcript has no hits.
func (s *Store) Search(ctx context.Context, sources []Source, query string, limit int) (Found, error) {
	found := Found{Hits: []Hit{}}
	query = oneLine(query)
	if query == "" {
		return found, nil
	}
	re, err := regexp.Compile("(?i)" + regexp.QuoteMeta(query))
	if err != nil {
		return found, err
	}
	var (
		mu sync.Mutex
		wg sync.WaitGroup
	)
	for _, src := range sources {
		wg.Go(func() {
			turns, err := s.Read(ctx, src.Kind, src.Agent)
			if err != nil {
				if !errors.Is(err, ErrNone) && ctx.Err() == nil {
					log.Printf("the transcript of session %s: %v", src.Session, err)
				}
				return
			}
			hits := hitsIn(src.Session, turns, re)
			mu.Lock()
			defer mu.Unlock()
			found.Hits = append(found.Hits, hits...)
		})
	}
	wg.Wait()
	if err := ctx.Err(); err != nil {
		return Found{Hits: []Hit{}}, err
	}
	order := func(id string) int { return slices.IndexFunc(sources, func(s Source) bool { return s.Session == id }) }
	slices.SortFunc(found.Hits, func(a, b Hit) int {
		if c := b.At.Compare(a.At); c != 0 {
			return c
		}
		if a.Session != b.Session {
			return order(a.Session) - order(b.Session)
		}
		return b.Turn - a.Turn
	})
	if len(found.Hits) > limit {
		found.Hits, found.More = found.Hits[:limit:limit], true
	}
	return found, nil
}

func hitsIn(id string, turns []Turn, re *regexp.Regexp) []Hit {
	var hits []Hit
	for i, t := range turns {
		text := oneLine(t.Text)
		at := re.FindAllStringIndex(text, -1)
		if at == nil {
			continue
		}
		matches := make([][2]int, len(at))
		for j, m := range at {
			matches[j] = [2]int{m[0], m[1]}
		}
		shown, ranges := search.Cut(text, matches, hitLead, hitText)
		hits = append(hits, Hit{Session: id, Turn: i, Who: t.Who, At: t.At, Text: shown, Ranges: ranges})
	}
	return hits
}
