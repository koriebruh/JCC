# Testing

## Pyramid
| Level | Scope | Uses | Speed |
|---|---|---|---|
| unit | pure domain logic, state machines, money math, validators | no I/O, injected clock/ids/random | ms |
| integration | repo/DB queries, migrations, outbox relay, HTTP handlers with real DB | compose services or Testcontainers; real Postgres, not SQLite stand-ins | s |
| contract | API matches OpenAPI; consumer expectations; event schemas | schema validation / Pact / `buf breaking` | s |
| e2e | critical user journeys through the deployed stack | `e2e` plugin, Playwright, Browser Harness for exploratory | min |
| non-functional (when NFRs exist) | load, soak, resilience | k6 in compose, fault injection (stop a container, add latency with toxiproxy) | min |

## Rules
- Test behaviour through public interfaces, not private functions or mocks of your own code. Mock only at process boundaries (3rd-party APIs, clock, randomness).
- Deterministic: inject clock and id generators; no `sleep` — poll with timeout or use fake timers; tests independent and order-agnostic; each test owns its data.
- Name tests by behaviour: `refund_fails_when_payment_not_captured`.
- One failing test before every bug fix (regression test), reproducing the reported input.
- Coverage gate: ≥ 80% on changed lines; 100% of state transitions and money calculations. Coverage is a floor, not the goal.
- Race detector / thread-safety checks on in CI where the stack has them (`go test -race`).
- Property-based tests for parsers, serializers, money math, state machines (fast-check, Hypothesis, jqwik, proptest, Go fuzzing). Fuzz any parser of untrusted input.
- Flaky test = bug. Fix or quarantine with a ticket; never just re-run until green.

## Edge-case checklist (plan lists the relevant ones; build turns each into a test)
- **Absent / empty**: null, missing field, empty string, whitespace-only, empty array/map, zero, absent optional relation, empty DB table.
- **Bounds**: min/max length, max int, negative numbers, zero amount, decimals in minor units, very large payloads, max page size + 1.
- **Types & encoding**: wrong JSON types, extra fields, unicode/emoji, RTL, homoglyphs, leading/trailing spaces, case sensitivity, invalid UTF-8.
- **Time**: timezone boundaries, DST, end of month/leap day, clock skew, expired tokens, timestamps in the future.
- **Money**: rounding, currency mismatch, currencies with 0 or 3 decimals (IDR/JPY vs KWD), negative refunds, refund > captured, partial refunds summing over the total.
- **Duplicates & concurrency**: same request twice, same Idempotency-Key with different body, two concurrent updates to one row, double-click, out-of-order events, redelivered message.
- **State**: every illegal transition, action on a deleted/cancelled entity, resume after partial failure.
- **Dependencies**: timeout, 5xx, 429, malformed response, slow response near the deadline, dependency down at startup, DB failover/connection drop mid-transaction.
- **Security**: missing/expired/forged token, other tenant's id (IDOR), injection strings (SQL, NoSQL, shell, template), oversized input, path traversal, replayed webhook.
- **Lifecycle**: SIGTERM during processing, restart with jobs in flight, migration on a non-empty table.

## Crash-proofing
For every handler and consumer, there is a test that sends garbage (wrong types, nulls everywhere, empty body) and asserts a 4xx/handled error — never a 500/panic/unhandled exception. Panics/uncaught exceptions are caught at the edge, logged with trace id, and turned into a generic 500.

## Gotchas
- Mocks of your own repository/DB layer hide the bugs that matter (SQL, constraints, transactions). Integration-test the adapter against a real DB.
- Tests that pass because two bugs cancel out: assert on persisted state and emitted events, not only on the return value.
- `time.now()` inside domain code makes month-end, DST and expiry untestable — inject a clock.
- Shared test DB without isolation ⇒ order-dependent flakes. One schema/transaction per test or truncate between tests.
- Concurrency bugs rarely show in a single run: loop the race test (e.g. 100 iterations) and run with the race detector.
- Snapshot tests that are updated blindly assert nothing; review snapshot diffs like code.
