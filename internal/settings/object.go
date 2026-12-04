package settings

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"slices"
)

// object is a JSON object whose keys keep their order and whose values stay
// as written, so that a change of one key leaves the others as they were.
type object struct {
	keys   []string
	values map[string]json.RawMessage
}

var errNotObject = errors.New("the settings are not a JSON object")

// parse reads a JSON object; a file of only blank space is an empty one. A
// key that comes twice keeps its first place and its last value.
func parse(b []byte) (object, error) {
	o := object{values: map[string]json.RawMessage{}}
	if len(bytes.TrimSpace(b)) == 0 {
		return o, nil
	}
	dec := json.NewDecoder(bytes.NewReader(b))
	if t, err := dec.Token(); err != nil {
		return object{}, err
	} else if t != json.Delim('{') {
		return object{}, errNotObject
	}
	for dec.More() {
		t, err := dec.Token()
		if err != nil {
			return object{}, err
		}
		key := t.(string) // an object's key is always a string
		var v json.RawMessage
		if err := dec.Decode(&v); err != nil {
			return object{}, err
		}
		if _, ok := o.values[key]; !ok {
			o.keys = append(o.keys, key)
		}
		o.values[key] = v
	}
	if _, err := dec.Token(); err != nil { // the closing brace
		return object{}, err
	}
	if _, err := dec.Token(); err != io.EOF {
		return object{}, fmt.Errorf("%w: text follows its end", errNotObject)
	}
	return o, nil
}

// with is the object with key set to v: in its place when it is there, at
// the end when it is new.
func (o object) with(key string, v json.RawMessage) object {
	next := object{keys: slices.Clone(o.keys), values: map[string]json.RawMessage{}}
	for k, old := range o.values {
		next.values[k] = old
	}
	if _, ok := next.values[key]; !ok {
		next.keys = append(next.keys, key)
	}
	next.values[key] = v
	return next
}

// without is the object without key.
func (o object) without(key string) object {
	next := object{values: map[string]json.RawMessage{}}
	for _, k := range o.keys {
		if k != key {
			next.keys = append(next.keys, k)
			next.values[k] = o.values[k]
		}
	}
	return next
}

// file is the object as the settings file holds it: indented by two spaces,
// with a newline at the end.
func (o object) file() []byte {
	if len(o.keys) == 0 {
		return []byte("{}\n")
	}
	var b bytes.Buffer
	b.WriteString("{\n")
	for i, k := range o.keys {
		name, _ := json.Marshal(k)
		b.WriteString("  ")
		b.Write(name)
		b.WriteString(": ")
		_ = json.Indent(&b, o.values[k], "  ", "  ") // each value was read as valid JSON
		if i < len(o.keys)-1 {
			b.WriteByte(',')
		}
		b.WriteByte('\n')
	}
	b.WriteString("}\n")
	return b.Bytes()
}

// compact is the object on one line, as a window gets it.
func (o object) compact() json.RawMessage {
	var b bytes.Buffer
	_ = json.Compact(&b, o.file())
	return b.Bytes()
}
