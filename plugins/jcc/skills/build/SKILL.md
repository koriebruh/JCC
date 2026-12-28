---
name: build
description: Step 3 of JCC. Implements an approved feature plan task by task with TDD, clean code, crash-proof edge-case tests, observability, and Docker Compose infra with resource limits — small conventional commits on the feature branch. Use only when an approved JCC feature file exists (docs/features/<ID>, status APPROVED or IN_PROGRESS) or on /jcc:build.
argument-hint: "<ticket-id>"
---

# Build — implement the approved plan

Feature: $ARGUMENTS → `<dir>/features/<ID>-*.md`. Status must be `APPROVED` or `IN_PROGRESS` (else `jcc:plan`).

## 0. Prepare
- Load `jcc:standards`; read the stack row of `references/stack-map.md` and the references the tasks touch; load that stack's patterns/testing skills.
- Switch to the feature branch (created at plan approval). Parallel features → `superpowers:using-git-worktrees`. Status → `IN_PROGRESS` (commit with the first task).
- Baseline: after the local-runtime guard in standards, `make up` (if infra) and the full test command before changing anything. Red → report and ask.
- Infra from the plan (DB, cache, queue): add to `compose.yaml` per `references/infra-ci.md` (pinned tag, healthcheck, limits), `make up`, confirm healthy.

## 1. Task loop — each unchecked task
1. **Test first** (`superpowers:test-driven-development`): tests for the task incl. its mapped edge cases; run; confirm it fails for the expected reason. Config/infra-only tasks (compose, CI, Makefile) use a verification command instead (e.g. `make up` healthy, `docker compose config`, a workflow lint) — write down the command and its result.
2. **Implement** the minimum that passes (`andrej-karpathy-skills:karpathy-guidelines`): reuse helpers (find them with GitNexus `query` / LSP, not by rewriting), follow project conventions, nothing speculative.
3. **Run** targeted tests + `fmt-check` + lint + typecheck. Build/type errors → stack build-resolver ⧉. Fix root causes; 3 failed attempts → `superpowers:systematic-debugging`, then ask.
4. **Self-review the diff** against the Gotchas of the references this task touches, and: no swallowed errors, nullable values checked, no debug output, comments only for why/flows, logs/metrics/spans as planned, PII masked, timeouts/retries/idempotency exactly as planned.
5. **Impact check**: GitNexus `detect_changes` — affected processes match the plan's context; surprises → investigate first.
6. **Commit** (Conventional Commit) and tick the task in the feature file.

**Execution mode** (pick one, note it in the Build log):
| Situation | Mode |
|---|---|
| tasks depend on each other, or < 3 tasks | sequential in this session, or `superpowers:subagent-driven-development` (fresh subagent + review per task) |
| ≥ 3 independent tasks on disjoint files (typically lane L) and ruflo available | ruflo swarm per standards "Ruflo" row: `ruflo-swarm:swarm-init` → `task_create`/`task_assign` with file ownership → named Agent-tool workers in worktrees → you integrate one worktree at a time, full suite after each merge → `swarm_shutdown` |
| same, ruflo unavailable | `superpowers:dispatching-parallel-agents`, each worker in its own worktree, merged one at a time |
Never two writers in one worktree; only the integration owner (you) edits shared manifests, lockfiles and migrations.

## 2. Deviations
Minor (no contract, data, security or scope change): do it, note it in **Build log**. Material: stop, update the plan section, ask; big changes go back to `PLANNED`.

## 3. UI tasks
`references/frontend.md`: design direction + tokens first, shadcn MCP / 21st.dev components, every screen state; check each screen in a real browser with Browser Harness as you go (screenshot, console clean).

## 4. Finish — all true, with fresh output (an item that can't apply yet is marked `n/a — <reason>`)
- [ ] every task ticked; Build log written
- [ ] `make fmt-check lint typecheck test test-int` green (quote summary lines) → record `Gates: <short-sha> ✓` in the header; coverage gate met (`/ecc:test-coverage` to fill gaps)
- [ ] every new handler/consumer has a garbage-input test proving no 500/panic (`references/testing.md`, crash-proofing)
- [ ] migrations up → down → up on the local DB
- [ ] one request's logs/metrics/trace spot-checked
- [ ] docs updated: OpenAPI, RUNBOOK (new alerts/ops), STANDARDS (new pattern), ARCHITECTURE (structure change)
- [ ] status `IN_REVIEW` committed; tree clean (not pushed yet — check pushes, so preview deploys and CI run on reviewed code)

Hand-off: `Next: /jcc:check <ID>`.
