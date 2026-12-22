#!/bin/sh
here=$(cd "$(dirname "$0")" && pwd)
hub=$here/hub
[ "$GH_HOST" = github.com ] || { echo "gh goes to the host $GH_HOST" >&2; exit 1; }
login=$(cat "$here/gh-login" 2>/dev/null || echo sailor)
query= name= owner=
for a in "$@"; do
  case $a in
  query=*) query=${a#query=} ;;
  name=*) name=${a#name=} ;;
  owner=*) owner=${a#owner=} ;;
  esac
done
echo "$1 $2 $3 $owner $name" >>"$here/gh.log"
case "$(cat "$here/gh-mood" 2>/dev/null)" in
loggedout)
  echo "To get started with GitHub CLI, please run:  gh auth login" >&2
  exit 4
  ;;
offline)
  echo "error connecting to api.github.com" >&2
  echo "check your internet connection or https://githubstatus.com" >&2
  exit 1
  ;;
esac

lower() { printf %s "$1" | tr '[:upper:]' '[:lower:]'; }
at() { echo "$hub/$(lower "$1").git"; }
text() {
  git -C "$1" cat-file -e "HEAD:$2" 2>/dev/null || { printf null; return; }
  printf '{"text":"'
  git -C "$1" show "HEAD:$2" | sed 's/\\/\\\\/g; s/"/\\"/g' | awk '{ printf "%s\\n", $0 }'
  printf '"}'
}
repository() {
  dir=$(at "$1/$2")
  private=true empty=true branch=null
  [ -e "$dir/public" ] && private=false
  if git -C "$dir" rev-parse --quiet --verify HEAD >/dev/null 2>&1; then
    empty=false
    branch="{\"name\":\"$(git -C "$dir" symbolic-ref --short HEAD)\"}"
  fi
  printf '{"name":"%s","owner":{"login":"%s"},"isPrivate":%s,"isEmpty":%s,"pushedAt":"2026-12-20T10:00:00Z","defaultBranchRef":%s' "$2" "$1" $private $empty "$branch"
  if [ "$3" = whole ] && [ $empty = false ]; then
    printf ',"root":{"entries":[%s]}' "$(git -C "$dir" ls-tree --name-only HEAD | sed 's/.*/{"name":"&"}/' | paste -sd, -)"
    printf ',"t0":%s,"t1":%s,"t2":%s,"t3":%s' "$(text "$dir" .gitignore)" "$(text "$dir" AGENTS.md)" "$(text "$dir" CLAUDE.md)" "$(text "$dir" kalfa.yaml)"
  fi
  printf '}'
}
missing() {
  printf '%s\n' "{\"data\":$1,\"errors\":[{\"type\":\"NOT_FOUND\",\"message\":\"Could not resolve to a Repository with the name '$2'.\"}]}"
  echo "gh: Could not resolve to a Repository with the name '$2'." >&2
  exit 1
}

case "$1 $2" in
"config get") echo ssh ;;
"repo create")
  case "$(cat "$here/gh-mood" 2>/dev/null)" in 
  nocreate) echo "GraphQL: the quota of repositories is used up (createRepository)" >&2; exit 1 ;;
  cut) echo offline >"$here/gh-mood"; echo "error connecting to api.github.com" >&2; exit 1 ;;
  esac
  [ "$4" = --private ] || exit 2
  [ -e "$(at "$3")" ] && { echo "GraphQL: Name already exists on this account (createRepository)" >&2; exit 1; }
  git init --quiet --bare --initial-branch trunk "$(at "$3")"
  echo "https://github.com/$3"
  ;;
"api graphql")
  case $query in
  *repositories*)
    list=$(cd "$hub" 2>/dev/null && for d in */*.git; do n=${d%.git}; repository "${n%/*}" "${n#*/}"; echo; done | paste -sd, -)
    printf '%s\n' "{\"data\":{\"viewer\":{\"repositories\":{\"nodes\":[$list]}}}}"
    ;;
  *viewer*)
    [ -e "$(at "$login/$name")" ] || missing "{\"viewer\":{\"login\":\"$login\",\"repository\":null}}" "$login/$name"
    printf '%s\n' "{\"data\":{\"viewer\":{\"login\":\"$login\",\"repository\":$(repository "$login" "$name")}}}"
    ;;
  *)
    [ -e "$(at "$owner/$name")" ] || missing '{"repository":null}' "$owner/$name"
    printf '%s\n' "{\"data\":{\"repository\":$(repository "$owner" "$name" whole)}}"
    ;;
  esac
  ;;
*) echo "gh $1: the stand-in does not know $2" >&2; exit 1 ;;
esac
