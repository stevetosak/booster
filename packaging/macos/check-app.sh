#!/bin/bash
# Proves the app that `make install` made, on a Mac with a window session and no
# booster in use: it opens as Finder opens it, its page reaches the core, the
# core and a shell's command outlive it, and a window that loses its core starts
# one again. CI runs it (.github/workflows/ci.yml). It starts and stops booster's
# main instance, so it refuses to run beside a core that answers.
set -euo pipefail

app=${APP:-$HOME/Applications/booster.app}
booster=${BOOSTER:-$HOME/.local/bin/booster}
run=$HOME/.local/state/booster/run
said=$(mktemp) # what the window's process says

say() { printf '== %s\n' "$*"; }
fail() {
	say "FAILED: $*"
	say "the core's log"
	tail -40 "$run/core.log" 2>/dev/null || true
	say "the window said"
	tail -40 "$said"
	picture
	exit 1
}
# picture takes the screen into the file that SCREENSHOT names.
picture() { [ -z "${SCREENSHOT:-}" ] || screencapture -x "$SCREENSHOT"; }
# eventually WHAT COMMAND...: waits until the command succeeds.
eventually() {
	local what=$1
	shift
	for _ in $(seq 150); do
		if "$@" >/dev/null 2>&1; then return 0; fi
		sleep 0.2
	done
	fail "not in 30 s: $what"
}
logged() { grep -q "$1" "$run/core.log"; }
core_pid() { plutil -extract pid raw -o - "$run/core.json"; }
window_pid() { pgrep -f "^$app/Contents/MacOS/booster( window.*)?\$"; }
gone() { ! kill -0 "$1" 2>/dev/null; }
# The window's environment is the one Finder gives: no TERM, and a bare PATH.
open_app() { env -i HOME="$HOME" USER="$USER" LOGNAME="$USER" SHELL="$SHELL" TMPDIR="$TMPDIR" PATH=/usr/bin:/bin:/usr/sbin:/sbin open --stdout "$said" --stderr "$said" "$app"; }
commands_of() { curl -sf --unix-socket "$run/core.sock" "http://core/api/sessions/$1/commands"; }
runs() { commands_of "$1" | grep -q "\"line\":\"$2\",\"state\":\"foreground\""; }
# attached SESSION CORE: the page attached to the session in that core.
attached() { sed -n "/core $2 .*listening/,\$p" "$run/core.log" | grep -q "session $1: attached from 127.0.0.1"; }
# shown SESSION CORE: asks the open window for the session until its page has
# attached to it; a page that still loads does not hear the first call.
shown() { "$booster" window -session "$1" && sleep 1 && attached "$1" "$2"; }
new_core() { "$booster" list && [ "$(core_pid)" != "$1" ]; }

if "$booster" list >/dev/null 2>&1; then fail "a core of the main instance runs"; fi

say "the signature"
codesign --verify --strict --verbose=2 "$app"

say "the app opens and starts a core"
open_app
eventually "the core answers" "$booster" list
core=$(core_pid)
eventually "the window runs" window_pid
window=$(window_pid)
eventually "the core took the login shell's environment" logged "the core's children get the login shell's environment"
say "window $window, core $core"

say "a shell runs a command, which booster lists"
shell=$("$booster" new -kind shell -dir "$HOME")
"$booster" prompt -now "$shell" 'sleep 301'
eventually "the shell's command is listed" runs "$shell" "sleep 301"
commands_of "$shell"

say "the page shows the session: it loaded, ran and reached the core"
eventually "the page attached" shown "$shell" "$core"
sleep 2
picture

say "booster stop with the window open: the window starts a core again"
"$booster" stop
eventually "a new core answers" new_core "$core"
core=$(core_pid)
eventually "the page attached again" attached "$shell" "$core"
"$booster" prompt -now "$shell" 'sleep 302'
eventually "the shell's command is listed" runs "$shell" "sleep 302"

say "the app quits, and the core and the shell's command live on"
osascript -e 'quit app "booster"' || kill "$window"
eventually "the window ended" gone "$window"
sleep 3
[ "$(core_pid)" = "$core" ] || fail "another core runs"
runs "$shell" "sleep 302" || fail "the shell's command ended with the window"
say "core $core and 'sleep 302' run with no window"

say "the app opens on the same core"
open_app
eventually "a window runs again" window_pid
[ "$(core_pid)" = "$core" ] || fail "the second window started another core"
kill "$(window_pid)"

"$booster" stop
eventually "the core ended" gone "$core"
say "all of it holds"
