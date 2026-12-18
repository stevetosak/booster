#!/bin/bash
# Proves the app that `make install` made, on a Mac with a window session where
# booster was never used: it opens as Finder opens it, its page reaches the core,
# and a window that loses its core starts one again. macOS asks for the
# notifications and shows them, and a click on one opens its session, also with
# no window open. A hidden window keeps up with its program. Cmd+Q saves a
# changed file, and the core and a shell's command live on. CI runs it
# (.github/workflows/macos.yml). It uses the folders of booster's main instance and
# presses real keys, so it refuses a Mac that has those folders.
set -euo pipefail

id=io.github.stevetosak.booster
app=${APP:-$HOME/Applications/booster.app}
booster=${BOOSTER:-$HOME/.local/bin/booster}
config=$HOME/.config/booster
state=$HOME/.local/state/booster
run=$state/run
work=$(cd "$(mktemp -d)" && pwd -P)
said=$work/window.log # what the window's process says
ui=$work/uitool       # uses the Mac as a person does
center=com.apple.notificationcenterui

say() { printf '== %s\n' "$*"; }
fail() {
	say "FAILED: $*"
	say "the core's log"
	tail -40 "$run/core.log" 2>/dev/null || true
	say "the window said"
	tail -40 "$said" 2>/dev/null || true
	picture failed
	exit 1
}
# picture NAME: takes the screen into the folder that PICTURES names.
picture() { [ -z "${PICTURES:-}" ] || screencapture -x "$PICTURES/$1.png"; }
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
# of_core METHOD PATH [JSON]: a request to the core.
of_core() { curl -sf --unix-socket "$run/core.sock" -X "$1" -H 'Content-Type: application/json' ${3:+-d "$3"} "http://core$2"; }
commands_of() { of_core GET "/api/sessions/$1/commands"; }
runs() { commands_of "$1" | grep -q "\"line\":\"$2\",\"state\":\"foreground\""; }
# attached SESSION CORE: the page attached to the session in that core.
attached() { sed -n "/core $2 .*listening/,\$p" "$run/core.log" | grep -q "session $1: attached from 127.0.0.1"; }
# looked_at SESSION: the window said last that the Operator looks at it.
looked_at() { [ "$(plutil -extract sessions.0.id raw -o - "$state/recent.json")" = "$1" ]; }
# shown SESSION CORE: asks the open window for the session until its page has
# attached to it; a page that still loads does not hear the first call.
shown() { "$booster" window -session "$1" && sleep 1 && attached "$1" "$2"; }
new_core() { "$booster" list && [ "$(core_pid)" != "$1" ]; }
in_window() { "$ui" find "$id" "$1"; }
not_in_window() { ! in_window "$1"; }
notified() { "$ui" find "$center" "$1"; }
not_notified() { ! notified "$1"; }
# asks SESSION WHAT: the session's agent begins a turn and asks the Operator, as
# the hooks of Claude Code say it.
asks() {
	of_core POST "/api/sessions/$1/agent" '{"event":"prompted"}'
	sleep 1
	of_core POST "/api/sessions/$1/agent" "{\"event\":\"asked\",\"detail\":\"$2\"}"
}

if [ -e "$config" ] || [ -e "$state" ]; then fail "booster was used on this Mac: $config or $state is there"; fi
if command -v claude >/dev/null; then fail "Claude Code is on this Mac, and the check puts a stand-in in its place"; fi

say "what the check needs: its tool, a stand-in for Claude Code, a repository, the Notification Center"
clang -fobjc-arc -framework Cocoa -o "$ui" "$(dirname "$0")/uitool.m"
cat >"$work/claude" <<'END'
#!/bin/sh
printf '\033]0;\342\234\263 the check\007a stand-in for Claude Code\n'
exec cat
END
sudo -n install -m 755 "$work/claude" /usr/local/bin/claude
git init -q "$work/repo"
echo "a needle to find" >"$work/repo/check.txt"
git -C "$work/repo" add check.txt
git -C "$work/repo" -c user.name=check -c user.email=check@localhost commit -qm "A file to change"
mkdir -p "$config"
echo '{"editor.autosave": false}' >"$config/settings.json" # only the quit saves
if ! pgrep -xq NotificationCenter; then
	# GitHub's runners have it switched off, and then macOS shows no prompt.
	launchctl enable "gui/$UID/com.apple.notificationcenterui.agent"
	launchctl bootstrap "gui/$UID" /System/Library/LaunchAgents/com.apple.notificationcenterui.plist
	eventually "the Notification Center runs" pgrep -xq NotificationCenter
	sleep 4
fi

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

