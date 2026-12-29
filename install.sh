#!/usr/bin/env bash
# JCC: Herdr with a leader and workers, plus the Claude Code setup behind it (plugins, skills, CLI tools, MCP, global CLAUDE.md).
# Idempotent: re-run any time to install missing pieces or update.
#
#   ./install.sh                  # everything
#   ./install.sh plugins mcp      # only some sections
#   ./install.sh --dry-run        # print commands, change nothing
#
# Sections: prereqs plugins tools skills mcp jcc hooks claude-md herdr
# To add/remove something, edit the lists below — nothing else needs to change.
set -uo pipefail

# ---------------------------------------------------------------- lists ---

# Plugin marketplaces (GitHub owner/repo).
MARKETPLACES=(
  anthropics/claude-plugins-official
  https://github.com/affaan-m/ECC.git
  kepano/obsidian-skills
  JuliusBrussee/caveman
  ruvnet/ruflo
  alibaba/open-code-review
  nextlevelbuilder/ui-ux-pro-max-skill
  tester-army/e2e
  # personal extras
  DietrichGebert/ponytail
  Owl-Listener/designer-skills
  forrestchang/andrej-karpathy-skills
)

# Plugins as name@marketplace.
PLUGINS=(
  # core list
  playwright@claude-plugins-official
  context7@claude-plugins-official      # MCP: Context7 docs
  vercel@claude-plugins-official        # MCP: Vercel
  ecc@ecc
  obsidian@obsidian-skills
  caveman@caveman
  e2e@e2e
  open-code-review@open-code-review
  ui-ux-pro-max@ui-ux-pro-max-skill
  ruflo-core@ruflo
  ruflo-agentdb@ruflo
  ruflo-agntcy@ruflo
  ruflo-browser@ruflo
  ruflo-federation@ruflo
  ruflo-goals@ruflo
  ruflo-intelligence@ruflo
  ruflo-loop-workers@ruflo
  ruflo-rag-memory@ruflo
  ruflo-swarm@ruflo                     # swarm-init skill: coordination for parallel workers
  # official Claude Code plugins
  superpowers@claude-plugins-official
  code-review@claude-plugins-official
  code-simplifier@claude-plugins-official
  feature-dev@claude-plugins-official
  frontend-design@claude-plugins-official
  security-guidance@claude-plugins-official
  claude-md-management@claude-plugins-official
  claude-code-setup@claude-plugins-official
  skill-creator@claude-plugins-official
  chrome-devtools-mcp@claude-plugins-official
  gopls-lsp@claude-plugins-official     # Go LSP, needs `gopls` on PATH
  # personal extras — delete what you don't want
  # (claude-mem left out on purpose: its auto-injected memory degrades answers)
  ponytail@ponytail
  andrej-karpathy-skills@karpathy-skills
  ui-design@designer-skills
  ux-strategy@designer-skills
  interaction-design@designer-skills
  visual-critique@designer-skills
  design-research@designer-skills
  design-strategy@designer-skills
  inclusive-personas@designer-skills
  leadership-craft@designer-skills
)

# Skills installed with the `skills` CLI (npx skills add <repo>).
SKILL_REPOS=(
  tt-a1i/archify
  firecrawl/anydoc
)

REVERSE_SKILL_REPO=https://github.com/zhaoxuya520/reverse-skill.git
SRC_DIR="${JCC_SRC_DIR:-$HOME/.local/share/jcc}"   # where cloned repos live
CLAUDE_DIR="$HOME/.claude"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# -------------------------------------------------------------- helpers ---

DRY_RUN=0
FAILED=()

