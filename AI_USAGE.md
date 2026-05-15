# AI Usage Documentation

This document describes how AI tools were used in building the Settlement Service.

## AI Tools Used

- **Claude (via Cursor):** Used for design discussions, code generation, and documentation
- **Cursor skill `/grill-me`:** Used during requirements gathering so the assistant followed a structured interview workflow (probing scope, edge cases, trade-offs, and success criteria with recommended options) before the HLD was written

## Prompts That Worked Well

### 1. Grill Me for Requirements

**Prompt (with `/grill-me`):**
> "I want to design the HLD for this assignment. Grill me with questions before we start."

**Why it worked:** Invoking **`/grill-me`** loaded the **Grill Me** skill, which steered the session away from jumping straight into implementation. The assistant interviewed me first and uncovered **29** design decisions. That reduced rework and anchored the HLD. In that mode the assistant:
- Identified ambiguities in the spec (e.g., late fee rounding)
- Asked about trade-offs (sync vs async, Postgres vs SQLite)
- Explored edge cases (negative overage, race conditions)
- Provided industry context (how Stripe/Uber handle similar problems)

### 2. Explain Like I'm Learning

**Prompt:**
> "What is exponential backoff with jitter? Explain every part of 'Exponential backoff with jitter — 3 retries max, starting at 200ms. Retry on 5xx and timeouts only (not 4xx)'"

**Why it worked:** Instead of accepting jargon, asking for detailed explanations helped me understand:
- Why fixed interval retries cause thundering herd problems
- Why random jitter spreads out retries
- Why 4xx errors should not be retried (client error, not transient)

This led to a better implementation that I can defend in interviews.

## Where AI Was Wrong (And How I Caught It)

### Issue: Overly Complex Initial Schema

**What happened:** The AI initially suggested storing `scheduledEnd` and `actualEnd` as separate columns in the settlements table, plus a JSON `rawEvent` column.

**The problem:** This was redundant. If we're storing the raw event, we don't need to duplicate fields.

**How I caught it:** While reviewing the schema, I asked "why do we need both?" The AI acknowledged the redundancy and we simplified to:
- Store computed charges as columns (for querying)
- Store `rawEvent` as JSONB (for audit/debugging)
- Don't duplicate fields that are only needed for computation

**The fix:** Removed the redundant columns and kept only computed values + raw event.

---

### Issue: Suggesting an ORM for a Small Service

**What happened:** When discussing the data layer, the AI recommended using an ORM (for example Prisma or TypeORM) for PostgreSQL access.

**The problem:** For this assignment the domain is small: one main table, straightforward queries, and the brief called out clarity and control over persistence. An ORM would add migrations tooling, generated types, and abstraction that do not pay off for a handful of SQL statements.

**How I caught it:** I chose **raw SQL with the `pg` driver** instead and pushed back on scope: one repository file with explicit `INSERT` / `UPDATE` / `SELECT` keeps behavior visible in code review and matches the assignment’s focus on idempotency and constraints rather than ORM configuration.

**The lesson:** ORMs help large teams and evolving schemas; for a focused service, raw SQL can be simpler to reason about and easier to align with unique constraints and `ON CONFLICT` patterns the design depends on.

## Key Learnings

1. **Start with questions, not code:** The "grill me" approach saved hours of rework
2. **Ask for explanations:** Understanding WHY leads to better implementations
3. **Challenge recommendations:** AI can over-engineer; always ask "is this necessary?"
4. **Use AI for industry context:** Learning how Stripe/Uber handle similar problems was valuable
5. **Iterate on design:** The HLD document went through multiple refinements based on Q&A
