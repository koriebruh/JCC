# Decision making — how a principal engineer decides

Rules in the other references are defaults with context. This file is the method for when the default may not fit, or the decision is expensive.

## 1. Calibrate depth first
| Decision type | Examples | Depth |
|---|---|---|
| **Mandated** (the user already decided: "Go", "single VM") | stack, hosting, constraints given as requirements | record as `mandated by user` with any risk worth flagging; no options analysis |
| **Two-way door** (cheap to reverse, local) | naming, library for a util, internal function shape | decide in one line, move on |
| **Medium** (reversible with effort) | endpoint shape, table layout inside one service, caching a read | short options table (2–3 rows) in the plan |
| **One-way door** (expensive/impossible to reverse, or wide blast radius) | public API/contract, data model of money/identity, choice of DB/broker, sync vs async boundary, tenancy model, auth model, anything legal/financial | full method below + ADR; L lane: `ecc:council` |
Most decisions are two-way doors. Spending principal-level analysis on them is itself a defect.

## 2. The method (one-way doors)
1. **Frame** — the problem in one sentence; what happens if we do nothing. Write the forces as numbers: load (peak rps, growth/yr), data size, latency budget, consistency need, availability target, team size/skill, deadline, cost ceiling.
2. **Back-of-envelope** — e.g. 200 tx/s × 2 KB = 400 KB/s ≈ 35 GB/day → one Postgres handles it; Kafka not justified. Numbers kill most fancy options early.
3. **Rank quality attributes** for *this* decision (e.g. correctness > auditability > availability > latency > cost > dev speed). The ranking decides trade-offs, not taste.
4. **Options — at least 3 real ones**, always including: the simplest thing that could work, and buy/managed/existing-in-repo. No straw men.
5. **Evaluate** each option against the ranked attributes plus: failure modes (what breaks, how loudly, blast radius), operational cost (who gets paged, what new infra to run), team fit, migration path / reversibility, security/compliance impact, total cost.
6. **Pre-mortem** — "It's 6 months later and this choice hurt us. Why?" List the top 3 reasons; mitigate or pick another option.
7. **Second-order effects** — what this makes harder later (reporting, multi-region, new team members, testing, on-call).
8. **Decide** — recommendation, confidence (high/medium/low), what would change the decision (revisit trigger, e.g. "> 2k tx/s sustained"), and the metric that tells us it's working.
9. **Record** — ADR (`templates/ADR.md`). Product-visible or costly choices are the user's call: present, recommend, let them choose.

## 3. How to present options to the user
```
Decision: <question>          Door: one-way · Reversibility cost: <rough>
Forces: 200 tx/s peak, p95 < 300 ms, exactly-once money effects, team knows Postgres

| Option | Correctness | Ops load | Latency | Cost | Reversible | Main risk |
|---|---|---|---|---|---|---|
| A. Postgres outbox + worker (recommended) | ✓ tx-safe | low | ok | $ | yes | relay lag under spikes |
| B. Kafka + Debezium CDC | ✓ | high (new cluster) | good | $$$ | hard | team has no Kafka on-call |
| C. Publish after commit (no outbox) | ✗ lost events on crash | low | good | $ | yes | silent money mismatch |

Recommendation: A — meets 200 tx/s with ~10× headroom; B only when > 5k tx/s or many consumers.
Revisit when: outbox lag p95 > 5 s or consumers > 5.
```

## 4. Smells that a decision is wrong
- Copying big-tech architecture without big-tech load (microservices for 3 devs, Kafka for 50 msg/s, Kubernetes for one service).
- A rule applied without its context (per-IP rate limits behind CGNAT, retries on non-idempotent payments, caching balances).
- "We might need it later" with no number attached.
- An option nobody on the team can operate at 3 a.m.
- Only one option was ever considered.
- The decision can't name what would make it wrong.

## 5. Critical review of your own plan (before showing it)
- What is the most likely production incident this design causes? Is there a test, alert, or runbook entry for it?
- Where does money/data get created twice, lost, or stuck in an ambiguous state?
- What happens at 10× load? At a dependency outage? At a deploy in the middle of a request?
- What did I add that the requirements don't need? Remove it.
- What would a skeptical senior reviewer ask first? Answer it in the plan.
