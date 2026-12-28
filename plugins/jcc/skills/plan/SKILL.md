---
name: plan
description: Step 2 of JCC. Turns one feature request or ticket (Jira, Linear, text) into an approved implementation plan — acceptance criteria, impact analysis, contracts with timeout/retry/idempotency, data migrations, edge cases mapped to tests, rollout, small ordered tasks and a branch. Use ONLY when the user asks for a plan ("plan feature", "feat-plan", /jcc:plan) or the change is risky: money, auth, PII, data migration, public API contract, several modules/repos. Not for small fixes, UI tweaks, config, scripts or one-module changes; do those directly.
argument-hint: "<ticket-id | feature description>"
---

# Plan — one feature, nothing guessed

Feature: $ARGUMENTS

Load `jcc:standards`; read PROJECT-MAP.md, STANDARDS.md, ARCHITECTURE.md if present. Code exists but no map → `jcc:scan` first. Resuming a `PLANNED` feature → jump to the gate.

## 1. Intake
- Ticket → Atlassian MCP: `getAccessibleAtlassianResources` once for the cloudId, then `getJiraIssue` (description, AC, comments, links); linked Confluence pages (`getConfluencePage`); attachments → AnyDoc; vault notes if pointed to. MCP down → ask the user to paste it.
- Restate who / what / why in 3–5 lines; draft acceptance criteria as Given/When/Then.
- Business ambiguity → ask. If design depends on the answer: status `BLOCKED`, stop.

## 2. Lane
S / M / L per the standards lanes table. **S:** stop planning — no feature file, no approval. Do the change directly (standards, "Direct route"). Only if the user explicitly asked for a plan: Summary, AC, Edge cases → tests, Tasks; skip 3–4 and 9's agents.

## 3. Context & impact
- GitNexus (after the once-per-session `gitnexus status`): `query` (domain concept), `context` (symbols you'll touch), `impact` (blast radius); for *changed* routes/responses also `api_impact` and `shape_check`. Cross-repo consumers count.
- Wide reading → `ecc:code-explorer` ⧉; keep conclusions. List what to reuse and which conventions apply.
- Recall: ruflo `memory_search` (`jcc-patterns`, `jcc-incidents`, `jcc-decisions`) for similar features or past incidents in this area; verify hits against the code.

## 4. Research — only when unsure
Context7 for the exact API of the version in the lockfile; Wigolo research for best practice and prior art; Browser Harness for docs behind a login. Bring 2–3 options with a recommendation; product-visible choices are the user's.

## 5. Design (FEATURE.md sections)
Contracts → `references/api.md` · outbound calls & side effects → `references/reliability.md` · data → `references/database.md` · logs/metrics/spans/audit → `references/observability.md` · validation, authz, PII → `references/data-security.md` · UI → `references/frontend.md`.
Read the **Gotchas** of every reference you use. Classify each decision by door type (`references/decision-making.md` §1): two-way → decide in one line; medium → 2–3 option rows in the Decisions table; one-way → `jcc:decide` + ADR, options presented to the user. Include what you deliberately don't add and why ("no pagination: max 10 per payment"). Flow/state in ASCII.

## 6. Edge cases → tests
Walk `references/testing.md` checklist; keep what applies; each kept case has an expected result and a test level. Every AC maps to ≥ 1 test.

## 7. Tasks
Small (≤ half a day), ordered, verifiable: `T# — change · files · test first · done when`.
Usual order: expand migration → domain + unit tests → adapters + integration tests → transport/contract → UI → observability → docs/runbook. Multi-repo: tasks per repo, provider first and backward compatible, same branch name everywhere.

## 8. Rollout
Flag? migration order, deploy order, metrics to watch, rollback steps. Branch name per `references/code.md`; base = default branch unless told otherwise.

## 9. Review the plan
Definition of ready: AC testable and mapped · no open business question · contracts complete (envelope, errors, timeout, retry, idempotency) · migration backward compatible · observability + security filled or "n/a because …" · tasks small · nothing speculative.
Self-critique with `references/decision-making.md` §5 (likely incident, money/data duplication, 10× load, dependency outage, what to remove). Lane L: also `jcc:decide` Mode B on the plan, plus `ecc:security-reviewer` ⧉; apply findings.

## Output & gate
Write `<dir>/features/<ID>-<slug>.md` (`templates/FEATURE.md`), status `PLANNED`. Present AC, decisions, risks, questions, tasks. Ask **Approve / Change / Split**.
On approval: `git fetch`, `git switch -c <branch> origin/<base>`, set status `APPROVED`, commit `docs(<ID>): plan`. Offer to post the plan summary to the ticket (only with OK).
Hand-off: `Next: /jcc:build <ID>`.
