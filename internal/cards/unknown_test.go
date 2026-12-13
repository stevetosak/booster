package cards

import (
	"reflect"
	"testing"
)

// TestKeepUnknown: what a newer booster wrote in a file stays there, and what this
// one knows and leaves out goes.
func TestKeepUnknown(t *testing.T) {
	for name, c := range map[string]struct{ file, read, would, now, want string }{
		"a field": {
			`{"id":"a","title":"T","colour":"red"}`, `{"id":"a","title":"T"}`, `{"id":"a","title":"T"}`, `{"id":"a","goal":"G"}`,
			`{"id":"a","goal":"G","colour":"red"}`,
		},
		"in an element, also when others come before it": {
			`{"notes":[{"written":"1","text":"x","mood":"calm"}]}`, `{"notes":[{"written":"1","text":"x"}]}`, `{"notes":[{"written":"1","text":"x"}]}`, `{"notes":[{"written":"2","text":"new"},{"written":"1","text":"y"}]}`,
			`{"notes":[{"written":"2","text":"new"},{"written":"1","text":"y","mood":"calm"}]}`,
		},
		"one that is known and left out": {
			`{"id":"a","pullRequest":"p","task":{"key":"k","id":"t"}}`, `{"id":"a","pullRequest":"p","task":{"key":"k","id":"t"}}`, `{"id":"a"}`, `{"id":"a","title":"T"}`,
			`{"id":"a","title":"T"}`,
		},
		"how another machine names the same Project": {
			`{"id":"a","project":"pier"}`, `{"id":"a","project":"pier"}`, `{"id":"a"}`, `{"id":"a","title":"T"}`,
			`{"id":"a","title":"T","project":"pier"}`,
		},
		"and of another one": {
			`{"task":{"key":"k","project":"pier","id":"t"}}`, `{"task":{"key":"k","project":"pier","id":"t"}}`, `{"task":{"key":"k","id":"t"}}`, `{"task":{"key":"other","id":"u"}}`,
			`{"task":{"key":"other","id":"u"}}`,
		},
	} {
		was, _ := withRead(parsed([]byte(c.would)), parsed([]byte(c.read))).(map[string]any)
		if got, want := keepUnknown(parsed([]byte(c.file)), was, parsed([]byte(c.now))), parsed([]byte(c.want)); !reflect.DeepEqual(got, want) {
			t.Errorf("%s: %v, want %v", name, got, want)
		}
	}
}
