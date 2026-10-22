# Code, git, comments

## Structure
- Layers: transport (HTTP/gRPC/consumer) → application/service (use cases, transactions) → domain (entities, state machines, rules; no I/O) → adapters (DB, external APIs). Dependencies point inward; domain imports nothing from transport or adapters (`ecc:hexagonal-architecture` when the project is big enough to need ports).
- Organize by feature/module (`payment/`, `refund/`), not by technical type (`controllers/`, `models/`) once the project has more than a handful of files.
- Follow the existing project's conventions over these defaults (see `<dir>/PROJECT-MAP.md`).

## Simplicity (karpathy / ponytail)
- Minimum code that solves the plan's acceptance criteria. No speculative options, interfaces with one implementation, or "for later" scaffolding.
- Reuse existing helpers before writing new ones (search the repo / GitNexus `query` first).
- Functions do one thing; names say what; early returns over nested ifs.

## Errors & null safety
- Every error is handled, wrapped with context, or returned — never swallowed. No empty `catch`, no `_ = err` without a comment explaining why it's safe.
- Domain errors are typed (`ErrInsufficientBalance`), mapped to API problem `code`s in one place.
- No unchecked dereference of nullable values, map/array lookups, type assertions, or `unwrap()`-style calls on untrusted data. Turn on the stack's null-safety tooling (stack-map.md) and treat its warnings as errors.
- Validate at boundaries, then trust types inside (parse, don't validate).
- Panics/uncaught exceptions only for programmer errors; a recovery middleware converts them to 500 + log with trace id.

## Comments
- Comment *why* (constraint, trade-off, business rule, link to ADR/ticket), never *what* the next line does.
- Complex flows and state machines get an ASCII diagram in the module/file doc:
```
client ──POST /refunds──> api ──tx──> refunds + outbox ──relay──> broker ──> ledger-worker
```
- No commented-out code, no TODO without a ticket id (`TODO(PAY-123): …`), no author/date banners.
- Public APIs/exported symbols: one-line doc when the name isn't enough.

## Git
- Branch: `<type>/<ticket-id>-<short-description>`, kebab-case, ≤ 50 chars (`feat/PAY-123-refund-endpoint`). Types: `feat fix refactor perf test docs chore ci build`. No ticket → `<type>/NT-<short-description>` (the ID already contains the slug). Hotfix → `fix/<ID>-<desc>` from the deployed ref.
- Commits: Conventional Commits — `feat(refund): reject refunds above captured amount`. Imperative, ≤ 72 chars subject; body explains why. Breaking changes: `!` + `BREAKING CHANGE:` footer.
- Small commits, each passing tests. Never commit directly to the default branch; never rewrite pushed history (sync with `git merge origin/<base>`); never commit secrets, `.env`, build output.
- PR ≤ ~400 changed lines where possible; bigger features split into stacked PRs or feature-flagged slices.
