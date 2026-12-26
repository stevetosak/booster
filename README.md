# booster

booster is an IDE for the agentic workflow: it hosts Claude Code and pi in
full terminals beside a classic IDE, and it opens projects, not folders. The
plan is in [docs/plan.md](docs/plan.md), the choice of each layer in
[docs/stack.md](docs/stack.md), the way to write code with an agent beside you,
of which the agent's skill is there (the skill rule `supervised` of the
Operator's Personal layer of kalfa, for every repository) and the rest is not
built yet, in [docs/supervised.md](docs/supervised.md) and the domain language in
[CONTEXT.md](CONTEXT.md).

## Build and run

booster runs on Linux and on macOS; what differs on a Mac, its prerequisites
and its install are in [macOS](#macos). The build needs Go 1.26, Node 24 and, on
Ubuntu 22.04, the GTK3 and WebKitGTK 4.1 headers
(`libgtk-3-dev libwebkit2gtk-4.1-dev`): Wails' default GTK4 backend needs GTK
4.10 or later. The core runs ripgrep (`rg`) for the files of
Search Everywhere and for find in files; without it, those two say so and the
rest works.

```sh
make            # bin/booster, the dev instance: the page built and embedded, the GTK3 window
make install    # ~/.local/bin/booster, the main instance: the daily booster, with its desktop entry (on macOS also an app)
make check      # gofmt, go vet, the race tests and the page's tests (Vitest)
make demo       # the window with stand-in agents at invented work, beside the daily booster; they ask, start a worker and finish by themselves, or on a typed word, and it all ends when the window closes
```

One binary has every role. `booster` opens the window and starts the core
when none runs; closing the window leaves the core and its sessions running.
An instance has one window: a second start brings it to the front.

A window that loses its core (a crash, `booster stop`) asks for it again
through `core.json`, which the window serves beside the page, and keeps its
tabs: the window finds the core that answers, or starts one, and each socket
attaches to it, since the core starts the sessions again with the same ids.
So with a window open, `booster stop` restarts the core from the binary as it
is now, and an update is `make install` and `booster stop`; to end the core
and every session, close the window first. The window does not start a core
while the old one's unit still runs (a core that stops keeps it until its
process ends): systemd-run refuses a unit name in use, and the fork that
would follow puts the core in the window's cgroup.

