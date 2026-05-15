# Settlement Service — High-Level Design

## 1. Overview

The **Settlement Service** computes and captures the final charge when a booking ends on a platform. It receives a `BookingCompleted` event, calculates the total amount (base fare + usage overage + late fees), captures payment from a pre-authorization, and persists an immutable settlement record.

---

## 2. System Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              Docker Compose                                  │
│                                                                              │
│  ┌──────────────────────┐    ┌───────────────────┐    ┌──────────────────┐  │
│  │                      │    │                   │    │                  │  │
│  │  Settlement Service  │───▶│  Payment Gateway  │    │    PostgreSQL    │  │
│  │     (Port 3000)      │    │      Mock         │    │                  │  │
│  │                      │    │   (Port 3001)     │    │                  │  │
│  │  - POST /events/     │    │                   │    │                  │  │
│  │    booking-completed │    │  - POST /capture  │    │  - settlements   │  │
│  │  - GET /settlements/ │    │                   │    │    table         │  │
│  │    {bookingId}       │    │                   │    │                  │  │
│  │                      │    │                   │    │                  │  │
│  └──────────┬───────────┘    └───────────────────┘    └────────┬─────────┘  │
│             │                                                   │            │
│             └───────────────────────────────────────────────────┘            │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
                                      ▲
                                      │
                           POST /events/booking-completed
                                      │
                              ┌───────┴───────┐
                              │    Caller     │
                              │ (Upstream Svc)│
                              └───────────────┘
```

---

## 3. Components

### 3.1 Settlement Service

| Aspect | Decision |
|--------|----------|
| Runtime | Node.js + TypeScript |
| Framework | Express |
| Database | PostgreSQL (via `pg` driver, raw SQL) |
| Processing | Synchronous (compute → capture → persist → respond) |

**Responsibilities:**
- Receive `BookingCompleted` events via HTTP webhook
- Compute final charge (base fare + overage + late fee)
- Call payment gateway to capture the pre-authorized amount
- Persist immutable settlement record
- Return settlement details to caller

### 3.2 Payment Gateway Mock

| Aspect | Decision |
|--------|----------|
| Runtime | Node.js + TypeScript |
| Storage | In-memory Map (no database) |
| Failure simulation | ~15% random failures + `X-Force-Failure` header |

**Responsibilities:**
- Accept capture requests with idempotency key
- Simulate real gateway behavior (success/failure, idempotency replay)
- Return consistent responses for duplicate idempotency keys

### 3.3 PostgreSQL

**Responsibilities:**
- Store settlement records with ACID guarantees
- Enforce idempotency via unique constraint on `bookingId`
- Handle concurrent requests via row-level locking

---

## 4. Data Flow

### 4.1 Happy Path — Settlement Created

```
Caller                  Settlement Service              Gateway                 DB
  │                            │                          │                     │
  │── POST booking-completed ─▶│                          │                     │
  │                            │── Compute charge         │                     │
  │                            │                          │                     │
  │                            │── INSERT (pending) ─────────────────────────▶  │
  │                            │                          │                     │
  │                            │── POST /capture ────────▶│                     │
  │                            │◀── Success ──────────────│                     │
  │                            │                          │                     │
  │                            │── UPDATE (completed) ──────────────────────▶   │
  │                            │                          │                     │
  │◀── 201 + settlement ───────│                          │                     │
```

### 4.2 Idempotent Retry — Same Event Received Again

```
Caller                  Settlement Service                                      DB
  │                            │                                                │
  │── POST booking-completed ─▶│                                                │
  │   (same bookingId)         │                                                │
  │                            │── SELECT by bookingId ────────────────────────▶│
  │                            │◀── Existing settlement (completed) ────────────│
  │                            │                                                │
  │◀── 200 + same settlement ──│        (no gateway call, no DB write)          │
```

### 4.3 Gateway Failure + Retry

```
Caller                  Settlement Service              Gateway                 DB
  │                            │                          │                     │
  │── POST booking-completed ─▶│                          │                     │
  │                            │── INSERT (pending) ─────────────────────────▶  │
  │                            │                          │                     │
  │                            │── POST /capture ────────▶│                     │
  │                            │◀── 500 Error ────────────│                     │
  │                            │                          │                     │
  │                            │── (backoff + jitter)     │                     │
  │                            │── POST /capture ────────▶│                     │
  │                            │◀── 500 Error ────────────│                     │
  │                            │                          │                     │
  │                            │── (backoff + jitter)     │                     │
  │                            │── POST /capture ────────▶│                     │
  │                            │◀── Success ──────────────│                     │
  │                            │                          │                     │
  │                            │── UPDATE (completed) ──────────────────────▶   │
  │                            │                          │                     │
  │◀── 201 + settlement ───────│                          │                     │
