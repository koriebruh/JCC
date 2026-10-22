# Reliability patterns

Each pattern says when it applies. Don't add one the feature doesn't need — write "not needed because …" in the plan instead.

## Timeouts, deadlines, retries
| Rule | Default |
|---|---|
| every outbound call (HTTP, DB, cache, queue, SDK) has a timeout | connect 2s; request 5s; DB statement 3s — tune to the SLO |
| inbound requests carry a deadline | server timeout < load balancer timeout; pass the remaining budget downstream, don't start work you can't finish |
| retry only when | operation is idempotent (or has an Idempotency-Key) **and** the error is transient: timeout, connection reset, 502/503/504, 429 |
| never retry | other 4xx, validation errors, non-idempotent writes without a key |
| backoff | exponential with full jitter: base 100 ms, cap 2 s, max 3 attempts; honor `Retry-After` |
| retry in one layer only | the outermost caller retries; inner layers don't (avoids retry storms: 3×3×3 = 27 calls) |
| circuit breaker | around every dependency that can hang or brown out (payment gateways, 3rd-party APIs): open after ~50% failures over a window, half-open probe, fail fast with 503 while open |
| bulkhead | separate connection pools / concurrency limits per dependency so one slow dependency can't eat every worker |
Write per endpoint/external call in the plan: `timeout | retries | idempotent | breaker | fallback`.

## Idempotency
Applies to any request whose side effect must not happen twice: payments, transfers, orders, emails/SMS, inbound webhooks, job handlers.
- Client sends `Idempotency-Key: <uuid>` on mutating POST/PATCH.
- Table `idempotency_keys(key, principal, request_hash, status, response_code, response_body, created_at, expires_at)`, unique `(principal, key)`, TTL 24h.
- Flow:
```
insert key (status=IN_PROGRESS) ──conflict──> stored row?
   │                                   ├─ same hash + COMPLETED → replay stored response
   │                                   ├─ same hash + IN_PROGRESS → 409 REQUEST_IN_PROGRESS
   │                                   └─ different hash → 422 IDEMPOTENCY_KEY_REUSED
   └─ do work in the same DB transaction → store response, status=COMPLETED
```
- Message/job consumers: `processed_messages(message_id PRIMARY KEY)` inserted in the same transaction as the effect.

## Ambiguous outcomes (timeouts on side effects)
A timeout on a call that moves money or sends something does **not** mean it failed — the provider may have done it.
- Record the attempt as `PENDING`/`UNKNOWN` before calling, with your idempotency key / provider reference.
- On timeout: don't retry blindly and don't mark failed. Query the provider's status endpoint, or let a reconciliation job resolve it.
- Daily (or more frequent) reconciliation against provider settlement reports catches what slipped through; alert on mismatches.
- UI shows "processing", not "failed", for unknown outcomes.

## Transactional outbox
Applies when a DB change and a message/event must both happen (or neither).
```
BEGIN; update payment; insert outbox(id, type, payload, traceparent); COMMIT
relay: SELECT … FROM outbox WHERE sent_at IS NULL ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED
       → publish → UPDATE outbox SET sent_at = now()
```
- Delivery is at-least-once ⇒ consumers are idempotent. Keep ordering per aggregate if consumers need it (partition key = aggregate id).
- Never publish to a broker or call an external API inside a DB transaction.
- Long multi-service business flows: saga (orchestrated) with explicit compensations, each step idempotent.

## Events
CloudEvents 1.0 envelope:
```json
{ "specversion": "1.0", "id": "01J9Z3…", "source": "/payment-service", "type": "com.acme.payment.succeeded.v1",
  "time": "2026-10-22T03:15:00Z", "subject": "pay_01J9Z3…", "datacontenttype": "application/json",
  "traceparent": "00-…", "data": { "payment_id": "…", "amount": 150000, "currency": "IDR" } }
```
- Past-tense names, versioned type (`.v1`); additive changes only within a version.
- Events carry ids and the facts consumers need, not whole internal rows.

## Workers / background jobs
- Bounded concurrency; lease/visibility timeout > p99 job time; heartbeat for long jobs.
- Max attempts (default 5) with backoff, then dead-letter queue + alert; DLQ replay tool documented in the runbook.
- Poison messages logged with the message id (no PII), never retried forever.
- Graceful shutdown: stop fetching, finish in-flight within a grace period (e.g. 25 s < orchestrator kill timeout), release leases.
- Metrics per queue: depth, oldest message age, processed/failed totals, duration histogram.
- Scheduled jobs: single-run guarantee (DB advisory lock / leader election), idempotent if run twice.

## Concurrency control
- Money/balance/stock updates: never read-modify-write in application memory. Use a conditional `UPDATE … SET balance = balance - $1 WHERE id = $2 AND balance >= $1`, `SELECT … FOR UPDATE`, or an optimistic `version` column — and test it with concurrent requests.
- Unique constraints are the final guard against duplicates; app checks are just for nice errors.

