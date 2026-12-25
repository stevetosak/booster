---
title: "booster: supervised work"
description: "How the Operator writes code themselves with an agent beside them: the scope and its parts in the session, two keys and a helper beside the code in the editor, what the agent does and what it leaves alone, the smallest first version, how to tell that it is used, and what was rejected."
type: design
status: active
topics: [ide, agents, learning]
---

booster has two ways to work. In the autonomous one an agent takes a Task and
brings back a result. In the supervised one the Operator writes the code and an
agent helps, so that at the end they know the code and could write the next
piece like it alone. A topic that they know goes to the autonomous way: that is
what automation is for. Supervised work is therefore chosen by what the Operator
does not know yet, not by its size or its risk, and it is a small part of all
code.

The design comes from a trial on real work (2026-12-18), with nothing built for
it: the Operator wrote temporary shells for booster in Go, with an agent in a
session beside the code room. The helper is drawn in
[`design/mockup/supervised.html`](../design/mockup/supervised.html).

## In the session: the scope and its parts

The work begins in a session, in words. The Operator says what must happen and
which parts it needs, with no code and no need to be complete. The agent does
not answer with a plan of its own. It shows where each part belongs, what exists
already and what is new, and asks about what is missing, one question at a time.
In the trial this was where the Operator's two best decisions came from, both
against the agent's advice.

The result is a short list of **parts**. Each has an intent, one sentence on
what it is for, its place in the code, and who writes it. A part on a topic that
the Operator knows is the agent's to write, so one piece of work can be both
supervised and autonomous.

The broad picture always comes first. The trial's first attempt, a fault deep in
the session host, began at two functions and went down from there; more and more
detail did not help, because the top was missing.

## In the editor: two keys

Once the logic is to be written, the Operator stays in the editor. The agent is
silent there until a key calls it. An agent that reacts to each save would talk
about half-written code, and the editor saves on its own.

| Key | What it says | What the agent does |
|---|---|---|
| Ctrl+Enter | this part is finished | reads the change, adds its test, the comments and the format, runs the test and answers |
| Ctrl+Shift+Y | a question about where the Operator is | answers it, and changes nothing |

Both go to the session in which the parts were agreed, since it knows the scope
and where the Operator was stuck before. Where the work has no such session, they
go to the main session of the Project's kalfa Agent. A session that works or
waits gets the key as its next turn, and the popup says so. The editor never
waits: the Operator writes on, and the answer comes when it is ready.

A part that is right is committed, and the answer names the next part with its
intent, at the place where it begins.

## What a question carries

A question is always about the line that the Operator is on. Nothing has to be
selected, and an empty question asks what the line does; a selection, when there
is one, takes the line's place. The agent looks at the line first, then at the
function or type around it, then at the rest.

What the Operator did just before can go with it: what they wrote since the last
question, the definitions and files that they opened, the errors on the line and
what they asked. It tells the agent why the question comes now. Someone who just
read the definition of `Tracker.Program` asks another thing about `onProgram` than
someone who never saw it. Lines that were only passed are left out, since they say
nothing. All of this is a hint and not the question. The window keeps it in memory,
sends it only with a key, and the popup shows it before it is sent.

## The helper

