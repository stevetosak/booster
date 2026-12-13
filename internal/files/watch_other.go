//go:build !darwin

package files

// watchCost is what the watch of a folder takes from watchBudget: inotify has
// one watch for a folder, whatever is in it, and its limit is far off.
func watchCost(string) int { return 0 }

func watchBudget() int { return 0 }