On Linux the core runs as its own systemd user service, `booster-core` (another
instance's is `booster-<instance>-core`), started with `systemd-run --user` and
the window's environment. So the core and the agents are not in the cgroup of
the program that started the window, which may end every process in it: GNOME
Shell's own service for a start from the app grid, a terminal's service
otherwise. Without a user systemd the window forks the core, and `core.log`
says why.

An agent and all that it starts run at a lower priority (`nice` 10): Claude
Code and pi in their sessions, and the headless runs of Ask about code and the
sort of Inbox. A command of an agent that fills every core, such as one test run
many times at once, so gets the CPU time that the desktop, booster's window and
core and the Operator's shells leave, and takes no longer than before when they
leave all of it. Measured on two cores with 40 busy processes of one agent:
4 ms of work at the normal priority, about what a window needs for a frame, are
done after 10 ms and at worst 14; at one priority for all it was 80 ms and at
worst 120, and with no load it is 4. Nice 19 and the scheduler's idle class
bring that to 7 and 4 ms, but beside a build of the Operator's that fills the
cores an agent's own program then needs 0.6 s and 2.4 s for those 4 ms of work,
against 80 ms at nice 10. A CPU share for the core's unit (`CPUWeight`) has no
effect on Ubuntu 22.04, whose systemd gives a user's units no cpu controller,
and would hold the core back with its agents. Language servers keep the normal
priority, since the Operator waits for their answers. What a service of the
system does for an agent, such as a Docker container, has the priority of that
service, and memory and the disk are shared as before.

Each build belongs to an instance with its own core and folders: the one
`make install` builds is the main instance, every other build is the dev
instance, so a booster built while working on booster never reaches the
daily core. `BOOSTER_INSTANCE=<name>` names another instance for one run.
Outside the main instance each program the core starts has
`DISABLE_AUTOUPDATER=1`. Claude Code keeps its versions below `XDG_DATA_HOME`
and the link that starts it below `HOME`, so in an instance with a scratch
data folder its updater would point `~/.local/bin/claude` into that folder, and
`claude` would be gone when the folder is deleted.

```sh
bin/booster                         # the window; -session <id> shows that session
bin/booster core                    # the core in the foreground; -nudge nudges the kalfa Agents that have not taken a request (on in the main instance); -sort-after sets the wait before a sort of Inbox (5m in the main instance, 0 for never in any other); -kalfa-places keeps the cards in the folders that kalfa names (on in the main instance; see The files of the cards); -syncs starts kalfa's memory sync with your other machines (on in the main instance; see The memory sync); -name-sessions names the main sessions by the Operator's prompts, and -brief-sessions says what each session is about (both on in the main instance, since each run takes a little of the Claude plan)
bin/booster list                    # the core's sessions
bin/booster new -kind claude -dir ~/code/booster
bin/booster new -kind claude -dir <store> -agent kalfa -role main -prompt 'text'   # a session of a kalfa Agent (KALFA_AGENT, KALFA_AGENT_ROLE: main, orchestrator, request or worker), with its first prompt
bin/booster prompt <id> 'text'      # an Action prompt as the agent's next turn, never into text the Operator has not sent; -now types it at once, -if-ready at once or not at all, -submit=false types it only
bin/booster result -agent <name> 'text'   # the result of a kalfa Agent's work waits for the session that started it (-session <id>), else for the Agent's main session (see Results that wait)
bin/booster rename <id> <name>      # an empty name takes it away
bin/booster close <id>              # -idle ends it once its agent's turn has ended, so a session can close itself; -finished <task> with it keeps its row in the Agents tree (see Finished sessions)
bin/booster restart                 # starts each agent's session again on the harness that is installed now, once nothing in it would be lost; -now does not wait, -cancel leaves those that still wait (see A new harness for every session)
bin/booster stop                    # ends the core and every session; an open window starts a core again
bin/booster project import          # each repository of a folder once: of the one that holds most of the Projects, else the home folder; -dir sets another
bin/booster project list            # each Project's worktrees, branches and kalfa project keys; -json
bin/booster project add [folder]    # the repository around a folder, by its main checkout; -name sets the name, -init makes the folder and a repository when there is none
bin/booster project remove <name>   # off the list; the files stay
bin/booster project move <name> <place>  # put it at a place in the rail, 1 the first
bin/booster card list               # the Operator's notes as cards, for agents: list, show, shape and link them, and say that one waits (booster card help; see The cards for agents)
bin/booster overview                # every Project's Tasks, Plans and deferred items, and the kalfa Agents; -refresh, -json; `booster board`, its name from before, does the same
```

The window is a pane of glass with a sheet of smoked glass, the well, in it: what
leads somewhere lies on the glass, and what is read lies in the well. The island, the
black pill at the top, names the place and the session on the screen, with its
state; its tip has the branch, the folder and how many agents work, and a click
on it changes the Project. The amber bead beside it counts the agents that wait,
and a click on it goes to the next one. The island opens when an agent asks, with
the question and the way to it, and for a moment when a worker's work is done. What the
Operator opens is in it too, from the search and a new note to the questions in red, whose
yes cannot be taken back. At the top right are the buttons of the
views at the right, then the search, a new note, a new session and Settings; the
buttons of the other views are at the foot of the left side. A drag of a view's
button moves the view to another slot, and a right click has the slots in a menu.

On Linux the page draws the frame of the window. A drag of the strip at the top
moves it, a double click and a right click there do what the desktop has for a
title bar, and the buttons at its end are those that GNOME's settings name. The
glass shows GNOME's desktop picture and, on X11, the windows behind booster's,
blurred until no line of text in them can be read; the picture of them stays in memory. A
window that fills its screen shows the desktop picture alone. So does one on
Wayland, which tells no window its place, and there it stands still. The ground is
plain on another desktop, on a computer whose only graphics card is NVIDIA's, and
on macOS until its own glass is built. A screen that draws no window with
see-through parts keeps the system's frame.

The window opens on the Board (Ctrl+Shift+B), the Operator's notes as cards from
Inbox to Done ([below](#the-board)). On a machine with no Projects it opens on
[the setup](#the-setup) instead.

The Overview (Ctrl+Shift+O) has every Project: a row for each, with what was
done in the last 14 days, what is under way now and what comes next. Done has a
bar per day, the Plans that ended and the last closed Tasks. Now has the open Tasks
and the Plans under way, each Plan as a bar that is filled as far as its steps are
done: amber while a Task of it waits for you, blue while an agent works on it, and
bold when a Task of it moved in the last week; work that no one touched for longer
says since when. Next has each Plan's next step beside it, then the Plans not begun
and the deferred items. A click on a Plan or on the Project's mark opens the row in
place and folds it again, and "Open or fold all" does so for every row. The Project the Operator came from comes first, and
the Projects with nothing to show share one line at the foot. A click on a Task
opens its card: what its Sections did, its next step, its goal and, while it is
open, a button to its session or to a new one in its checkout. Tab reaches each
of these, Enter presses it and Esc closes the card. The field at the top
filters the Overview, and what kalfa could not read stands in red under its
Project.

On the left the Agents tree (Ctrl+Shift+1) has one group for each kalfa Agent.
Its header is the Agent's main session, and the Agent's mark in it folds the
group, whose header then counts the sessions that wait, work or are idle. An
Agent where nothing runs is one grey line, and a click
on it starts its main session ([below](#main-sessions)). Lines run from the mark to
the sessions it started and branch off to each orchestrator, with its workers
and a line for each request thread it sent, to each request thread the Agent
received, with that thread's workers, and to Yours, the sessions the Operator
started. A row names its repository when that is not the Agent's store, and a
worker or an orchestrator that closed its Task dims. One that finished and
ended keeps its row, with a check, what came of it and when, until the Operator
has seen its result ([below](#finished-sessions)). An Agent has one Project,
the repository that is its store; a button at its header's end, there with the
pointer and the keys, opens the main checkout in the code room. Then comes each Project that no Agent owns, under
"Projects with no Agent", with its sessions; it is there as soon as you add it. A
click on its name shows it, and opens New session when it has no session; the + at
its end does so always, and the button before it makes the Project an Agent
([below](#agents-and-modules-from-the-window)). Beside Agents, only the first five with no session show,
and a line opens the others. Without kalfa the tree lists every Project so.
Folders follows, folded at first, with the sessions in no Project. A click on a row opens its session and leaves the keys
where they are; a click on a thread, also on a sent one, goes to the session on
it, else to the main one of the Agent that received it. A session is named by
what the Operator called it, else by its work ([below](#the-name-of-a-session)),
else by the program's title:
Ctrl+Shift+R makes its name a field (Enter or a click beside it keeps the name,
Esc the old one, and an empty one gives it back to booster), and a right click opens its menu: Rename, Close (asked about
when the agent works or waits, or a prompt waits in it) and New session in the
same checkout. "asks" at a row's end is an agent that waits for you, and "prompt
waits" says that a prompt is held back by text the Operator has not sent there, or
by an open menu. A small card beside a row says, on hover and on focus, what the work of
the session is for and where it stands ([below](#what-a-session-is-about)).
Ctrl+Shift+1 gives the tree the keys (Up, Down, Home and End move, Left and
Right fold and open a group, Right again goes to the buttons at its end, Enter opens,
Delete takes a finished row away, P shows or hides the recent
[past sessions](#past-sessions), Esc goes back) and, pressed there, folds it. Two rings at the foot of the left side show how
much of the Claude account's 5-hour limit (the outer one) and 7-day limit is used; their tip
has the numbers and the resets.

Ctrl+Shift+M, or Map beside the tree's title, unfolds the tree into the map: every
Agent with its sessions and the threads between the Agents, over the whole window.
Each box says what its session does now, in the colour of its state, and amber is one
that waits for you. Lights go along the lines when an agent starts, asks, sends a
message to another one or is done. The pointer on a box shows what belongs to it, and
then the card of its row. A click goes where a click on the row goes, the arrows and
Enter do the same, and a right click opens the row's menu. The map folds back when you
go anywhere, with Esc, and with the key again.

New Agent (the + in the view's header, or Search Everywhere) makes an Agent from a new
folder or from one that is there. It asks for the folder, the name and what the Agent is
for, and lists what it will do before you say yes: make the folder and the git
repository where they are missing, set up kalfa in it, commit that setup and nothing
else, add the Project, make a private repository on GitHub and push to it, add the Agent
to kalfa's list, and open its main session with what you wrote as its first prompt. A
step that fails says why; what was done stays, and Try again goes on from there.

The repository on GitHub needs `gh` with a login (`gh auth login`), and belongs to the
login that gh has for that folder. A switch turns it off, and it is off at first where the
history holds a file that can be a secret by its name. Without it, the Agent is on this
machine only. From GitHub, in the same dialog, clones a repository that is there and
makes its Agent; its commit of kalfa's setup is not pushed.

The Projects view, the button after the tree's, is the rail of Projects, and
the place to put them in order. It lists the Board and the Overview, as the
tree does, then the Projects in the Operator's own order, each with the
strongest state of its agents (waiting, working, working in the background,
idle) and its open cards, then
Folders under a rule. A row moves by drag, or by Alt+Shift+Up and Down when it
has the focus; the core keeps the order. Add a Project (the + in the rail's
header, Add one… in Switch Project, or Search Everywhere) takes the path of a
folder, with the folder completion of New session; a line under the path
says what Enter does before anything changes: add the repository around the
folder, make a repository in it (git init, with git's own default branch), make
the folder and a repository, or open the Project it is already in. A name in
use, a file or a new folder inside another repository is refused there. The new
Project opens with New session.

A repository that kalfa's Agent registry names and that no Project has is
[offered](#repositories-that-are-not-here) at the foot of both views. Folders holds the sessions in a folder outside
every Project, for work that belongs to no code base. When the core is lost, the
island says so, while a banner counts down to the next try to reach it.

The agents' room is the selected Agent's main session, with the Activity view
(Ctrl+Shift+4) at its right. Another session, opened from the tree or the feed,
takes its place, and the bar over it, which says where a session runs, leads back; when that session
ends, the main session returns. Activity lists what the Agent's sessions did,
the newest first: the starts, the closed Sections and Tasks, and the moves of
its request threads, each with its time. What waits for the Operator stands on
top, with the question, until it is answered; a button in its head narrows the
list to one kind, and a click opens the session while it lives. Where no Agent owns the
Project or the folder, the room shows its sessions one at a time, the same keys
move between them, and Activity lists what the sessions of that Project, or of
Folders, did.

Shells (Ctrl+Shift+`), in the bottom panel, holds the Operator's own shells,
apart from the agents' sessions: one for each checkout, and one in `~`. It
shows the shell of the checkout on the screen, or offers to open one; on the
Overview and in Settings it shows the one in `~`, which starts by itself. A
click on another tab pins that shell, until a click on Pinned lets the view
follow the session again. Every running shell has a tab: a second one in a
checkout, as `booster new` starts it, stands beside the first with a number,
and one in a folder outside every Project has the folder's name. Ctrl+Shift+`
opens the view with the keys and, pressed there, folds it; Enter on the offer
opens the shell. With the keys in a shell, copy, paste, search, rename and
close are that shell's, and the code room's own keys go to its program.

A Project has two rooms, one key apart (Ctrl+Shift+Space, or the switch in the
island): the agents' room with its sessions, and the code room with the files
of a checkout, at first the one of the session last chosen in the agents' room,
else the main checkout. The button before the file tabs names that checkout and
lists every checkout of the Agent's repository: the one picked there gives
the files, the changes and the shell, also with no session in it, until the
room switch goes back to the session. The code room's tool window is Files
(Ctrl+Shift+2): every file on disk, folders first, the ones git ignores dimmed.
A file opens as a tab in Monaco, with VS Code's grammars and the window's theme, and its path
stands under the code, where a click on a folder shows it in Files; each checkout
keeps its own tabs while the window runs, and the editor loads only when the
code room first shows. Edits save on their own, as in JetBrains (a setting
turns it off; then only Ctrl+S, a closing tab and a closing window save): when
the editor or the window loses the keys, at a switch of tab, room or checkout,
when a tab closes, when the window closes, 15 seconds after the last edit, and
on Ctrl+S. A save goes through only over the version the editor read, so the
core refuses it when the file changed on disk meanwhile. A file that an agent
changes reloads in its tab with the smallest edit, so the cursor and the undo
stay; a tab with unsaved edits is marked instead, and a bar asks whose text
stays.

Changes (Ctrl+Shift+3) lists the files of the checkout that differ from where
its branch left the main one, untracked files included, with the lines each
adds and removes; in the main checkout it lists what is not committed. It names
the agent sessions that run in the checkout, not which of them changed which
file. The core reads the list again when an agent's turn ends, every three
seconds while one works, and after a save, and sends it only to a window that
shows that checkout. The Code side of the room switch counts the files, and a
button at the end of the session's bar ("7 files +13 -8") opens the review
of the first one. A review is a mode of the file's own tab: a split diff of the
base against the disk, read-only, so a stray key changes nothing; F4 turns it
into the file's editor at the same line. F7 and Shift+F7 go to the next change
and the one before; past the last change of a file F7 goes on to the next file
of the list, and binary files are passed over. A small island over the last lines
has the same as buttons and says which change the cursor is at. A review opens in a preview
tab, its name in italics, which the next review takes, as in VS Code: the tab
stays once the file is edited or the tab gets a double click. A file that is
new or removed since the base has one side only, so its review shows that side
alone with every line marked, as JetBrains does.

In both views a small dot marks the file that an agent wrote last in the
checkout. Written order, a switch in their headers, numbers the files that one
session wrote, 1 the first, and dims the rest. The bar over the list names the
session, at first the one on the screen, and a click on the name picks another
that wrote there. Without the mouse, Search Everywhere has both as actions:
Written order, and Number another session's writes.

Search Everywhere (Shift twice, or the magnifier at the top right) finds the Projects, the
sessions, the cards of the Board and of its archive, the settings (Enter flips a
switch there) and the window's commands by name, and in a Project also the files
of the checkout on the screen; Tab narrows it to one group at a time. It matches
with VS Code's quick-open scorer and marks the letters that matched. Its last tab,
Output, finds what the agents said and were told, in the transcripts that Claude
Code and pi keep: the sessions of the Agent on the screen, or every agent's on the
Overview. Enter opens the transcript at that turn in the terminal's place,
read-only, and Esc goes back to the terminal. Find in files (Ctrl+Shift+F in the
code room) runs ripgrep in that checkout with Match case, Words and Regex (Alt+C,
Alt+W, Alt+X) and a file mask such as `*.go, !*_test.go`, lists at most 1000
lines, and previews the selected one in its file; Enter opens the file at the
match, and the next Ctrl+Shift+F shows the last search. Both leave out what git
ignores. Recent (Ctrl+Shift+E, Ctrl+E in the editor) lists the sessions and files
shown last, each with its time, the one before the current one selected, and the same
key goes further back; its Changed view lists the files the agents changed last in every
checkout with a session, and Enter there opens the file's review. A file of
another checkout opens with that checkout in the code room. The core keeps the
recent list in `$XDG_STATE_HOME/booster/recent.json`: the last 30 sessions, 50
files and 20 folders.

Settings (Ctrl+, or the gear at the top right) lists each setting with what it
does and its control, and writes it at once to
`~/.config/booster/settings.json`, which names only the settings that were
set. A hand edit of that file shows in the window at once, too; a faulty
one changes nothing, and the window names its place. Open the file edits it in
Settings, with completion and checks from its schema. Six themes ship,
each for the window, the editor and the terminals: Deep water, which is on at
first; Agent light, whose glass has the colour of the Agent on the screen; Smoke;
Plum; Ember; and Frost, which has light glass and light pages, while its terminals
and its code stay dark. The slider Transparency below them
sets how much of what lies behind the window shows through it, in every theme: at 0
the window is solid, 50 is the standard, and above that the glass gets clearer and
sharper.
Make a theme writes a file in `~/.config/booster/themes` that starts from the
theme in use and names only the colours that differ; each save of it shows at
once.

New session (Ctrl+Shift+T, or the + at the top right) opens in the island as the
branch that it becomes: the checkouts of the Agent's repositories hang from the
Agent, the one on the screen first, each with the marks of the agents that run in
it, and a lit line goes through the chosen one (Tab picks the next) to a text
that says what the session should do. The text is its first prompt and may stay
empty. Enter starts the marked agent, a click either; while the text is empty, 1
and 2 start Claude Code or pi at once, Up and Down pick the checkout, and Left and
Right what runs. In Folders a folder field takes the place of the text and the
checkouts: it completes the folder as it is typed, lists the folders used before,
and adds a repository as a Project with Alt+A; Tab turns what runs and Enter
starts it.

The window takes only these keys, by their place on the keyboard, so they are
the same with a Cyrillic layout; every other key goes to the program. The text of
this document names the keys of Linux.

| Linux | macOS | What it does |
|---|---|---|
| Ctrl+Shift+P | Cmd+Shift+P | Open a Project by name, with its Agent's main session when none runs |
| Ctrl+Shift+Space | Cmd+Shift+Space | The other room of the Project |
| Ctrl+Shift+T | Cmd+Shift+T | Start a session |
| Ctrl+Shift+W | Cmd+W | End the session (an agent that works, whose program asks, or in which a prompt waits or a background task runs, is asked about, and so is a shell in which a command runs); in the code room it closes the file, and over a transcript only that |
| Ctrl+Shift+R | Cmd+Shift+R | Name the session, in the tree, or the shell, in its tab |
| Ctrl+Shift+J | Cmd+Shift+J | The next session that waits for the Operator, also one that asks in its last text |
| Ctrl+Shift+D | Cmd+Shift+D | Deliver the prompt that waits in the session now |
| Ctrl+Shift+B | Cmd+Shift+B | The Board, and back to the Project |
| Ctrl+Shift+O | Cmd+Shift+O | The Overview, and back to the Project |
| Ctrl+Shift+M | Cmd+Shift+M | The map: the tree unfolds into every Agent with its sessions and threads, and folds again |
| Ctrl+Shift+1 | Cmd+Option+1 | The Agents tree: opens it with the keys, and folds it from there |
| Ctrl+Shift+2 to 5 | Cmd+Option+2 to 5 | Show or hide Files, Changes, Activity, Cards |
| Ctrl+Shift+` | Cmd+Option+0 | Shells: opens them with the keys, and folds them from there |
| Ctrl+Shift+Y | Cmd+Shift+Y | Ask about code, in the editor about the selected lines |
| Ctrl+Shift+N | Cmd+Shift+N | Write a note |
| Ctrl+Enter | Cmd+Enter | Save the note, or the words of a form |
| Ctrl+, | Cmd+, | Settings, and back |
| Ctrl+Shift+F | Cmd+Shift+F | Search the scrollback; in the code room, find in files; on the Board and over the past sessions, the filter |
| Alt+C, Alt+W, Alt+X | Cmd+Option+C, Cmd+Option+W, Cmd+Option+X | Match case, Words and Regex, in Find in files |
| Ctrl+Shift+E | Cmd+Shift+E | Recent, and again to go further back |
| Shift, Shift | Shift, Shift | Search Everywhere |
| Ctrl+Shift+C, Ctrl+Shift+V | Cmd+C, Cmd+V | Copy, paste |
| F7, Shift+F7 | F7, Shift+F7 | The next change of a review, the one before |
| F4 | F4 | Edit the file of a review at the same line |
| Alt+1 | Cmd+1 | The Agent's main session, as Esc outside the terminal |
| Alt+2 to 9, Ctrl+Tab, Ctrl+Shift+Tab | Cmd+2 to 9, Ctrl+Tab, Ctrl+Shift+Tab | The Agent's other sessions in the tree's order; in the code room these and the key of the main session pick the files |
| Alt+Shift+Up, Alt+Shift+Down | Option+Shift+Up, Option+Shift+Down | Move the focused rail row |
| Alt+A | Cmd+Option+A | Add the repository as a Project, in the folder field of New session |
| Alt+T | Cmd+Option+T | Tick the chosen repository, in Import Projects and in the missing repositories |

| Linux | macOS | In the editor |
|---|---|---|
| Ctrl+S | Cmd+S | Save the files now; in a terminal Ctrl+S is the program's |
| Ctrl+E | Cmd+E | Recent |
| Ctrl+B | Cmd+B | The definition, and on the definition its usages; a click with Ctrl, on macOS with Cmd, does it too |
| Alt+F7 | Option+F7 | The usages |
| Ctrl+Q | Ctrl+J | The documentation |
| Ctrl+Alt+Left, Ctrl+Alt+Right | Cmd+Option+Left, Cmd+Option+Right | Back to the place before the last jump, forward again |

Ctrl and a click, on macOS Cmd and a click, open a link in the browser (`http`
and `https` only). A program may set the clipboard with OSC 52 and may not read
it.

On Linux the core notifies over D-Bus when an agent starts to wait for the Operator
or its turn ends with a question, with a sound, and when its turn ends without
one or a result waits (see Results that wait), in silence, unless the window has
the focus on that session. A state must hold
for a second to be told. A click on the notification opens the session, and the
notification goes when the session is looked at or goes on.

The main instance's folders are named `booster`, another instance's
`booster-<instance>`. The core's socket, `core.json` (its TCP address and
token) and `core.log` are in `$XDG_RUNTIME_DIR/booster` (on macOS in
`~/.local/state/booster/run`). The core keeps the
Projects in `$XDG_CONFIG_HOME/booster/projects.json` (each name and main
checkout, and when the import last ran) and reads it again on each request,
so an edit by hand counts at once. The worktrees come from `git worktree list`, and each
worktree's kalfa project key is computed as kalfa computes it.

Each Project's mark (two letters and a colour) is in `project-marks.json` in
the same folder. The core gives one to each Project that has none the next time
it reads the list, so the first start of this version marks them all, and never
changes one: a Project that is removed and added again gets its old mark back.
A booster from before the marks does not know the file and leaves it as it is.
When the file cannot be read, the window shows no marks and `core.log` says why;
without the file, every Project gets a new mark.

The Overview comes from [kalfa](https://github.com/stevetosak/kalfa)'s `--json`
output (schema 1 or 2). The core keeps what it read of each Project and runs
kalfa again only when a client asks and the answer is older than 60 seconds, or
with `-refresh`. What kalfa cannot read is named on the Overview and hides
nothing else. `GET /api/overview` gives it; `GET /api/board` gives the same,
for the page of an older booster that is still open after an update. The Agents
and their threads (`kalfa agents list` and `kalfa agents request list --all`) are read
the same way, and in the main instance, or with `booster core -nudge`, each of
those reads first runs `kalfa agents request nudge`, which nudges again each Agent
that has not taken its request for five minutes. Such a nudge needs no main
session: it goes to the thread's own session, and kalfa starts a request
session where none lives. That start is why no other instance nudges, since two
would start two. With many Projects such a read takes seconds, so a window that
starts asks for `GET /api/agents?known=1` too: the tree by the last read, whatever
its age, with the sessions of now. The new one takes its place.

A core that was not started through a terminal (no `TERM`) runs the login
shell once and gives the environment it makes to the sessions and to kalfa,
since the desktop session's `PATH` may hold a Node that is too old for kalfa
and its hooks in the agents.
The shell has five seconds and sees `BOOSTER_RESOLVING_ENV=1`; when it fails,
`core.log` says so and the children get the core's own environment.
While a tool is missing, the setup has the core ask the login shell for its `PATH`
again, and each program that starts after that gets the new one. A core from a
terminal keeps that terminal's `PATH` and adds the folders that only the login
shell has.

The agents end with the core, so the core keeps the session list in
`$XDG_STATE_HOME/booster/sessions.json` and the next core starts each session
again with the same id: Claude Code with `--resume` and pi with
`--session-id` on the agent's own session id, a shell new in its folder. The
core gives the agent that id at start, and when `/clear` or `/new` begins
another conversation the agent reports the new one. A Claude Code session that
got no message has nothing to resume and starts new with the same id. A
session the Operator closes leaves the list. One whose program ended and that
keeps its place stays in it, and comes back with the next core too.

What runs in a shell ends with the core, and the first line of the new shell
says so; a window that closes ends nothing, and the next one shows each shell's
screen as it was. The window asks for a shell with `perCheckout` in `POST /api/sessions`: the
core then answers the shell that runs in that folder's checkout, the first one
started, and starts one only when none does. Before it ends a shell it reads
`GET /api/sessions/{id}/commands`, which the core answers from the system's
processes at that moment; `booster close` and `booster stop` ask nothing.

### A session whose program ended

When the program of an agent's session ends before its work does (Ctrl+C twice, a
crash, or `/exit` in a worker with an open Task), the session keeps its place, with
its last screen and a strip that says when it ended. Enter in its terminal, or
**Bring it back**, starts it again in its conversation; **Close it** ends it as any
close does. `/exit` in a session of your own, or in one whose Task is closed, closes
it at once, and so does an end before the first prompt, since there is no
conversation to go on with. `GET /api/sessions` gives such a session as
`stopped`, with the time and, after a start that failed, the reason.

A session that was closed comes back from its page under
[Past sessions](#past-sessions).

`node frontend/scripts/bring-back-run.mjs <empty folder>` shows all of this in
headless Chrome after `make build`, with a stand-in for Claude Code. The folder
needs a short path, as for the setup's run.

### A new harness for every session

An agent's session keeps the version of Claude Code or pi that it started with.
After an update, "Restart all Agent sessions" in Search Everywhere, or `booster
restart`, brings every session back in its conversation on the version that is
installed now. Shells run no harness and stay as they are, and booster installs no
update itself.

The question names the versions and gives each session a row: those that restart at
once, and beside them those that something holds, with what they wait for. A
session restarts once nothing in it would be lost: its turn has ended, it asks
nothing, no text stands unsent in its input, no menu is open, no background task
runs and it planned no wakeup of its own. The others wait, and a button at the
foot of the left side counts them; a click on it says what holds each, and can restart them now or leave
them as they are. "Restart all now" and `-now` do not wait: a turn is cut off where
it is and does not go on by itself, background tasks and planned wakeups end, and
unsent text is lost. Prompts that wait for delivery are kept in both cases and go
to the new program.

What Claude Code does not restore when it resumes is gone after any restart: the
approvals given for one session and the folders added with `/add-dir`.

Before anything ends, the core reads the login shell's `PATH` again and asks each
harness for its version; when one does not run, no session restarts. Then one
session of each kind goes first. Only when it is back do the others follow. When it
does not come back, the restart of the others of its kind is called off and they
run on as they were. The session itself stays in the list as one that waits for the
Operator, with what its program said last and its prompts kept, and Enter in its
terminal tries again.

A restart that still waits is not kept when the core ends, since the next core
starts every session on the installed version anyway.

`node frontend/scripts/restart-run.mjs <empty folder>` shows all of this in headless
Chrome after `make build`, with a stand-in harness that changes its version between
the start and the restart. The folder needs a short path, as for the setup's run.

### macOS

The build needs Xcode's command line tools (clang, git, make and codesign), Go
1.26 or later, Node 24 or later, and ripgrep:

```sh
xcode-select --install
brew install go node ripgrep
```

Then, from a clone of this repository:

```sh
make install    # ~/Applications/booster.app, and the command ~/.local/bin/booster
echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zprofile   # once: macOS does not have this folder on the PATH
```

booster opens from Spotlight, from Finder or with `booster` in a new terminal.
An update is `git pull`, `make install` and `booster stop`: an open window then
starts the new core, and it shows the new page once it was closed and opened
again.

The app is signed ad hoc, which needs no Apple Developer account and is meant for
the Mac that built it: macOS stops such an app when it was downloaded. The
signature names the exact build, so after an update macOS may ask again whether
booster may read a folder such as Documents. `make install` replaces the whole
app, and the command is a small script, since a program started through a link
does not know that it is in an app. CI has no Mac:
`make check build` runs on a developer's Mac before a merge, on Apple silicon;
other Macs are not tested. The check of the installed app
(`packaging/macos/check-app.sh`) is run by hand, on a Mac where booster and Claude
Code were never used: it presses real keys, clicks a notification and quits with
Cmd+Q.

What differs from Linux:

- The core is a process of its own session, not a service. It and its sessions
  live on when the window closes, when the app quits and when the terminal that
  started it closes; a restart of the Mac ends them, and the next window starts
  the sessions again.
- The folders are the same as on Linux, `~/.config/booster` and
  `~/.local/state/booster`, not `~/Library`. An app does not see a variable that
  only a shell's start-up file sets, so with `XDG_CONFIG_HOME` or
  `XDG_STATE_HOME` in `~/.zshrc` the app and the command would use different
  folders.
- The `PATH` of the sessions is the login shell's, as for any core that no
  terminal started, so `claude`, `pi`, `kalfa` and `node` must be on it.
- Cmd stands where Linux has Ctrl, and a Ctrl key goes to the program; the tables
  of the keys have a column for each system. F4 and F7 need Fn on a keyboard whose top row sets
  the brightness and the sound. Option and the mouse select text in a program
  that takes the mouse itself, as Claude Code does, and Cmd and a click open a
  link.
- macOS asks once whether booster may show notifications, at the first start of
  the core. Until the answer, and after a no, a crossed-out bell stands
  at the foot of the left side, and a click on it opens the settings that change it. They come
  from the installed app only, not from a `make build`. The permission stays
  after an update.
- Cmd+Q, Quit in the Dock and a logout save the files with edits, as closing the
  window does.
- The watch of a folder opens each file in it, so a very large folder in the
  code room is shown but not watched, and `core.log` says so.

### The Board

A note is an idea of the Operator, written down while using what is being built,
for an agent to do. Ctrl+Shift+N opens the island for one anywhere in the window:
the words, a title that may stay empty, and the Project, at first the one on the
screen. booster adds what the window showed. Ctrl+Enter saves it; Esc closes it
and keeps the draft.

Each note is a card on the Board, which has five columns:

| Column | What stands there |
|---|---|
| Inbox | What was written down, in groups that open in place, one at a time: New, a row per topic, To close, Deferred, and the cards that belong to none |
| Ready | What the Operator said yes to and an agent starts now, in the order in which the agents get it |
| In work | What an agent works on now, one line each, with what its session does |
| For you | A question of an agent, or a result to accept |
| Done | What was closed in the last 14 days, and the archive at the foot |

A card that moves to Ready goes to the main session of its Project's Agent at once
([how](#the-cards-for-agents)). It says who has it or what it waits for, and in red
that no agent has it; Give again, in its menu and on the open card, has it given
once more.

In work and For you follow from the card's kalfa Task and its session, and nobody
sets them ([docs/design.md](docs/design.md#in-work-and-for-you)). A card there
leads to its session (Ctrl+Enter), or starts one where none lives; a result is
accepted, or sent back with words that its session gets as its next prompt.

The pointer on a card shows it whole; a click or Enter keeps it open, with the ways
out of it, and Esc closes it. A card moves by drag, by its menu (a right click) and
by keys, and Undo at the foot takes the last change back:

| Linux | macOS | On a card or a row |
|---|---|---|
| The arrows | The arrows | Go to the next card or row |
| Enter | Enter | Keep the card open; open or close the row |
| Alt+Shift+Right, Alt+Shift+Left | Option+Shift+Right, Option+Shift+Left | Move to Ready, on the row of a topic all of it as one Plan, or accept a result; back to Inbox |
| Alt+Shift+Up, Alt+Shift+Down | Option+Shift+Up, Option+Shift+Down | Move a card of Ready up, down |
| T, L | T, L | Move to a topic, by its name or a new one; to Deferred and back |
| F2 | F2 | Edit the card, rename the topic |
| Space, Ctrl and a click | Space, Cmd and a click | Pick several cards, to move or send them together, or to make them one |
| Ctrl+Enter | Cmd+Enter | Go to the card's session, also to the one that a card of Ready was given to |
| Ctrl+Z | Cmd+Z | Undo the last change |

Picked cards of one Project become one with Merge into one card, or with Make one
Plan where the work has steps; every note stays, and Split, in the menu and on the
open card, makes them single cards again until the work begins. A whole topic goes
to Ready as one Plan, by its row's menu, by a drag of the row or by the key above:
one card that shows the steps and, once an agent works on them, how many are done.
What stands in the topic deferred or with a mark stays in Inbox, and back in Inbox
the Plan is the topic again ([docs/design.md](docs/design.md#cards-that-become-one)).

Done by hand closes a card without an agent, and Keep it refuses what an agent
marked as a duplicate or as built already. Put it back opens a closed card again,
from Done or from the archive, where the cards stand by Project and topic. Delete
for good is in the menu of a closed card, and asks first. The field at the top
(Ctrl+Shift+F) and the chips of the Projects narrow the Board.

Send to a session, in the menu of a card and in the bar of the picked ones, types
the cards into an agent session of their Projects as one prompt and submits it;
New session with it starts Claude Code or pi with them as the first prompt, which
a resume does not send again. The agent gets each card in a frame that says where
it comes from ("The Operator's note, written in booster while the window showed
…"), with the card's title, goal and Done when under it. Text that stands unsent
in the session stays there (see [below](#prompts-that-wait)). The cards are closed
as sent only once the prompt has arrived, all of them or none, and a shell never
gets one, since it would run it as commands.

The Cards view (Ctrl+Shift+5) lists the cards of the Project on the screen beside a
room, and a click opens one there.

### The cards for agents

Agents work on the cards with `booster card`:

```sh
booster card list -column inbox      # one line per card (or ready, work, you, done, archive); -project, -topic, -json
booster card topics                  # the topics that exist, and what each is about
booster card show 1a2b3c4d           # one card whole, with the Operator's words and where its work stands
booster card shape -title 'The gate stands in the mail' -goal '…' -done-when '…' -topic 'The mail' 1a2b3c4d
booster card shape -duplicate-of 5e6f7a8b -reason 'Both ask for the gate' 1a2b3c4d
booster card link -task feat-gate -pr https://github.com/harbor/app/pull/4 1a2b3c4d
booster card wait -for 5e6f7a8b -reason 'Both change the gate' 1a2b3c4d
```

A card that the Operator moves to Ready goes at once to the main session of the
Agent that owns its Project, which starts when none lives. It gets the card as a
prompt and starts a worker for it, with no limit on the cards in work. `booster
card list -column ready`, like the card on the Board, says of each one which
session has it, in whose line it waits, for which other card it waits, or why no
session could get it, for example because no Agent of kalfa's registry owns the
Project ([docs/design.md](docs/design.md#from-ready-to-a-session)). A card that is
in Ready when this version of booster starts for the first time is given then too.

The main session gets a merged card as one card with every note, and a topic that
went to Ready as one Plan with its cards as the steps. It writes the Plan as a part
of the repository's Plan page under the card's title, and the card counts the steps
that are done there.

Only the Operator's hand, in the window, writes a card, moves it to Ready, merges
it, closes it, accepts its result or sends it back, puts it back or deletes it.
The core refuses an agent each of these, and also a change of what the Operator
gave a card or a topic themselves (a title, a goal, a place, a topic's name). It
tells the two apart by the way in: the window has the core's token, and what comes
over the Unix socket is an agent's. A card whose work has begun takes no move, no edit
and no mark from anybody: its result is accepted or sent back. A closed card only
gets a topic, with `booster card shape -topic`, when it has none.

Five minutes after the last new note the core has Claude Code sort what is new
in Inbox: each card gets a topic, a title, a goal and a Done when, and a mark
when it repeats another card or is built already, which the Operator confirms.
The run only reads, starts no work and changes nothing that a card already has.
It uses the Claude subscription that `claude` is logged in with, never an API
key. Settings, Inbox switches it off and sets its model and effort. Another
instance sorts by itself only with `booster core -sort-after 5m`. When a sort
fails, the core's log says why, with no text of a card.

### The files of the cards

Each card is a file of its own, `<id>.json`, and each topic one too,
`topic-<id>.json`. They lie in the folder that kalfa names for the card's Project,
so they travel with kalfa's memory:

```sh
kalfa notes ~/Projects/harbor        # the folder of one Project; --json for a program
kalfa notes --all                    # each folder that holds cards now
```

A kalfa that keeps the cards as Notes has no such files: booster lists and changes them
there with `kalfa planner note`, beside the deferred items and what else is written with
kalfa. The Board is the same one, also while only one of kalfa's two homes has Notes.

kalfa commits these files and, once its sync runs, brings those of the Shared
Projects to the Operator's other machines. A card there shows on the Board like any
other. One that an agent could start, or that a sort could shape, is left to the
machine that it names, and "Start it here" and Sort now take it over. Cards of a
Project that this machine does not have show under its kalfa key.

A file in a Project's folder has no word of another Project, unless both are Shared.
What a card cannot say there, such as what the window showed of another Project,
stays on the machine. A card that would go from a Local Project to a Shared one is
shown whole first, with what stays here, and goes only after the Operator's
Ctrl+Enter ([docs/design.md](docs/design.md#the-cards-on-more-than-one-machine)).

A topic of several Local Projects goes to the other machines when the last of its
cards does, unless its name or what it is about names a Project that stays. Until
then the cards keep it here, and the button at the right end of the line above the
columns names those that the other machines show without it.

What belongs to the machine is in `$XDG_STATE_HOME/booster`, for the user alone:

| File | What it holds |
|---|---|
| `cards/` | Cards and topics in the same form, while kalfa names no folder for them; all of them in an instance that is not main |
| `cards-here.json` | The name of this machine, when Inbox was sorted last, what came in from an older booster, what the cards' files leave out, and the folders that kalfa named last |
| `cards-waiting.json` | Your changes that kalfa, where it keeps the cards as Notes, has not answered yet; they go to it when it does |
| `cards-starts.json` | Which session got which card of Ready, and which card waits for another; no word of a card but the reason of a wait |
| `cards.json`, `cards-archive.json`, `cards-joined.json` | The cards of a booster that kept them together (such as 7fd4904), which the core reads and never writes |
| `notes.json` | The notes of a booster from before the cards (such as 5a748fe), read and never written too |
| `….before-files`, `notes.json.before-cards` | Each of these, byte for byte, as it was when its cards first came in |

Without kalfa, with one that names no folder for the cards or while it fails, the cards
lie in `cards/` and everything works as ever; they move when kalfa answers. A button at
the right end of the line above the columns says so, and names a file that cannot be
read, which stays as it is.

The first start after the update makes these files from the cards or the notes that
are there. An older booster can be installed again at any time: it finds its files as
it left them and goes on with those, without what was written since. The next start
of the newer one brings in the cards and the notes that are new there. What the older
one changed on a card that had come in before stays in the older one's file.

Another instance can have a trial with kalfa's folders by
`booster core -kalfa-places`, which needs an `XDG_DATA_HOME` of its own, so that it
cannot reach the Operator's.

### The memory sync

On machines that share kalfa's memory (`kalfa sync init`), booster starts the sync by
itself: when its core starts, when the machine wakes, when the network comes back, when
you come to the window, after you change a card, every two minutes while a window is
open, and before the machine sleeps. Each run also takes unfinished code. A run that
fails comes again after a short wait that grows. It needs a kalfa that has
`kalfa sync run`; without that, or without `kalfa sync init`, booster starts no sync.

The sleep waits until the run before it ends, 20 seconds at the most. On Linux booster
holds the lid for that: after you close it, the machine sleeps once the run has ended. A
sleep from the menu gets less time (5 seconds, unless `InhibitDelayMaxSec` in
`logind.conf` says more), and with NetworkManager the Wi-Fi is off before that run can
use it, so there the other runs do the work.

[design.md](docs/design.md#the-memory-sync) has the rules, and what `GET /api/sync`
says. The window does not show the state yet.

Another instance than the main one starts no sync. `booster core -syncs` turns it on for
a trial, with an `XDG_DATA_HOME` of its own. A copy of a Shared home still has its
remote: take that off the copy first, or the trial sends to your real one. No sleep waits
for a trial, unless `DBUS_SYSTEM_BUS_ADDRESS` names a system bus of its own.

### Continue here

Work that a session on your other machine holds goes on here with one click. The list
shows each piece of it, as new as the last sync, with what you have to know before the
click: when that machine was last heard of, whether a session was in work on it then,
which commits and changed files come, and how many files stay there. "Continue here"
brings the code into a worktree, moves the Task to this machine and starts a session on
it, or goes on in the one that had it before. An orchestrator comes with its parts. A
click can take two minutes, also with the list closed; when it is refused, the reason
stands beside the work and the same click tries again. The list is in Search Everywhere
as "Continue here with the work of another machine".

A session whose work the other machine has now keeps its row in the Agents tree with
that machine's name, and a strip under its terminal says that what you type there is no
part of the work any more. It needs a kalfa that has `kalfa agents continue`.
[design.md](docs/design.md#continue-here) has the rules.

`node frontend/scripts/continue-here-run.mjs <empty folder> <kalfa.mjs>` shows all of
this in headless Chrome after `make build`, with two machines in that folder: a core and
the real kalfa on each, and stand-ins for Claude Code and for the way to GitHub. The
folder needs a short path, as for the setup's run.

### The setup

The setup leads a new user to a first agent session: the tools, the Projects, the
repositories of kalfa's Agents that are not here, when there are some, an Agent for a
Project, kalfa's Modules, and a session. The two steps of kalfa show once kalfa is
found. It opens by itself while the instance has no Projects and the setup was
neither finished nor put away, and "Set up booster" in Search Everywhere opens it
at any time. Esc leaves it as it is.

The core reads each step's state from the machine whenever the page asks: when it
opens, when a Project, an offer or a session comes, and when the window gets the
focus back. While a tool is missing the page looks every four seconds, and asks the
login shell for its `PATH` too: at each look for a tool in `~/.local/bin` that is
outside the `PATH`, else at each fifth. A tick is stored nowhere, so a step whose Project is removed is open again. Only what the user
said is kept, in `setup.json` in the state folder: the steps that they skipped, and
that the setup is finished or put away.

The tools are git, Claude Code, kalfa, ripgrep, gh and pi, looked up on the `PATH` that
the sessions get. git and one of the two agents are needed. booster installs none: for
a missing one the page has a command for this system to copy, and for one that lies in
`~/.local/bin` outside the `PATH` the command that adds the folder, for later shells
and for the one that runs it. The first session of a Project that has an Agent is the
main session of that Agent.

`GET /api/setup` gives the steps and the tools, with `?renew=1` after a look at the
login shell's `PATH`, and `GET /api/setup/first` says whether the window begins with
the setup. `POST /api/setup/skip` and `/api/setup/end` are only for the window.

A new step needs an entry in `steps` (`internal/setup/setup.go`) that says when it
applies and when it is done, its words in `stepWords` (`frontend/src/setup.ts`) and
its controls in `stepBodies` (`frontend/src/SetupPage.tsx`). A page that does not know
a step leaves it out.

### Import Projects

Import Projects adds several repositories of one folder. It is on the empty room
and in the Projects view while there are no Projects, and in Search Everywhere at
any time. The path starts at the folder that holds most of the Projects, else at
the home folder, and the marks are the git repositories that lie directly in it:
main checkouts, not worktrees. Those that are Projects already stand in a line below, as
do the other folders, each one click away. The chosen mark says where it lies, and why
when it cannot be a Project. The arrows go from mark to mark, a click or Alt+T ticks one,
and nothing is added before the button or Enter. One that cannot be added any more stops
no other. `GET
/api/folders/repositories?dir=` gives the list and changes nothing, and `POST
/api/projects/import` with `picked` adds the ones named there.

A command opens it, `{ do: "importProjects" }`, and `{ do: "offers" }` opens the missing
repositories. Its `onDone` runs once, when they close, with the names of the Projects that
came while they were open, and with none when they were only closed. A clone that still
runs then goes on, and the feed tells of its end.

### Agents and Modules from the window

A Project becomes an Agent from its header in the Agents tree, from Search Everywhere
and from the setup. The dialog runs `kalfa agents add --dry-run` and shows the name,
which can be changed, whether the entry goes to the Operator's other machines, and
kalfa's notes; the yes runs the command. Add a Project and Import Projects have the same
as a switch for the chosen repository, never on at first, and the repository becomes a
Project also when kalfa refuses the Agent. The way back is in the menu of the Agent's
header or main session, and in the setup. kalfa refuses it while the Agent has live
threads.

The setup's step for the Modules has a switch for each, which shows what `kalfa setup
enable` or `disable` would write before it runs. When `kalfa setup doctor` names
changes for the settings of the coding agents, the page says in plain words what they
do, has kalfa's own lines folded below, and a yes of its own runs `kalfa setup
install`. The request carries the changes that were shown, and the core answers 409 when kalfa would now make others. A Module that needs a setup of
its own, such as sync, shows kalfa's command to copy.

| Route | What it does |
|---|---|
| `GET /api/kalfa` | How kalfa is set up here; `?renew=1` reads it again |
| `GET`, `POST /api/projects/{name}/agent` | Plan, then make the Agent |
| `GET /api/folders/agent?dir=&name=`, `POST /api/agents` | The steps from a folder to an Agent, then take them |
| `GET /api/agents/{name}/removal`, `DELETE /api/agents/{name}` | Plan, then remove it |
| `GET`, `POST /api/kalfa/modules/{name}/switch` | Plan, then turn a Module on or off |
| `POST /api/kalfa/install` | Make the changes that were shown |

kalfa refuses these changes in an agent's shell, so each route here that writes answers
403 on the core's Unix socket, where the agents are. A new one must do the same
(`operatorOnly`, and a line in the test of `internal/core/kalfa_test.go`).

With a kalfa from before these commands the window says that it needs an update, with
the command for it, and the rest works as before.

`node frontend/scripts/setup-run.mjs <empty folder> <kalfa.mjs> [<older kalfa.mjs>]`
runs the whole way in headless Chrome after `make build`, in a home of its own in that
folder, and leaves pictures there. The folder needs a short path, since the core's
socket lies in it. `node frontend/scripts/new-agent-run.mjs <empty folder> <kalfa.mjs>`
does the same for New Agent, and `new-agent-github-run.mjs` for its part on GitHub, with a
stand-in for gh and for the host (`internal/github/testdata`). They share
`scratch-kalfa.mjs`.
`BOOSTER_TEST_KALFA=<kalfa.mjs> go test ./internal/newagent` checks the words of kalfa
that booster reads there.

### Repositories that are not here

kalfa's Agent registry travels with its memory to the Operator's other machines,
and the Project list does not. So on a second machine the Agents are there and
their repositories are not, and a request to such an Agent waits. booster
compares the registry as the core read it last with the kalfa keys of the
Projects. While a repository of an Agent has no Project, the Agents tree and the
Projects view end with a line, "Clone or add 2 missing repositories". It opens their marks,
as does the Agent whose repository is missing, Switch Project for a name that only
an offer has, the empty room while there are no Projects, and "Clone or add
repositories of your Agents that are not here" in Search Everywhere. Without kalfa, with an older one that names no Agents or with an
empty registry there is nothing to see.

The arrows pick a repository, and a line says what Enter does before anything
changes. A checkout of it that lies beside the other Projects is added, whatever
its folder is called. Otherwise `git clone` brings it: the line names the address
and the folder, the field above it (Tab goes there) changes the folder, and SSH or HTTPS is at first the
way that the other Projects of that host are reached. The folder must be a new
one. The clone runs in the core without a terminal, so git and ssh cannot ask for
anything: a host that is not known yet, or a key with a passphrase that no agent
holds, ends it, and the window shows git's reason. Stop ends it too. Either way
nothing of it is left. A repository that was brought is a Project like any other,
so kalfa finds it at its next nudge and a request that waited goes on.

Several come in one yes: tick them with Alt+T or at the corner of the mark, or Tick all.
Three clones run at one time and the others wait. A mark fills as its clone goes on, and
one that failed has a cross and says why when it is chosen; it stops no other.

Put away takes an offer out of the line on this machine, and Take back returns
it; the ones put away are in `offers.json` in the state folder. Only the window
can take an offer, stop a clone or put one away: on the core's Unix socket, where
the agents are, these requests get a 403, while `GET /api/offers/plan?key=` only
tells what a yes would do. A key in the registry that is not a plain
host/owner/name is never offered.

### Main sessions

The main session of a kalfa Agent is a Claude Code session with the Agent and
the role `main`, in the main checkout of the Agent's store (`kalfa agents list`)
from the Project list. It lives from when the Operator opens the Agent until
they close it, and an Agent that nobody opened has none, so an Agent new in the
registry starts nothing. The Operator opens an Agent with a click on its header
in the Agents tree or on its Project's mark in Switch Project. Both ask `POST
/api/agents/<name>/main`, which answers the main session that lives and starts
one only when none does, so two clicks or two windows get the same one. When
none can start, the window says why, for example that the Project list has no
checkout of the store.

A main session whose program ends by itself (a crash or `/exit`) comes back at once
in its conversation. One that ended within a minute of its start keeps its place
and waits for the Operator, and one with no conversation yet starts as a new one, at
the latest with the next round, which comes every five minutes. A core restart brings back the main
sessions that were open and no other: one the Operator closed stays closed until
they open the Agent again. Which ones are open stands only in the saved session
list above, which keeps a main session also while its program is down.
`core.log` says of each start why it came: the Operator opened the Agent, the
last one is down and was not closed, or it was open when the last core stopped.
Every instance keeps the ones that were opened in it.

### What the agents report

Each agent reports its state to the core: starting, working, waiting for the
Operator (with what it asks) or idle (with the number of background tasks that
run on). The reporting is added on the agent's command line, so nothing goes into the
user's own settings, and an agent started elsewhere does not report. Claude
Code gets `--settings` with hooks that run `booster hook claude`, beside the
user's own hooks; pi gets an `--extension` and `PI_PROGRAM_STATUS=1`. The core
writes both files, `claude-settings.json` and `pi-agent-state.ts`, into its
state folder at each start. A hook prints nothing, never fails and ends within two seconds, also
when no core runs.

`booster list`, the tree, the Overview and the Board show two things on top of
that. An agent whose turn ended with something that the Operator has to answer
waits for them: a question anywhere in its last text, or a request near its end
such as "Tell me when it is installed". The mark goes with the Operator's next
prompt, or with Needs no answer in the bar over the session, which is also an
action of Search Everywhere; a prompt that a program typed leaves it, and so does
a restart. An agent whose turn ended while background tasks run on works, with a
mark and words of its own, until the last one ended; a server that it left
running shows as work for days. [docs/design.md](docs/design.md) has the rule, how
well it does, and the reasons.

`booster list -json` has both: `status` is what the program does, and prompts,
`booster close -idle` and `booster wait` go by it; `shown` is what the Operator is
shown, with `question`, the question's text, and `background`, how many tasks
run.

A Claude Code session also reports its work, which `booster list -json` and
the feed show beside its state: `usage` (model, effort and context),
`subagents` (the running ones and the last twenty that ended),
`filesWritten`, the count of the files at `GET /api/sessions/<id>/files`,
`lastWrite`, when it wrote one last, and `tool`, what the agent runs now or
asks about, with its command, file or question. These come from the hooks. The hooks around a tool run in the
background, so no tool call waits for them, and only for the tools that can
take a while or write a file: a Read or a Grep ends before its report would
say anything. A file that a
shell command wrote counts only when Claude Code names it in the command's
result, which 2.1.346 does with Opus 5.5 and not with Sonnet 5.5. pi's
extension reports the files that its write and edit tools changed.
`GET /api/projects/<name>/written?dir=` joins the files of every live session
in one checkout: the one written last, and each session's own in the order of
their first writes.

`GET /api/output?text=&session=` (one `session` for each) gives the turns that
hold a text, at most 200, the last said first, and
`GET /api/sessions/<id>/transcript` a whole conversation. The core finds a
transcript by the agent's own session id in the folders of Claude Code and pi,
so a request names a session and never a path, and one that the core does not
have is refused. It reads the file at each request, keeps no copy or index,
and logs none of the text. Claude Code's format is not documented: a line the
core does not know is skipped, and a session that said nothing yet has no
transcript.

The model, the effort, the context and the account's 5-hour and 7-day limits
reach only the status line command. When the user's Claude Code settings have
one, the session's `--settings` name `booster statusline claude` in its place:
it hands the input to the core, for 300 ms at most, and then becomes the
user's own command with the same input, environment and output, so that line
shows as before. The command is looked up at each run, in the project's
settings files too. Without a status line of the user's own there is no tap
and none of these numbers, since any status line takes a row of the terminal.
The limits belong to the account, so the feed has them once (`limits`), and a
window past its reset is left out. The work and the limits are kept across a
core restart.

A session started from inside another one, by `booster new` or by kalfa, keeps
which one it was (`startedBy`, from `BOOSTER_SESSION_ID`). `GET /api/agents`
joins that with kalfa's registry, threads and Tasks into the Agents tree: for
each Agent its main session, its workers, its orchestrators with their workers
and the ids of the live threads they sent, each live thread it received with
the session on it and that session's workers, the sessions the Operator
started themselves, and its repositories; last, the sessions no Agent owns.
Each session is in one place, by its id, with the sessions it started under
it; shells are left out. The tree uses the Overview's reads of kalfa, and
`?refresh=1` reads again; a window that shows it asks each minute while an
agent works and every ten minutes at rest, since a read runs kalfa three times
per Project. `GET /api/projects/<name>/changes?dir=` reads the
changes of one checkout once, for a session's card.

The same answer has `activity`, what the sessions of each Agent did, so the
Activity view costs no read of its own. The core joins the starts it saw with
the closed Sections and Tasks and the moves of the request threads, at most a
hundred for an Agent from the last fourteen days. kalfa gives only a thread's
last move, and the session list forgets a session that ended, so the core keeps
both for that time in `activity.json` in its state folder. An event whose time kalfa does not
know has only its day, or neither. The sessions whose row stays after their end
are in that file too.

Claude Code fires no hook on Esc or when a permission is answered with No, so
its terminal title says whether it works (a spinner glyph, `✳` otherwise), and
a single Esc ends a question. After a No the session stays waiting until the
next prompt. A Claude Code that reported nothing for ten seconds is waiting at
its start, most likely at the question whether it may trust the folder.

pi says its state with the program status escape (OSC 7501), which the core
takes out of its output. pi's own prompt events for extensions cannot say it:
a panel that stays open, such as pi-status's sidebar, counts as a prompt there
and hides every real one. The question of rpiv-ask-user-question is not in the
status, so the extension reports it.

### The name of a session

The core names each agent's session by the work that it does now, so a main
session that turns to another subject gets another name by itself. The name that
the Operator gave it stands before that, until they empty it.

| A session | Its name |
| --- | --- |
| with a kalfa Task: a worker, an orchestrator, one on the branch of a Task | The title of the card that is tied to the Task, else the Task's own name |
| on a request thread | What the thread asks, its first 60 characters |
| a main one, or one that the Operator opened with no Task | What the Operator's last prompts ask for, in 2 to 5 words |
| with none of these yet, and each shell | What its program calls itself |

For the third, each prompt of four words or more that the Operator typed starts
one run of Claude Code's `haiku` with no tool, which keeps the present name while
it fits. It uses the Claude subscription as [the sort](#the-cards-for-agents)
does, some 1,500 tokens a run, and none starts while the 5-hour or the 7-day
limit of the account stands at 95 % or more. "Name sessions by your prompts" in
Settings turns it off, and such a session has its program's title again. An
instance other than the main one names them only with `booster core
-name-sessions`. The core's log has a line for each run, with its time and
tokens and without the name.

The name is the same after a restart of the core. `booster list` shows it, and
`booster list -json` has it as `workName`, beside the Operator's `name` and the
program's `title`.

### What a session is about

The card on a session, in the Agents tree and on the map, has two short sentences: what
its work is for, and where that stands, in the colour of its state and with how
long it has been so. Claude Code's `haiku` writes them, in a run with no tool, when
a turn ends, when the agent asks something, and once in the first turn, a minute
after it began. When the card opens on words that are older than the agent's state,
or older than two minutes while it works, new ones come while you look, in some 4
seconds.

A run gets what kalfa says of the work, the end of the conversation and the present
sentence on the task, which stays the same while it fits. It takes some 3,000 tokens
of the Claude subscription, and none starts while the 5-hour or the 7-day limit of
the account stands at 95 % or more. "Say what each session is about" in Settings
turns it off (`sessions.briefs`). The card then has the first sentence of the Task's
goal, or the session's name, and what the agent does at the moment. An instance other
than the main one writes the sentences only with `booster core -brief-sessions`. The
core's log has a line for each run, with its time and tokens and without the
sentences. `booster list -json` has them as `brief`, and a finished and a past session
keep the last ones.

### Prompts that wait

A prompt that `booster prompt` sends becomes the agent's next turn. Typed
while the agent works, it would land inside the turn; while the agent asks, its
Enter could answer the question; and while the Operator writes, it would join
their text and send it. So it waits in the session until the agent is idle, its
input is empty and it has been quiet for a second (no report, no change of
state, no key from the Operator), and the command says it was queued. Each
prompt that waits follows only once the agent took the one before: it began a
turn or a conversation (`/clear` keeps it idle, but reports a start), or it is
busy, or 15 seconds passed. At most 32 wait in one session. A program that is
no agent gets its prompt at once.

`booster prompt -if-ready` is for a prompt that is wrong a moment later, such as
a `/clear`: it is typed only where it would not have to wait. Otherwise nothing
is typed or kept, and the command exits with status 3 and says `not ready:`
with the reason on stderr: `turn`, `question`, `draft`, `panel` (a menu),
`quiet`, or `queue` when other prompts wait before it.

Whether text stands in the input is read where it is certain: for Claude Code
from its input box on the core's own screen of the session, where a hint is
faint and typed text is not, and for pi from booster's extension, which reports
it. Keys alone cannot say that a text was deleted by hand, so they count only
until the screen or the extension has spoken, and any doubt holds the prompt.
Text that booster typed without Enter counts as the Operator's. Focus, mouse
and scroll reports and the answer to a question are no text. An open menu, such
as `/model`, holds a prompt too.

The bar over the session says how many prompts wait and why, and Deliver now
(Ctrl+Shift+D) types the first one at once. The text in the input stays: the agent
sets it aside, the prompt goes in alone, and the text is back in the input after
it. With Claude Code this is its own Ctrl+S, which keeps one text only and drops
an earlier one, so booster does not use it after the Operator did, until the next
prompt has given their text back. Then, and where only the keys tell of a text,
the prompt waits on and the window says why. `booster prompt -now` and Send to a
session on the Board do the same with a text in the input, or fail and type
nothing. `booster close -idle` waits for unsent text as well, also for one that
was set aside. The first prompt of a new session is an argument of its program, so
nothing can stand before it.

The prompts that wait are kept with the sessions and go on waiting after a core
restart; a close that waits is not kept. When the program ends before they were
delivered, a notification says how many there were and how the first one
starts.

A `UserPromptSubmit` hook must not block a prompt that booster typed
(`"decision": "block"`): Claude Code (2.1.346) puts the text of a blocked prompt
back into the input, where it stands as text that the Operator has not sent and
holds every prompt after it until someone clears it. A hook that does not want
the prompt stops it with `"continue": false`. No turn begins then, the input
stays empty, and the next prompt follows.

### Results that wait

The result of an Agent's work (a worker's, an orchestrator's, the end of a
request) comes as a prompt of its own: kalfa sends it with `booster prompt` to
the session that started the work, else to the Agent's main session, and it
waits its turn there as any other prompt does. Only a result that no session
took, since none lived or the prompt was refused, waits in kalfa and comes with
the Operator's next prompt. kalfa tells the core of such a one, so that the
Operator learns that it waits:

```sh
booster result -agent shop -session 1a2b3c4d 'Task fix-cart closed by its worker'
```

`-agent` (required) is the kalfa Agent whose work ended, and `-session` the
`BOOSTER_SESSION_ID` of the session that started the work. The text says what
ended; `-` reads it from stdin. It is kept as one line of at most 300
characters: each run of blank space becomes one space, and a longer text is cut.
The result waits for that session while an agent lives in it, else for the
Agent's main session, the live one or the next one that starts. So a session
that has ended is no fault, and neither is a call without one. Who gets it is
worked out anew each time, as kalfa does it. Like `booster prompt`, the command
reaches the core that runs the calling session. It prints nothing when the core
took the result.

| Status | Meaning |
|---|---|
| 0 | The core keeps the result |
| 1 | It does not, and stderr says why: no core runs, or the core refused the Agent's name or an empty text |
| 2 | The command line is wrong; a booster older than the command answers 2 as well (`unknown command`) |

The notification names the text and comes also with no window open. There is one
for each session that results wait for, with their number and the last text, and
it stands beside that session's own notifications. It stays until the Operator
looks at the session, and a click opens it; for an Agent with no main session,
the click starts one. The Agents tree marks the Agent's header, and the row of a
session that is not the main one, until the same moment. In the session, the bar
over it says that a result waits until the next prompt begins a turn. `/clear`
and a turn that the end of a background task begins leave it there, since kalfa
gives no result with them.

The core keeps what waits in `results.json` in its state folder, with the
session in which the Operator saw it. After a core restart the notifications of
those not seen come again. When a session ends, its results wait for the Agent's
main session and count as not seen. One that no prompt brought in 30 days is
dropped, as in kalfa. The feed has them as `results`, `POST /api/results` takes
one (`agent`, `session`, `text`), and the core's log has none of the text.

### Finished sessions

A worker that did its Task has its session ended by kalfa, and the tree lists
the sessions that live. So that the Operator learns that it finished, the close
can say so, and the row stays:

```sh
booster close -idle -finished fix-cart 1a2b3c4d 'the cart adds up, merged as PR #12'
```

`-finished` names the kalfa Task that the session's agent did; it needs `-idle`.
After the session's id comes one line on what came of it, or `-` for stdin, kept
as a result's line is. The session ends as with `-idle` alone, and only this
close makes it a finished one: a session that the Operator closes, whose program
ends by itself, or that goes on after a core restart while the close waited is
like any other. A close without the option keeps no row.

| Status | Meaning |
|---|---|
| 0 | The session ended, or stdout says `queued:` and it ends with its agent's turn |
| 1 | It does not end, and stderr says why: no core runs, no such session, an empty text, or a program that is no agent |
| 2 | The command line is wrong; a booster older than the option answers 2 as well, and ends nothing |

The row stands where the session stood, as high as before, with a grey check,
the session's name, the line and the time of its end; the card beside it has the
whole line, and which session has the result. A click, or Enter, opens that
session and takes the row away; where none lives it starts the Agent's main
session. A right click offers both, and Delete takes the row away.

The row goes by itself once the Operator looks at the session that got the
result: the one that started the work while it lives, else the Agent's main
session. Only a look that begins after the end counts, not one in the first
second, when a window that showed the session goes on to another one by itself,
nor one while prompts wait in that session, since the result may be among them.
Whoever sits in that session all the time keeps the row until they come back to
it. The Operator may never open a request session or an orchestrator: the row of
a worker whose result went there goes when that session ends, if not before.
After seven days a row goes in any case.

The feed has the rows as `finished`, each a session with its `finished` (`task`,
`text`), `ended` and `for`, the session that has the result. `DELETE
/api/sessions/{id}?whenIdle` takes `finished` in its body, and `DELETE
/api/finished/{id}` takes a row away.

### Past sessions

booster keeps every agent session that ended, with no limit in time. The clock in
the header of the Agents tree, or P with the keys in the tree, shows the recent
ones: at most five workers, orchestrators and request sessions of each Agent, of
the last three days, under what started them or under Past at the foot of their
Agent's group. The tree is without them until then, and the window remembers the
choice.

All past sessions, a row at the top of the tree while they show and a command of
Search Everywhere, lists every one by the day it ended: with its Agent, its Task
and what came of it, when it ended and how long it ran, also the main sessions
and the Operator's own. Words in the filter narrow the list (a name, a Task, a
result, a branch), and so does an Agent beside it; Past in an Agent's group opens
the list with that Agent. Down goes from the filter to the rows, and Enter or a
click opens one: its result, its Task, when it ran and who started it, then its
transcript, read-only. Esc leads back. The folder of the session may be gone.

**Bring it back** on that page starts the session again in its conversation, with
its Agent, its Task and its place in the tree. When its checkout is gone, booster
makes it again from the branch. Without the button the page says why: Claude Code
deleted the transcript, the branch is gone too, or the conversation goes on in
another session.

Claude Code deletes a transcript after some time (`cleanupPeriodDays` in its
settings); such a session says so and still shows its Task and its result. One
that ended before booster kept past sessions says so too, where it is not certain
which transcript is its own.

`past-sessions.jsonl` in the core's state folder holds them, a line for each
thing that became known, and no words of a transcript. A booster from before the
file leaves it alone, and the next start takes over what ended meanwhile. `GET
/api/past?text=&agent=&limit=` gives the list, where `agent=-` asks for those of
no Agent, `GET /api/past/<id>` one of them with how its Task was closed, and `GET
/api/sessions/<id>/transcript` its transcript.

## The code

| Path | What it holds |
|---|---|
| `main.go` | Embeds the built page and hands the command line to `internal/cli` |
| `internal/cli` | The commands |
| `internal/core` | The core: the HTTP/WebSocket API on a Unix socket (mode 0600) and on loopback TCP with a token, the client, the detached start |
| `internal/project` | The Project registry, the worktrees from git, the kalfa project key, the import |
| `internal/offers` | The repositories of kalfa's Agents that no Project has, and the ones put away; what a yes would do, the add, and the clone with its stop and its clean end |
| `internal/files` | A checkout's files for the code room: a folder's entries with git's ignored marks, a file's text with its version, a save only over that version, and the watch of the folders the window shows |
| `internal/changes` | What changed in a checkout since its base (its merge base with the main branch, or HEAD in the main checkout), untracked files included, with each file's counts and its text at the base; the tracker that reads it again for the window that shows the checkout |
| `internal/gitcli` | Runs git for the core, which only reads, but for a checkout made again: cut off from the core's own git variables, and without optional locks |
| `internal/cards` | The cards: what an agent and the Operator may change on one, the archive, the prompt that an agent gets with some of them, and what comes in from an older booster; several cards as one; what became of those of Ready; `boundary.go` says what may lie in which folder, and `disk.go` alone knows the files |
| `internal/cardwork` | The cards with their work: In work and For you from a card's Task and its session, the cards of Tasks that have none, what a card in work refuses, and Send back; the Giver, which gives the cards of Ready to the Agents' main sessions, and what it says to them; the folders of the cards, as kalfa names them for the Projects |
| `internal/sorter` | The sort of Inbox: when it runs, what the run is asked (`system.md`) and answers (`answer.schema.json`), and the proof of what is already built |
| `internal/headless` | A headless, read-only run of Claude Code, as Ask about code, the sort and the names of the sessions use it |
| `internal/naming` | The name of the work that a session does now: from its card, Task or thread, else by a short run of a small model over the Operator's last prompts |
| `internal/notes` | The form of a note as a booster from before the cards keeps it in its file |
| `internal/feed` | What is open now, the Projects, the sessions in them, the finished ones that keep a row, the cards and the results that wait, pushed at each change |
| `internal/activity` | What the Activity feed needs and nothing else keeps: the sessions that ended and the moves of the request threads; and which finished sessions keep their row in the Agents tree |
| `internal/past` | Every session that ended, with its transcript's id, its Task and what came of it, in a file that only grows |
| `internal/bringback` | Whether a past session can come back, why not, and its way back, with its checkout made again from the branch |
| `internal/attention` | What the Operator is told, and when |
| `internal/results` | The results of the kalfa Agents' work that no session took and that wait for the Operator's next prompt, and which session gets a result |
| `internal/desktop` | The desktop notifications, over D-Bus; none on macOS yet |
| `internal/memsync` | When kalfa's memory sync runs, and how this machine stands with the others |
| `internal/elsewhere` | The work of the Operator's other machines, as new as the last sync, and the clicks that go on with it here |
| `internal/sleep` | Has the machine wait with its sleep until something is done: logind's inhibitor on Linux, IOKit on macOS |
| `internal/overview` | The Overview: kalfa's answers kept per Project, joined with the worktrees and the live sessions; the Tasks, and the Plan of a card that is one, read again at a sign, for the cards; the Agents with their sessions and threads, and the Agents tree by who started what |
| `internal/kalfa` | Runs kalfa and reads its JSON |
| `internal/kalfasetup` | kalfa set up from the window: an Agent for a Project, the Modules, kalfa in the settings of the coding agents; each with its plan |
| `internal/keeper` | Starts the main session of a kalfa Agent that the Operator opens, and starts a new one when it ended by itself with no conversation to go on with |
| `internal/agentstate` | An agent's state, from its reports, its title or program status, and the Operator's Esc; the question in its last text, and what the Operator is shown; its activity (turns begun, the last thing it did) |
| `internal/agentwork` | What an agent's work shows beside its state: its model and context, its subagents, the files it wrote, and the account's limits |
| `internal/brief` | What the work of a session is for and where it stands, in two sentences that a small model writes |
| `internal/transcript` | What the agents said and were told, read and searched in the transcripts that Claude Code and pi keep; which one is that of an old session |
| `internal/agents` | What makes the agents report: Claude Code's hooks and the tap in front of its status line, pi's extension |
| `internal/priority` | The lower priority of what booster starts for an agent |
| `internal/setup` | The first setup: the state of each step, the tools and how a missing one comes to this system, and what was skipped |
| `internal/shellenv` | The login shell's environment, for a core the desktop started, and its `PATH` read again while a tool is missing |
| `internal/realpath` | A path as git and the system name it: links resolved, and on macOS the case on the disk |
| `internal/proctest` | What processes run, for tests |
| `internal/bustest` | A D-Bus bus for tests, with a stand-in for logind |
| `internal/gittest` | Git repositories for tests, with git cut off from the user's configuration |
| `internal/instance` | The instance and its runtime, state and config folders |
| `internal/jsonfile` | Small JSON files, written whole |
| `internal/oneline` | One printable line of a text from outside |
| `internal/settings` | The settings file: its schema, which Settings draws, a change of one key, and the hand edits |
| `internal/theme` | The themes: the six that ship and the files of the themes folder, each colour resolved |
| `internal/behind` | The windows below booster's on an X11 desktop, as one small picture; it speaks X's own protocol through `jezek/xgb` |
| `internal/glass` | The desktop's picture and the windows on it as glass: blurred, in the tone of a theme, whose words can be read on it over anything |
| `internal/oklab` | Colours in OKLab, for the glass and the check of the themes' contrast |
| `internal/session` | `session.Backend`, what the core needs from a session host |
| `internal/session/ptyhost` | The PTY session host: each program on its own PTY, its output fed to an emulator (`charmbracelet/x/vt`) so a window that attaches later gets the screen; the saved session list, the resume after a core restart, the restart of every agent's session on a new harness and the main sessions that are to start again; the prompts that wait for an agent's next turn |
| `internal/window` | The Wails window, one per instance, and its frame on Linux: where it stands and what the desktop shows; its page talks to the core directly |
| `internal/webviewgpu` | Draws the webview on the integrated GPU of a hybrid laptop |
| `frontend` | The page: React, xterm.js and Monaco in the chosen theme over `src/theme/tokens.css`; `start.ts` opens the window with `opening/`, the jellyfish, before it loads the page; `model.ts`, `ui.ts`, `keys.ts`, `railOrder.ts`, `cards.ts`, `board.ts`, `joined.ts`, `share.ts`, `cardCommands.ts`, `overview.ts`, `tree.ts`, `restart.ts`, `shells.ts`, `code.ts` and `changes.ts` hold its logic, with no DOM; `codeRoom.ts` opens, saves and reloads the files, and `editor/` holds Monaco and the review's diff |
| `packaging` | What the Makefile does on each system (`Linux.mk`, `Darwin.mk`), the desktop entry and the icon, and the macOS app with its check |
| `design/logo` | The drawing of the logo, and what makes the rest from it: `make.mjs` the icon, the mark in the window and the layers of the opening (`frontend/src/logo`), then `packaging/macos/icon.sh` the icon for the Mac |
| `spikes` | The platform and session spikes, kept as the record of Parts 1 and 2 |

## Known gaps

The restored screen matches xterm.js for a shell, Claude Code and pi (see
the session spike in [docs/stack.md](docs/stack.md)), with these gaps: on the
alternate screen the main screen's visible lines are not restored; soft-wrapped
lines come back as hard line ends; the pen, the character sets, the keypad
mode and the kitty keyboard flags are not restored; and the emulator, not
xterm.js, answers the queries a program sends before a window attaches. A
fullscreen agent (Claude Code with `"tui": "fullscreen"`, pi) keeps its own
history, so a search covers only its screen as it is; Search Everywhere's
Output finds what it said before.

Claude Code's title can turn to `✳` up to 0.1 s before its hook says that it
asks something, so a session may be idle for that moment before it is waiting.
A prompt sent as soon as a new Claude Code is idle can be lost, since its
SessionStart hook fires before it reads its input.

A background task that is stopped in Claude Code's `/tasks` panel is not
reported. The window knows it from the processes, but `booster wait` and `booster
close -idle` go by the report, so they wait until the agent's next turn has
ended.

The emulator takes about 0.3 MB of output a second once the scrollback is full
(10,000 lines), so a program that prints faster than that is slowed down.

A pi extension that asks with its own UI and does not mark it as blocking
shows as working while it asks; only rpiv-ask-user-question's question is
known.
