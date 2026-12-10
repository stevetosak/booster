package settings

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/stevetosak/booster/internal/schema"
)

//go:embed schema.json
var schemaJSON []byte

// checker checks every version of the settings: the file on the disk and
// each change from a window.
var checker = schema.MustCompile("settings.schema.json", schemaJSON)

// read parses settings and checks them against the schema. Its error says
// where each fault is, in words the Operator can act on.
func read(b []byte) (object, error) {
	o, err := parse(b)
	if err != nil {
		return object{}, errors.New(where(b, err))
	}
	if err := checker.Check(o.file()); err != nil {
		return object{}, err
	}
	return o, nil
}

// where names the line and the column of a syntax error.
func where(b []byte, err error) string {
	var se *json.SyntaxError
	if !errors.As(err, &se) {
		return err.Error()
	}
	// The decoder's offset is where its value began; Unmarshal's is just
	// after the byte at fault.
	if uerr := json.Unmarshal(b, new(any)); errors.As(uerr, &se) {
		err = uerr
	}
	at := min(max(int(se.Offset)-1, 0), len(b))
	line := bytes.Count(b[:at], []byte("\n")) + 1
	col := at - bytes.LastIndexByte(b[:at], '\n')
	return fmt.Sprintf("line %d, column %d: %v", line, col, err)
}

// Schema is the settings' schema, for a window that draws the settings and
// for an editor's completion.
func Schema() []byte { return schemaJSON }

// defaults are the values that the schema gives the settings it names.
var defaults = defaultsOf(schemaJSON)

func defaultsOf(doc []byte) map[string]json.RawMessage {
	var s struct {
		Properties map[string]struct {
			Default json.RawMessage `json:"default"`
		} `json:"properties"`
	}
	if err := json.Unmarshal(doc, &s); err != nil {
		panic(fmt.Sprintf("settings: the schema: %v", err))
	}
	out := map[string]json.RawMessage{}
	for key, p := range s.Properties {
		if p.Default != nil {
			out[key] = p.Default
		}
	}
	return out
}
