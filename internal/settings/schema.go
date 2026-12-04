package settings

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/santhosh-tekuri/jsonschema/v6"
	"github.com/santhosh-tekuri/jsonschema/v6/kind"
)

//go:embed schema.json
var schemaJSON []byte

// schema checks every version of the settings: the file on the disk and each
// change from a window.
var schema = compile(schemaJSON)

func compile(doc []byte) *jsonschema.Schema {
	v, err := jsonschema.UnmarshalJSON(bytes.NewReader(doc))
	if err != nil {
		panic(fmt.Sprintf("settings: the schema: %v", err))
	}
	c := jsonschema.NewCompiler()
	if err := c.AddResource("settings.schema.json", v); err != nil {
		panic(fmt.Sprintf("settings: the schema: %v", err))
	}
	return c.MustCompile("settings.schema.json")
}

// read parses settings and checks them against the schema. Its error says
// where each fault is, in words the Operator can act on.
func read(b []byte) (object, error) {
	o, err := parse(b)
	if err != nil {
		return object{}, errors.New(where(b, err))
	}
	v, err := jsonschema.UnmarshalJSON(bytes.NewReader(o.file()))
	if err != nil {
		return object{}, err // parse read the same text
	}
	if err := schema.Validate(v); err != nil {
		var ve *jsonschema.ValidationError
		if errors.As(err, &ve) {
			return object{}, errors.New(strings.Join(leaves(ve, nil), "\n"))
		}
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

// leaves are the faults at the ends of a validation error's tree, one line
// each, such as "at '/layout/size/left': maximum: got 900, want 520". A key
// that the schema refuses is named with what it may be.
func leaves(e *jsonschema.ValidationError, out []string) []string {
	if _, ok := e.ErrorKind.(*kind.PropertyNames); ok {
		// Its causes check the key as a value of its own, at no place.
		own := line(e)
		for _, c := range e.Causes {
			for _, why := range leaves(c, nil) {
				out = append(out, own+": "+why)
			}
		}
		return out
	}
	if len(e.Causes) == 0 {
		return append(out, line(e))
	}
	for _, c := range e.Causes {
		out = leaves(c, out)
	}
	return out
}

// line is one node of the tree without its causes; a fault of the whole
// file names no place.
func line(e *jsonschema.ValidationError) string {
	own := *e
	own.Causes = nil
	return strings.TrimPrefix(own.Error(), "at '': ")
}
