# Database

Defaults assume PostgreSQL; adapt for others.

## Schema
- Every table: `id` (UUIDv7) PK, `created_at timestamptz not null default now()`, `updated_at timestamptz not null`. Add `version int` where concurrent updates are possible.
- Invariants live in the database too: `NOT NULL`, `UNIQUE`, `FOREIGN KEY`, `CHECK (amount > 0)`, enums as check constraints or lookup tables. The app validates for good errors; the DB guarantees.
- Money: `bigint` minor units + `char(3)` currency (or `numeric(20,0)`), never float.
- Status columns: text + check constraint matching the domain enum.
- Soft delete only when the product needs restore/audit; otherwise hard delete + audit record.
- Ledger systems (wallets, balances): append-only double-entry ledger rows; balance is derived or maintained in the same transaction with a check; corrections are new entries, never updates.

## Queries
- Every query path used in production has a supporting index; check `EXPLAIN (ANALYZE, BUFFERS)` for new queries on realistic data volume.
- No N+1: batch or join. No `SELECT *` in application code.
- Pagination by keyset (`WHERE (created_at, id) < ($1, $2) ORDER BY created_at DESC, id DESC LIMIT $3`).
- Statement timeout set per connection (e.g. 3 s); long reports go to a replica or async job.

## Transactions & locking
- Short transactions; no network calls (HTTP, broker publish) inside them — use the outbox.
- Pick the concurrency strategy explicitly per write path: conditional update, `SELECT … FOR UPDATE`, optimistic `version`, or `SERIALIZABLE` with retry. Document it in the plan.
- Consistent lock ordering to avoid deadlocks; retry on serialization failures/deadlock (SQLSTATE 40001/40P01) a bounded number of times.

## Migrations
- Versioned migration tool (golang-migrate, Flyway, Alembic, Prisma, Atlas…); migrations are code-reviewed and run in CI against a real DB.
- Backward compatible with the currently deployed app (expand → migrate data → deploy → contract):
  add nullable column → backfill in batches → set NOT NULL; rename = add new + dual write + switch + drop old later.
- Large tables: `CREATE INDEX CONCURRENTLY`, no full-table rewrites/locks during traffic, batched backfills.
- Every migration has a tested down path or a documented forward-fix.

## Connections
Pool sized to `(cores × 2) + effective_spindles` as a start, never above DB `max_connections` divided by instance count; set idle and lifetime limits; expose pool metrics.

## Gotchas
- `ALTER TABLE … ADD COLUMN … NOT NULL DEFAULT x` is instant on Postgres 11+, but adding a NOT NULL or CHECK to an existing column scans the table under lock — add it as `NOT VALID`, then `VALIDATE CONSTRAINT` separately.
- `CREATE INDEX` without `CONCURRENTLY` blocks writes; `CONCURRENTLY` can't run inside a transaction (many migration tools wrap one — disable it for that migration).
- UUIDv4 primary keys scatter inserts across the index (bloat, cache misses); use UUIDv7/ULID.
- Long-running transactions (including idle-in-transaction sessions) block vacuum and bloat tables — set `idle_in_transaction_session_timeout`.
- Pool size × instances (× replicas during deploys) must stay under `max_connections`; beyond a few instances put PgBouncer (transaction mode) in front — and then avoid session features (prepared statements without support, `SET`, advisory locks across statements).
- `SELECT … FOR UPDATE` on a hot row (one merchant's balance) serializes all its payments; see reliability.md hot rows.
- `timestamp` without time zone silently stores local time; always `timestamptz`.
- ORMs: lazy loading in loops (N+1), implicit transactions per call, and `save()` writing all columns (lost updates) — check generated SQL for new code paths.
- Read replicas lag: never read-your-own-write from a replica right after a write (e.g. redirect after payment) — read from primary for that request.
- Soft-deleted rows still hit unique constraints — use partial unique indexes (`WHERE deleted_at IS NULL`).
