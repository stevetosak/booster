# Stands in for Claude Code's input in the tests: it draws the input box as the
# captured screens have it, keeps one text aside with Ctrl+S and puts it back
# after an Enter, and shows a menu in the box's place with Ctrl+P. What was
# sent stays above the box as "sent: ...". ASCII only.
stty raw -echo
printf '\033[?2004h'
text='' aside='' log='' menu='' paste=''
rule=$(printf '─%.0s' $(seq "${COLUMNS:-$(stty size | cut -d' ' -f2)}"))
draw() {
	printf '\033[?2026h\033[H\033[2J%s' "$log"
	if [ -n "$menu" ]; then
		printf '  Select model\r\n  ❯ 1. One\r\n    2. Two\033[?2026l'
		return
	fi
	printf '%s\r\n❯ %s\0337' "$rule" "${text//$'\n'/$'\r\n  '}"
	[ -z "$text" ] && printf '\033[2mTry "fix the tests"\033[22m'
	printf '\r\n%s\0338\033[?2026l' "$rule"
}
draw
while IFS= read -r -d '' -n1 c; do
	case $c in
	$'\033')
		IFS= read -r -d '' -n1 c
		[ "$c" = '[' ] || continue
		seq=''
		while IFS= read -r -d '' -n1 c; do
			seq+=$c
			[[ $c == [[:alpha:]~] ]] && break # a range like @-~ follows the locale in the bash of macOS
		done
		case $seq in
		'200~') paste=1 ;;
		'201~') paste='' ;;
		*) continue ;;
		esac
		;;
	$'\r' | $'\n') # bash reads an Enter as a newline
		if [ -n "$paste" ]; then
			text+=$'\n'
		elif [ -n "$text" ]; then
			log+="sent: ${text//$'\n'/ | }"$'\r\n'
			text=$aside aside=''
		fi
		;;
	$'\x7f') text=${text%?} ;;
	$'\x10') menu=$([ -z "$menu" ] && echo 1) ;;
	$'\x13') if [ -n "$text" ]; then aside=$text text=''; else text=$aside aside=''; fi ;;
	*) text+=$c ;;
	esac
	[ -n "$paste" ] || draw
done
