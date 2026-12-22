#!/bin/sh
here=$(cd "$(dirname "$0")" && pwd)
if (: </dev/tty) 2>/dev/null; then echo "ssh has a terminal" >&2; exit 255; fi
for last; do :; done
program=${last%% *}
path=$(printf %s "$last" | sed "s/^[a-z-]* '\/*\(.*\)'$/\1/")
case "$(cat "$here/ssh-mood" 2>/dev/null)" in
denied) echo "git@github.com: Permission denied (publickey)." >&2; exit 255 ;;
cut) echo offline >"$here/gh-mood"; echo "ssh: Could not resolve hostname github.com" >&2; exit 255 ;;
slow) : >"$here/asked"; exec sleep 60 ;;
esac
case $program in
git-upload-pack | git-receive-pack) exec "$program" "$here/hub/$path" ;;
esac
exit 255
