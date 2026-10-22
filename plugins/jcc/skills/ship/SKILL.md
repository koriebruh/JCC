---
name: ship
description: Step 5 of JCC. Opens the pull request, drives CI and review to green, merges after the user's OK, deploys (staging, then production with OK), watches the release, and closes out roadmap and ticket — including the HOTFIX path. Use on "ship it", "/ship-it", "bikin PR", "merge", "deploy", or after /jcc:check passed.
argument-hint: "<ticket-id>"
---

# Ship — PR → merge → deploy → verify

Feature: $ARGUMENTS. Load `jcc:standards`. Requires `READY_FOR_PR` with a clean Check report (lane scope) — else `jcc:check`. PR exists already → resume at the matching step.

## 1. Prepare
`git fetch && git merge origin/<base>` (never rebase a pushed branch); re-run gates only if the merge brought changes (standards: gate evidence). If the feature has a ROADMAP.md row, set it to `DONE` (HOTFIX/untracked bugs have none). Fill **Ship notes** (deploy plan, rollback trigger), commit `docs(<ID>): ship notes`, push.

## 2. Pull request
- Body from `templates/PR.md` filled from the feature file: summary + ticket link, contract/migration/config changes, test evidence, rollout/rollback, screenshots, known follow-ups; bugs include the root cause.
- `gh pr create --base <base> --title "<conventional title>" --body-file <file>`. Reviewers via CODEOWNERS; labels the repo uses.
- With OK: comment the PR link on the ticket (Atlassian MCP `addCommentToJiraIssue`).
- Status `PR_OPEN`, commit, push.

## 3. CI
`gh pr checks --watch` (time-box per standards fallbacks). Failure → `gh run view <run-id> --log-failed`, fix the root cause (build loop), push; round limit per standards. Never skip, disable or weaken a check. Flaky → prove it, ticket it, quarantine only with OK.

## 4. Review
Read comments (`gh pr view --comments`; threads via `gh api repos/{owner}/{repo}/pulls/<n>/comments`). `superpowers:receiving-code-review`: verify each, fix with tests or reply with reasoning, re-request review.

## 5. Merge — user's explicit OK
- Ready = approved + checks green + no unresolved threads.
- If CI deploys on merge, say so: this OK is also the production deploy OK (state the rollback trigger first).
- Method allowed by the repo (`gh repo view --json squashMergeAllowed,mergeCommitAllowed,rebaseMergeAllowed`), default squash: `gh pr merge <n> --squash --delete-branch`.
- Local cleanup: `git switch <base> && git pull`, remove the worktree if any (`git worktree remove <path>`), `git branch -d <branch>`.

## 6. Deploy
- Documented path (RUNBOOK, Makefile, CI release job). Vercel with Git integration: merging *is* the production deploy — track it with Vercel MCP `list_deployments`/`get_deployment`, roll back with `request_rollback`; use `vercel:deploy` only for projects deployed from the CLI.
- Before deploying: rollback trigger (e.g. error rate > 1% or p95 > SLO for 5 min) and rollback command.
- Expand migrations → deploy → contract migrations later as a separate change. Feature-flag ramp if planned.
- Staging first when it exists: smoke test (e2e smoke or Browser Harness). **Production only with OK.**

## 7. Watch
`ecc:canary-watch` 15–30 min (or as agreed): error rate, latency, the feature's metrics, new ERROR logs, DLQ/outbox lag. Regression → roll back first, investigate after, report.
Then comment on the PR: `JCC: deployed <env> <YYYY-MM-DD> ✓ — <key metrics>` (this marks DONE).

## 8. Close out
- Ticket → Done with PR/deploy note (`transitionJiraIssue`, with OK).
- If the user keeps an Obsidian vault for this project: add a short note (feature, decisions/ADRs, learnings) with `obsidian:obsidian-markdown`.
- Versioned project: tag + release notes (`gh release create`) from conventional commits.
- Memory: ruflo `memory_store` short entries (key `<repo>/<ID>`) — `jcc-decisions` for key decisions, `jcc-incidents` for bug root causes, `jcc-patterns` for what worked; check each with `aidefence_has_pii` first.
- Learnings: project-specific gotchas → STANDARDS.md / PROJECT-MAP.md conventions / project CLAUDE.md, in the next feature's branch (never directly on the default branch). A lesson that holds for any project ("ternyata …") → propose a one-line addition to the matching **Gotchas** list in the jcc standards references (JCC repo) and ask before writing it.
Hand-off: summary + `Next: /jcc:next`.

## HOTFIX lane
PR from the hotfix branch to its release branch (`release/<tag>` created in fix, or the existing release branch; default branch if trunk-based) → CI → merge with OK → deploy with OK → watch. Then bring the fix to the default branch: if it didn't target the default branch, `git switch -c fix/<ID>-backport origin/<default>`, `git cherry-pick <merge-sha>`, open a second PR. Follow-up hardening ticket if the hotfix was minimal.
