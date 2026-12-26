---
title: "booster: an IDE for the agentic workflow"
description: "One project-based desktop IDE (Wails 3, Go) with a JetBrains feel that hosts Claude Code and pi sessions, Actions, agentic config, usage analytics and a Task board; two spikes test the Linux webview and the session host first."
type: plan
status: proposed
topics: [ide, agents]
---

booster replaces the pair of Herdr (agent panes) and ttt with symbiosis (code
reading) with one IDE. It hosts the agentic workflow (agent sessions in full
terminals, Actions, agentic config, usage analytics, a Task board) and the
classic IDE side (git, diff review, debugger, search, go to definition, run
configurations), and it opens projects, not folders. It is the Operator's
daily tool first and is shared once it is good. Better code review for the AI
era is a later Plan, built on top of this one.

**Done when:** the Operator does one full working week only in booster, with
no separate Herdr or ttt window.

## Decisions

| # | Question | Decision |
|---|---|---|
| 1 | Audience | The Operator's daily tool first; shared with others once it is good |
| 2 | GUI or terminal | A GUI, on the condition that full terminals run inside it |
| 3 | Agents on day one | Claude Code and pi |
| 4 | Host | Its own desktop app (first named as Tauri; see 9) |
| 5 | Session backend | An own session host behind a `SessionBackend` interface; tmux may come later as a second backend |
| 6 | Shape | A thin shell, a web frontend behind a `Platform` interface, and a headless core that owns the sessions (see [stack.md](stack.md)) |
| 7 | Code-OSS | Level 3, parts as libraries: own shell and layout, Monaco as the editor, chosen `monaco-vscode-api` services; not the workbench, not a fork (2026-11-22) |
| 8 | Core language | Go, the same binary as the shell (`booster core`); the Operator prefers Go and is open to Rust |
| 9 | Shell | Wails 3: it passed the platform spike, so Tauri 2 and Electron were not measured (2026-11-22) |
| 10 | UI framework | React with TypeScript; the editor and the terminal are imperative widgets inside it |
| 11 | Wails on Ubuntu 22.04 | The GTK3 build tag (WebKitGTK 4.1): the default GTK4 backend needs GTK 4.10+, the laptop has 4.6.9 (2026-11-22) |
| 12 | How clients reach the core | One HTTP/WebSocket API on two listeners: a Unix socket (mode 0600) for local tools, and loopback TCP with a token for the window's page, which talks to the core directly (2026-11-22) |
| 13 | Scope of Parts 3 and 4 | The core and a minimal window; Part 3 ends when booster replaces Herdr for a day of work; kalfa's herdr Module sees only Herdr until a later part (2026-11-22). Part 4 replaces ttt and ends when the Operator says so: booster is their main tool from 2026-12-02, and what they find while they use it is fixed as they go (2026-12-02) |
| 14 | Agents across a core restart | The core owns the PTYs; each agent gets a session id at start and is started again with resume after a core restart; a development build runs as a separate instance; a holder process per session stays a later option behind `session.Backend` (2026-11-22) |
| 15 | How booster knows a Project | An own registry (`$XDG_CONFIG_HOME/booster/projects.json`: name and main checkout), worktrees from `git worktree list`, the kalfa project key computed as kalfa does, a one-time import of `~/Projects/Active` (2026-11-22) |
| 16 | How the Board reads kalfa | Through kalfa's CLI, with new `--json` output; booster does not read kalfa's files (2026-11-22) |
| 17 | Instances | Every build is the dev instance unless `make install` stamps it as the main one; `BOOSTER_INSTANCE` names another for one run; each instance has its own runtime, state and config folders, so a dev instance has its own Project list (2026-11-22) |
| 18 | Agent state | The agents report it (working, waiting for the Operator, idle), with the reporting added to each session at start: Claude Code hooks through `--settings` that run `booster hook`, a booster pi extension through `--extension`; nothing goes into the Operator's global settings (2026-11-22). Claude Code's terminal title says whether it works, since no hook fires on Esc or on a No; the hooks say why it stopped. pi's state comes from its program status (OSC 7501, `PI_PROGRAM_STATUS=1`), and the extension adds the session id and the question of rpiv-ask-user-question: pi's prompt events count a panel that stays open (pi-status's sidebar) as a prompt and hide every real one while it is open (2026-12-01) |
| 19 | What the Board holds | The Tasks, open Plans and open deferred items of every Project (closed Tasks for 14 days), the personal deferred items once; an open Task with the worktree that has its branch and the live sessions in it (2026-12-01). Also the finished Plans that a closed Task still on the Board worked on; in the window an agent's mark stands on the one Task the Agents tree gives its session, since several Tasks can share a branch (2026-12-12) |
| 20 | How fresh the Board is | The core keeps each Project's answer and runs kalfa again only when a client asks and the answer is older than 60 s or the client forces it, at most 4 kalfa at once, one read for all clients. A full read of 9 Projects took 1.1 s and 5.3 s of CPU, so the window's 2 s poll cannot carry it. Watching kalfa's folders would tie booster to its file layout; a batch command in kalfa may come later behind the same API (2026-12-01) |
| 21 | The core's environment | A core not started through a terminal runs the login shell once and gives its environment to kalfa and the sessions: the desktop session's PATH has Node 14, on which kalfa does not start. Own code; `haroldadmin/pathfix` (last change 2020) appends the shell's PATH, so the old Node would still win (2026-12-01) |
| 22 | The rules of the agent state | A single Esc ends waiting; Ctrl+C does not, since Claude Code 2.1.333 keeps a permission and a question open on it. A No by Enter stays waiting until the next prompt. A finished turn with background tasks is idle with their count (the Operator is shown it as working, and one that ends with a question as waiting, since 2026-12-14; see [design.md](design.md)). A new agent session id (`/clear`, `/new`) is saved for the resume. Rejected: the hooks alone (Esc fires none), the title alone (a question and a finished turn look the same), and reading the transcript or the screen (undocumented formats) (2026-12-01) |
| 23 | The window's shape | The window opens on the Board of every Project. A rail on the left has the Board as its first row, then the Projects in the Operator's own order, each with its strongest agent state, and last Folders, the sessions of folders in no Project (once Elsewhere). The selected Project's sessions are tabs on top, its worktrees included, and its two rooms, agents and code, are one key apart. A tab has the program's title or the Operator's name, which the core saves; the order is the start order, and closing a working or waiting agent asks once. Direct keys (Ctrl+Shift+letter, which xterm.js sends nothing for) and no prefix. A click on a Task on the Board goes to its session, or starts one in its worktree. The full design is [design.md](design.md). Rejected: a tree without tabs, a prefix key, a Board click that sends a prompt (an Action, a later part), a Projects home with terminal previews, Project tabs on top as in Herdr (2026-12-01; the rail, the Board first and Folders 2026-12-02) |
| 24 | Notifications | The core sends them over D-Bus (`godbus`, already in the build through Wails) when an agent starts to wait or ends its turn, unless the window shows that session in focus; sound only for waiting; a click opens the session. The core is the only part that sees each change when the window is closed, which Wails' notification service does not cover (2026-12-01) |
| 25 | The window's terminals and state | Every session stays attached and only the shown terminal has the WebGL renderer, since WebKitGTK keeps 16 WebGL contexts per page; the core pushes the state over one WebSocket; the page's logic is tested with Vitest (2026-12-01) |
| 26 | What else the day needs | In the window step: copy and paste, OSC 52 (write only), links in the browser, one window per instance, a desktop entry in `make install`. The Action prompt bar and the folder field leave the window, the prompt API stays. Splits, drag and drop and themes stay out (2026-12-01) |
| 27 | Where the core runs | The window starts the core as its own transient systemd user service per instance (`booster-core`, `booster-<instance>-core`) through `systemd-run --user`, with the window's environment, and forks it only without a user systemd. A fork stayed in the cgroup of what started the window: GNOME moves only the window into its app scope, so the core and every agent sat in GNOME Shell's own service, which ends all its processes when the shell crashes, and from a terminal in Herdr they sat in Herdr's service (2026-12-01) |
| 28 | Notes | The Operator writes an idea down with Ctrl+Shift+N, one note per idea, in their own words; the core keeps the notes as a raw inbox per instance, apart from kalfa's shaped deferred list, and the window shows them in a pane of their own on the Board page, apart from kalfa's items, the current Project first (2026-12-02). A note reaches an agent through Send: typed into an agent session of its Project, or as the first prompt of a new one, in a frame that says where the Operator was; the core marks it sent only once it arrived. Rejected: notes as kalfa deferred items (raw text in a shaped list, no sent state), a running notepad per Project (no state per idea), an agent that pulls the notes by itself (2026-12-01). Since Part 7 the notes have a place and a view of their own in the pane's stead (see 36) |
| 29 | The full window | Shaped in three rounds of a clickable mockup ([design.md](design.md), `design/mockup/`): the Board as Now, then Projects (the live work as tiles, then one line per Plan in each Project), until 37 gave the live work to the Agents tree; an agent's state with one mark and colour everywhere, amber only for waiting and magenta only for the current place and the focus; a tosak theme, dark only, at JetBrains' density; Ctrl+Shift+letter for booster's own commands in both rooms, and JetBrains' editor keys while the editor has the focus (2026-12-02) |
| 30 | Code navigation | Language servers that the core starts, one per worktree and language from a table of languages, connected to Monaco through `monaco-languageclient`: gopls and typescript-language-server in Part 4, for the Go and TypeScript of the Operator's Projects. Rejected: TypeScript only (most of booster, cloud-infra and pult is Go), and tree-sitter outlines only (less than ttt has today) (2026-12-02) |
| 31 | Ask about code | One headless Claude Code run (`claude -p --restricted`) for the thread of a checkout, with Read, Grep, Glob and Claude Code's read-only commands (read-only git among them), Opus at medium effort, and the selected lines as the prompt; the answer streams into a drawer, a follow-up goes on in the same run, and after the run ends (ten minutes after its last answer, or at Stop) a follow-up resumes the conversation. An answer is kept as a note, or pasted as a draft, without Enter, into an agent of the checkout. It is not an Agent session, and the sessions in the worktree are not touched. Rejected: the worktree's Agent session (the question interrupts its work or waits behind it, and the answer stays in the terminal), and a direct model API call (a paid call per question with an API key, and the model cannot read more of the code) (2026-12-02; the tools, model, thread and Send 2026-12-03) |
| 32 | The end of Part 4 | The Operator says the window is done; the faults found in daily use form Part 5's first step, as a fixed list. Rejected: a last step of Part 4, added after its finish line was set, and the deferred list (2026-12-03) |
| 33 | Part 5 | Layout and settings, with the agents' panels as the first views in them: each panel a view, side bars with the sections the Operator chooses, settings and themes. Rejected: the agents' panels in today's fixed layout (they would move again) and customization with no new panels (a model without users) (2026-12-03) |
| 34 | Plugins | A later part of their own; Part 5 builds the settings and the views so that a plugin can add a view, and sets what is a setting and what is a plugin. Rejected: the plugin API in Part 5 (2026-12-03) |
| 35 | kalfa on booster | kalfa's auto flow (the successor tab, `kalfa board`, `kalfa space`) reaches booster through a Plan in the kalfa repository, on booster's socket API (`new`, `prompt`, `list`); booster adds only what kalfa lacks. Rejected: a step of Part 5, and waiting until after it (2026-12-03) |
| 36 | Part 5's design | Shaped in a fourth round of the mockup ([design.md](design.md#views-in-slots), `design/mockup/part5.html`): views in JetBrains slots (a top and a bottom slot per side, a bottom panel), moved by drag or a menu, the layout under `layout` in the settings file; Sessions, every Project's sessions in every place with a card on hover; a Notes place and a Notes view that replaces the Board's pane; a Settings place over one settings file with a schema; a theme file of role colours with three dark presets; the mark of the file written last and Written order; Search Everywhere's Settings and Output tabs; and the rule for what is a setting and what is a plugin. The File system and Terminal views are drawn and built after Part 5. Rejected: VS Code's folding containers, the session's details inline in the list, the sessions as rows of Projects, a light preset and VS Code themes (2026-12-04) |
| 37 | Agent first | The way in is a kalfa Agent's main session, since an Agent then owned several Projects and a list of Projects left open which session to ask (since kalfa's ADR 0005 of 2026-12-12 an Agent has one). The Agents tree takes the rail's place and shows who started what; the agents' room is the main session with the Activity feed beside it and no tab strip, which changes 23; shells leave the tabs for a Shells panel at the bottom, one per checkout and one in `~`. Shaped in a fifth round of the mockup ([design.md](design.md#the-agents-tree), `design/mockup/agents-tree.html`). The tree replaces Part 5's Sessions view; the room, the shells and the Board's groups are Part 6. The Board is the big picture of the work, a row per Project with Done, Now and Next, and leaves the Agents, their threads and the live sessions to the tree ([design.md](design.md#the-places), `design/mockup/board-overview.html`). Rejected: tabs with the main session first, a column of cards, a drawer, a split, the main session docked, and one shell for everything; for the Board, the tree's spine, a time line per Plan, and three columns for all Projects together (2026-12-12) |
| 38 | The Board of cards | The Operator's notes are work for agents, so they become cards on a board with the columns Inbox, Ready, In work, For you and Done: one place to write, sort, approve and follow them. The cards live in booster's core and agents reach them through `booster card`. Agents read and shape the cards in Inbox without asking, and start only a card that the Operator moved to Ready; that move is the Operator's yes. From In work on, a card's place comes from kalfa and the session, never by hand. Inbox is in groups that open in place (New, a row per topic, To close, Later), sorted by an agent, so that it does not pile up into a list to scroll through. A Project shows by a mark of letters and a colour of its own ("easier to read and differentiate"). A closed card stays in Done for 14 days and then in an archive; only the Operator deletes one. The window opens on this Board, and the Board of 37 becomes the Overview, the big picture one key away. Part 8 built this: the cards took the place of the notes of 28 and 36, and the decisions and steps before this one call the Overview the Board. Shaped in two rounds of a mockup (`design/mockup/board-cards.html`). Rejected: cards in kalfa; in Inbox, a group per Project (most cards can be of one) and a group by age (it only hides); lanes per Project (they hide For you in a narrow window) and Project names in text; a card that opens in a popup or a side panel (both cover columns); sprints, estimates and assignees; every closed Task in Done (116 in 14 days, so Done holds only those that came from a card); and a limit of two cards in work per Project ("i want no limits for now") (2026-12-13) |
| 39 | The core on macOS | A fork in its own session, the way that Linux keeps for a machine without a user systemd (see 27). macOS has no cgroups, and the children of an app live on after it quits: measured on macOS 26 for an app that was opened as Finder opens it. Its folders are those of Linux, `~/.config/booster` and `~/.local/state/booster`, since kalfa, Claude Code and pi keep theirs in the home folder too and the documents then hold for both systems; the socket is beside the state, since the system empties the temp folder of what nothing used for three days and gives no other runtime folder. Rejected: a launchd agent (its label stays taken after the core ends, so a second start fails until a `bootout`; its property list would hold the whole environment in a file; it runs only in a login window's domain; and macOS lists it as a background item that a click forbids), and `~/Library/Application Support` (2026-12-13) |
| 40 | The app on macOS | `make install` builds `booster.app` on the Mac that runs it, with an ad hoc signature, into `~/Applications`, and a script `booster` on the `PATH` that starts the program inside it. The app is what Spotlight opens and what macOS' notification service asks for; the script is no link, since a program started through a link does not find its app. `make check build` runs on the developer's Mac before a merge. Rejected: the free macOS runners of GitHub, which did this until 2026-12-22 and often came late or not at all; a Developer ID and a notarized download (a yearly payment, and needed only once others install booster without building it), a Homebrew formula (the same build with one more place to keep), and a universal binary (an app is built where it runs) (2026-12-13, the checks 2026-12-22) |
| 41 | The keys on macOS | Each system has its own table in `keys.ts`, and every label, the editor's keys and the README's table follow from it or are tested against it. On macOS Cmd stands where Linux has Ctrl, with the same letter, and Ctrl goes to the program: booster takes only Ctrl+Tab and Ctrl+Shift+Tab of it, as macOS' own Terminal does. A key differs from that rule where macOS has another use for it. Cmd+Shift+3 to 6 take pictures of the screen, so the views have Cmd+Option and a digit; Option and a digit type a character on many keyboards, so the sessions have Cmd and a digit; each form of Cmd and the backquote goes to the app's next window, so Shells has Cmd+Option+0; Cmd+Q quits, so the documentation has JetBrains' Ctrl+J. Copy, paste and close are those of every Mac app. Labels are words (`Cmd+Shift+P`), the same in the window and in the docs. Rejected: the symbols of the menu bar, which the docs would have to repeat, and Option as Meta in a terminal, since it would take away the characters that Option types and Claude Code knows them (2026-12-13) |
| 42 | Notifications on macOS | The core sends them, as on Linux (see 24): a process of the app's bundle with no window may ask for the permission, show, replace and withdraw, and it gets each click while its main thread runs a loop and the window leaves the service alone. macOS itself opens the app at a click, and the core tells the window which session to show. The service takes the ad hoc signature, and the permission held after an update with another one. It knows a program by its bundle, so a build that is not the installed app has none. Without the permission a button at the foot of the left side says so, and a click on it opens the system's settings. booster calls the service itself: Wails' own service hides the error, gives up on the question after three minutes and cannot tell a refusal from a question that waits (2026-12-13) |
| 43 | Cmd+Q on macOS | A quit is held until the page has saved, three seconds at most, while the main thread serves the page's answer, and then goes on. Wails lets an app answer only yes or no, and a no would cancel a logout (2026-12-13) |
| 44 | A hidden window on macOS | WebKit's own switch for the timers of a hidden page, `_setHiddenPageDOMTimerThrottlingEnabled:`, is turned off when that WebKit has it. A hidden page otherwise gets one timer a second, so a terminal falls behind its program; `inactiveSchedulingPolicy` and an activity of the process change nothing. The switch is not in WebKit's headers, which only an app in Apple's store may not use. Rejected: a pump of the page's timers through `MessageChannel`, which would replace `setTimeout` for every library (2026-12-13) |
| 45 | Supervised work | The Operator writes the code and an agent helps, for topics that they do not know yet: the scope and its parts in the session, two keys and a helper beside the code in the editor ([supervised.md](supervised.md), 2026-12-18, after a trial on a real card). Rejected: a tree of intents to read after an agent wrote the code, and a fresh agent for each question |
| 46 | The look of the window | The island: one pane of glass, a dark well for what is read, and a black pill that says where the window is and becomes what it asks; six themes with Deep water as the standard one, a light one among them; glass on Linux too, which the window draws below its page from the desktop's picture and, on X11, the windows behind it; and motion that shows what came from where ([design.md](design.md#the-look), `design/mockup/whole-ui.html`). It ends 29's tosak theme, dark only and with magenta for the current place, the title, top and status bars, and 36's three presets, and it takes up the light theme that 36 rejected. Rejected: One line, The working model (too near the Operator's home page) and a solid window on Linux (2026-12-22) |

## 1. Platform spike

**Done when:** one xterm.js frontend runs Claude Code and pi in Wails 3
(WebKitGTK 4.1, GTK3; see 11) on the Operator's laptop, measured on both the AMD panel and
the NVIDIA monitor with the WebGL and DOM renderers; if it lags, the same
frontend is measured in Tauri 2 (WebKitGTK, GTK3) and Electron; the Operator
picks the shell.

- [x] One minimal frontend with one xterm.js terminal on a local PTY, in Wails 3.
- [x] Input latency and output throughput, per renderer and per GPU, in one table ([stack.md](stack.md#measured-on-the-laptop-2026-11-22)).
- [x] The Operator's own check of Claude Code and pi in the window, on both monitors. The first check showed each update one update late, because Wails turns WebKit's DMA-BUF renderer off on this laptop; with the webview on the AMD GPU and DMA-BUF on, both agents run with no lag.
- [x] The Operator's choice recorded in the Decisions (9). Wails did not lag, so Tauri 2 and Electron, with their memory, were not measured.

## 2. Session spike

**Done when:** a prototype session host keeps one Claude Code and one pi
session alive across a restart of the window, restores the screen on
reattach, keeps xterm.js scrollback and search, and delivers an Action prompt
to each agent.

- [x] A Go session host on `creack/pty` and `charmbracelet/x/vt` with a socket protocol (`spikes/session`, see 12).
- [x] The restored screen and scrollback compared with `@xterm/headless` on the same output ([stack.md](stack.md#measured-the-session-spike-2026-11-22)).
- [x] The spike app attaches to it, closes, opens and attaches again, with a shell, Claude Code and pi (the Operator's check). A search finds a shell line restored from the scrollback; in the fullscreen agents it holds only for the screen as it is, so a search over an agent's output comes from its transcript in a later part.
- [x] An Action prompt reaches Claude Code and pi and starts a turn in each (the Operator's check).

## 3. Core skeleton

**Done when:** the Operator does one full day of agent work in booster with
no Herdr: Projects open by name, Claude Code and pi sessions run per Project
in tabs and survive a restart of the window, and the Board shows the Tasks of
every Project.

The core leaves the spike and becomes `booster core`, the long-lived service
in the booster binary. The window stays minimal; the IDE layout comes with the
shell and the editor in Part 4, which replaces ttt. During
this part kalfa's herdr Module (`kalfa board`, the successor tab, `kalfa
space`) still sees only Herdr (see 13).

- [x] The code tree: one Go module at the repository root with `booster` (the window) and `booster core`; the spike's session host, core and window move in and are cleaned, and `spikes/` stays as the record. The build is a Makefile, not Wails' generated Taskfiles, and CI runs gofmt, vet, the race tests and the build on GTK3.
- [x] Projects: the registry, the worktrees, the kalfa project key and the one-time import (see 15). `booster project list|add|remove|import` and the API under `/api/projects`; the key matched kalfa's own `projectKey` for each of the 10 checkouts in `~/Projects/Active`. It differs from kalfa only on a remote URL with `..` in its path, an IPv6 host or a non-ASCII host, which no remote has.
- [x] Sessions: a session id per agent, the session list saved, resume after a core restart, a separate instance for development builds (see 14 and 17); the agent's state (working, idle, waiting for the Operator) is shaped as its own design question (see 18). The Operator's check: a Claude Code and a pi session showed their conversation after `booster stop` and a new start. A Claude Code session that got no message has nothing to resume and starts new with the same id.
- [x] `--json` output in kalfa for `task list`, `task show`, `plan` and `defer`, in the kalfa repository (see 16). `task`, `plan` and `defer` each have it on `list` and `show`: one document on one line with a `schema` number, and kalfa's `src/cli/json.ts` is the contract. A repository without Plans gives an empty list, a broken Plan page or deferred item is named in `problems`, and a broken Task Record still fails the whole command.
- [x] The Board: the Tasks of every Project, from kalfa's CLI (see 19, 20 and 21): `booster board` and `/api/board`. The Operator's check passed. A Task is joined to a worktree by its branch, so Tasks started on one branch share its worktree and sessions.
- [x] Agent state: the agents report working, waiting for the Operator or idle to the core (see 18 and 22), and `booster list`, the Board and the window's session line show it. A live run of Claude Code and of pi with pi-status and rpiv-ask-user-question showed each state, and the Operator's check passed. A pi extension that asks with its own UI and does not mark it as blocking shows as working.
- [x] The minimal window: a Project switcher, session tabs per Project, the Board as a list (see 23 to 26). The Operator's check passed: Projects by name, Claude Code, pi and shell tabs started, switched, renamed and ended, each agent's state in every Project, the Board, the sessions across a restart of the window, and the notifications with a click that brings the window to the front. GNOME Shell 42 hands the program no activation token for that click, so the window raises itself with the X server's current time. Not proven yet: two monitors. Three older faults of the core were fixed on the way: a PTY that could open another terminal (creack/pty pinned after 1.1.24), a session's programs that outlived their tab, and windows that saw the sessions end in a stop.
- [x] The Operator's one-day check without Herdr. From 2026-12-01 the Operator worked in the main instance with no Herdr, writing faults and ideas down as notes in booster itself; the check passed on 2026-12-03.

## 4. The shell and the editor

**Done when:** the Operator says the window is done. booster is their main
tool from 2026-12-02; what they find while they use it is fixed as they go
(see 13).

The full window of [design.md](design.md) replaces the minimal one of Part
3, the frame first, so that the Operator works in the new frame while the
code room grows behind the room switch. Each step reaches main and the main
instance, and the core gets what each step needs with it (design.md, What
the core needs).

- [x] The UI and UX design of the full window: the places, the attention model, the look and the keys ([design.md](design.md), the mockup in `design/mockup/`; see 29). Shaped in three rounds of the mockup; the Operator approved it with these steps.
- [x] The frame: the rail in the Operator's own order (saved by the core) with Folders last (Elsewhere renamed in the core, the CLI and the README), the Board as Now, then Projects with each Task's last Section, the Notes pane, the top bar, the status bar, the theme's tokens and its loading, empty and core-lost states. A control comes with the step that makes it work. The rail and the Notes pane fold sideways; the Notes pane starts folded.
- [x] The code room: the room switch and Monaco with the chosen `monaco-vscode-api` services (see 7), open files as tabs, the breadcrumb and the Files tool window; the core serves a worktree's files (the tree, a file's text, a save) and reports the files the agents change. The room shows the checkout of the shown session; files save themselves as in JetBrains, and a save over a file that changed on disk is refused until the Operator chooses whose text stays.
- [x] Changes and the review: the git state of each worktree in the core, the Changes tool window, the counts on the room switch and the tab strip, and the review as a split diff with F7 and Shift+F7. The changes run from the merge base with main to the disk (the main checkout: what is not committed); Changes names the checkout's sessions; the review is a mode of the file's tab, editable with its autosave, and a new or removed file shows its one side alone.
- [x] Search Everywhere, Recent and Switch Project: Projects, files, sessions, notes and actions; text search through ripgrep; the recent list of sessions, files and folders in the core, with folder completion in New session. Find in files is a popup with a preview, as in JetBrains; Recent's Changed view lists what the agents touched last in every checkout with a session; every list matches with VS Code's fuzzyScorer; Search Everywhere's Files are the shown checkout's. On the way, a checkout with no changes blanked the window, since the core sent its list as null (the code of the step before).
- [x] Code navigation: gopls and typescript-language-server from the core (see 30), with go to definition, references, hover and the Symbols of Search Everywhere.
- [x] Ask about code: the run in the core and the drawer, with Note and Send to a session for its answer (see 31). A checkout has one thread, whose run goes on for a follow-up and resumes after it ended; Send pastes the answer as a draft, without Enter, into an agent of the checkout.

The Operator said the window is done on 2026-12-03; the faults found in
daily use moved to Part 5 (see 32).

## 5. Layout, settings and the agents' panels

**Done when:** the Operator arranges both side bars as they want and the
core keeps that layout, sets booster through its settings and a theme, sees
what each agent does from the Agents tree, and says the part is done.

The window keeps the places of [design.md](design.md), but they stop being
fixed in code: each panel becomes a view, and each side bar holds the
sections the Operator chooses (see 33). The first new views are those that
daily use asked for: the agents' section and its details. The settings and the views are built so that a plugin
can add a view later (see 34). kalfa's booster Module is a Plan in the kalfa
repository (see 35). The design is in [design.md](design.md#views-in-slots),
drawn in `design/mockup/part5.html` (see 36).

- [x] The faults of daily use (see 32): undo and redo in the editor, the code room opening on Files, an error boundary that shows a render error instead of a blank window, a save when the window closes, a review tab that the next file replaces until it is edited, a review that does not save a stray key unseen, and making and renaming tabs.
- [x] The design of this part in the mockup: the side bars' sections and how the Operator chooses them, settings, themes, the agents' section and its details, what the agents wrote and the notes view, and the rule for what is a setting and what is a plugin (see 36).
- [x] Views in slots: Projects, Files, Changes and Ask about code as views in JetBrains slots, each side with a top and a bottom slot and a bottom panel whose buttons sit at the status bar's left end; a view moves by drag of its button or by its menu, keeps its slot in every place, and each place remembers which views are open; Ask narrow by default. The settings file starts here: one JSON file with a schema that the core writes and watches, with the layout under `layout`, and Reset the layout. The Operator's check passed. Files and Changes also open in the agents' room, for the shown session's checkout, and a click there opens the file or its review in the code room. The schema names each slot and place as a property, since a `propertyNames` fault in santhosh-tekuri/jsonschema v6.0.3 can name a sibling key's place.
- [x] Settings and themes: the Settings place (Ctrl+,) over the settings file, with groups, a search and a control per setting, and Open the file with completion from the schema; Search Everywhere's Settings tab, where Enter flips a switch; booster's theme file of role colours with the terminal's and the editor's colours, the presets tosak Dark, Dusk and Contrast, and the Operator's own themes in `~/.config/booster/themes`. Nine settings ship, the ones that work today; Settings draws them from the schema, so a new setting needs only its entry there and its effect. Each was changed in a test window and its effect seen (2026-12-12).
- [x] The Agents tree, in the Sessions view's place (see 37): a group per Agent with its main session as the header, the workers, the received threads and Yours on the metro spine, its repositories at the foot, and Folders last; the core keeps which session started each session; the card on hover (who started it, checkout, Task, now, model and effort, context, subagents, changes); the 5-hour and 7-day limits in the status bar; a tap in front of the Operator's status line command for the model, effort, context and limits. Until Part 6 a click opens the session's tab in today's agents' room, and the Projects view stays one click away on the stripe. The core gives the tree at `GET /api/agents`, and in the feed who started each session, its usage, subagents, count of written files and the tool it runs now, and the limits; a pi session reports only its state. An older layout in the settings file keeps all the Operator set, and the tree takes the place of Projects in it. Seen in a test window with sessions that `kalfa worker`, a request thread and the Operator started, and with Claude Code itself (2026-12-12).

The Operator said the part is done on 2026-12-12; what the agents wrote and
the notes moved to Part 7.

## 6. Agent first

**Done when:** the Operator talks to each Agent through its main session with
the Activity feed beside it, runs manual commands in the Shells panel, tells
one group from the next on the Board at a glance, and says the part is done.

The Agents tree of Part 5 gives the way in; this part gives the rooms behind it
(see 37). The design is in [design.md](design.md#the-activity-feed). A main
session that starts a worker for the Operator's own request needs a change in
kalfa, which is a Plan in the kalfa repository, as in 35.

- [x] The agents' room: the main session with the Activity feed beside it, no tab strip, the bar that leads back to the main session, and New session at the top of the window. The core joins the sessions' starts and states with kalfa's Sections, Tasks and threads into one list of events per Agent.
- [x] The shells: the Shells panel with one shell per checkout, made on first use, and one in `~`; it follows the session on the screen until the Operator picks another; the code room's checkout picker. A second shell of a checkout, from `booster new` or an older build, has a tab of its own. Seen in a test window over an instance that began with the build before it: its four shells, two of them in one checkout, its layout and its settings file came through (2026-12-12).
- [x] The Board's groups: the mockup round began with the tree's spine for the Agents band and the Projects' blocks, and ended with another Board (see 37): a row per Project with Done, Now and Next, opened in place, and a Task's card with the way to its session. The Agents band, the threads and the Now tiles are gone, since the tree has them. The core adds the finished Plans to its answer. Seen in a test window on the Operator's own Projects at 960, 1400 and 1920 px beside the mockup; a forced read of 11 Projects took 2.9 s on average and 2.8 s before it, less than the spread between two reads (2026-12-12).

The Operator said the part is done on 2026-12-12.

## 7. What the agents wrote, and the notes

**Done when:** the Operator sees in Files and Changes which file an agent wrote
last and in what order, finds what an agent said from Search Everywhere, works
through the notes in their own place, and says the part is done.

Two steps that began in Part 5 and waited for Part 6, since the Agent-first
window was what daily use missed most (the Operator, 2026-12-12). Their design
is in [design.md](design.md#what-the-agents-wrote).

- [x] What the agents wrote: the mark on the file an agent wrote last in Files and Changes, and Written order, which numbers the files a session wrote, without the editor following it; Search Everywhere's Output tab over the sessions' transcripts, whose Enter opens the transcript read-only at the hit. Written order at the start is the tenth setting, and pi's extension now reports the files it writes. The core reads the transcripts of Claude Code and pi with its own code, since ripgrep would find the tools' output in them and know no turn; it keeps no index, because a search is fast without one: 0.24 s for the largest transcript on the laptop (65 MB), 0.37 s for the ten largest (349 MB) and 0.75 s for the thirty largest (648 MB), at most four read at one time, and under five such searches at once the core's other answers took 2 ms at most. Seen in a test window with a Claude Code and a pi stand-in in one worktree, by mouse and by keys (2026-12-12).
- [x] The notes: the Notes place (Ctrl+Shift+M) with the list, the selected note whole and several notes picked by Ctrl+click or by Space for one session, and the Notes view (Ctrl+Shift+5), which replaced the Board's notes pane. The core sends the picked notes as one prompt, each with its own frame, and marks all of them sent or none; a note sent or removed in the meantime stops the whole prompt. Done now keeps a note for two weeks, as a sent one, with Undo, since it removed the note for good before. `notes.json` gained only an optional `done` time, which an older build reads past: it shows such a note as open. Enter on a note in Search Everywhere opens it in Notes. Seen in a test window with a layout and notes from before: the place, the view beside the Board and both rooms, and three notes of two Projects that reached a stand-in agent as one prompt, by mouse and by keys (2026-12-12).

The Operator said the part is done on 2026-12-12.

## 8. The Board of cards

**Done when:** the Operator writes, sorts, approves and follows their notes on
the Board alone, a card shows its true state with no update by hand, agents
start only what stands in Ready, and the Operator says the part is done.

A note is work for an agent, but the Notes place only keeps it and sends it:
what became of it is in a session, a Task or a pull request, and the open notes
pile up into one long list. This part makes each note a card that goes from
Inbox to Done on a Board of its own; the place that had this name is the
Overview (see 38). It is drawn in `design/mockup/board-cards.html`;
its design is in [design.md](design.md#the-board). The cards came first, since
the core before them deleted a closed note after 14 days.

- [x] Cards in the core: the notes become cards with the same text, the sent and the done ones too. A card has a title, a column, a topic, a goal, a Done when, and a link to its kalfa Task or pull request. A closed card leaves Done after 14 days for an archive in a file of its own, and is deleted only by the Operator's hand. The first start keeps a copy of `notes.json` as it was, and an older build that reads the folder afterwards loses nothing. Agents list, read, shape and link cards with the `booster card` command; what the Operator gave a card is marked as theirs, and the core refuses an agent's change of it, and every move, close and delete that does not come from the window ([design.md](design.md#the-cards)).
- [x] Project marks: letters that no other Project has and a colour, given once and stored with the Project, so that a new Project or a new order changes none. The same mark stands in the Agents tree, in the lists that name a Project and in the note box's own Project picker, with the name on hover; it keeps clear of the colours of the agents' states and of the current place, in every theme ([design.md](design.md#project-marks)). The cards and the filter chips of the Board page get it with that page.
- [x] The Board page, as in the mockup: Inbox in groups with one open at a time, Ready, and Done with Today, This week and Last week and the archive at its foot, which Search Everywhere also finds; Put back from Done and from the archive. A card that the Operator confirms as a duplicate or as already built goes straight to the archive. A card opens on hover and a click keeps it open. The New note box has a title, and the Cards view (Ctrl+Shift+5) took the Notes view's place in the side slot. The window opens on the Board (Ctrl+Shift+B), and the Notes place went; what it could do beside, to send one card or several to a running session or to a new one, is in the card's menu and for the picked cards, over `/api/cards`. The place that had the name Board is the Overview (Ctrl+Shift+O), with `booster overview` and `/api/overview`; `booster board` and `/api/board` answer the same ([design.md](design.md#the-board)). Several cards as one, and a whole topic to Ready as one Plan, came with the start from Ready.
- [x] The link to the work: In work and For you fill from kalfa's Tasks and the sessions, and cannot be set by hand. Each Task with a live session has a card, and a card leads to its session; only a question is amber, and a result waits quietly until the Operator accepts it into Done or sends it back. The card shows what its session does now, or the question or the result that waits ([design.md](design.md#in-work-and-for-you)).
- [x] The sort: five minutes after the last new note a headless read-only run, on the Operator's Claude subscription as Ask about code (see 31), puts the cards in topics, gives them a title, a goal and a Done when, and marks duplicates and what is already built for the Operator to confirm. It uses the topics that exist before it makes a new one, never changes a place or a name that the Operator gave, and never starts work. The core checks each proof in git itself, and Settings switches the sort off and sets its model and effort ([design.md](design.md#the-sort)). Sort now and the state of the last sort are in the core's API and feed; the Board page shows them.
- [x] Start from Ready: booster gives a card in Ready to the main session of its Project's Agent, as a prompt through the queue. That session gives the card a goal and a Done when if it has none, starts a worker and links the card. A topic in Ready is one Plan with its cards as the steps, and every note is kept. There is no limit on how many cards are in work at one time and no setting for one, so each card in Ready is given at once; a card that needs another's result, or changes the same files, may wait, and then says so. An agent says with `booster card wait` that a card waits. The card says what became of the yes, and Give again gives it once more ([design.md](design.md#from-ready-to-a-session)). Picked cards become one card or one Plan from their bar, a topic goes to Ready by its menu, by a drag or by a key, a Plan's card shows its steps and how many are done, and Split, the way back to Inbox and Undo take each of these back ([design.md](design.md#cards-that-become-one)).
- [x] The Operator's check in daily use: the install of `df82bd5` on 2026-12-14 made a card of each note with the same text, and one real card went from Ready to Done by a worker (PR #81).

The Operator said the part is done on 2026-12-18.

## 9. macOS

**Done when:** the Operator installs booster on a Mac from the README, the
window opens, a Claude Code session starts there and survives a closed window, a
worker that kalfa started shows in the Agents tree, a notice arrives, and
`make check build` passes there.

booster is one program with two systems under it. What differs stands in small
files with build tags behind one function each, so a change for one system does
not touch the other, and both are tested (see 39 and 40): Linux by CI on each
pull request, macOS on the developer's Mac before the merge. This part goes on
beside Part 8.

- [x] The core, the commands and the build: the core's start, its folders and its socket; the commands of a shell from the system's process list; the watch of a large folder within the limit of open files; `make build`, `make install` and `make check` with the tools that macOS has; `booster.app`; the README's steps; and the CI job, which opens the installed app and proves that the core and a shell's command outlive it.
- [x] The window as a Mac has it: a table of keys per system, with Cmd for booster's own commands and the editor's and Ctrl left to the program, and every label from it (see 41); the notifications through macOS' service, sent by the core (see 42); Cmd+Q, Quit in the Dock and a logout that save as closing the window does (see 43); the icon, a menu bar with only what booster has, a title bar in the page's colour, and a hidden window that keeps up with its programs (see 44). CI proves it on the installed app with real keys.
- [ ] The Operator's check on their Mac: the install from the README, the app from Spotlight, a Claude Code session before and after a closed window and after `booster stop`, a worker of kalfa in the tree, a notice and its click, and the keys in a day of work; the faults they name are fixed within this step.

## 10. The cards and the Projects on more than one machine

**Done when:** a note that the Operator writes on one of their machines is a card
on the other one after kalfa's sync, nothing of a Project that stays on one
machine is in a file that leaves it, no card is started, sorted or archived by two
machines, a Project whose repository the second machine does not have is one
click away, and the Operator says the part is done.

kalfa carries its memory to the Operator's other machines: each repository is a
Shared project, whose layer syncs, or a Local one, whose layer never leaves the
machine. booster's cards are to travel with it, so kalfa names a folder for the
notes of each Project (`kalfa notes`), commits what lies there and never reads
it. The Project list does not travel, since its paths are per machine, but the
Agent registry does, and it names every repository. No machine syncs yet, and
nothing in kalfa waits for this part. What the steps build on:

- **One file per card**, at the place that kalfa names for the card's Project. A
  folder in booster's state folder has the same form. It is the place while kalfa
  gives no answer, and always in an instance that is not main. A path is never
  guessed, and no folder is made from an old answer, since `kalfa sync add` moves
  a Project's files while booster runs.
- **A file in a Project's layer holds no word of another Project**, also while the
  layer is Local: `kalfa sync add` moves the files as they are and commits them,
  before booster could clean one. Two Shared Projects may be joined, since they are
  in one home. What joins several Local ones lies at the place for notes of no
  Project, which is never shared. What a card cannot say in its file, such as what
  the window showed of another Project, stays on the machine.
- **A topic is a file of its own**, and a card names it by its id alone. A topic
  or a mark joins only cards that all travel or all stay. When kalfa takes their
  Projects to the Shared home, the cards keep the topic and it follows the last one.
- **Nothing is written by the passing of time.** The archive follows from the time
  of the close, so two machines that see the same day write nothing. Else both
  change one file and the sync stops.
- **A card names two machines**: where it was written and where the Operator moved
  it to Ready. Only the first sorts it by itself, and only the second gives it to
  an agent. The place in Ready is a rank on the card, so that one move writes one
  file.
- **The sort has two runs**, one for the cards of the Shared Projects, which sees
  nothing of a Local one, and one for the others.
- **From a Local Project to a Shared one goes a card only with the Operator's
  yes**, under its whole text. No agent can give it.

Rejected: a sync of booster's own (a second remote, key and boundary); the rule
on words for Shared places alone, which comes too late when a Project becomes
Shared; the topic's name in each card, which would carry it from one Project to
the next and make a rename write every card; the archive as a write of the day it
falls due; a sort per Project (its cost); and a clone or a Project that is added
by itself.

- [x] The cards at kalfa's places: the files, what may lie in which, the watch of what a sync brings, the two runs of the sort, the start from Ready on one machine, the question before a card becomes Shared, and the move of the cards and notes that are there now, with copies kept and no card lost or twice. With no kalfa, an older one or one that fails, the cards lie in booster's state folder and move later. From an older booster that runs again in between only what is new comes in ([design.md](design.md#the-cards-on-more-than-one-machine)).
- [x] The repositories of the registry: booster offers those that its Project list does not have, to add where a checkout lies beside the other Projects and to clone where none does. Nothing is cloned, added or started without the Operator's click. One quiet line in the Agents tree and the Projects view leads to them; a clone shows how far it is, can be stopped and leaves no half folder; an offer can be put away on this machine and taken back ([the design](design.md#the-places)).
- [ ] The Operator's check: the cards that are there now after the install, and a note, a topic and a card of Ready on two machines once kalfa's sync runs there; the faults they name are fixed within this step.

## 11. The island

**Done when:** every place of the window has the look of
[design.md](design.md#the-look) in each of the six themes, on Linux and on the
Mac, with the motion of its mockup; the launcher has the new icon; and the
Operator says the part is done.

Each step goes through the whole window for one thing, and booster can be
installed after each. `make demo` shows a step before that, with stand-in agents.

- [x] The window: glass with round corners on Linux, the well, the island at rest, the views' buttons on the glass in place of the bars, and the six themes. Seen by changing the theme and dragging the window (2026-12-23, PR #116).
- [ ] The Mac: the system's glass behind the page with the window's three buttons on it. First the proof that the page can be seen through there. Seen on the Operator's Mac.
- [x] The island opens: a question with its answer, the search, a note, a new session, and a word when work is done, each in a form of its own. Seen when an agent asks (2026-12-23, PR #118).
- [x] The Agents tree and Activity as in the mockup: marks, the plate that glides, and the light along the branch. Seen when a worker starts and ends (2026-12-23, PR #119).
- [x] The map: the tree unfolds into every Agent with its sessions and threads, and folds again. Seen with one key (2026-12-24, PR #120).
- [x] The card on hover: what the work of a session is for and where it stands, in two sentences of a small model. Seen on a row of the tree and on the map (2026-12-24, PR #121).
- [x] The Board, the Overview, Settings, the dialogs and the code room in the new look, light in Frost. Seen place by place (2026-12-24, PRs #122 to #129).
- [x] The icon in the launcher and in the app, the opening, and the end of what only the old look used. Seen at a start (2026-12-25, PRs #131 to #135).

## 12. The syncs between the machines

**Done when:** a Task that stopped on one machine goes on on the other with one click
and no sync command, in both directions; a sync that is blocked says why in less than a
minute after a wake; and both are proved on the Operator's two machines.

kalfa does the sync and has the Plan of the whole (`docs/plan-sync-in-booster.md` in its
repository). These are booster's steps, asked for in the request thread
`booster-starts-the-memory-syncs-by-itself-shows-their-state`. The Operator picks from
pictures before a step with a screen is built.

- [x] (a) The syncs start by themselves: at the core's start, a wake, the network, the focus and a card, and every two minutes while a window is open ([design.md](design.md#the-memory-sync)). Seen in `GET /api/sync`, with a stopped core in place of a sleep (2026-12-26, PR #137).
- [ ] (b) The state in the island: in step, syncing, offline, or blocked with its reason; one notification for each block, and "Update kalfa" with one click. Seen with an old kalfa in an instance of its own.
- [ ] (c) Continue here: the work that a session on the other machine holds, with what comes and what stays behind, and one click that goes on with it ([the picked form](design.md#continue-here)). Seen in both directions with two machines.
- [ ] (d) Before sleep: the machine's signal starts a run that takes unfinished code too, and holds the sleep until it ends. Seen by closing the lid of each machine.

## Later parts

Each is shaped when it comes, with its own Done when line: Actions with the
first default Action ("Generate run configuration"), agentic config, usage
analytics from kalfa's meter with optional Langfuse export, the classic IDE
services (debugger, run configurations), the File system view that Part 5's
mockup draws, pull requests in the Activity feed, the plugin API (see 34),
version control beyond the review, MCP servers, a flow that makes a new Project,
and Windows. kalfa's booster Module, which reaches booster's sessions as the
herdr Module reaches Herdr's, is a Plan in the kalfa repository (see 35).
