---
title: "booster: the design of the window"
description: "The places of booster's full window (the Board of every Project, a Project with its agents' room and code room), how an agent asks for attention, the look as a tosak theme, the keys, and what the core needs for it."
type: design
status: active
topics: [ide, ui]
---

The window is built for the Operator's day: most of the time agents work in
several Projects at once, and the Operator moves between watching them,
answering them and reading their code. The design was shaped in three rounds
of a clickable mockup with the Operator (2026-12-01 and 2026-12-02); the
mockup in [`design/mockup/`](../design/mockup/index.html) is the reference for
everything this page names, and
[`frontend/src/theme/tokens.css`](../frontend/src/theme/tokens.css), which the
mockup and the page share, holds the values of the theme. It shows real material: the Operator's Projects, booster's own
sessions, Tasks and notes.

## The places

The window opens on the **Board of every Project**, which answers two
questions at a glance: what is being worked on now, and where each Project
stands. **Now** shows the live work as tiles, one per session that works or
waits: its Project (or its folder, for a session in Folders), its Task and
the Task's last Section (what was done last), or for a waiting agent what it
asks; the waiting ones come first.
Below, each Project with open work has a block with one line per Plan: its
title, a meter of done steps, and its Task with its state and when it was
last worked on, or "no Task". Plans with a Task come first, by when the Task
was last worked on, then active Plans with no Task; a block shows at most five
lines and folds the rest, and proposed Plans fold under a count unless they
are all the Project has. The deferred count sits on the Project's line, and
Projects with nothing open share one line at the foot. The Project the Operator came from
comes first and is marked; the others keep the rail's order. A filter narrows
the Board, and "Read again" forces a new read from kalfa past the core's 60 s
cache. A click on a Task goes to its session, or starts one in its worktree.

The Operator's **notes** sit in a pane of their own at the right of the Board
page, apart from kalfa's items: the current Project first, each note with its
text, when it was written and what the window showed then, and its two ways
out, Send to a session and New session. Sent notes fold under a count. The
pane folds sideways to a strip with the count of open notes, and the window
opens with it folded, so the Board has the full width until the Operator
wants the notes.

On the left, the **Project rail** lists the Board as its first row and then
every Project in the Operator's own order: a row moves by drag, or by
Alt+Shift+Up and Down when it has the focus, and a new Project goes to the
end. Rows never move by themselves. Each row carries one mark, the strongest
agent state of the Project, and a count of its open notes. Switch Project and
the Board keep the same order, so there is one order to learn. A + in the
rail's header, a last row of Switch Project and a command of Search Everywhere
open **Add a Project**: a path field with New session's folder completion and,
under it, a line that says what Enter does, from the core's plan before
anything changes (add the repository, make a repository, make the folder and a
repository, or open the Project the folder is in, or why it cannot be one).
The new Project opens with New session under its +.

Below the Projects, under a rule, the last row is **Folders**: the sessions
whose folder is in no Project, for work that belongs to no code base (an
upgrade of the laptop, a look into a folder). Its tabs name their folder, and
it has the agents' room only, since it has no worktree to read. Its New
session asks for the folder, completed as it is typed and with the folders
used before; a folder that holds a repository offers to become a Project.

A **Project** fills the window with one of its two rooms, one key apart:

- The **agents' room** shows the Project's sessions as tabs (state mark, name,
  close) and the selected session's terminal. A tab is renamed in place (a
  double click or Ctrl+Shift+R), and a right click opens its menu: Rename,
  Close, Close others, and a new session in the same checkout. New session
  (Ctrl+Shift+T or the + after the tabs) is a menu that drops from the +,
  with nothing dimmed, since the tabs above it already name the sessions and
  their branches: the checkouts as chips, the one on the screen first, then
  what runs (Claude Code, pi or a shell), each with how many of its sessions
  run in that checkout; a digit starts it at once, so the usual start is
  Ctrl+Shift+T and 1. In Folders a folder field takes the chips' place, and
  where no + shows (the Board, the code room) the menu stands at the top with
  its title. It was chosen from four variants
  ([`design/mockup/new-session.html`](../design/mockup/new-session.html)).
  A button at the end of the tab strip counts the worktree's changes ("4
  files +26 -6") and opens their review in the code room. The rail stays
  open here by default.
