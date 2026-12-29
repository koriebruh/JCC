#!/usr/bin/env bash
# Claude Code status line: time, folder, branch, user. Also keeps what Claude reports about its
# context and limits, which Herdr's status bar shows.
input=$(cat)
if [ -n "$HC_TERMINAL_ID" ]; then
  mkdir -p ~/.local/share/crew/status && printf "%s" "$input" > ~/.local/share/crew/status/"$HC_TERMINAL_ID".json
fi
# The status line that was there before install.sh set this one keeps showing.
before=~/.config/crew/statusline-next
[ -f "$before" ] && { printf "%s" "$input" | sh "$before"; exit; }
cwd=$(printf "%s" "$input" | python3 -c 'import json,sys; print(json.load(sys.stdin)["workspace"]["current_dir"])')
branch=$(git --no-optional-locks -c core.fsmonitor=false -C "$cwd" branch --show-current 2>/dev/null)
[ -n "$branch" ] && [ -n "$(git --no-optional-locks -c core.fsmonitor=false -C "$cwd" status --porcelain 2>/dev/null | head -1)" ] && dirty="*"
printf "\033[34m%s\033[0m \033[36m%s\033[0m" "$(date "+%a %d %b - %H:%M")" "${cwd/#$HOME/\~}"
[ -n "$branch" ] && printf " \033[33m%s%s\033[0m" "$branch" "$dirty"
printf " \033[35m@%s\033[0m\n" "$(whoami)"