```

### 4.4 All Retries Exhausted

```
Caller                  Settlement Service              Gateway                 DB
  │                            │                          │                     │
  │── POST booking-completed ─▶│                          │                     │
  │                            │── INSERT (pending) ─────────────────────────▶  │
  │                            │                          │                     │
  │                            │── 4 attempts, all fail ─▶│                     │
  │                            │                          │                     │
  │                            │── UPDATE (failed) ──────────────────────────▶  │
  │                            │                          │                     │
  │◀── 502 Bad Gateway ────────│                          │                     │
```

---

## 5. API Contracts

### 5.1 Settlement Service

#### `POST /events/booking-completed`

Receives a booking completion event and creates a settlement.

**Request Body:**
```
{
  event: "BookingCompleted"
  bookingId: string
  userId: string
  scheduledEnd: ISO8601 timestamp
  actualEnd: ISO8601 timestamp
  includedUnits: integer
  actualUnits: integer
  baseFareCents: integer
  preAuthId: string
  preAuthAmountCents: integer
}
```

**Responses:**

| Status | Condition | Body |
|--------|-----------|------|
| 201 Created | New settlement created | Full settlement object |
| 200 OK | Idempotent retry (already exists) | Existing settlement object |
| 400 Bad Request | Invalid payload | Error details |
| 502 Bad Gateway | Gateway failed after retries | Error details |

#### `GET /settlements/{bookingId}`

Retrieves a settlement by booking ID.

**Responses:**

| Status | Condition | Body |
|--------|-----------|------|
| 200 OK | Settlement found | Settlement object with status |
| 404 Not Found | No settlement for this bookingId | Error message |

---

### 5.2 Payment Gateway Mock

#### `POST /capture`

Captures payment from a pre-authorization.

**Request Body:**
```
{
  preAuthId: string
  amountCents: integer
  idempotencyKey: string
}
```

**Responses:**

| Status | Condition | Body |
|--------|-----------|------|
| 200 OK | Capture successful (or replayed) | `{ success: true, capturedAmountCents }` |
| 500 Internal Server Error | Simulated failure (~15%) | `{ error: "..." }` |

**Idempotency Behavior:** Duplicate `idempotencyKey` returns the stored response from the first call (Stripe pattern).

---

## 6. Data Model

### `settlements` Table

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PRIMARY KEY | Unique settlement ID |
| booking_id | VARCHAR | UNIQUE, NOT NULL | One settlement per booking |
| user_id | VARCHAR | NOT NULL | Customer identifier |
| base_fare_cents | INTEGER | NOT NULL | Base fare from event |
| overage_charge_cents | INTEGER | NOT NULL | Charge for units over included |
| late_fee_cents | INTEGER | NOT NULL | Charge for late return |
| total_amount_cents | INTEGER | NOT NULL | Sum of all charges |
| pre_auth_id | VARCHAR | NOT NULL | Pre-authorization reference |
| pre_auth_amount_cents | INTEGER | NOT NULL | Amount held on card |
| captured_amount_cents | INTEGER | | Amount actually captured |
| idempotency_key | VARCHAR | NOT NULL | Key sent to gateway |
| status | ENUM | NOT NULL | pending / completed / failed |
| gateway_response | JSONB | | Raw gateway response |
| raw_event | JSONB | | Original event payload |
| created_at | TIMESTAMP | NOT NULL | Record creation time |
| updated_at | TIMESTAMP | NOT NULL | Last update time |

**Status Transitions:**
- `pending` → `completed` (payment captured successfully)
- `pending` → `failed` (all retries exhausted)
- `failed` → `completed` (caller retried, gateway worked)
- `completed` → (no further changes — immutable)

---

## 7. Charge Calculation

```
overageChargeCents = max(0, (actualUnits - includedUnits)) × 25

lateHours = ceil((actualEnd - scheduledEnd) in hours)
lateFeeCents = max(0, lateHours × 1500)