- The **code room** shows open files as tabs and the editor with its
  breadcrumb. Files and Changes are its tool windows. Changes runs from where
  the checkout's branch left main to the disk, untracked files included (the
  main checkout: what is not committed), and names the agent sessions of the
  checkout ("since main, by the session …"), not one per file: the core
  cannot tell which agent wrote a line. A file of Changes opens in review, a
  mode of its own tab rather than a second tab, so a file has one text, one
  autosave and one conflict bar: a split diff of the base against the disk,
  read-only so that a stray key is never saved unseen, with F7 and Shift+F7
  between changes and on to the next file, and F4 to the file's editor at the
  same line, as JetBrains' Jump to Source. Reviews share one preview tab, as
  in VS Code: the next review takes it until the file is edited or the tab is
  kept with a double click. A changed line gets a light band, its
  changed words a stronger ground and a bar beside its number, and the lines
  no change touches recede, so the eye goes to the change while the syntax
  stays readable. A file new or removed since the base shows its one side
  alone, every line marked, rather than a split against one empty line.
  Ctrl+Shift+Y asks about its selected lines, as in the editor.
  The editor edits and saves; a file that an agent changes on disk reloads
  in its tab, unless the tab holds unsaved edits, which it then marks.
  Go to definition, usages, hover, highlights, errors, completion and the
  Symbols of Search Everywhere come from language servers (gopls and
  typescript-language-server first), one per checkout and language. A server
  starts with the first file of its language, or with a search of Symbols,
  and ends ten minutes after the last such tab closes. Only the reading
  features are on: nothing lets a server edit files (rename, code actions,
  formatting), since the agents write the code. A definition outside the
  checkout, in the module cache or the standard library, opens in a
  read-only tab that the same server follows. The usages of a symbol show
  in find in files' popup, its list and its preview. Back and forward walk
  the checkout's jumps, to a definition, a usage, a hit or another file, as
  the cursor was when it left.

The room switch in the middle of the top bar carries what the other room
holds: the Agents side shows how many agents wait, the Code side how many
files changed. The rest of the top bar is the Project widget (Switch
Project), the branch, Search, Note and a chip that counts the waiting agents
and goes to the next one. The status bar names the branch and folder, the
cursor, language and language server in the code room, and the counts of
working and waiting agents. A server that is not installed shows so, and a
click copies the command that installs it; one that ended shows why, and the
next file of its language starts it again.

Tool windows sit on the edges, as in JetBrains: Projects, Files and Changes
on the left stripe, Ask about code on the right. Each side panel folds
sideways to its edge. Overlays open over any
place: **Search Everywhere** (Projects, Files, Symbols, Sessions, Notes,
Actions), **Switch Project**, **Recent** (sessions and files together, with a
Changed view) and the **note box**. Search Everywhere's Files are those of the
checkout on the screen, so the Board and Folders have none, and every group
matches with VS Code's fuzzyScorer, which the editor's packages carry.
Symbols are the checkout's own, from its language servers; they show only in
their own tab, since a search starts the servers it asks. The
Changed view is what the agents touched last: the changed files of every
checkout with a session, newest first. **Find in files** is a popup as in
JetBrains: the text with Match case, Words, Regex and a file mask, the hits as
file and line with the match marked, and a preview of the selected one; Enter
opens the file at the match, and the next Ctrl+Shift+F shows the last search.

