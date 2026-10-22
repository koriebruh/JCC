---
name: kickoff
description: Step 1 of JCC for a NEW project — the orchestrator. Turns an idea into an approved global plan good enough for a payment-grade system: requirements with numbers, stack with compatible versions, architecture, contracts, standards (observability, envelope, status, events, workers), infra (compose limits, Makefile, CI), runbook, and a roadmap that feeds /jcc:plan. Use on "bikin project baru", "start a new project/app", "plan this app", "orchestrate project".
argument-hint: "[idea or path to a spec document]"
---

# Kickoff — from idea to approved project plan

Idea / input: $ARGUMENTS

Load `jcc:standards`; read references as each phase needs them. Goal: every decision has a reason and a rejected alternative — not a template filled with defaults. Nothing is scaffolded before approval.

## Phase 1 — Discover
- Ask one batch at a time (standards question protocol), most uncertain topics first, until the list below is answered. Don't invoke `superpowers:brainstorming` — it writes its own spec and plan; this skill owns the outputs.
- User inputs: spec files → AnyDoc; Obsidian vault notes; Confluence/Jira via Atlassian MCP.
- Must be answered (ask what's missing, each with a recommendation): users & core journeys · MVP scope + non-goals · peak load and data volume · SLOs · compliance (PCI DSS, PII / UU PDP) · auth model & roles · multi-tenancy · currencies/locales · integrations (sandbox available?) · hosting/deploy target & budget · team's stack experience · deadline.
- Write `<dir>/PROJECT.md` (template). Every NFR is a number; unknowns go to its "Open questions".

## Phase 2 — Research & stack (delegate research to subagents)
- Recall: ruflo `memory_search` in `jcc-decisions` / `jcc-incidents` for lessons from earlier projects with similar domains or stacks.
- Broad, contested research (several sources disagree): `ruflo-goals:deep-researcher` ⧉ for evidence-graded synthesis, with Wigolo and Context7 as its sources.
- Prefer existing services/libraries over building (payment gateway SDK, auth provider, job queue) — the `ecc:search-first` principle, applied inside this phase's research; don't spawn its own researcher.
- Compare candidates with Wigolo research; read current docs/versions with Context7; check EOL dates (endoflife.date).
- Compatibility matrix: runtime ↔ framework ↔ DB ↔ drivers ↔ key libs, peer/runtime ranges verified — no version blocks another.
- Boring tech the team knows, unless a requirement forces otherwise.
- Write the research into a short brief (sources, numbers, candidates). Choices the user already fixed are recorded as mandated (no options analysis). Every other one-way-door choice (language/framework, DB, broker, sync vs async, tenancy, auth model, hosting) goes through `jcc:decide` Mode A, which reuses this brief: ≥ 3 real options, numbers, pre-mortem, ADR. Present them as options tables, not as a finished stack. Memory entries are stored only after approval.

## Phase 3 — Architecture
- Structure with the `ecc:blueprint` method, but write results into ARCHITECTURE.md/ROADMAP.md (not its `plans/` folder); modular monolith first unless a requirement forces services.
- Contract first: draft `api/openapi.yaml` (`ecc:contract-first`, `ecc:api-design`, `references/api.md`) — every endpoint with envelope, errors, timeout, idempotency, pagination decision.
- Data model with constraints, money types, PII fields (`references/database.md`, `references/data-security.md`).
- State machine per stateful entity (ASCII + transition table).
- Patterns table — idempotency, outbox, saga, breaker, cache, pagination per list — each used/not used with the reason (`references/reliability.md`).
- Light threat model (STRIDE) on money/auth flows. Observability: service names, metric prefix, SLOs → alerts, audit trail (`references/observability.md`).
- Write `<dir>/ARCHITECTURE.md` (template) + ADRs.

## Phase 4 — Standards
`<dir>/STANDARDS.md` with concrete values for what this project uses: error code catalog, status enums, id prefixes, timeouts per dependency, envelope examples, log fields, metric names, masking list, compose limits, coverage gate, branch/commit rules, design tokens if UI. Point to the jcc defaults instead of copying them.

## Phase 5 — Operations
Environments (local compose → staging → prod), deploy path (and whether merge auto-deploys), secrets, DB backup/restore, CI, dependency bot, `<dir>/RUNBOOK.md` skeleton (run, deploy, rollback, migrations, DLQ replay, one section per alert) — `references/infra-ci.md`.

## Phase 6 — Roadmap
- `<dir>/ROADMAP.md` (template, Status column). M0 = walking skeleton: repo baseline (compose with limits/healthchecks, Makefile incl. `fmt-check`, CI, pre-commit, lint + null-safety config), service skeleton (config validation, health, logging/metrics/tracing, envelope + error mapping, graceful shutdown), one thin end-to-end slice.
- Later milestones: thin vertical features with ID, size, dependencies, short acceptance, `TODO`. Create Jira tickets only with the user's OK (Atlassian MCP `createJiraIssue`).

## Phase 7 — Critique (agents in parallel, one message), then fix
`ecc:architect` ⧉ (design flaws, NFR coverage, over-engineering) · `ecc:security-reviewer` ⧉ (threat model, auth, PII/PCI) · `ecc:database-reviewer` ⧉ (schema, constraints, indexes, locking). Then `jcc:decide` Mode B on ARCHITECTURE.md (critical questions, smells, gotchas of every touched reference) and a YAGNI pass: what can be removed while still meeting the requirements?

### Definition of ready
- [ ] every NFR is a number; every SLO has an alert plan
- [ ] every external dependency has timeout / retry / fallback
- [ ] every list endpoint has a pagination decision; every money path has idempotency + a concurrency strategy
- [ ] every stateful entity has a state machine; every PII field has masking + retention
- [ ] versions compatible and supported (EOL recorded)
- [ ] M0's tasks define `make up && make test` passing on a fresh clone
- [ ] no pattern or component without a written reason

## Gate — approval
Present: one-paragraph summary, stack table, key decisions with rejected options, roadmap M0–M1, open questions. Ask approve / change / more questions.

## Hand-off
After approval: `git init` or `gh repo create` (ask visibility). Repo without any commit → the docs are the initial commit on the default branch; otherwise commit them on a `docs/kickoff` branch → PR. Then `Next: /jcc:plan <first M0 ID>`.
