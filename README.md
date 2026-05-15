# Settlement Service

A service that computes and captures payment for completed bookings. When a booking ends, it receives a `BookingCompleted` event, calculates the final charge (base fare + usage overage + late fees), captures payment from a pre-authorization, and persists an immutable settlement record.

## Assumptions & scope

- **Sufficient funds:** The payer’s card or account is assumed to **always have enough available balance** to cover the final charge (at least `capturedAmountCents`, with practical headroom). **Insufficient funds, issuer declines, and other payment-refusal paths are out of scope** for this MVP; the mock gateway does not simulate them. In production you would map gateway decline codes, notify the user, and drive a collections or retry workflow.

## Quick Start

```bash
# Start all services (PostgreSQL, Settlement Service, Payment Gateway Mock)
docker-compose up --build

# The services will be available at:
# - Settlement Service: http://localhost:3000
# - Payment Gateway Mock: http://localhost:3001
# - PostgreSQL: localhost:5432
```

## API Endpoints

### Settlement Service

#### `POST /events/booking-completed`

Process a booking completion event and create a settlement.

```bash
curl -X POST http://localhost:3000/events/booking-completed \
  -H "Content-Type: application/json" \
  -d '{
    "event": "BookingCompleted",
    "bookingId": "bk_8f2a",
    "userId": "user_123",
    "scheduledEnd": "2026-04-10T18:00:00Z",
    "actualEnd": "2026-04-10T19:30:00Z",
    "includedUnits": 200,
    "actualUnits": 237,
    "baseFareCents": 8500,
    "preAuthId": "auth_xyz",
    "preAuthAmountCents": 50000
  }'
```

#### `GET /settlements/{bookingId}`

Retrieve a settlement by booking ID.

```bash
curl http://localhost:3000/settlements/bk_8f2a
```

## Running Tests

Run all `npm` commands from the **`settlement-service`** directory (that is where `package.json` lives).

```bash
cd settlement-service
npm install
npm run test:unit
```

Integration tests call `http://localhost:3000` and need Postgres + gateway + app up. From the **repository root** (where `docker-compose.yml` is):

```bash
docker-compose up -d
cd settlement-service
npm run test:integration
```

## Key Design Decisions

### 1. Synchronous Processing

Events are processed synchronously within a single HTTP request (compute → capture → persist → respond). This keeps the implementation simple and makes idempotency easy to demonstrate.

**Production consideration:** In production, this would be an async consumer reading from Kafka/SQS with a dead letter queue for failed events.

### 2. Idempotency Strategy

Three-level idempotency protection:

**Level 1 — Database (PostgreSQL):**
- `UNIQUE` constraint on `bookingId`
- `INSERT ... ON CONFLICT DO NOTHING` prevents duplicate inserts
- Source of truth for concurrency control

**Level 2 — Settlement Service:**
- Checks existing settlement status before processing
- Returns 409 Conflict if another request is in progress
- Returns existing settlement if already completed

**Level 3 — Payment Gateway:**
- `idempotencyKey` (`settlement_{bookingId}`) prevents double charges
- "Processing" state blocks concurrent capture attempts
- Only successful captures are cached (failures allow retry)

This ensures the same event processed 10x results in exactly one settlement and one payment capture.

### 3. Concurrent Request Handling

When two requests for the same `bookingId` arrive simultaneously:

```
Request 1: Creates settlement (pending) → calls gateway...
Request 2: Tries to create → ON CONFLICT → checks status:
           - If 'completed' → return existing (200 OK)
           - If 'pending'   → return 409 Conflict
```

| Scenario | Response | Explanation |
|----------|----------|-------------|
| First request | 201 Created | Settlement created and payment captured |
| Concurrent (other processing) | 409 Conflict | "Please retry" - prevents race condition |
| Duplicate (after completion) | 200 OK | Returns existing settlement |

The 409 tells the client to wait and retry — the other request will complete shortly.

### 4. Charge Calculation

| Charge | Formula |
|--------|---------|
| Overage | `max(0, actualUnits - includedUnits) × $0.25` |
| Late fee | `ceil(lateHours) × $15.00` (rounded up to nearest hour) |
| Total | `baseFare + overage + lateFee` |

**Ambiguity resolution:** Late fee uses ceiling rounding. 1 minute late = 1 hour = $15.

### 5. Database Choice

PostgreSQL for ACID guarantees:
- Unique constraint on `bookingId` handles race conditions at DB level
- `INSERT ... ON CONFLICT DO NOTHING` for idempotent inserts
- Row-level locking for concurrent updates

### 6. Retry Strategy

Exponential backoff with jitter when calling the payment gateway:
- Max attempts: 4 (1 initial + 3 retries)
- Initial delay: 200ms
- Timeout per attempt: 3 seconds
- Retry on: timeouts and 5xx errors (as per assignment)

### 7. Immutability

Settlement records are practically immutable:
- Status can transition: `pending` → `completed` or `pending` → `failed`
- Once `completed`, the record never changes
- `failed` can be re-attempted (transitions to `completed` on success)

## Project Structure

```
settelment-service/
├── docker-compose.yml           # Orchestrates all containers
├── README.md                    # This file
├── AI_USAGE.md                  # AI tool documentation
├── HLD.md                       # High-level design
├── LLD.md                       # Low-level design
│
├── settlement-service/          # Main service
│   ├── src/
│   │   ├── controllers/         # Request handlers
│   │   ├── services/            # Business logic
│   │   ├── repositories/        # Data access
│   │   ├── middlewares/         # Express middleware
│   │   ├── routes/              # Route definitions
│   │   ├── types/               # TypeScript interfaces
│   │   ├── validators/          # Input validation
│   │   ├── utils/               # Helpers (logger, errors)
│   │   └── db/                  # Database pool & migrations
│   └── tests/
│       ├── unit/                # Unit tests
│       └── integration/         # Integration tests
│
└── payment-gateway-mock/        # Mock payment gateway
    └── src/
        └── index.ts             # Single file implementation
```

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | 3000 | Server port |
| `NODE_ENV` | development | Environment mode |
| `DB_HOST` | localhost | PostgreSQL host |
| `DB_PORT` | 5432 | PostgreSQL port |
| `DB_NAME` | settlement | Database name |
| `DB_USER` | postgres | Database user |
| `DB_PASSWORD` | postgres | Database password |
| `GATEWAY_URL` | http://localhost:3001 | Payment gateway URL |
| `GATEWAY_TIMEOUT_MS` | 3000 | Gateway request timeout |
| `GATEWAY_MAX_RETRIES` | 3 | Max retry attempts |
| `LOG_LEVEL` | info | Logging level |

## What I Would Do With More Time

1. **Async event processing:** Kafka/SQS consumer with dead letter queue
2. **OpenTelemetry:** Distributed tracing with Jaeger/Datadog
3. **Event sourcing:** Store all state changes as events for full audit trail
4. **Circuit breaker:** Prevent cascading failures when gateway is down
5. **Rate limiting:** Protect against abuse
8. **Metrics/dashboards:** Prometheus + Grafana for observability
