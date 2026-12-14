package agentstate

import "testing"

// The texts are invented; docs/design.md has what the rule was measured on.
func TestQuestionIn(t *testing.T) {
	for _, c := range []struct{ name, text, want string }{
		{"nothing", "", ""},
		{"a plain end", "The shop's cart is fixed, and its tests pass.", ""},
		{"a question at the end", "The cart is fixed.\n\nShall I merge the pull request?", "Shall I merge the pull request?"},
		{"a note after the question", "Which colour do you want, **red** or `blue`?\n\nBoth are in the palette of the shop.", "Which colour do you want, red or blue?"},
		{"the last of several", "Is the shop open?\n\n1. Do you want the small cart?\n2. Do you want the large cart?", "Do you want the large cart?"},
		{"a question in the middle of a line", "Do you want the cart? It costs a day.", "Do you want the cart?"},
		{"on two lines", "Do you want the cart\nor the list?", "Do you want the cart or the list?"},
		{"in bold", "**Shall I start?**", "Shall I start?"},
		{"after a list", "- The cart is done.\n- The list is not.\n\nWhat comes first?", "What comes first?"},

		{"in code", "The page asks `are you sure?` before it deletes a cart.", ""},
		{"in a code block", "It prints this:\n\n```\nGo on? [y/N]\n```\n\nThat is as it was.", ""},
		{"in a code block that does not end", "It prints this:\n\n~~~\nGo on?", ""},
		{"in quotes", "The button says \"Delete the cart?\" now.", ""},
		{"in curly quotes", "The button says “Delete the cart?” now.", ""},
		{"in a quoted line", "The note says:\n\n> Who wrote this?\n\nNobody knows.", ""},
		{"in a table", "| Question | Answer |\n|---|---|\n| Is it fast? | Yes |\n", ""},
		{"in a heading", "## What changed?\n\nThe cart is blue now.", ""},
		{"a question mark in an address", "The page is at https://shop.example/cart?item=3 now.", ""},

		{"a request", "The server needs your password.\n\nTell me when it is installed.", "Tell me when it is installed."},
		{"a request with a word to say", "Say \"go\" and I start with the cart.", "Say \"go\" and I start with the cart."},
		{"a yes that it needs", "I have the plan, and it needs your yes.", "I have the plan, and it needs your yes."},
		{"when you agree", "When you agree, I merge it.", "When you agree, I merge it."},
		{"if you agree", "If you agree, I merge it.", "If you agree, I merge it."},
		{"in the last item", "To finish:\n\n1. Open the shop.\n2. Please send me the number of the cart.", "Please send me the number of the cart."},
		{"a wait", "The merge waits for you.", "The merge waits for you."},

		{"a request far from the end", "Please open the shop first.\n\nThe cart is blue.\n\nThe list is red.\n\nThe page is white.", ""},
		{"a condition", "If the cart fails again, tell me.", ""},
		{"an offer", "Tell me if you want the large cart too.", ""},
		{"what comes later", "You can give me the number later.", ""},
		{"nothing to do", "The cart is merged. It needs your yes only after the sale.", ""},
		{"a wait that is none", "Nothing waits for you.", ""},
		{"at rest after a request", "Please read the page of the cart.\n\nYou have nothing to do now.", ""},
		{"a question before rest", "Shall I merge it?\n\nNothing waits for the answer.", "Shall I merge it?"},
	} {
		if got := QuestionIn(c.text); got != c.want {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
}
