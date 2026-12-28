---
name: next
description: Entry point and router of the JCC pipeline. Builds the status board from feature files, branches and PRs, then runs the right step — or routes a new request (app idea, feature, ticket, bug) to /jcc:kickoff, scan, plan, fix, build, check or ship. Use when resuming work ("lanjut", "continue", "next", "what's next") in a project that already uses the pipeline (docs/features/ exists), or on /jcc:next. Not the default for ordinary coding requests; do those directly.
argument-hint: "[request text | ticket-id]"
---

# Next — status board and router

Request (may be empty): $ARGUMENTS

## 1. Build the board (read-only, run in parallel)
Load `jcc:standards`, then gather:
- `<dir>` and its feature files (`<dir>/features/*.md` headers), ROADMAP.md statuses, PROJECT-MAP.md header (scanned sha).
- Local feature branches: `git branch --list '*/*'` → for each, `git show <branch>:<dir>/features/<ID>-*.md` header.
- PRs: `gh pr list --state all --limit 30 --json number,headRefName,state,isDraft,reviewDecision,statusCheckRollup` (skip if no remote/gh). Merged PR ⇒ MERGED; PR comment `JCC: deployed` ⇒ DONE.
- `git status -sb`, current branch, `git rev-list --count <scanned-sha>..HEAD`.
Write the board to `<dir>/STATUS.md` (template `templates/STATUS.md`; make sure it is excluded from git) and print it.

## 2. Route
| Situation | Step |
|---|---|
| request = new app/product and no application code | `/jcc:kickoff` |
| code exists that the pipeline didn't create (no PROJECT-MAP.md and no kickoff ARCHITECTURE.md), or > 50 commits since the last scan, or the request touches an area neither covers | `/jcc:scan`, then continue routing |
| request is small and clear (lane S), feature or bug | no step: do it directly (standards, "Direct route") |
| request = production incident, or a bug whose cause is unknown or touches money/auth/data | `/jcc:fix` |
| request = lane M/L feature, change, ticket or refactor | `/jcc:plan` |
| current branch's feature is `PLANNED` | `/jcc:plan <ID>` (resume at approval) |
| `APPROVED` or `IN_PROGRESS` | `/jcc:build <ID>` |
| `IN_REVIEW` | `/jcc:check <ID>` |
| `READY_FOR_PR`, `PR_OPEN`, or `MERGED` but not deployed | `/jcc:ship <ID>` |
| `BLOCKED` | show the blocker and its question; ask |
| nothing in progress, no request | next `TODO` row of ROADMAP.md → offer `/jcc:plan <ID>` |
| several features active, none on the current branch | ask which one |
| a technical choice or "X or Y?" / design review | `/jcc:decide` |
| a question, not a change | just answer; no pipeline |

## 3. Go
State the chosen step and why in one line, then invoke it with the Skill tool, passing the ID or request. The step's own gates still apply.
