package cards

import (
	"fmt"
	"math/rand/v2"
	"slices"
	"testing"
)

func readyCards(ranks ...float64) []Card {
	out := make([]Card, len(ranks))
	for i, r := range ranks {
		out[i] = Card{ID: fmt.Sprintf("c%d", i), Column: Ready, Rank: r}
	}
	return out
}

// TestAMoveWritesOneCard: the ranks say the order, and of the cards that stood
// right none gets another one.
func TestAMoveWritesOneCard(t *testing.T) {
	for name, c := range map[string]struct {
		ranks   []float64
		changed int
	}{
		"all are new":             {[]float64{0, 0, 0}, 3},
		"they stand right":        {[]float64{1, 2, 3}, 0},
		"one comes to the foot":   {[]float64{1, 2, 0}, 1},
		"one comes to the top":    {[]float64{0, 1, 2}, 1},
		"the last goes to top":    {[]float64{4, 1, 2, 3}, 1},
		"the first goes to foot":  {[]float64{2, 3, 4, 1}, 1},
		"one goes to the middle":  {[]float64{1, 4, 2, 3}, 1},
		"two come to the middle":  {[]float64{1, 0, 0, 2}, 2},
		"a tie of two machines":   {[]float64{1, 1, 2}, 0},
		"between those of a tie":  {[]float64{1, 0, 1}, 2},
		"nothing stands in Ready": {nil, 0},
	} {
		list := readyCards(c.ranks...)
		was := slices.Clone(list)
		rankReady(list)
		if !slices.IsSortedFunc(list, compareReady) {
			t.Errorf("%s: the ranks %v do not say the order", name, list)
		}
		changed := 0
		for i := range list {
			if list[i].Rank <= 0 {
				t.Errorf("%s: a card of Ready has the rank %v", name, list[i].Rank)
			}
			if list[i].Rank != was[i].Rank {
				changed++
			}
		}
		if changed != c.changed {
			t.Errorf("%s: %d cards got another rank, want %d", name, changed, c.changed)
		}
	}
}

// TestRanksNeverRunOut: cards that always go to the same place between two others
// find one, and no rank is there twice.
func TestRanksNeverRunOut(t *testing.T) {
	list := readyCards(0, 0, 0, 0, 0)
	rankReady(list)
	for i := range 5000 {
		from, to := rand.IntN(len(list)), rand.IntN(len(list))
		if i < 2000 {
			from, to = len(list)-1, 1
		}
		c := list[from]
		list = slices.Insert(slices.Delete(list, from, from+1), to, c)
		rankReady(list)
		for k := 1; k < len(list); k++ {
			if list[k-1].Rank >= list[k].Rank {
				t.Fatalf("after %d moves the ranks are %v", i+1, list)
			}
		}
	}
}
