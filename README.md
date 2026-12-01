# booster

booster is an IDE for the agentic workflow: it hosts Claude Code and pi in
full terminals beside a classic IDE, and it opens projects, not folders. The
plan is in [docs/plan.md](docs/plan.md), the choice of each layer in
[docs/stack.md](docs/stack.md) and the domain language in
[CONTEXT.md](CONTEXT.md).

## Build and run

The build needs Go 1.26, Node 24 and, on Ubuntu 22.04, the GTK3 and WebKitGTK
4.1 headers (`libgtk-3-dev libwebkit2gtk-4.1-dev`): Wails' default GTK4
backend needs GTK 4.10 or later.

```sh
make            # bin/booster, the dev instance: the page built and embedded, the GTK3 window
make install    # ~/.local/bin/booster, the main instance: the daily booster
make check      # gofmt, go vet and the race tests
```

One binary has every role. `booster` opens the window and starts the core
when none runs; closing the window leaves the core and its sessions running.

Each build belongs to an instance with its own core and folders: the one
`make install` builds is the main instance, every other build is the dev
instance, so a booster built while working on booster never reaches the
daily core. `BOOSTER_INSTANCE=<name>` names another instance for one run.

```sh
bin/booster                         # the window; -dir sets the folder for new sessions
bin/booster core                    # the core in the foreground
bin/booster list                    # the core's sessions
bin/booster new -kind claude -dir ~/Projects/Active/booster
bin/booster prompt <id> 'text'      # an Action prompt; -submit=false types it only
bin/booster close <id>
bin/booster stop                    # ends the core and every session
bin/booster project import          # each repository in ~/Projects/Active once; -dir sets another folder
bin/booster project list            # each Project's worktrees, branches and kalfa project keys; -json
bin/booster project add [folder]    # the repository around a folder, by its main checkout; -name sets the name
bin/booster project remove <name>   # off the list; the files stay
bin/booster board                   # every Project's Tasks, Plans and deferred items; -refresh, -json
```

The main instance's folders are named `booster`, another instance's
`booster-<instance>`. The core's socket, `core.json` (its TCP address and
token) and `core.log` are in `$XDG_RUNTIME_DIR/booster`. The core keeps the
Projects in `$XDG_CONFIG_HOME/booster/projects.json` (each name and main
checkout, and when the import last ran) and reads it again on each request,
so an edit by hand counts at once. The worktrees come from `git worktree list`, and each
worktree's kalfa project key is computed as kalfa computes it.

The Board comes from [kalfa](https://github.com/stevetosak/kalfa)'s `--json`
output (schema 1). The core keeps what it read of each Project and runs kalfa
again only when a client asks and the answer is older than 60 seconds, or
with `-refresh`. What kalfa cannot read is named on the Board and hides
nothing else.

A core that was not started through a terminal (no `TERM`) runs the login
shell once and gives the environment it makes to the sessions and to kalfa,
since the desktop session's `PATH` may hold a Node that is too old for kalfa
and its hooks in the agents.
The shell has five seconds and sees `BOOSTER_RESOLVING_ENV=1`; when it fails,
`core.log` says so and the children get the core's own environment.

The agents end with the core, so the core keeps the session list in
`$XDG_STATE_HOME/booster/sessions.json` and the next core starts each session
again with the same id: Claude Code with `--resume` and pi with
`--session-id` on the agent's own session id, a shell new in its folder. The
core gives the agent that id at start, and when `/clear` or `/new` begins
another conversation the agent reports the new one. A Claude Code session that
got no message has nothing to resume and starts new with the same id. A
session the Operator closes, or whose program ends, leaves the list.

Each agent reports its state to the core: starting, working, waiting for the
Operator (with what it asks) or idle (with the number of background tasks that
run on). `booster list`, the Board and the window's session line show it. The
reporting is added on the agent's command line, so nothing goes into the
user's own settings, and an agent started elsewhere does not report. Claude
Code gets `--settings` with hooks that run `booster hook claude`, beside the
user's own hooks; pi gets an `--extension` and `PI_PROGRAM_STATUS=1`. The core
writes both files, `claude-settings.json` and `pi-agent-state.ts`, into its
state folder at each start. A hook prints nothing, never fails and ends within two seconds, also
when no core runs.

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

## The code

| Path | What it holds |
|---|---|
| `main.go` | Embeds the built page and hands the command line to `internal/cli` |
| `internal/cli` | The commands |
| `internal/core` | The core: the HTTP/WebSocket API on a Unix socket (mode 0600) and on loopback TCP with a token, the client, the detached start |
| `internal/project` | The Project registry, the worktrees from git, the kalfa project key, the import |
| `internal/board` | The Board: kalfa's answers kept per Project, joined with the worktrees and the live sessions |
| `internal/kalfa` | Runs kalfa and reads its JSON |
| `internal/agentstate` | An agent's state, from its reports, its title or program status, and the Operator's Esc |
| `internal/agents` | What makes the agents report: Claude Code's hooks, pi's extension |
| `internal/shellenv` | The login shell's environment, for a core the desktop started |
| `internal/gittest` | Git repositories for tests, with git cut off from the user's configuration |
| `internal/instance` | The instance and its runtime, state and config folders |
| `internal/jsonfile` | Small JSON files, written whole |
| `internal/session` | `session.Backend`, what the core needs from a session host |
| `internal/session/ptyhost` | The PTY session host: each program on its own PTY, its output fed to an emulator (`charmbracelet/x/vt`) so a window that attaches later gets the screen; the saved session list and the resume after a core restart |
| `internal/window` | The Wails window; its page talks to the core directly |
| `internal/webviewgpu` | Draws the webview on the integrated GPU of a hybrid laptop |
| `frontend` | The page: React, xterm.js |
| `spikes` | The platform and session spikes, kept as the record of Parts 1 and 2 |

## Known gaps

The restored screen matches xterm.js for a shell, Claude Code and pi (see
the session spike in [docs/stack.md](docs/stack.md)), with these gaps: on the
alternate screen the main screen's visible lines are not restored; soft-wrapped
lines come back as hard line ends; the pen, the character sets, the keypad
mode and the kitty keyboard flags are not restored; and the emulator, not
xterm.js, answers the queries a program sends before a window attaches. A
fullscreen agent (Claude Code with `"tui": "fullscreen"`, pi) keeps its own
history, so a search covers only its screen as it is.

Claude Code's title can turn to `✳` up to 0.1 s before its hook says that it
asks something, so a session may be idle for that moment before it is waiting.
A prompt sent as soon as a new Claude Code is idle can be lost, since its
SessionStart hook fires before it reads its input.

A pi extension that asks with its own UI and does not mark it as blocking
shows as working while it asks; only rpiv-ask-user-question's question is
known.
