---
name: decide
description: Principal-engineer consult for one technical or architecture decision, or a critical review of an existing design. Frames the forces with numbers, generates at least 3 real options (including the simplest and buy/existing), weighs trade-offs, runs a pre-mortem, checks known gotchas, recommends with confidence and revisit triggers, and records an ADR. Use on "X atau Y?", "pakai apa buat…", "best practice untuk…", "trade-off", "design review", "is this over-engineered?", or when kickoff/plan hits a one-way-door decision.
argument-hint: "<decision question | path to a plan/design to review>"
---

# Decide — think like a principal engineer

Input: $ARGUMENTS

Load `jcc:standards`, then read `references/decision-making.md` (the method) and the references whose topic the decision touches — including their **Gotchas** sections.

## Mode A — a decision ("Kafka or Postgres queue?", "how should we rate limit OTP?")
1. **Calibrate**: mandated by the user → record it, flag risks, stop. Two-way door → answer in a few lines with the default and its one caveat; stop. Medium or one-way door → continue.
2. **Ground in reality** (subagents for reading). Called from kickoff: reuse its Phase 2 research brief and only fill gaps.
   - Existing code and constraints: PROJECT-MAP.md, ARCHITECTURE.md, ADRs; GitNexus `query`/`impact` for what the change touches.
   - Past decisions: ruflo `memory_search` in `jcc-decisions` (how similar choices turned out).
   - Current facts: Context7 for library capabilities/limits at the versions in use; Wigolo research for production experience and failure stories; Agent Reach for community war stories (Reddit/X/conference talks) when the topic is contested; vendor limits/pricing pages.
   - Unknown forces (load, budget, compliance, team skill) → ask with a recommended assumption, or state the assumption explicitly.
3. **Method** (decision-making.md §2): frame with numbers → back-of-envelope → rank quality attributes → ≥ 3 real options → evaluate (failure modes, ops load, reversibility, cost, team fit) → pre-mortem → second-order effects.
4. **Challenge it** (skip when called from kickoff — its Phase 7 critique covers all decisions at once): `ecc:council` only for the biggest one-way doors (primary data store, sync vs async/messaging backbone, tenancy or auth model); every other decision gets one `ecc:architect` ⧉ critique. Update the analysis with what survives.
5. **Present** in the decision-making.md §3 format: forces, options table, recommendation, confidence, revisit trigger, success metric. The user chooses product-visible or costly options.
6. **Record**: medium → a row in the feature's Decisions table; one-way → `<dir>/adr/NNNN-<slug>.md` (`templates/ADR.md`), linked from the plan/architecture, plus — after the user has chosen — a one-line `memory_store` in `jcc-decisions` (run `aidefence_has_pii` on it first).

## Mode B — design review (a plan, ARCHITECTURE.md, PR description, or diagram)
Read it fully, then report findings ranked by severity:
- decision-making.md §5 critical questions (likely incident, money/data duplication or loss, 10× load, dependency outage, mid-deploy behaviour, unnecessary parts)
- §4 smells (cargo-cult scale, rules without context, single option considered, no revisit trigger)
- every Gotchas item of the references the design touches that the design doesn't handle
- missing numbers (NFRs, limits, timeouts) and untestable claims
Each finding: what, why it matters (concrete failure scenario), fix or option. Also name what is over-engineered and can be removed.

## Hand-off
Return to the calling step (kickoff/plan) with the chosen option recorded, or end with the recommendation + `Next:` suggestion.
