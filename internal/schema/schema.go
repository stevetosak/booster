// Package schema checks JSON against a JSON Schema and says each fault in a
// line the Operator can act on: where it is and what the schema wants there.
package schema

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/santhosh-tekuri/jsonschema/v6"
	"github.com/santhosh-tekuri/jsonschema/v6/kind"
)

// Schema is a compiled schema and its document.
type Schema struct {
	doc      []byte
	compiled *jsonschema.Schema
}

// base makes a schema's name an absolute URL. The library takes any other name
// for a file of the working folder, and fails where that folder's path is no
// URL as it stands, such as one with a space (jsonschema v6.0.3).
const base = "booster:///"

// MustCompile compiles a schema that ships with booster; a fault in it is a
// fault of the build.
func MustCompile(name string, doc []byte) *Schema {
	v, err := jsonschema.UnmarshalJSON(bytes.NewReader(doc))
	if err != nil {
		panic(fmt.Sprintf("schema %s: %v", name, err))
	}
	c := jsonschema.NewCompiler()
	if err := c.AddResource(base+name, v); err != nil {
		panic(fmt.Sprintf("schema %s: %v", name, err))
	}
	return &Schema{doc: doc, compiled: c.MustCompile(base + name)}
}

// Doc is the schema's document.
func (s *Schema) Doc() []byte { return s.doc }

// Check checks JSON text that parses. Its error has one line per fault, in a
// fixed order, such as "at '/layout/size/left': maximum: got 900, want 520".
func (s *Schema) Check(b []byte) error {
	v, err := jsonschema.UnmarshalJSON(bytes.NewReader(b))
	if err != nil {
		return err
	}
	err = s.compiled.Validate(v)
	var ve *jsonschema.ValidationError
	if !errors.As(err, &ve) {
		return err
	}
	lines := s.leaves(ve, nil)
	slices.Sort(lines) // the library's order changes from run to run
	return errors.New(strings.Join(lines, "\n"))
}

// leaves are the faults at the ends of a validation error's tree. A key that
// the schema refuses is named with what it may be.
//
// A schema names its keys under properties, not with propertyNames: the
// library's propertyNames fault shares its place with the next key's and
// names that key's place (jsonschema v6.0.3).
func (s *Schema) leaves(e *jsonschema.ValidationError, out []string) []string {
	if len(e.Causes) > 0 {
		for _, c := range e.Causes {
			out = s.leaves(c, out)
		}
		return out
	}
	if _, ok := e.ErrorKind.(*kind.AdditionalProperties); ok {
		if keys := s.keysAt(e.SchemaURL); len(keys) > 0 {
			return append(out, line(e)+"; a key here is one of '"+strings.Join(keys, "', '")+"'")
		}
	}
	return append(out, line(e))
}

// keysAt are the keys that the schema at url names, in their order.
func (s *Schema) keysAt(url string) []string {
	_, pointer, _ := strings.Cut(url, "#")
	node := json.RawMessage(s.doc)
	for _, token := range strings.Split(pointer, "/")[1:] {
		var o map[string]json.RawMessage
		if json.Unmarshal(node, &o) != nil {
			return nil
		}
		node = o[strings.NewReplacer("~1", "/", "~0", "~").Replace(token)]
	}
	var o map[string]json.RawMessage
	if json.Unmarshal(node, &o) != nil {
		return nil
	}
	return keys(o["properties"])
}

// keys are an object's keys in their order; nil for what is not an object.
func keys(b []byte) []string {
	dec := json.NewDecoder(bytes.NewReader(b))
	if t, err := dec.Token(); err != nil || t != json.Delim('{') {
		return nil
	}
	var out []string
	for dec.More() {
		t, err := dec.Token()
		if err != nil {
			return nil
		}
		out = append(out, t.(string))
		var skip json.RawMessage
		if dec.Decode(&skip) != nil {
			return nil
		}
	}
	return out
}

// line is one node of the tree without its causes; a fault of the whole
// document names no place.
func line(e *jsonschema.ValidationError) string {
	own := *e
	own.Causes = nil
	return strings.TrimPrefix(own.Error(), "at '': ")
}
