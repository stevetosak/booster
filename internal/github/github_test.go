package github

import "testing"

func TestParseTakesTheWaysToNameARepository(t *testing.T) {
	for text, want := range map[string]string{
		"sailor/pier": "sailor/pier", "Sailor/Pier.git": "Sailor/Pier", "github.com/sailor/pier/": "sailor/pier",
		"https://github.com/sailor/pier": "sailor/pier", "https://github.com/sailor/pier.git": "sailor/pier", "git@github.com:sailor/pier.git": "sailor/pier", "ssh://git@github.com/sailor/pier.git": "sailor/pier",
	} {
		if owner, name, err := Parse(text); err != nil || owner+"/"+name != want {
			t.Errorf("Parse(%q) = %s/%s, %v", text, owner, name, err)
		}
	}
	for _, text := range []string{"", "pier", "~/code/pier", "/code/pier", "-x/pier", "sailor/--public", "sailor/..", "sailor/pier; rm", "https://codeberg.org/sailor/pier", "https://github.com/sailor", "https://github.com/sailor/pier/tree/main", "file:///sailor/pier"} {
		if owner, name, err := Parse(text); err == nil {
			t.Errorf("Parse(%q) = %s/%s", text, owner, name)
		}
	}
}

func TestNameFor(t *testing.T) {
	for folder, want := range map[string]string{"pier": "pier", "My Boat": "My-Boat", ".dotfiles": "dotfiles", "луѓе": "", "a & b": "a-b", "-x-": "x"} {
		if got := NameFor(folder); got != want {
			t.Errorf("NameFor(%q) = %q, want %q", folder, got, want)
		}
	}
}
