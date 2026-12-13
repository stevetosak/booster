package cards

import "cmp"

// The order of Ready. Each card has a rank, a number between those of the cards
// beside it, so that a card that moves changes its own file and no other one.

// compareReady is the order in which the cards of Ready start. Two that got the
// same rank on two machines stand in the order of their yes.
func compareReady(a, b Card) int {
	if c := cmp.Compare(a.Rank, b.Rank); c != 0 {
		return c
	}
	if a.Approved != nil && b.Approved != nil {
		if c := a.Approved.Compare(*b.Approved); c != 0 {
			return c
		}
	}
	return cmp.Compare(a.ID, b.ID)
}

// rankReady gives the cards of Ready ranks in the order in which they stand in
// list. Those that stand right keep theirs.
func rankReady(list []Card) {
	var ready []*Card
	for i := range list {
		if list[i].Column == Ready {
			ready = append(ready, &list[i])
		} else {
			list[i].Rank = 0
		}
	}
	stay := inOrder(ready)
	for i := 0; i < len(ready); i++ {
		if stay[i] {
			continue
		}
		end := i
		for end < len(ready) && !stay[end] {
			end++
		}
		if !rankBetween(ready, i, end) { // no number is left between the two
			for j := i; j < len(ready); j++ {
				stay[j] = false
			}
			rankBetween(ready, i, len(ready))
			return
		}
		i = end
	}
}

// inOrder says which cards can stay as they are: the most that stand in the order
// of their ranks already.
func inOrder(ready []*Card) []bool {
	best, from := make([]int, len(ready)), make([]int, len(ready))
	last := -1
	for i, c := range ready {
		from[i] = -1
		if c.Rank == 0 { // it comes to Ready now
			continue
		}
		best[i] = 1
		for j := range i {
			if best[j] >= best[i] && compareReady(*ready[j], *c) < 0 {
				best[i], from[i] = best[j]+1, j
			}
		}
		if last < 0 || best[i] > best[last] {
			last = i
		}
	}
	stay := make([]bool, len(ready))
	for ; last >= 0; last = from[last] {
		stay[last] = true
	}
	return stay
}

// rankBetween ranks the cards from i to end, between the ones beside them; false
// when there is no room. Every rank is above 0, which says that a card has none.
func rankBetween(ready []*Card, i, end int) bool {
	low, step := 0.0, 1.0
	if i > 0 {
		low = ready[i-1].Rank
	}
	if end < len(ready) {
		step = (ready[end].Rank - low) / float64(end-i+1)
	}
	rank := func(k int) float64 { return low + step*float64(k-i+1) }
	for k := i; k < end; k++ {
		if rank(k) <= rank(k-1) || end < len(ready) && rank(k) >= ready[end].Rank {
			return false
		}
	}
	for k := i; k < end; k++ {
		ready[k].Rank = rank(k)
	}
	return true
}
