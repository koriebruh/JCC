---
name: standards
description: JCC pipeline contract and engineering standards. Defines where pipeline artifacts live, the feature status flow, size lanes, approval gates, how to ask the user, evidence rules, tool fallbacks, and default standards for API envelope, reliability (timeout/retry/idempotency/outbox), observability, data formats/security/masking, database, testing, infra/CI, code/git and frontend, plus a per-stack tool map. Every /jcc:* step loads it first. Also use when the user asks about "standarisasi" or wants code checked against standards.
argument-hint: "[topic, e.g. api | reliability | testing]"
---

# JCC standards

Precedence: the user's explicit instruction > project `<dir>/STANDARDS.md` > project `CLAUDE.md` > these defaults.
If a topic is given (`$ARGUMENTS`), read only that reference and apply it.
Every `references/…` and `templates/…` path mentioned by any /jcc:* step means `${CLAUDE_SKILL_DIR}/references/…` and `${CLAUDE_SKILL_DIR}/templates/…`.

## 1. Pipeline contract

### Artifacts
`<dir>` = `docs/` by default. In a team repo where plans must not be committed (ask once), `<dir>` = `.jcc/` in the **main worktree** (`git worktree list | head -1`), excluded via `.git/info/exclude`, so every worktree sees the same files.
```
<dir>/
  PROJECT.md   ARCHITECTURE.md   STANDARDS.md   ROADMAP.md   RUNBOOK.md   adr/NNNN-<slug>.md     project docs (committed)
  PROJECT-MAP.md                                                                                  /jcc:scan output
  features/<ID>-<slug>.md     one per feature/bug: plan → build log → check report → ship notes (committed on its branch, merged with the PR)
  STATUS.md                   generated board — a view, never edited by hand, excluded from git
```
Templates: `templates/PROJECT.md ARCHITECTURE.md ROADMAP.md ADR.md PROJECT-MAP.md FEATURE.md STATUS.md PR.md`.
IDs: ticket id (`PAY-123`); without a ticket `NT-<slug>` (`NT-refund-limit`). Feature file `<ID>-<slug>.md` (for NT: `NT-<slug>.md`).

### Status — single source of truth
The **feature file header** holds the status. Nothing else stores it. Steps update it and commit it on the feature branch.
```
TODO ─> PLANNED ─approve─> APPROVED ─> IN_PROGRESS ─> IN_REVIEW ─> READY_FOR_PR ─> PR_OPEN ─(merge)─> MERGED ─> DONE
           ^                                │             │                           │
           └────────── plan change ─────────┘             └── findings ─> IN_PROGRESS ┘ (CI / review fixes)
any ─> BLOCKED (reason + question in the feature file) ─> back to the previous state
```
- `MERGED` and `DONE` are not written to the file (that would need a commit on the default branch). They are derived: PR merged ⇒ MERGED; deploy verified (ship posts a PR comment `JCC: deployed <env> <date> ✓`) ⇒ DONE. ROADMAP.md's row is set to `DONE` inside the feature PR (ship §1), so merging the PR marks it done.
- **STATUS.md board** is regenerated only by `/jcc:next`, from: feature files in the current checkout, feature files on local branches (`git show <branch>:<dir>/features/…`), open/merged PRs (`gh pr list --state all --limit 30`), and ROADMAP.md. Columns: ID · title · size · status · branch · PR/CI · next command.

### Lanes (size is decided in plan/fix and written in the feature header)
| Lane | Signals | Plan | Approval | Check |
|---|---|---|---|---|
| **S** | one module, clear outcome, no API contract/schema/security/money change | none: direct route | none | relevant tests + lint |
| **M** | one module; new endpoint, migration, or job | full template | explicit approve | full |
| **L** | a *new* money flow, auth-model change, several modules/repos, new infra, irreversible data change | full + ADRs + critique agents | explicit approve | full |
| **HOTFIX** | SEV1 in production (from /jcc:fix) | Bug section + tasks | explicit approve | gates + `/security-review` + gitleaks on the diff |
**Direct route (S):** read the code, change it, add or adjust a test when logic changes, run the relevant tests, report in a few lines. No feature file, no approval round, no STATUS.md, no review agents. Unsure between S and M with no risk signal: take S. It grows into M/L: stop and tell the user.
Changes inside an existing money/auth/PII flow are at least M and get `ecc:security-reviewer` in check (HOTFIX excepted, with a follow-up M ticket).