The agent has a face in the editor: a prompt sign, a dot and a line, which look like
a winking eye, an open eye and a mouth. They were booster's icon before the jellyfish
([the logo](design.md#the-logo-and-the-opening)). It sits at the end of the
Operator's line and goes with them. It moves when the line changes and not while they
type, says nothing on its own, and a setting turns it off.

Its face and one colour say what goes on, so that a look is enough: it follows,
listens, thinks, found that something is missing, or is glad that a part is done.
Missing is a raised brow and not a sad face, since it is no reproach.

An answer comes out of it as a popup, a bubble with its sharp corner towards the
helper and a line between the two. It stands in the space to the right of the
code. In an editor of 150 columns that space is there at 88% of the places in
booster's Go code and at 59% in its frontend; where it is not, the popup opens
below the line. While the agent thinks, and until the popup is closed, the helper
stays at the line that they talk about and the Operator can write elsewhere; then
it comes back to them.

The popup moves by drag when it hides something. The helper and the line stay with
the code when the popup moves, the code scrolls or lines come in above; out of
view, the helper waits at the edge and the line is dashed. The popup begins with
two or three lines, and More opens the rest. Esc closes it. How far it fades while
the Operator writes is to be tried in the mockup first.

## What the agent does, and what it leaves alone

The Operator writes the logic. The agent writes the comments, the tests, the
format and the commits, and takes out what the editor's completion put in by
mistake.

Help begins small and grows only when the Operator asks: first the intent and
the place, then a similar place in the same code base, then the structure (the
types and the signatures with empty bodies), and the lines last. So the Operator
makes the structure themselves when they want to. Each part brings at most one
new idea of the language, explained before it is needed, and the agent says
where it differs from a language that the Operator knows: most mistakes of the
trial were habits of another language, not faults in the logic.

What the agent says about the code it proves by a run where it can, since in the
trial four of its own statements turned out to be wrong.

There is no quiz and no profile. The proof that a topic is known is the next part
of the same kind, written with no more than its intent. Whether that is so is the
Operator's to say; a feeling of knowing it is a weak sign.

## The first version

1. **A skill for the agent** with the rules above. It needs nothing from booster
   and can be used at once. Built on 2026-12-18 in this repository, and moved on
   2026-12-20 to the Operator's Personal layer of kalfa as the skill rule
   `supervised`, so that Claude Code finds it in every repository and on every
   machine, with booster's code room or another editor. The Operator says that
   they want to write the code themselves, or types `/supervised`. Where the
   skill and this page differ, the page is right.
2. **The two keys**, which type a prompt into the session with the file, the line
   and what is around it.
3. **The helper and its popup**, filled by a command of booster that the agent runs
   with a file, a line, a mood and a text.
4. **What a person who writes code needs**: a new file in Files, and Go's format
   on a save of the Operator's. The code room has neither, as it was made for code
   that agents write.

Left for later: what the Operator did before as a part of the question, a list of
the parts in a view of its own, the popup's fade as a setting, and every language
but Go. Ask about code stays as it is until the popup
has taken its place, and then goes with its fresh agent.

## How to tell that it is used

Since the skill went to every repository, supervised work is not only booster's
cards. At the end of each one the agent notes what the work was, which step of
help each part needed, whether it was merged, and what helped or got in the way
in the Operator's words, as a finding of kalfa's memory about the method.
Two weeks after 2026-12-20 these notes say whether it is used: when the Operator
chose it on their own for at least two pieces of work that were merged, in any
repository. They also say on which work it helps and on which it gets in the way,
which shapes the steps after the skill. It teaches when a later part of a kind
that they wrote before needed less help. If fewer than two pieces of work came
through it, nothing more is built, and the question is why.

Once the keys are built, the core's log says how often each was pressed and on
which work, and the keys are used when the Operator asked more questions from the
editor than in the terminal.

An earlier tool with the same aim was built to the end and then not used on real
work. So the first version is small, and each of its steps is tried on a card
that is wanted anyway.

## Rejected

- **A tree of intents to read after the agent wrote the code**, the first idea,
  tried on pull requests 86 and 98. It is good for finding one's way (45 files
  became 13 sentences), but two runs over nearly the same change gave two
  different trees, it did not name a line that was missing, and reading an
  explanation teaches little by itself.
- **The agent writes the body and the Operator the signature.** It leaves out the
  part that teaches.
- **An agent that speaks on its own**, at each save or pause.
- **A fresh agent for each question**, as in Ask about code today: it knows
  neither the scope nor what was said before.
- **Always the main session.** Often the work was not planned there, and its other
  work makes a question wait.
- **A popup with no helper**, the first drawing: it was plain and did not show who
  speaks or what goes on.
- **The answer under the line**, which pushes the code apart, and **in a side
  panel**, which takes the eye off the line.
- **Polished help as the goal.** In a trial with 275 students a tutor with hints
  gave better results and less frustration, and
  [no more understanding](https://www.edtech.tum.de/?p=3520). The Operator tries
  first, and help is one key away.

## What is not known

The trial was one session on a card that the Operator liked, and it shows nothing
yet about what stays learned. How long a check takes in a session with a long
conversation was not measured; when it is too long to stay in the flow, a smaller
model or a fork of the session is the first thing to try.
