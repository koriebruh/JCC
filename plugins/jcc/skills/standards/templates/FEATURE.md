# <ID> — <title>

| Status | Lane | Branch | Base | Ticket | Repos | Check rounds | Updated |
|---|---|---|---|---|---|---|---|
| PLANNED | M | feat/<ID>-<slug> | main | <link or none> | <repo(s)> | 0 | <YYYY-MM-DD> |

## 1. Summary
Who needs what and why (3–5 lines).

## 2. Acceptance criteria
- AC1 — Given … when … then …
- AC2 —

## 3. Context
- Affected code (GitNexus impact): `path:symbol` → callers / processes
- Reuse: existing helpers, middleware, patterns
- Related: ADRs, docs, vault notes, tickets

## 4. Decisions
| Decision | Chosen | Rejected | Why |
|---|---|---|---|
| pagination for GET /refunds | none | cursor | bounded: max 10 refunds per payment |

## 5. Design
### Contracts
| Endpoint / event | Request | Success | Errors (`code` → status) | Auth | Timeout | Idempotent | Pagination |
|---|---|---|---|---|---|---|---|

### Data & migrations
Schema changes, expand/contract steps, backfill, rollback.

### Flow / state
```
(ASCII sequence or state diagram)
```

### Outbound calls
| Dependency | Timeout | Retries | Breaker | Fallback |
|---|---|---|---|---|

### Observability
Logs (events), metrics (names + labels), spans, alerts, audit records.

### Security & privacy
AuthZ rule, validation, PII fields + masking, abuse limits.

### Frontend (UI only)
Screens, states (loading/empty/error/success), design references, components.

## 6. Edge cases → tests
| # | Case | Expected | Level |
|---|---|---|---|
| E1 | same Idempotency-Key, different body | 422 IDEMPOTENCY_KEY_REUSED | integration |

## 7. Test plan
Unit · integration · contract · e2e · non-functional (load/resilience) — what and where.

## 8. Rollout & rollback
Flag, migration order, deploy order across repos, metrics to watch, rollback steps.

## 9. Tasks
- [ ] T1 — <change> · files: … · test first: … · done when: …
- [ ] T2 —

## 10. Open questions
| # | Question | Recommendation | Answer |
|---|---|---|---|

<!-- Bug only (from /jcc:fix) -->
## Bug
- Symptom / impact:
- Reproduction (failing test or steps):
- Root cause:
- Same root cause elsewhere (callers checked):

---
## Build log
Deviations from plan (and who approved), notable notes.

## Check report
| Gate | Command / tool | Result |
|---|---|---|

| Severity | Finding | Location | Status |
|---|---|---|---|

## Ship notes
PR link, merge method, deploy plan + rollback trigger (post-merge results go to a PR comment, not this file).
