# Observability (OpenTelemetry)

Goal: from one alert, an on-call engineer reaches the failing request's trace and logs in under 5 minutes, without reading code.

## Logs
Structured JSON, one event per line, to stdout. Required fields:
```json
{ "ts": "2026-10-22T03:15:00.123Z", "level": "INFO", "msg": "payment captured",
  "service": "payment-api", "env": "prod", "version": "1.4.2",
  "trace_id": "4bf92f…", "span_id": "00f067…", "request_id": "01J9Z3…",
  "payment_id": "pay_01J9Z3…", "duration_ms": 182 }
```
| Level | Meaning |
|---|---|
| ERROR | needs a human; would page or open a ticket |
| WARN | degraded but handled (retry succeeded, fallback used) |
| INFO | business events and lifecycle (started, captured, refunded) |
| DEBUG | off in prod; never required to understand an incident |
- Log an error once, where it is handled (not log-and-rethrow at every layer). Include the error chain/cause.
- Messages are constant strings; variables go in fields (`msg: "payment captured"`, not `"payment 123 captured"`).
- Masking happens in the logger (see data-security.md); never log bodies wholesale.
- Access log per request: method, route template (`/v1/payments/{id}`, not the raw path), status, duration, request_id.

## Metrics
- **RED** per endpoint/consumer: requests total, errors total, duration histogram. **USE** per resource: pool utilization, saturation (queue depth, waiting), errors. Plus **business** counters (payments_captured_total, by currency/method).
- Naming: `<service>_<noun>_<unit>` in snake_case; counters end in `_total`; durations in `_seconds`; sizes in `_bytes`.
- Labels low-cardinality only: route template, method, status class, outcome, dependency name. Never user id, email, raw URL, error message.
- Histograms (not averages) for latency; buckets cover the SLO threshold.

## Traces
- W3C `traceparent` propagated through HTTP, gRPC, queues/outbox, and scheduled jobs (new root span, linked if triggered by an event).
- Spans: inbound request, each outbound call, each DB query (statement without values), each job/message. Attributes follow OTel semantic conventions.
- Record errors on spans (`status=ERROR` + exception event). Sampling: 100% for errors and slow requests, ratio for the rest.

## SLOs & alerts
- Define per user-facing flow in `<dir>/PROJECT.md`: availability (e.g. 99.9%) and latency (e.g. p95 < 300 ms).
- Alert on SLO burn rate (fast + slow window), on DLQ non-empty, on outbox lag, on saturation — not on every error log.
- Every alert links to a runbook section (`<dir>/RUNBOOK.md`): meaning, dashboard, first checks, mitigation.

## Audit trail
State changes on money, permissions, and personal data write an audit record: who (actor id/service), what (entity, action, before/after or diff), when (UTC), why (request_id/reason). Append-only; separate from debug logs; retention per compliance.

## Local stack
`compose.yaml` includes an OTel Collector (and optionally Grafana LGTM `grafana/otel-lgtm` for dev) so traces/metrics/logs can be checked before shipping. App exports OTLP to the collector; the collector decides the backend.

## Verification (used by /jcc:check)
Trigger one success and one failure request, then confirm: log lines have trace_id/request_id and masked PII; metrics increment with the right labels; the trace shows every outbound call and DB query.

## Gotchas
- One high-cardinality label (user id, raw path, error message) can multiply series by millions and take down the metrics backend. Review label sets in code review.
- Head-based sampling keeps 1% of traces — including 1% of the failing ones. Use tail sampling in the collector to keep all errors and slow traces.
- Logging inside hot loops or per-item in batch jobs costs real CPU and money; log per batch with counts.
- Averages hide pain; alert on percentiles and SLO burn, and keep enough histogram buckets around the SLO threshold.
- Alerts that fire often and need no action train people to ignore pages — every alert must be actionable and have a runbook section, or be deleted.
- Timestamps from different hosts drift; for ordering incidents trust trace parent/child relationships over wall clock.
