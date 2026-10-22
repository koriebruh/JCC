---
name: scan
description: Step 0 of JCC. Builds a verified map of an existing codebase or multi-repo root — stack and versions, architecture, how to run and test, conventions, reusable building blocks, gaps vs JCC standards — into PROJECT-MAP.md, and can adopt the repo into the pipeline. Use when new to a repo, on "scan repo", "pahami project ini", "onboard me", before planning in unfamiliar code, or when the map is stale.
argument-hint: "[path] [--refresh]"
---

# Scan — understand before touching

Target: $ARGUMENTS (default: current directory). Load `jcc:standards`. Writes only PROJECT-MAP.md (and, with OK, index/adopt files).

## 0. Mode
- **refresh** — PROJECT-MAP.md exists: `git log --stat <sha>..HEAD`, re-scan changed areas only, update the map.
- **multi-repo** — cwd is not a git repo but holds several: run the `archify` skill at the root for the architecture HTML, then a shallow scan per repo; one PROJECT-MAP.md at the root, a section per repo.
- **full** — otherwise.

## 1. Inventory — delegate to `ecc:code-explorer` ⧉ (or `Explore`, "very thorough")
README, CLAUDE.md/AGENTS.md, manifests + lockfiles, `compose.yaml`, Makefile, Dockerfiles, CI workflows, `.env.example`, API specs, migrations, entry points, test layout, `docs/`, ADRs. Ask for facts with `path:line`, not prose.

## 2. Code graph
- `gitnexus status`. If there is no index: **ask first** — `gitnexus analyze` writes `.gitnexus/`, a section in AGENTS.md/CLAUDE.md, `.claude/skills/` and hooks into the repo. With OK, add those paths to `.git/info/exclude` (unless the team wants them committed), then `gitnexus analyze --skip-embeddings`.
- GitNexus MCP: `route_map` (API surface), `query` for core domain nouns, `context` on the main entry points.
- Mixed inputs (code + docs + notes) or the user wants a knowledge graph: `/graphify`.
- No GitNexus → fallback in standards.
- Agent runtime state (`.claude-flow/`, `.swarm/`, `*.rvf`, `ruvector.db`, `.gitnexus/`) excluded from git per standards. Offer per-project `ruflo init` only if the user wants ruflo's full project setup (opt-in; swarm + memory work without it).

## 3. Conventions & building blocks
`ecc:codebase-onboarding` for naming, layering, errors, logging, config, test style. List reusable helpers (HTTP client, logger, error mapper, auth middleware, fixtures) so later steps reuse them.

## 4. External knowledge (ask)
Ticket tracker project? Confluence space? Obsidian vault? Spec documents? Read what the user points to: Atlassian MCP, `obsidian:obsidian-cli` or file reads, AnyDoc for pdf/docx/pptx/xlsx.

## 5. Verify how to run
Read the Makefile/scripts and `.env*` first. Run setup + tests only if they target local resources; anything pointing at a shared/remote DB, cloud account, or needing production credentials → ask, don't run. Record each command with its real result; a red baseline is a finding, not something to fix now.

## 6. Gaps vs standards
Compare with the references (errors, envelope, observability, timeouts, idempotency, compose limits, CI, tests, null-safety tooling). Severity HIGH (data loss/outage/security risk) · MEDIUM · LOW.

## Output
Write `<dir>/PROJECT-MAP.md` (template). If the project has no ROADMAP.md, offer to **adopt** it: create ROADMAP.md (HIGH gaps become `TODO` rows), STANDARDS.md from the conventions found, and ask the `docs/` vs `.jcc/` question.
Hand-off: ≤ 10 lines, open questions, `Next: /jcc:plan <feature>` or `/jcc:next`.
