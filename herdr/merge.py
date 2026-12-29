"""Adds the crew keys, hooks and status line to this computer's own files. Everything else in them stays.
merge.py <keys.json> <Claude settings.json> <.codex folder>"""
import json, os, shutil, sys

keys, claude, codex = sys.argv[1:]
here = os.path.dirname(os.path.abspath(__file__))
line = os.path.join(here, "statusline.sh")
# A status line that was here before ours; statusline.sh runs it after saving what Herdr shows.
before_line = os.path.expanduser("~/.config/crew/statusline-next")


def edit(path, change):
    data = json.load(open(path)) if os.path.exists(path) else {}
    before = json.dumps(data)
    change(data)
    if json.dumps(data) == before:
        return
    if os.path.exists(path):
        shutil.copy(path, path + ".bak")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(os.open(path + ".new", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
        f.write(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
    if os.path.exists(path):
        shutil.copymode(path, path + ".new")
    os.replace(path + ".new", path)
    print("  updated", path)


def hooks(data):
    for event, word in (("SessionStart", "start"), ("Stop", "stop")):
        groups = data.setdefault("hooks", {}).setdefault(event, [])
        if f"crew hook {word}" in json.dumps(groups):
            continue
        entry = {"hooks": [{"type": "command", "command": f'[ -z "$CREW_ROLE" ] || crew hook {word}', "timeout": 10}]}
        groups.append({"matcher": "startup|resume|clear|compact", **entry} if word == "start" else entry)


def settings(data):
    hooks(data)
    now = data.get("statusLine") or {}
    if line in json.dumps(now) or "crew/status" in json.dumps(now):
        return
    if now.get("command"):
        os.makedirs(os.path.dirname(before_line), exist_ok=True)
        with open(before_line, "w") as f:
            f.write(now["command"] + "\n")
        print("  your status line still shows; it now runs after", line)
    data["statusLine"] = {**now, "type": "command", "command": f'bash "{line}"'}


crew_keys = json.load(open(os.path.join(here, "keys.json")))["layout:crew"]
edit(keys, lambda d: d.setdefault("layout:crew", {}).update(crew_keys))
edit(claude, settings)
if os.path.isdir(codex):
    edit(os.path.join(codex, "hooks.json"), hooks)
    os.makedirs(os.path.join(codex, "rules"), exist_ok=True)
    shutil.copy(os.path.join(here, "crew.rules"), os.path.join(codex, "rules", "crew.rules"))