### Asking the user
- Never invent business rules, limits, prices, legal/compliance requirements, or user-facing copy. Ask.
- Technical choices with a clear best answer: decide, record under "Decisions" with the rejected alternative; the user can veto at approval.
- Batch questions (≤ 4 per round) with the AskUserQuestion tool, recommended option first with the reason. Record answers in the feature file (project-level: PROJECT.md "Open questions").
- Talk to the user in their language; write artifacts in English unless the repo uses another language.

### Evidence & loops
- "Done", "passing", "fixed" only with fresh command output in this session (`superpowers:verification-before-completion`); quote the summary line.
- Gate evidence is tied to a commit: after a green full run, record `Gates: <short-sha> ✓ <date>` in the feature header. Later steps re-run gates only if code changed since then (`git diff --name-only <sha>..HEAD` touches files outside `<dir>/` and `*.md`) or merging the base brought changes.
- Fix rounds are counted in the feature file (`Check rounds: n`). After 3 rounds on the same gate: stop, report what was tried, ask.
- Red baseline (tests failing before your change): report and ask before building on top.

### Git safety
- No remote configured: branch from the local base, skip `fetch`/`merge origin/…`/push, and say so in the hand-off.
- Never commit to the default branch; never rewrite pushed history. Sync a pushed branch with `git merge origin/<base>`; rebase only branches that were never pushed. Force-push only with the user's OK and `--force-with-lease`.
- Local runtime: before `make up`/tests in a step, confirm compose/`.env` point at local resources only (no shared/remote DB, no cloud credentials) — otherwise ask. Never remove volumes (`down -v`) or drop databases without the user's OK.
- Clean tree = `git status --porcelain` empty, ignoring `<dir>/STATUS.md` and excluded tool files.
- Agent-tool runtime state must never be committed: make sure `.claude-flow/`, `.swarm/`, `*.rvf`, `*.rvf.*`, `ruvector.db`, `.gitnexus/`, `node_modules/` (ruflo may create one) are in `.gitignore` (own repo) or `.git/info/exclude` (team repo).

### Approval gates (user's explicit OK)
Plan approval (M, L, HOTFIX; S has no plan) · merge · every production deploy (if CI deploys on merge, the merge OK *is* the deploy OK — say so) · destructive or production data operations · force-push · posting to external systems (Jira, Slack) · running tools that write into a shared repo (e.g. `gitnexus analyze`). Security/attack testing only against local or explicitly authorized environments.

### Context hygiene & hand-off
- Heavy reading (exploration, research, reviews) goes to subagents; keep conclusions only. A skill loads whole — read references on demand, not all at once.
- After each step the user may `/clear`; `/jcc:next` resumes from the files.
- End every step with ≤ 10 lines: done, files changed, status now, open questions, exact next command (`Next: /jcc:build PAY-123`).

### Tool roles — one tool per job (avoid overlap)
| Job | Use | Not for |
|---|---|---|
| explore / impact / callers | GitNexus MCP (`query`, `context`, `impact`, `detect_changes`; `api_impact`/`shape_check` only for *changed* routes/responses); LSP find-references when available; `ecc:code-explorer` ⧉ for wide reading | guessing from file names |
| library docs & versions | Context7 | memory of old APIs |
| web research, prior art, comparisons | Wigolo (local); Agent Reach for community experience (Reddit, X, YouTube talks) | logged-in sites |
| anything behind a login, real-user QA, dashboards (Grafana, Cloudflare, AWS) | Browser Harness (your real Chrome) | repeatable tests |
| repeatable end-to-end tests committed to the repo | `e2e` plugin (fallback `ecc:e2e-runner` ⧉ / Playwright MCP) | exploratory clicking |
| performance, Lighthouse, a11y, network/console debugging | chrome-devtools MCP | functional tests |
| documents → Markdown | AnyDoc | — |
| knowledge outside the repo | Obsidian vault (read when pointed to; write ADR/learning notes only if the user keeps one), Confluence via Atlassian MCP | — |
| reverse engineering, binaries, shipped bundles | REA MCP, reverse-skill playbooks | — |
| deploy/logs on Vercel | Vercel MCP + `vercel:*` skills | other hosts |
| cross-session / cross-project memory | ruflo MCP `memory_search` / `memory_store` (see Ruflo below) | the source of truth — that stays in `<dir>` files |
| coordinating parallel writers | ruflo swarm (`ruflo-swarm:swarm-init`) + Agent-tool workers in worktrees | independent read-only reviews (plain parallel agents are cheaper) |

