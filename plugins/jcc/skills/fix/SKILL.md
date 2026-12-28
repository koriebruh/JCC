---
name: fix
description: JCC bug-fix lane. Reproduces a bug with a failing test, finds the root cause (fixing it once where all callers route through), repairs data if needed, then hands to check and ship — with a fast HOTFIX lane for production incidents that mitigates first. Use on /jcc:fix, production incidents, or a bug that touches money/auth/data or spans several modules. Not for ordinary errors or small bugs; fix those directly.
argument-hint: "<ticket-id | bug description | error text>"
---

# Fix — mitigate, then root cause, not symptom

Bug: $ARGUMENTS. Load `jcc:standards`.

## 1. Triage
- Ticket → Atlassian MCP (`getAccessibleAtlassianResources` for the cloudId, then `getJiraIssue`), or ask the user to paste it. Logs/traces by request_id/trace_id; Vercel → Vercel MCP `get_runtime_errors` / `get_runtime_logs`; dashboards behind login (Grafana, Cloudflare, AWS) → Browser Harness.
- Record expected vs actual, environment + version, since when, frequency, impact (users, money, wrong data written?), repos involved.
- **SEV1** (production down, money/data corruption, security breach) → lane `HOTFIX`. Otherwise S/M/L, and an unfamiliar repo gets `jcc:scan` first.

## 2. HOTFIX only — stop the bleeding first (ask before each action)
Offer the fastest safe mitigation before any code: roll back to the previous release (Vercel MCP `request_rollback`, or redeploy the previous tag per RUNBOOK), turn off the feature flag, or disable the endpoint/job. Then continue — no full scan; use GitNexus only if an index already exists, otherwise Grep/LSP.

## 3. Reproduce
Smallest failing automated test at the right level (unit / integration / e2e via the `e2e` plugin; UI via Browser Harness, then codified). Can't reproduce → gather more evidence and ask; never guess-fix.

## 4. Root cause
- Recall: ruflo `memory_search` in `jcc-incidents` for similar symptoms (if ruflo is available).
- `superpowers:systematic-debugging`; trace the call chain (GitNexus `context` / `impact`, or Grep/LSP).
- Fix where the defect lives — usually a shared function — after listing **every caller**, so sibling paths are fixed too.
- Fill the feature file's **Bug** section: symptom, reproduction, root cause (short 5-whys), other affected callers, why tests missed it.

## 5. Plan & approval
`<dir>/features/<ID>-<slug>.md` (`templates/FEATURE.md`) with the Bug section and tasks; M/L also fill the design sections. Several repos (e.g. web + API): tasks per repo, provider side first and backward compatible, same branch name in each. Approval per lane. On approval create the branch:
- normal: `fix/<ID>-<slug>` from the default branch
- HOTFIX: from the deployed ref. If it's a tag with no release branch: `git switch -c release/<tag> <tag>`, push it, then branch `fix/<ID>-<slug>` from it.

## 6. Build
- Normal lanes: the `jcc:build` loop and finish checklist.
- HOTFIX: regression test red → minimal fix → green; targeted tests + lint/typecheck; no coverage/docs/migration-roundtrip work now — those go to the follow-up M ticket.

## 7. Data repair (only if bad data was written)
Separate, reviewed, idempotent repair script/migration with dry-run and affected-row count. Production run only with the user's explicit OK and a backup/rollback note.

## Hand-off
Status `IN_REVIEW` → `Next: /jcc:check <ID>` (lane decides scope) → `/jcc:ship <ID>`. HOTFIX: open the follow-up M ticket for hardening (full tests, coverage, docs) and note it in the feature file. The root cause goes in the PR body.
