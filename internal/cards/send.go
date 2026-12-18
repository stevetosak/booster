package cards

import (
	"fmt"
	"slices"
	"strings"
)

// Send gives open cards to deliver, all in one and in the order of ids, and
// closes them as sent to the session that deliver answers. It is all of them or
// none: a card that is gone or closed refuses the rest, and a failed delivery
// leaves every one open, to be sent again.
func (s *Store) Send(ids []string, deliver func([]Card) (Session, error)) ([]Card, error) {
	s.sending.Lock()
	defer s.sending.Unlock()
	list, err := s.toSend(ids)
	if err != nil {
		return nil, err
	}
	to, err := deliver(list)
	if err != nil {
		return nil, err
	}
	sent := Closed{How: Sent, At: s.now(), Session: &to}
	for i := range list {
		list[i].close(sent)
	}
	return list, s.change(Operator, func(st *state) error {
		for _, id := range ids {
			// One that was deleted while it went out stays so; the agent has it.
			if i := indexOf(st.board, id); i >= 0 {
				st.board[i].close(sent)
			}
		}
		return nil
	})
}

// toSend gives the cards of ids in that order, when each one is open.
func (s *Store) toSend(ids []string) ([]Card, error) {
	if len(ids) == 0 {
		return nil, fmt.Errorf("%w: none was named", ErrInvalid)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	list := make([]Card, 0, len(ids))
	for i, id := range ids {
		if slices.Contains(ids[:i], id) {
			return nil, fmt.Errorf("%w: %q is named twice", ErrInvalid, id)
		}
		c, err := s.state.open(id)
		if err != nil && len(ids) > 1 {
			return nil, fmt.Errorf("none of the %d cards went out, since one of them cannot: %w", len(ids), err)
		}
		if err != nil {
			return nil, err
		}
		list = append(list, c.clone())
	}
	return list, nil
}

// Prompt is one card, or several in their order, as an agent session gets them:
// the Operator's words, and under them what the card says beside these. The
// frame tells the agent where each one comes from, and it begins with a letter,
// so that no agent reads a first prompt as an option, a file or one of its
// commands.
func Prompt(list ...Card) string {
	if len(list) == 1 && len(list[0].Notes) == 0 {
		return "A card of booster's Board, written with kalfa:\n\n" + list[0].words()
	}
	if len(list) == 1 {
		return "The Operator's note, written in booster" + list[0].whileShowing(" ") + ":\n\n" + list[0].words()
	}
	parts := []string{fmt.Sprintf("The Operator's %d notes, written in booster.", len(list))}
	for i, c := range list {
		parts = append(parts, fmt.Sprintf("Note %d of %d, for the Project %s%s:", i+1, len(list), c.Project, c.whileShowing(", written ")), c.words())
	}
	return strings.Join(parts, "\n\n")
}

// whileShowing says what the window showed, after a joint; "" where that is not
// known.
func (c Card) whileShowing(joint string) string {
	if shown := c.newest().Context; shown != "" {
		return joint + "while the window showed " + shown
	}
	return ""
}

// words are the Operator's, with the title, the goal and the Done when of the
// card where it has them.
func (c Card) words() string {
	text := c.text()
	if len(c.Notes) == 0 {
		text = c.Title
	}
	var says []string
	for _, f := range []struct{ name, value string }{{"Title", c.Title}, {"Goal", c.Goal}, {"Done when", c.DoneWhen}, {"Text", c.Body}, {"Not before", c.Condition}} {
		if f.value != "" && f.value != text { // a card can be a title alone
			says = append(says, f.name+": "+f.value)
		}
	}
	if len(says) == 0 {
		return text
	}
	return text + "\n\nIts card on booster's Board says:\n" + strings.Join(says, "\n")
}