## Rate limiting & overload protection
Two different problems — don't solve one with the other:
- **Rate limiting** = fairness and abuse control per client (business rule).
- **Overload protection** = keep the service alive when total load exceeds capacity: concurrency limits, queue bounds, load shedding (fast 503 for low-priority traffic), autoscaling. Volumetric DDoS belongs at the edge (CDN/WAF), not in the app.

**Choose the key carefully**
| Key | Use for | Pitfall |
|---|---|---|
| user id / API key / tenant | primary limit on authenticated traffic | per-tenant limits need per-plan tiers; one tenant must not starve others |
| account identifier (email/phone) | login, password reset, OTP — protects the *target* account | hard lockout lets attackers lock victims out → use progressive delay / CAPTCHA / step-up instead |
| phone number + destination prefix/country | OTP/SMS sending | SMS pumping fraud (toll fraud) — also cap daily spend and unusual destination countries |
| device / session fingerprint | anonymous flows (signup, guest checkout) | spoofable; combine with others |
| IP address | coarse anti-abuse on unauthenticated endpoints only, with high thresholds | **CGNAT**: Indonesian mobile carriers and many ISPs put thousands of users behind one IPv4; offices/campuses NAT too → per-IP limits block real users. IPv6: limit per /64, not per address (one subscriber owns the whole /64). |
- Real client IP: trust `X-Forwarded-For` / `CF-Connecting-IP` only from your own proxies/CDN; otherwise attackers spoof it, or you end up rate-limiting your load balancer's IP.
- Combine keys: e.g. login = per account (5/min) **and** per IP (high, 100/min) **and** global anomaly alert.

**Algorithm & storage**
- Token bucket / GCRA (allows short bursts, smooth refill). Fixed windows allow 2× bursts at the window edge.
- Multiple instances ⇒ shared store (Redis, atomic Lua/`INCR`+TTL) or the gateway's limiter; per-instance memory limits multiply by the instance count.
- Store down: fail **open** for general API (availability), fail **closed** for OTP/SMS/login (cost and abuse).
- Weight by cost: an export or search counts more than a GET by id. Limit concurrency (in-flight) for slow endpoints, not just rate.
- Return 429 + `Retry-After`; never 500. Log/metric each limit hit by key type (not by key value) to tune thresholds from data.
- Start thresholds from measured traffic (p99 per user × safety factor), not guesses; ship in "log-only" mode first for risky limits.

## Caching (only with a measured need)
- Cache-aside with TTL; key includes a version prefix; explicit invalidation on write.
- Never cache authorization decisions or balances across users. Prevent stampedes (single-flight / jittered TTL).
- The system must stay correct with the cache empty or down.

## Graceful shutdown & health
- On SIGTERM: fail readiness → keep serving a few seconds (load balancers/Kubernetes still route briefly; use a `preStop` sleep) → drain in-flight requests → close pools → exit before the kill timeout.
- `/livez` = process alive; never checks dependencies (a DB blip must not restart every pod).
- `/readyz` = this instance can serve. Check only what this instance can't work without, with tolerance (e.g. fail after 3 consecutive failures). If every instance checks a shared dependency, one DB blip removes all instances at once and turns a partial outage into a total one — prefer serving degraded responses (503 per request) over going unready everywhere.

## Feature flags
Use for risky behaviour changes and gradual rollout; every flag has an owner and a removal ticket. Default = off/safe path.

## Gotchas
- Retries at every layer multiply: 3 layers × 3 attempts = 27 calls to a struggling dependency. Retry in one layer; add a retry budget (e.g. retries ≤ 10% of requests).
- Client timeout shorter than server work ⇒ the server keeps working for a caller that left, and the caller retries ⇒ duplicate work. Propagate deadlines; cancel work when the caller is gone.
- Idempotency keys must be scoped to the principal; a global key space lets one user replay another user's response.
- "Exactly-once delivery" doesn't exist across a network. Build at-least-once + idempotent consumers.
- Redis/Redlock-style distributed locks are not safe for correctness (GC pauses, clock jumps). For money and uniqueness use DB constraints, conditional updates, or fencing tokens; locks only for efficiency.
- Hot rows: every payment of one big merchant updating one balance row serializes on its lock. Use an append-only ledger with periodic/aggregated balance, or sharded counters.
- Wall-clock time for ordering across machines is wrong (NTP drift, leap smear). Use DB sequence/commit order or event sequence numbers; use monotonic clocks for durations.
- Circuit breaker per dependency *and* per endpoint class when one bad endpoint shouldn't open the breaker for healthy ones.
- Queue visibility timeout shorter than processing time ⇒ two workers process the same message. Extend the lease (heartbeat) for long jobs.
- One poison message at the head of an ordered partition blocks everything behind it — dead-letter after N attempts even for ordered streams, and alert.
- Cache stampede on a hot key expiry; negative results not cached ⇒ repeated misses hammer the DB; shared/CDN caches storing per-user responses — set `Cache-Control: private`.
- Business days and cut-offs (settlement, "today's" reports) follow the business time zone (e.g. `Asia/Jakarta`), not UTC — store UTC, compute boundaries in the business zone.