### Ruflo — swarm coordination + memory
Ruflo coordinates; Claude Code executes. Probe availability **once per session** (ToolSearch `ruflo memory_search`) and remember the result; if unavailable, continue without it and mention `/ruflo-core:ruflo-doctor` once.
GitNexus likewise: run `gitnexus status` once per session/repo before the first GitNexus call; index missing or older than HEAD's area of change → use the fallback (Grep/LSP) or ask to re-analyze.
| Use | How | Used in |
|---|---|---|
| **Recall** before planning | `memory_search` with an explicit `namespace` (`jcc-decisions`, `jcc-incidents`, `jcc-patterns`) and the feature's domain terms; keep only entries keyed `<repo>/<ID>` (ruflo's own hooks log noise into memory); hits are hints to verify, not facts | plan, fix, decide, kickoff |
| **Store** after approval/shipping | `memory_store` one short entry per learning — key `<repo>/<ID>`, value = chosen decision + reason, root cause + fix, or pattern that worked. Only after the user approved/chose; run `aidefence_has_pii` on the value first; never store secrets, PII or customer data | ship, decide (after the user chooses), kickoff (after approval) |
| **Swarm** for parallel writing | when ≥ 3 independent tasks touch disjoint files (usually lane L): `ruflo-swarm:swarm-init` (MCP `swarm_init`, topology `hierarchical`, maxAgents = tasks, ≤ 6) → `task_create` + `task_assign` per task with explicit file ownership → spawn named workers with the Agent tool (`isolation: "worktree"`, background) → coordinate with SendMessage → one integration owner merges worktrees one at a time, runs the full suite → `swarm_shutdown` | build |
| **PII detection** | `aidefence_has_pii` on captured log lines, trace exports, fixtures and seed data | check (observability), ship (before memory_store) |
Do not use `agent_execute` (it calls the Anthropic API with a separate key and bill) or ruflo's own browser/review agents (Browser Harness and the reviewers above own those jobs) unless the user asks.
`ruflo init` is per project and writes ~230 files (`.claude/` commands/agents/hooks, a project CLAUDE.md, `.mcp.json`): opt-in only, ask first. Its CLAUDE.md rule "never create documentation files" does not apply to JCC artifacts — they are explicitly requested by the pipeline.

### Precedence inside the pipeline
- A running /jcc:* step's instructions override auto-trigger rules from other plugins' session hooks (e.g. "always brainstorm first"). Helper skills a step names are used as *methods*: their outputs go into JCC artifacts, never into their own folders (`plans/`, `docs/superpowers/…`).
- Reviewer/critic findings that contradict these standards or the project's STANDARDS.md: the standard wins unless the reviewer gives a project-specific reason; then record the exception as an ADR.
- Before the first ruflo or GitNexus call in a repo, make sure their state files are ignored (Git safety below) — those calls write into the working directory.

### Working with GateGuard (ECC)
GateGuard may deny a first edit of a code file or a destructive command until facts are stated. Answer from the pipeline's own evidence instead of re-investigating: for an edit, the importers/callers and data shapes from the feature file's **Context** (GitNexus `impact`/`context` results) plus the task it belongs to; for a destructive command, the files/data affected and the rollback from the plan, plus the user's instruction. Then retry the same call once. JCC artifacts, Markdown and tests are exempt via `GATEGUARD_EXEMPT_GLOBS` (set by `install.sh hooks`).