**Ask about code** answers in a drawer on the right of the code room.
Ctrl+Shift+Y on a selection opens it with the selected code as a quote: a
selection inside one line as it is, more lines whole. booster runs headless
Claude Code (`claude -p --restricted`) in the checkout with Read, Grep, Glob
and Claude Code's own read-only commands (read-only git among them), Opus at
medium effort, and streams the answer into the drawer as markdown, with what
it reads while it works. A checkout has one thread, which the core keeps: a
follow-up goes on in the same run, the run ends ten minutes after its last
answer or at Stop, and a later follow-up resumes the conversation; a new
quote starts a new thread. The run is not an Agent session: it has no tab and
no mark, and the sessions that work in the checkout are not touched. An
answer is kept as a note, or sent to an agent of the checkout as a draft in
its prompt, without Enter, and the window then shows that agent's tab.

Rejected on the way: a Projects home of live blocks with terminal previews
(too much per Project, "unintuitive and cluttered"), Project tabs on top like
Herdr workspaces, the Board and the notes as tool windows hidden on a stripe,
the notes as a Board column, and find in files as a tool window or as a popup
that pins to one. For search: every Project's files in Search Everywhere
(after the current one's), and Recent's Changed view cut to the shown
checkout. For the Board itself: a table with Tasks and Plans in separate
columns (a Task's Plan did not show), a card per Project with the Tasks under
their Plans (clear, but tall), and every Task by when it was last worked on
(Plans only as a fold).

## Attention

An agent's state has one shape and one colour wherever it shows: on the rail,
the tabs, the Board, Search and the status bar.

| State | Mark | Colour |
|---|---|---|
| Working | a dot that breathes slowly | sky cyan, hue 215 |
| Waiting for the Operator | a larger dot with a halo | amber, hue 78 |
| Idle | a dot | grey |
| Shell | a ring | grey |

Amber is the one state that asks the Operator to act, so nothing else in the
window is amber. Working has a calm colour of its own because agents work most
of the day: in the tosak magenta it would sit on many rows at once and look
like the current place. Magenta marks only where the Operator is (the current
rail row, the pressed room, the selected tab, the focus) and the one primary
action of a panel. Ctrl+Shift+J goes to the next waiting agent from anywhere,
and the core's notifications cover the window when it is closed or not in
focus.

## The look

booster is a tosak application with its own theme: it takes the role names
of the tosak design system (`tosak-net/packages/design`) and gives them dark
values. The ground keeps tosak's studio hue (250); the accent is tosak's
magenta (354), lifted for a dark ground. The interface is set in Rethink Sans
and code in JetBrains Mono. The window is dark only.

| Token | Meaning |
|---|---|
| `paper-deep` | the agents' room and the Board, one step darker than the code room, so the room shows at the edge of the eye |
| `paper` to `paper-4` | the code room, then raised surfaces, hover and the selected row |
| `ink`, `ink-2`, `muted`, `faint` | text, from the main line to hints |
| `rule`, `rule-strong` | dividers; `edge` is the 3:1 edge of a field |
| `accent` | the current place, the focus, a primary action |
| `working`, `waiting`, `idle` | the agent states |
| `unsaved` | the dot on a file tab whose edits are not saved yet, a violet that no other mark uses |
| `ok`, `stop` | done and added lines; a fault and removed lines |
| `git-modified`, `git-added`, `git-untracked` | files in the tree and the changes |
| `diff-add`, `diff-del` and their `-word` and `-edge` forms | the review's light line band, the ground of the changed words and the bar by the code |
| `syn-*` | code |

The scale is dense and fixed for a desktop tool: rows 28 px, tabs 36 px, the
top bar 44 px, tool windows 300 px, the drawer 360 px. Rows below the 32 px
that touch screens need are waived on purpose: booster runs with keys and a
mouse at JetBrains' density.

## Keys

The terminal owns Ctrl+letter, since shells and agents use it, so booster's
own commands are Ctrl+Shift+letter, the same in both rooms and caught before
the terminal sees them. The physical key counts, not its character, so the
keys hold with a Cyrillic layout. While the editor has the focus it also takes
JetBrains' editor keys; the terminal keeps all of its own.

| Keys | Command |
|---|---|
| Ctrl+Shift+Space | switch the room |
| Ctrl+Shift+B | the Board, and back to the same Project and tool window |
| Ctrl+Shift+P | Switch Project |
| Ctrl+Shift+T, Ctrl+Shift+W | a new tab, close the tab |
| Ctrl+Shift+R | rename the tab, in the tab |
| Alt+1 to 9, Ctrl+Tab, Ctrl+Shift+Tab | go to a tab, the next, the one before |
| Ctrl+Shift+J | the next waiting agent |
| Ctrl+Shift+N | write a note (Ctrl+Enter saves, Esc keeps the draft) |
| Ctrl+Shift+E | Recent; again moves down the list |
| Ctrl+Shift+F | search here: the scrollback in a terminal, find in files in the code room |
| Ctrl+Shift+Y | ask about the selected code |
| Ctrl+Shift+1 to 3 | the Projects, Files and Changes tool windows |
| Ctrl+Shift+C, Ctrl+Shift+V | copy and paste in a terminal |
| Shift Shift | Search Everywhere |
| Esc | close the overlay, then the drawer |
| Alt+Shift+Up, Alt+Shift+Down | move the focused rail row |

| Keys, in the editor | Command |
|---|---|
| Ctrl+B, Ctrl+click | go to the definition; on the definition itself, its usages |
| Alt+F7 | the usages |
| Ctrl+Q | the documentation |
| Ctrl+F, Ctrl+G | find in the file, go to a line |
| Ctrl+S | save the files now; they also save on their own, as in JetBrains |
| Ctrl+E | Recent |
| Ctrl+Alt+Left, Ctrl+Alt+Right | back, forward |
| F7, Shift+F7 | the next change, the one before, in a review |
| F4 | the review's file in the editor, at the same line |

The full JetBrains keymap in the code room was rejected: Alt+1 would open a
tab in one room and a tool window in the other. GNOME takes Ctrl+Alt+Left
and Right for its workspaces, so back and forward need that pair removed
from GNOME's keys; the mouse's side buttons wait for the shell, since
WebKitGTK gives them to the page as the left button.

## States

Every place has a loading, an empty and a "core lost" state besides its full
one. Loading draws grey bars in the shape of the content. An empty place says
what will fill it and how ("Ctrl+Shift+N writes one from anywhere"). When the
core does not answer, a banner over the main area says so, counts down to the
window's next start of the core with a Try now button, and the status bar
shows Core lost; the sessions come back when the core does.

A part of the window that fails to draw (a tool window, the main area, the
Ask drawer, a bar, a dialog, or the whole window) shows in its place what
failed, with Try again and Reload the window, and the rest of the window goes
on. Another place, such as another session or file, draws the part again. The
terminals and the editor live in elements that outlive the part, so Try again
gets them back as they were, and a reload saves the files with edits first.

## What the core needs

Most of the frame reads what the core already serves: Projects, sessions and
their state, the Board, notes and notifications. Folders is Part 3's
Elsewhere under a new name. New in the core:

- for the frame: the rail's order, saved in the Project registry and changed
  through the API; each Task's last Section on the Board, which kalfa's JSON
  has (`sectionTitles`) and the core's kalfa types drop today;
- for the code room: a worktree's files (the tree, a file's text, a save) and
  a watch that reports the files the agents change; the git state of the
  checkout the window shows (changed files with their counts since the merge
  base with main, and a file's text at that base), read again when an
  agent's turn ends, while it works and after a save, for the room switch,
  the Changes tool window and the review; language servers, one per worktree and
  language, from a table that maps a language to its command;
- for the overlays: a checkout's paths and text search through ripgrep, the
  changed files of every checkout with a session, the folders on disk whose
  path starts with what New session's field holds, and the recent list of
  sessions, files and folders, kept across a restart of the window;
- for Ask: one thread per checkout and one headless Claude Code run for it
  at a time, read-only, its output streamed to the page over a WebSocket, and
  resumed with `--resume` for a follow-up after the run ended.
