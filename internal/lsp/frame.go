package lsp

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"net/textproto"
	"strconv"
	"strings"
)

// MaxMessage is the largest message relayed either way: a didOpen of the
// largest file the editor opens, escaped as JSON, fits.
const MaxMessage = 32 << 20

// ErrFrame means a message's header is not the LSP base protocol's.
var ErrFrame = errors.New("not an LSP message header")

// ReadMessage reads one message of the LSP base protocol (headers, a blank
// line, then Content-Length bytes) and returns its body.
func ReadMessage(r *bufio.Reader) ([]byte, error) {
	header, err := textproto.NewReader(r).ReadMIMEHeader()
	if err != nil {
		if errors.Is(err, io.EOF) && len(header) == 0 {
			return nil, io.EOF
		}
		return nil, fmt.Errorf("%w: %v", ErrFrame, err)
	}
	size, err := strconv.Atoi(strings.TrimSpace(header.Get("Content-Length")))
	if err != nil || size < 0 {
		return nil, fmt.Errorf("%w: Content-Length %q", ErrFrame, header.Get("Content-Length"))
	}
	if size > MaxMessage {
		return nil, fmt.Errorf("%w: %d bytes is more than %d", ErrFrame, size, MaxMessage)
	}
	body := make([]byte, size)
	if _, err := io.ReadFull(r, body); err != nil {
		return nil, fmt.Errorf("a message of %d bytes ended early: %w", size, err)
	}
	return body, nil
}

// WriteMessage writes body as one message of the LSP base protocol.
func WriteMessage(w io.Writer, body []byte) error {
	if _, err := fmt.Fprintf(w, "Content-Length: %d\r\n\r\n", len(body)); err != nil {
		return err
	}
	_, err := w.Write(body)
	return err
}