say "macOS asks whether the app, with its ad hoc signature, may show notifications"
eventually "macOS asks" logged "macOS asks the Operator for the permission"
eventually "the window says that none come" in_window "No notifications"
picture asked
eventually "the prompt is answered" "$ui" do "$center" booster Name:Allow
eventually "macOS lets booster show them" logged "notifications: macOS lets booster show them"
eventually "the window says no more that none come" not_in_window "No notifications"
grep "notifications: " "$run/core.log"

say "a shell runs a command, which booster lists"
shell=$("$booster" new -kind shell -dir "$HOME")
"$booster" prompt -now "$shell" 'sleep 301'
eventually "the shell's command is listed" runs "$shell" "sleep 301"
commands_of "$shell"

say "the page shows the session: it loaded, ran and reached the core"
eventually "the page attached" shown "$shell" "$core"
sleep 2
picture session

say "an agent asks, and a click on its notification opens its session"
of_core POST /api/projects "{\"dir\":\"$work/repo\",\"name\":\"check\"}"
agent=$("$booster" new -kind claude -dir "$work/repo")
eventually "the page shows the shell" shown "$shell" "$core"
asks "$agent" "the first question"
eventually "the notification shows" notified "the first question"
notified "the first question"
picture notified
if looked_at "$agent"; then fail "the window shows the agent's session before the click"; fi
eventually "the notification is clicked" "$ui" do "$center" "the first question" AXPress
eventually "the core got the click" logged "a click on the one of session $agent"
eventually "the page shows the agent's session" looked_at "$agent"
eventually "the notification is gone" not_notified "the first question"

say "a hidden window keeps up with its program"
cat >"$work/behind.sh" <<'END'
# Prints 6 MB, then asks the page's terminal who it is, which answers when it has
# read everything before.
SECONDS=0
head -c 6000000 /dev/zero | tr '\0' x | fold -w 100
stty raw -echo
printf '\033[c'
IFS= read -r -d c _
stty sane
echo "$SECONDS" >"$1"
END
loud=$("$booster" new -kind shell -dir "$work/repo")
eventually "the page shows the loud shell" shown "$loud" "$core"
"$ui" key Cmd+H
sleep 12 # WebKit slows a page some seconds after it is hidden
"$booster" prompt -now "$loud" "bash $work/behind.sh $work/behind"
eventually "the hidden page read it all" test -s "$work/behind"
say "the hidden page read 6 MB in $(cat "$work/behind") s"
[ "$(cat "$work/behind")" -le 5 ] || fail "a hidden window falls behind"
open_app

say "booster stop with the window open: the window starts a core again"
eventually "the page shows the shell" shown "$shell" "$core"
"$booster" stop
eventually "a new core answers" new_core "$core"
core=$(core_pid)
eventually "the page attached again" attached "$shell" "$core"
"$booster" prompt -now "$shell" 'sleep 302'
eventually "the shell's command is listed" runs "$shell" "sleep 302"

say "Cmd+Q saves a changed file, and the core and the shell's command live on"
other=$("$booster" new -kind claude -dir "$work/repo")
eventually "the page shows another agent's session" shown "$other" "$core"
eventually "the window says so" looked_at "$other"
open_app # to the front, for the keys
sleep 2
"$ui" key Cmd+Shift+Space Cmd+Shift+F
eventually "Find in files opens" in_window "File mask"
"$ui" type needle
eventually "the file is found" in_window check.txt
sleep 1
"$ui" key Enter
eventually "the editor shows the file" in_window "a needle to find"
sleep 3
"$ui" type "saved by the quit: "
sleep 3
picture edited
if grep -q "saved by the quit" "$work/repo/check.txt"; then fail "the file was saved before the quit"; fi
"$ui" key Cmd+Q
eventually "the window ended" gone "$(window_pid || echo "$window")"
cat "$work/repo/check.txt"
grep -q "saved by the quit" "$work/repo/check.txt" || fail "the quit did not save the file"
sleep 3
[ "$(core_pid)" = "$core" ] || fail "another core runs"
runs "$shell" "sleep 302" || fail "the shell's command ended with the window"
say "core $core and 'sleep 302' run with no window"

say "a notification comes with no window open, and a click opens the app on its session"
asks "$agent" "the second question"
eventually "the notification shows" notified "the second question"
if looked_at "$agent"; then fail "the window showed the agent's session before the click"; fi
eventually "the notification is clicked" "$ui" do "$center" "the second question" AXPress
eventually "a window runs again" window_pid
eventually "the page shows the agent's session" looked_at "$agent"
[ "$(core_pid)" = "$core" ] || fail "the second window started another core"
picture clicked
kill "$(window_pid)"

"$booster" stop
eventually "the core ended" gone "$core"
say "all of it holds"