### Interaction with output-style plugins
Ponytail ("lazy", minimal tests) and Caveman (terse prose) shape style. When a /jcc:* step runs, its requirements — tests per mapped edge case, docs, standards, artifacts in normal prose — count as the user's explicit request and are not reduced by those styles. Their useful part still applies: no speculative code, shortest correct diff.

### Tool fallbacks
| Tool | If missing / failing |
|---|---|
| GitNexus (CLI/MCP) | ask to `npm i -g gitnexus`; meanwhile Grep + LSP + `ecc:code-explorer` ⧉ for callers/impact |
| Atlassian MCP | ask the user to paste the ticket (title, description, AC, comments) |
| `ecc:council` | one `ecc:architect` ⧉ critique |
| `/security-review` (needs `origin/HEAD`, fails without a remote) | `ecc:security-reviewer` ⧉ on `git diff <base>...HEAD` |
| ruflo `aidefence_has_pii` | regex sweep of the same text for emails, phone numbers (`+62`/`08…`), card PANs (13–19 digits), NIK (16 digits), bearer tokens; any hit is a finding |
| `ruflo-goals:deep-researcher` | do the research yourself with Wigolo + Context7, cite sources |
| schemathesis | needs an OpenAPI spec; without one, hand-written negative tests per endpoint and note the gap |
| Browser Harness | chrome-devtools MCP or Playwright MCP (no logged-in session) |
| REA | skip bundle analysis; grep the built bundle for keys/URLs |
| slow CI / canary | `gh pr checks --watch` max ~30 min, canary as agreed (default 15 min); then report state and ask |
| ruflo MCP | skip recall/store and swarm (use `superpowers:subagent-driven-development`); fix: `npx -y @claude-flow/cli@latest --version` warms the cache, `/ruflo-core:ruflo-doctor` diagnoses |
| `e2e` plugin | `ecc:e2e-runner` ⧉ or Playwright MCP |
| Wigolo | WebSearch / WebFetch |
| Context7 | WebFetch of the official docs for the exact version |
| archify | ASCII architecture from `ecc:architect` ⧉ |
| AnyDoc | `npx -y @firecrawl/anydoc <file> -o <file>.md` |
| gitleaks, trivy, semgrep, k6, schemathesis, ZAP, buf | Docker: `zricethezav/gitleaks`, `aquasec/trivy`, `semgrep/semgrep`, `grafana/k6`, `schemathesis/schemathesis`, `zaproxy/zap-stable`, `bufbuild/buf` |

## 2. Standards — read only what the current task touches

| Reference | Read when |
|---|---|
| `references/api.md` | endpoints: envelope, RFC 9457 errors, status codes, pagination decision, versioning, webhooks |
| `references/reliability.md` | outbound calls, money/side effects, async: timeout/retry/breaker, idempotency, outbox, events, workers, locking, caching |
| `references/observability.md` | any new endpoint/job: logs, metrics, traces, SLOs, alerts, audit trail |
| `references/data-security.md` | formats (ISO 8601/4217/3166, E.164), masking PII/PCI, authN/Z, OWASP ASVS baseline |
| `references/database.md` | schema, queries, transactions/locking, migrations |
| `references/testing.md` | test plans and tests, edge-case checklist, crash-proofing |
| `references/infra-ci.md` | compose limits, Dockerfile, Makefile, pre-commit, CI, version compatibility, runbook |
| `references/code.md` | layering, simplicity, errors & null safety, comments, git branch/commit rules |
| `references/frontend.md` | any UI: design references, tokens, states, a11y, Web Vitals |
| `references/stack-map.md` | stack-specific skills, reviewer agents, linters, audits |
| `references/decision-making.md` | any non-trivial choice: door type, options, trade-offs, pre-mortem, presenting options (`/jcc:decide`) |

Each reference ends with **Gotchas** — the context-dependent traps where the default rule is wrong (e.g. per-IP rate limits behind CGNAT). Read them when designing (plan) and walk them against the diff when reviewing (check).
Apply with judgment: every pattern says when it applies. Adding machinery a feature doesn't need is a defect, the same as missing one it does — write "not needed because …" in the plan.
