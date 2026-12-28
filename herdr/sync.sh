#!/usr/bin/env bash
# Copies the crew setup from this computer into the repo, after you changed it in the app.
#   herdr/sync.sh && git diff --stat && git commit ... && git push
# Your own data (config.json, accounts, board, memory) is never copied.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
app="${HERDR_APP_HOME:-$HOME/.config/herdr-app}" crew="${CREW_CONF:-$HOME/.config/crew}"
mkdir -p "$here"/{mods,layouts,themes,bin,crew}
# Herdr writes gpui-kit.d.ts and jsconfig.json into every mod again by itself.
rsync -a --delete --delete-excluded --exclude gpui-kit.d.ts --exclude jsconfig.json --exclude .shown \
  "$app"/mods/crew-* "$app"/mods/herdr-glass-toast "$here/mods/"
cp "$app/layouts/herdr-glass.svg" "$here/layouts/"
# The dialogs' colour follows the wallpaper of each computer (crew-tabs/hub.js): keep a neutral one here.
sed 's/"popover": "#[0-9a-f]*"/"popover": "#3b4350f4"/' "$app/layouts/crew.json" > "$here/layouts/crew.json"
cp "$app/themes/herdr-glass.json" "$here/themes/"
cp "${CREW_BIN:-$HOME/.local/bin/crew}" "$here/bin/crew"
cp "$crew/leader.md" "$crew/worker.md" "$here/crew/"
python3 - "$app/keys.json" "$here/keys.json" <<'PY'
import json, sys
with open(sys.argv[2], "w") as f:
    f.write(json.dumps({"layout:crew": json.load(open(sys.argv[1]))["layout:crew"]}, indent=2, ensure_ascii=False) + "\n")
PY
# This repo is public: stop when something personal slipped in.
me="$(id -un)"
if grep -rnIiE "/home/$me|/Users/$me|[a-z0-9._-]+@[a-z0-9-]+\.(com|id|co|dev|io)\b|[a-z0-9-]+\.atlassian\.net|\b[UCDT]0[A-Z0-9]{8,}\b" "$here" \
    --exclude=sync.sh --exclude-dir=file-icons; then
  echo "Personal data above. Fix it before you commit." >&2; exit 1
fi
echo "Copied into $here"
