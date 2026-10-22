# API contract

## Contract first
- HTTP APIs: OpenAPI 3.1 file in the repo (`api/openapi.yaml`) is the source of truth; generate or validate handlers/clients from it (`ecc:contract-first`). Events: AsyncAPI or a typed schema per event. gRPC: `.proto` + `buf lint` + `buf breaking`.
- Every endpoint documents: auth, request schema, response schema, error `code`s, status codes, timeout, idempotent?, pagination, rate limit.

## Envelope (every JSON response)
Success — always wrapped, so clients parse one shape:
```json
{ "data": { "id": "pay_01J9Z3…", "status": "PENDING", "amount": 150000, "currency": "IDR" },
  "meta": { "request_id": "01J9Z3…" } }
```
Collections:
```json
{ "data": [ { "id": "…" } ],
  "meta": { "request_id": "01J9Z3…", "next_cursor": "eyJpZCI6…", "has_more": true } }
```
Async accepted work: `202` + `{ "data": { "id": "…", "status": "PENDING", "status_url": "/v1/jobs/…" }, "meta": {…} }`.
`204` responses have no body. Errors are **not** wrapped — they use Problem Details below. If the project already has a different envelope, keep the project's (consistency beats this default).

## Error body — RFC 9457 Problem Details
`Content-Type: application/problem+json`
```json
{
  "type": "https://errors.example.com/insufficient-balance",
  "title": "Insufficient balance",
  "status": 422,
  "code": "INSUFFICIENT_BALANCE",
  "detail": "Balance is lower than the requested amount",
  "request_id": "01J9Z3…",
  "errors": [ { "field": "amount", "code": "TOO_LARGE", "message": "must be ≤ 1000000" } ]
}
```
- `code`: stable UPPER_SNAKE, documented, clients branch on it. `detail` is for humans, may change.
- Never leak stack traces, SQL, file paths, internal hosts, or whether a user/email exists (auth endpoints answer the same for both).
- One error-mapping layer at the edge turns domain errors into problem responses; handlers don't build error JSON by hand.

## Status codes
| Situation | Status |
|---|---|
| read ok / created / accepted async / no body | 200 / 201 + `Location` / 202 / 204 |
| malformed JSON, wrong types | 400 |
| valid shape, business rule broken | 422 |
| unauthenticated / authenticated but not allowed | 401 / 403 (404 if existence itself is secret) |
| not found | 404 |
| state conflict, duplicate, version mismatch | 409 |
| precondition (`If-Match` ETag) failed | 412 |
| idempotency key reused with a different body | 422 `IDEMPOTENCY_KEY_REUSED` |
| idempotent request still in flight | 409 `REQUEST_IN_PROGRESS` |
| payload too large | 413 |
| rate limited | 429 + `Retry-After` |
| bug | 500 (generic body, details only in logs/traces) |
| dependency down / dependency timeout | 503 / 504 |

## Pagination — a decision, not a default
| Data shape | Choice |
|---|---|
| bounded by design (enums, settings, a user's ≤ 50 cards) | no pagination; document the bound |
| unbounded / growing (transactions, logs, orders) | cursor: `?limit=` (default 20, max 100) + opaque `next_cursor` over a stable sort key (e.g. `(created_at, id)`) |
| admin table that needs "jump to page N" on modest data | offset/limit, with a hard max offset |
| exports, reports, "all rows" | async job → file download, never paging through an API |
Filtering/sorting: allow-listed fields only; every allowed sort/filter has an index.

## Requests
- Validate at the edge with a schema; reject unknown fields on writes (blocks mass assignment).
- Body size limit (default 1 MB), string length limits, array length limits.
- Times in requests are RFC 3339 with offset; server normalizes to UTC.
- `X-Request-Id` accepted (if valid) or generated, echoed in the response, put on every log line.
- Optimistic concurrency for updates that can collide: `ETag`/`If-Match` or a `version` field → 409/412.

## Versioning & compatibility
- URL prefix `/v1`. Within a version only additive changes: new optional fields, new endpoints, new enum values (clients must tolerate unknown enum values).
- Removing/renaming = new version or expand → migrate clients → contract. Mark deprecated with `Deprecation`/`Sunset` headers.

## Rate limits
Design per `reliability.md` → "Rate limiting & overload protection" (key choice matters: per-IP alone is wrong behind CGNAT). API surface: 429 + `Retry-After`; `RateLimit-Policy` / `RateLimit` headers when clients need to self-throttle.

## Webhooks
**Inbound** (payment gateway, etc.)
- Verify the signature (HMAC/asymmetric) over the raw body with constant-time compare; reject if timestamp skew > 5 min (replay).
- Dedupe by provider event id (unique constraint). Persist, return 2xx fast, process async. Never trust the payload for amounts/status without checking the provider API when money is involved.

**Outbound**
- Sign every delivery (HMAC-SHA256 header with timestamp), include an event id for receiver dedupe.
- Retry with exponential backoff for ~24h, then dead-letter + alert; deliveries are at-least-once.

## Gotchas
- `PATCH` with JSON: absent field ≠ `null` (absent = keep, null = clear). Decide and document; most bugs come from treating them the same.
- Booleans that may grow a third state (`is_verified` → pending/verified/rejected) should be enums from the start. Never remove or rename an enum value in a version; clients must ignore unknown values.
- `total_count` on large tables is a full scan (`COUNT(*)`). Return `has_more` instead, or an estimate, unless the product truly needs exact totals.
- Offset pagination skips/duplicates rows when items are inserted while paging, and gets slower with the offset. Cursor needs a unique, stable sort key (`created_at, id`), not `created_at` alone.
- Sequential public ids leak volume (competitors read your order count) and invite IDOR probing — use opaque ids.
- Payment-provider webhooks can arrive **before** your API call to the provider returns. Upsert by provider reference; never assume your own row exists first.
- Webhooks are retried and arrive out of order: compare event time/sequence before applying a status, never move a state backwards (`SUCCEEDED` must not become `PENDING`).
- Error responses must not differ in a way that leaks existence (login "wrong password" vs "no such user"; 403 vs 404 on other tenants' ids).
- Large integer ids/amounts > 2^53 lose precision in JavaScript clients — send them as strings.
