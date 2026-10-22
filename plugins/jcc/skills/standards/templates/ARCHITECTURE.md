# Architecture — <project>

## Context diagram
```
(ASCII)
```

## Stack & versions
| Component | Choice | Version | EOL | Why (link ADR) |
|---|---|---|---|---|

## Modules / services
| Module | Owns (data) | Exposes | Depends on |
|---|---|---|---|

## Data model
```
(ASCII ERD: tables, keys, relations)
```
PII fields: <table.column → purpose, retention, masking>

## Key flows
```
(ASCII sequence per critical flow)
```

## State machines
```
(ASCII per stateful entity) + transition table
```

## Patterns
| Pattern | Used? | Where | Why / why not |
|---|---|---|---|
| idempotency keys | | | |
| transactional outbox | | | |
| saga | | | |
| circuit breaker | | | |
| cache | | | |
| pagination (per list) | | | |

## Observability
Service names, metric prefix, trace propagation, where telemetry goes, SLOs → alerts.

## Environments & deploy
local (compose) → staging → prod; how deploys and migrations run.
