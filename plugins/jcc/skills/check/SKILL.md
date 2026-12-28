---
name: check
description: Step 4 of JCC — the final gate before a PR. Reuses or runs automated gates, checks plan conformance, runs lane-sized code review, secret/dependency/container/SAST scans, local attack testing incl. API fuzzing, schema/migration audit, resilience and observability checks, and e2e/browser QA; writes a severity-ranked report and pushes. Use on /jcc:check, "audit sebelum PR", or after /jcc:build. Not for small direct changes; run their tests instead.
argument-hint: "<ticket-id>"
---

# Check — prove it, then push

Feature: $ARGUMENTS. Load `jcc:standards` (+ stack row of `references/stack-map.md`; `references/testing.md`, `references/data-security.md`; `references/frontend.md` for UI).
Preconditions: status `IN_REVIEW`, tree clean. `git fetch && git merge origin/<base>`. Increment `Check rounds` in the header.

| Lane | Sections |
|---|---|
| HOTFIX | §1, `/security-review` + gitleaks on the diff (§5a), then push |
| S | §1, §2, §3 (stack reviewer + `/code-review`), `/security-review` + gitleaks (§5a), §7 only for the touched flow |
| M | everything except items marked L |
| L | everything |
Severity: **CRITICAL** data loss/leak, wrong money, auth bypass, crash from user input · **HIGH** likely bug or exploitable weakness · **MEDIUM** robustness/maintainability · **LOW** nit. CRITICAL/HIGH block the PR.

## 1. Automated gates
If the header's `Gates: <sha>` equals HEAD and the base merge brought no changes, reuse that evidence. Otherwise run `make fmt-check lint typecheck test test-int cover security` (or native equivalents), quote each summary line, update `Gates:`. Red → stop, fix (build loop).

## 2. Plan conformance
Table: each AC → test name or evidence; each edge case → test. Missing → HIGH. Behaviour not in the plan → flag (scope creep or stale plan).

## 3. Code review
Each reviewer has a distinct job — don't add more of the same kind.
| Reviewer | Job | Lane |
|---|---|---|
| stack reviewer ⧉ — one per stack the diff touches (`references/stack-map.md`) | idioms, stack-specific bugs | S M L |
| built-in `code-review` skill (`/code-review`, not the `code-review:code-review` plugin) | correctness bugs in the diff | S M L |
| `ecc:silent-failure-hunter` ⧉ | swallowed errors, bad fallbacks, null paths | M L |
| `ecc:pr-test-analyzer` ⧉ | test gaps and whether tests catch real regressions | M L |
| `/open-code-review:review` | independent second opinion on the whole branch | L, or M in a money/auth flow |
| `ecc:comment-analyzer` ⧉ | comment noise and rot | L |
- Agents in parallel in one message; skills one after another.
- **Gotcha sweep**: for each reference the diff touches, walk its Gotchas list against the diff; each unhandled one is a finding.
- Verify every finding before acting (`superpowers:receiving-code-review`) — reviewers can be wrong; merge duplicates.
- Last: `/simplify`. It edits code → re-run §1 afterwards.

## 4. Fresh local environment (needed by §5b–§7)
Local-runtime guard (standards), then `make down && make up` (never `-v` without OK) and wait for healthchecks. Extra stacks/clones you create for verification use the compose project prefix `jcc-tmp-` and are removed (incl. their volumes) when the check ends; stop stacks you started.

## 5. Security & vulnerabilities
**5a. Static** — `/security-review` on the diff (all lanes); `ecc:security-reviewer` ⧉ only for L or changes in money/auth/PII flows. Secrets: `gitleaks detect`. M/L also: dependency audit (stack-map "Vuln audit"), `trivy fs .` (+ `trivy image` if the Dockerfile changed), `semgrep --metrics=off --config p/default --config p/<stack>` (e.g. `p/golang`, `p/typescript`, `p/python`; `--config auto` refuses to run with metrics off) on changed paths. New dependencies or CI changes → reverse-skill `supply-chain-security`. `/ecc:security-scan` only if agent/MCP/hook config in the repo changed.
**5b. Taint** (L, money/auth/PII) — GitNexus MCP `explain` if the index was built with `--pdg`; otherwise ask before running `gitnexus analyze --pdg`.
**5c. Attack the running app — local only** (reverse-skill playbooks `api-security`, `code-audit`):
- API fuzzing from the contract: `schemathesis run api/openapi.yaml --url http://localhost:<port>` (no spec → negative tests per endpoint, note the gap); DAST: ZAP baseline only if there is a web UI.
- authz: other user's/tenant's ids (IDOR), missing/expired/forged tokens, role escalation, mass assignment
- business logic: replayed requests and Idempotency-Keys, 20–50 parallel requests on one balance/stock (race), illegal state transitions, refund > captured, negative/zero/overflow amounts
- webhooks: unsigned, bad signature, stale timestamp, replay
- leaks: stack traces/internal info in errors or headers, user enumeration, PII in logs; rate limits on auth/OTP
- web UI: shipped JS bundle for secrets/internal endpoints (REA `analyze_web_bundle`)
Any 500/panic from input is CRITICAL.

## 6. Data & contracts (M/L with DB or API changes)
- `ecc:database-reviewer` ⧉ on migrations and new queries; `EXPLAIN (ANALYZE)` on new queries against the seeded local DB with realistic row counts.
- Migrations up → down → up on the seeded local DB; no long locks on big tables.
- OpenAPI/proto matches implementation and the error catalog; GitNexus `shape_check` for consumers of *changed* responses; `buf breaking` for proto.

## 7. Runtime QA
- **e2e** (`/e2e:e2e`): journeys for this feature; critical paths pass. This is the main functional evidence.
- **Browser Harness** only for what e2e doesn't cover: flows behind real logins/3rd-party pages, visual/UX review, exploratory edge cases (`ecc:browser-qa` checklist); console/network clean.
- **UI**: `references/frontend.md` quality bars — a11y, Web Vitals (chrome-devtools MCP Lighthouse), responsive 360/768/1280.
- **Resilience** (M/L with dependencies): stop a dependency (`docker compose stop <svc>`) → readiness/503 behaviour and recovery; slow dependency → timeout honored, breaker opens; kill the app mid-request → no partial state, outbox/jobs resume; duplicate message → processed once.
- **Observability**: `references/observability.md` verification; ruflo `aidefence_has_pii` over captured log lines, trace attributes, fixtures and seed data (any hit is HIGH).
- **Performance** (plan has an NFR): k6 against compose with production-like limits vs the SLO.

## 8. Fix loop
Fix CRITICAL/HIGH with the `jcc:build` loop (test first, commit); re-run the affected sections and §1. Round limit per standards (3), then stop and ask.

## Output
Fill **Check report** (gate table: command → result; findings: severity, finding, location, status). Open MEDIUM/LOW → "Known follow-ups".
Done when: all AC evidenced · gates green on HEAD · no open CRITICAL/HIGH · crash-proof tests present · observability verified · docs updated.
Status → `READY_FOR_PR` (or back to `IN_PROGRESS`), commit, `git push -u origin <branch>`. Hand-off: `Next: /jcc:ship <ID>`.