totalAmountCents = baseFareCents + overageChargeCents + lateFeeCents
```

**Key Rules:**
- All amounts in cents (integers, no floating point)
- Late fee rounds UP to nearest hour (1 min late = 1 hour = $15)
- Overage and late fee clamp to zero (no credits for early return or under-usage)

---

## 8. Idempotency Strategy

### Three Levels of Idempotency

| Level | Mechanism | Key | Purpose |
|-------|-----------|-----|---------|
| **Database** | `UNIQUE` constraint + `ON CONFLICT DO NOTHING` | `bookingId` | Prevents duplicate settlements |
| **Settlement Service** | Status check + 409 Conflict | `bookingId` | Handles concurrent requests |
| **Payment Gateway** | Processing state + success cache | `settlement_{bookingId}` | Prevents double charges |

### Concurrent Request Handling

```
Request 1: Creates settlement (pending) → calls gateway...
Request 2: Tries to create → ON CONFLICT → checks status:
           - If 'completed' → return existing (200 OK)
           - If 'pending'   → return 409 Conflict
```

| Scenario | HTTP Response | Behavior |
|----------|---------------|----------|
| First request | 201 Created | Settlement created, payment captured |
| Concurrent request (other processing) | 409 Conflict | Client should retry shortly |
| Duplicate request (after completion) | 200 OK | Returns existing settlement |

### Gateway Idempotency Cache

| State | Stored in Cache? | On Retry |
|-------|------------------|----------|
| Processing | Yes ("processing") | 409 Conflict |
| Success | Yes (full result) | Replay cached success |
| Failure | No | Allow new attempt |

**Key insight:** Only successful charges are cached. Failures are transient and can be retried — this prevents permanent failures while protecting against double charges.

---

## 9. Retry Strategy

| Parameter | Value |
|-----------|-------|
| Max attempts | 4 (1 initial + 3 retries) |
| Backoff | Exponential with jitter |
| Initial delay | 200ms |
| Timeout per attempt | 3 seconds |
| Retry on | 5xx errors, timeouts |
| Do NOT retry on | 4xx errors |

---

## 10. Observability

### Structured Logging

- JSON format via `pino`
- Every log includes `traceId` + `bookingId`
- Trace ID generated at request entry, passed to gateway via `X-Trace-Id` header

### Logged Events

1. Event received
2. Charge calculated (with breakdown)
3. Gateway call attempt
4. Gateway response (success/failure)
5. Retry attempt (with attempt number)
6. Settlement persisted
7. Final response sent

---

## 11. Project Structure

```
settelment-service/
├── docker-compose.yml           # Orchestrates all containers
├── README.md                    # How to run + design decisions
├── AI_USAGE.md                  # AI tool documentation
├── HLD.md                       # This document
│
├── settlement-service/
│   ├── src/
│   ├── package.json
│   ├── Dockerfile
│   └── tsconfig.json
│
└── payment-gateway-mock/
    ├── index.ts                 # Single file (per spec)
    ├── package.json
    └── Dockerfile
```

---

## 12. Production Considerations

These are out of scope for the MVP but documented for completeness:

| Area | MVP | Production |
|------|-----|------------|
| **Event ingestion** | Synchronous HTTP | Kafka/SQS consumer with DLQ |
| **Failed settlements** | Mark as `failed`, caller retries | Retry queue with exponential backoff + alerting |
| **Observability** | pino + manual trace ID | OpenTelemetry → Jaeger/Datadog |
| **Event storage** | JSONB column | Event sourcing / separate events table |
| **Gateway** | In-memory mock | Real payment provider (Stripe, Razorpay) |
| **Scaling** | Single instance | Horizontal scaling with stateless workers |

---

## 13. Key Design Decisions Summary

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Synchronous processing | Yes | Simpler to demonstrate idempotency; document async as production approach |
| Database | PostgreSQL | ACID guarantees for payment idempotency |
| ORM | None (raw SQL) | Only 3 queries; full control; clearer to reviewers |
| Idempotency key (service) | `bookingId` | Natural 1:1 relationship |
| Idempotency key (gateway) | `settlement_{bookingId}` | Deterministic, survives crashes |
| Late fee rounding | Ceiling | 1 minute late = 1 hour; document in README |
| Currency | Integer cents | No floating point in payment systems |
| Settlement immutability | Practical | Status can transition, but `completed` is final |