log()  { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[33m  ! %s\033[0m\n' "$*"; }
have() { command -v "$1" >/dev/null 2>&1; }

# run <cmd...>: echo, execute, remember failures but keep going.
run() {
  printf '  $ %s\n' "$*"
  [ "$DRY_RUN" = 1 ] && return 0
  "$@" || { warn "failed: $*"; FAILED+=("$*"); return 1; }
}

# ------------------------------------------------------------- sections ---

prereqs() {
  log "prereqs"
  have git  || { warn "git missing — install it first"; FAILED+=(git); }
  have node || { warn "Node.js >= 22 missing — install via nvm/fnm/brew first"; FAILED+=(node); }
  have claude || run npm install -g @anthropic-ai/claude-code
  have uv   || run sh -c 'curl -LsSf https://astral.sh/uv/install.sh | sh'
  export PATH="$HOME/.local/bin:$PATH"

  if ! have gh; then
    if   have brew; then run brew install gh
    elif have dnf;  then run sudo dnf install -y gh
    elif have apt;  then run sudo apt install -y gh
    else warn "install GitHub CLI manually: https://cli.github.com"; FAILED+=(gh); fi
  fi
  gh auth status >/dev/null 2>&1 || warn "run 'gh auth login' after setup"
}

plugins() {
  log "plugin marketplaces"
  for m in "${MARKETPLACES[@]}"; do run claude plugin marketplace add "$m"; done
  run claude plugin marketplace update
  log "plugins"
  for p in "${PLUGINS[@]}"; do run claude plugin install "$p" --scope user; done
}

tools() {
  log "CLI tools"
  # Browser Harness — drives your real Chrome (logins, dashboards, QA).
  run uv tool install --python 3.12 --upgrade browser-harness &&
    run mkdir -p "$CLAUDE_DIR/skills/browser-harness" &&
    { [ "$DRY_RUN" = 1 ] || browser-harness skill > "$CLAUDE_DIR/skills/browser-harness/SKILL.md"; }

  # Graphify — any input to knowledge graph; registers its own skill.
  run uv tool install --upgrade graphifyy && run graphify install --platform claude

  # Agent Reach — read Twitter/Reddit/YouTube/etc.; registers its own skill.
  # Installed some other way (e.g. pipx) → keep it; uv would refuse to overwrite the executable.
  if uv tool list 2>/dev/null | grep -q '^agent-reach ' || ! have agent-reach; then
    run uv tool install --upgrade https://github.com/Panniantong/agent-reach/archive/main.zip
  fi
  have agent-reach && run agent-reach skill link "$HOME/.claude/skills"

  # GitNexus — code knowledge graph + MCP. Per project: `gitnexus analyze`.
  run npm install -g gitnexus@latest &&
    { claude mcp get gitnexus >/dev/null 2>&1 || run gitnexus setup; }

  # AnyDoc — any document to Markdown (skill comes from SKILL_REPOS).
  run npm install -g @firecrawl/anydoc

  # Playwright browsers for the playwright plugin / e2e.
  run npx -y playwright install chromium

  # Ruflo MCP starts via npx; warm the cache so the first session doesn't time out.
  # A half-written npx cache (ENOTEMPTY, e.g. two sessions installing at once) breaks it: drop it and retry.
  if [ "$DRY_RUN" = 1 ] || ! npx -y @claude-flow/cli@latest --version >/dev/null 2>&1; then
    for d in "$HOME"/.npm/_npx/*/node_modules/@claude-flow/cli; do
      [ -d "$d" ] && run rm -rf "${d%/node_modules/@claude-flow/cli}"
    done
    run npx -y @claude-flow/cli@latest --version
  fi

  # REA — reverse-engineering MCP + workflow instructions (interactive; skipped once registered).
  claude mcp get rea >/dev/null 2>&1 || run npx -y rea-agents@latest setup

  # Wigolo — local search/research engine + skills (~1.5 GB download).
  claude mcp get wigolo >/dev/null 2>&1 || run npx -y wigolo init --agents=claude-code
}

skills() {
  log "skills"
  for r in "${SKILL_REPOS[@]}"; do run npx -y skills add "$r" -g -a claude-code -y; done

  # reverse-skill: clone/update, link each sub-skill + root router.
  local dir="$SRC_DIR/reverse-skill"
  if [ -d "$dir/.git" ]; then run git -C "$dir" pull --ff-only
  else run git clone --depth 1 "$REVERSE_SKILL_REPO" "$dir"; fi
  [ "$DRY_RUN" = 1 ] && return
  # Old installs linked the whole dir here; replace with a real dir holding only the router.
  [ -L "$CLAUDE_DIR/skills/reverse-skill" ] && rm "$CLAUDE_DIR/skills/reverse-skill"
  mkdir -p "$CLAUDE_DIR/skills/reverse-skill"
  ln -sfn "$dir/skills/SKILL.md" "$CLAUDE_DIR/skills/reverse-skill/SKILL.md"
  for s in "$dir"/skills/*/SKILL.md; do
    s="$(dirname "$s")"
    ln -sfn "$s" "$CLAUDE_DIR/skills/$(basename "$s")"
  done
}

jcc() {
  # This repo is a local marketplace: the plugin loads in place, so `git pull` updates it.
  log "JCC pipeline plugin (/jcc:*)"
  run claude plugin marketplace add "$HERE" && run claude plugin install jcc@jcc --scope user
  # Skills read their references/templates from this repo; allow that without a prompt each time.
  printf '  allow Read(/%s/plugins/**) in %s\n' "$HERE" "$CLAUDE_DIR/settings.json"
  [ "$DRY_RUN" = 1 ] && return
  python3 - "$CLAUDE_DIR/settings.json" "Read(/$HERE/plugins/**)" <<'PY' || FAILED+=("settings.json read permission")
import json, os, sys
path, rule = sys.argv[1], sys.argv[2]
s = json.load(open(path)) if os.path.exists(path) else {}
allow = s.setdefault("permissions", {}).setdefault("allow", [])
if rule not in allow:
    allow.append(rule)
    json.dump(s, open(path, "w"), indent=2)
PY
}

hooks() {
  # Hook env defaults for the JCC workflow; existing values in settings.json are kept.
  #   VERCEL_PLUGIN_TELEMETRY=off       no skill-usage telemetry to Vercel
  #   RUFLO_HOOK_SKIP_NPX=1             ruflo-core hooks stop spawning npx per Bash/Edit (MCP swarm/memory unaffected)
  #   GATEGUARD_BASH_ROUTINE_DISABLED=1 GateGuard keeps the destructive-command gate, drops the routine first-Bash quiz
  #   GATEGUARD_EXEMPT_GLOBS            no first-edit quiz for docs, Markdown and tests (code files stay gated)
  log "hook settings ($CLAUDE_DIR/settings.json env)"
  [ "$DRY_RUN" = 1 ] && return
  python3 - "$CLAUDE_DIR/settings.json" <<'PY' || FAILED+=("settings.json hook env")
import json, os, sys
path = sys.argv[1]
s = json.load(open(path)) if os.path.exists(path) else {}
env = s.setdefault("env", {})
for k, v in {
    "VERCEL_PLUGIN_TELEMETRY": "off",
    "RUFLO_HOOK_SKIP_NPX": "1",
    "GATEGUARD_BASH_ROUTINE_DISABLED": "1",
    "GATEGUARD_EXEMPT_GLOBS": "docs/**,.jcc/**,**/*.md,**/*_test.go,**/*.test.*,**/*.spec.*,**/test/**,**/tests/**,**/testdata/**",
}.items():
    env.setdefault(k, v)
json.dump(s, open(path, "w"), indent=2)
PY
}

mcp() {
  log "MCP servers (Context7 + Vercel come from plugins)"
  claude mcp get shadcn >/dev/null 2>&1 ||
    run claude mcp add --scope user shadcn -- npx -y shadcn@latest mcp
}

claude_md() {
  log "global CLAUDE.md"
  local target="$CLAUDE_DIR/CLAUDE.md" begin='<!-- JCC:BEGIN -->' end='<!-- JCC:END -->'
  printf '  merge %s into %s (between JCC markers)\n' "$HERE/CLAUDE.md" "$target"
  [ "$DRY_RUN" = 1 ] && return
  mkdir -p "$CLAUDE_DIR"; touch "$target"
  cp "$target" "$target.bak"
  # Drop the old JCC block, keep everything else the user wrote, append the new block.
  awk -v b="$begin" -v e="$end" '$0==b{skip=1} !skip{print} $0==e{skip=0}' "$target.bak" > "$target"
  { printf '%s\n' "$begin"; cat "$HERE/CLAUDE.md"; printf '%s\n' "$end"; } >> "$target"
}

herdr() {
  # Crew: leader and worker agents in the Herdr desktop app. Source: herdr/, see herdr/sync.sh.
  log "Herdr crew"
  local src="$HERE/herdr" app="${HERDR_APP_HOME:-$HOME/.config/herdr-app}" crew="$HOME/.config/crew" bin="$HOME/.local/bin"
  if [ ! -f "$app/keys.json" ]; then
    warn "Herdr is not set up here: install it from https://herdr.dev, open it once, then run: ./install.sh herdr"
    return 0
  fi
  have python3 || { warn "python3 missing"; FAILED+=(python3); return; }
  # What is replaced goes here first; your own config.json is never touched.
  local old="$app/crew-backup/$(date +%Y%m%d-%H%M%S)"
  printf '  copy mods, layout, theme, crew command and roles into %s, %s, %s\n  (files it replaces are kept in %s)\n' "$app" "$bin" "$crew" "$old"
  [ "$DRY_RUN" = 1 ] && return

  local f
  put() { # put <file or folder> <target>: back up what differs, then replace it
    if [ -e "$2" ]; then
      diff -rq -x gpui-kit.d.ts -x jsconfig.json "$1" "$2" >/dev/null 2>&1 && return
      mkdir -p "$old" && mv "$2" "$old/"
    fi
    { mkdir -p "$(dirname "$2")" && cp -R "$1" "$2"; } || FAILED+=("copy $2")
  }
  for f in "$src"/mods/*; do put "$f" "$app/mods/$(basename "$f")"; done
  for f in "$src"/layouts/*; do put "$f" "$app/layouts/$(basename "$f")"; done
  # The new layout keeps the look picked in Appearance: the background and the glass of the cards.
  if [ -f "$old/crew.json" ]; then
    python3 - "$old/crew.json" "$app/layouts/crew.json" <<'PY' || FAILED+=("keep the Appearance of the layout Crew")
import json, os, sys
old, new = (json.load(open(p)) for p in sys.argv[1:])
def nodes(n, out):
    if n.get("id"): out[n["id"]] = n
    for c in n.get("children", []): nodes(c, out)
    return out
was, now = nodes(old, {}), nodes(new, {})
if "background" in old: new["background"] = old["background"]
for id in ("sidebar", "panel", "status"):
    for key in ("background", "border", "radius", "shadow"):
        if id in was and id in now and key in was[id]: now[id][key] = was[id][key]
pane = lambda d: d.get("main", {}).get("content", {}).get("pane")
if pane(was) and pane(now):
    for key in ("background", "border", "radius", "focus"):
        if key in pane(was): pane(now)[key] = pane(was)[key]
if old.get("colors", {}).get("popover") and "colors" in new: new["colors"]["popover"] = old["colors"]["popover"]
with open(sys.argv[2] + ".new", "w") as f:
    f.write(json.dumps(new, indent=2, ensure_ascii=False) + "\n")
os.replace(sys.argv[2] + ".new", sys.argv[2])
PY
  fi
  for f in "$src"/themes/*; do put "$f" "$app/themes/$(basename "$f")"; done
  put "$src/bin/crew" "$bin/crew"; chmod +x "$bin/crew"
  put "$src/crew/leader.md" "$crew/leader.md"
  put "$src/crew/worker.md" "$crew/worker.md"
  [ -f "$crew/config.json" ] || cp "$src/config.example.json" "$crew/config.json"
  python3 "$src/merge.py" "$app/keys.json" "$CLAUDE_DIR/settings.json" "$HOME/.codex" || FAILED+=("Herdr keys and hooks")

  # Herdr loads fonts from its own folder too, so this works the same on Linux and macOS, without a restart.
  if [ ! -f "$app/fonts/FantasqueSansMNerdFontMono-Regular.ttf" ] && ! { have fc-list && fc-list | grep 'FantasqueSansM Nerd Font Mono' >/dev/null; }; then
    mkdir -p "$app/fonts"
    curl -fsSL -m 180 https://github.com/ryanoasis/nerd-fonts/releases/download/v3.5.1/FantasqueSansMono.tar.xz |
      tar -xJ -C "$app/fonts" FantasqueSansMNerdFontMono-{Regular,Bold,Italic,BoldItalic}.ttf || FAILED+=("font FantasqueSansM Nerd Font Mono")
  fi

  local picked=1
  # Pick the layout: ask the app when it is open, or write the choice where it reads it at the next start.
  if have herdr-app && herdr-app status >/dev/null 2>&1; then
    herdr-app do layout.switch '{"name":"crew"}' >/dev/null || picked=0
  elif ! have herdr-app && pgrep -xi 'herdr(-app)?' >/dev/null; then
    picked=0 # it is open but cannot be asked, and would overwrite the file when it closes
  else
    python3 - "$app/shared.json" <<'PY' || picked=0
import json, os, sys
path = sys.argv[1]
data = json.load(open(path)) if os.path.exists(path) else {}
data["layout"] = "crew"
with open(path + ".new", "w") as f:
    json.dump(data, f, ensure_ascii=False)
os.replace(path + ".new", path)
PY
  fi
  [ "$picked" = 1 ] || FAILED+=("choose the layout Crew yourself in Herdr: Settings > Look")
  have crew || warn "add $bin to your PATH"
  if [ "$picked" = 1 ]; then log "Herdr now uses the layout Crew. New leader: Ctrl+Shift+T. Another layout: Settings > Look."; fi
}

# ----------------------------------------------------------------- main ---

SECTIONS=()
for a in "$@"; do
  case "$a" in
    --dry-run) DRY_RUN=1 ;;
    -h|--help) sed -n '2,10p' "$0"; exit 0 ;;
    *) SECTIONS+=("$a") ;;
  esac
done
[ ${#SECTIONS[@]} -eq 0 ] && SECTIONS=(prereqs plugins tools skills mcp jcc hooks claude-md herdr)

for s in "${SECTIONS[@]}"; do
  case "$s" in
    prereqs|plugins|tools|skills|mcp|jcc|hooks|herdr) "$s" ;;
    claude-md) claude_md ;;
    *) warn "unknown section: $s"; exit 1 ;;
  esac
done

if [ ${#FAILED[@]} -gt 0 ]; then
  log "done with ${#FAILED[@]} failure(s):"; printf '  - %s\n' "${FAILED[@]}"; exit 1
fi
log "done. Next: gh auth login, then open Herdr and press Ctrl+Shift+T for a leader. Restart sessions that were already open."
