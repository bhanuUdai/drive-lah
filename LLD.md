# Settlement Service — Low-Level Design

## 1. Project Structure

```
settelment-service/
├── docker-compose.yml
├── .env.example
├── README.md
├── AI_USAGE.md
├── HLD.md
├── LLD.md
│
├── settlement-service/
│   ├── Dockerfile
│   ├── package.json
│   ├── tsconfig.json
│   ├── jest.config.js
│   │
│   ├── src/
│   │   ├── index.ts                    # Entry point
│   │   ├── app.ts                      # Express app setup
│   │   ├── config.ts                   # Environment configuration
│   │   │
│   │   ├── routes/
│   │   │   ├── index.ts                # Route aggregator
│   │   │   ├── events.routes.ts        # POST /events/booking-completed
│   │   │   └── settlements.routes.ts   # GET /settlements/:bookingId
│   │   │
│   │   ├── controllers/
│   │   │   ├── events.controller.ts
│   │   │   └── settlements.controller.ts
│   │   │
│   │   ├── services/
│   │   │   ├── settlement.service.ts   # Core business logic
│   │   │   ├── charge.service.ts       # Charge calculation
│   │   │   └── gateway.service.ts      # Payment gateway client
│   │   │
│   │   ├── repositories/
│   │   │   └── settlement.repository.ts
│   │   │
│   │   ├── db/
│   │   │   ├── pool.ts                 # Postgres connection pool
│   │   │   └── migrations/
│   │   │       └── 001_create_settlements.sql
│   │   │
│   │   ├── middlewares/
│   │   │   ├── requestId.middleware.ts
│   │   │   ├── logger.middleware.ts
│   │   │   └── errorHandler.middleware.ts
│   │   │
│   │   ├── validators/
│   │   │   └── events.validator.ts
│   │   │
│   │   ├── utils/
│   │   │   ├── logger.ts
│   │   │   └── errors.ts               # Custom error classes
│   │   │
│   │   └── types/
│   │       ├── events.types.ts
│   │       ├── settlement.types.ts
│   │       ├── gateway.types.ts
│   │       └── api.types.ts
│   │
│   └── tests/
│       ├── unit/
│       │   └── charge.service.test.ts
│       └── integration/
│           └── idempotency.test.ts
│
└── payment-gateway-mock/
    ├── Dockerfile
    ├── package.json
    └── src/
        └── index.ts
```

---

## 2. Type Definitions

### 2.1 Event Types (`types/events.types.ts`)

| Interface | Fields | Description |
|-----------|--------|-------------|
| `BookingCompletedEvent` | event: 'BookingCompleted', bookingId, userId, scheduledEnd, actualEnd, includedUnits, actualUnits, baseFareCents, preAuthId, preAuthAmountCents | Incoming event payload |

### 2.2 Settlement Types (`types/settlement.types.ts`)

| Type | Definition | Description |
|------|------------|-------------|
| `SettlementStatus` | `'pending' \| 'completed' \| 'failed'` | Settlement state enum |
| `Settlement` | id, bookingId, userId, baseFareCents, overageChargeCents, lateFeeCents, totalAmountCents, preAuthId, preAuthAmountCents, capturedAmountCents, idempotencyKey, status, gatewayResponse, rawEvent, createdAt, updatedAt | Full settlement entity |
| `ChargeBreakdown` | baseFareCents, overageChargeCents, lateFeeCents, totalAmountCents | Computed charges |
| `CreateSettlementInput` | bookingId, userId, charges fields, preAuthId, preAuthAmountCents, idempotencyKey, rawEvent | Input for creating settlement |

### 2.3 Gateway Types (`types/gateway.types.ts`)

| Interface | Fields | Description |
|-----------|--------|-------------|
| `CaptureRequest` | preAuthId, amountCents, idempotencyKey | Request to payment gateway |
| `CaptureResponse` | success, captureId?, preAuthId?, capturedAmountCents?, idempotent?, error? | Response from gateway |

### 2.4 API Types (`types/api.types.ts`)

| Type | Fields | Description |
|------|--------|-------------|
| `ApiResponse<T>` | success, data?, error?, meta | Standard API envelope |
| `ApiError` | code, message, details? | Error structure |
| `ResponseMeta` | traceId, timestamp | Request metadata |
| `SettlementDto` | settlementId, bookingId, userId, status, charges, payment, createdAt, updatedAt | API response DTO |

### 2.5 Error Codes Enum

| Code | HTTP Status | When Used |
|------|-------------|-----------|
| `VALIDATION_ERROR` | 400 | Invalid request payload |
| `SETTLEMENT_NOT_FOUND` | 404 | No settlement for bookingId |
| `SETTLEMENT_IN_PROGRESS` | 409 | Concurrent request conflict |
| `GATEWAY_ERROR` | 502 | Payment capture failed |
| `GATEWAY_TIMEOUT` | 502 | Payment gateway timeout |
| `INTERNAL_ERROR` | 500 | Unexpected error |

---

## 3. Error Classes (`utils/errors.ts`)

### 3.1 Error Hierarchy

```
Error
  └── AppError (base class)
        ├── ValidationError (400)
        ├── NotFoundError (404)
        ├── ConflictError (409)
        └── GatewayError (502)
```

### 3.2 Error Class Definitions

| Class | Constructor Args | Status Code | Error Code |
|-------|------------------|-------------|------------|
| `AppError` | code, message, statusCode?, details? | (varies) | (varies) |
| `ValidationError` | message, details? | 400 | VALIDATION_ERROR |
| `NotFoundError` | message | 404 | SETTLEMENT_NOT_FOUND |
| `ConflictError` | message, details? | 409 | SETTLEMENT_IN_PROGRESS |
| `GatewayError` | message, details? | 502 | GATEWAY_ERROR |

---

## 4. Database Design

### 4.1 Table: `settlements`

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | UUID | PK, DEFAULT uuid_generate_v4() | Unique identifier |
| booking_id | VARCHAR(255) | UNIQUE, NOT NULL | One settlement per booking |
| user_id | VARCHAR(255) | NOT NULL | Customer reference |
| base_fare_cents | INTEGER | NOT NULL, CHECK >= 0 | Base fare from event |
| overage_charge_cents | INTEGER | NOT NULL, CHECK >= 0 | Computed overage |
| late_fee_cents | INTEGER | NOT NULL, CHECK >= 0 | Computed late fee |
| total_amount_cents | INTEGER | NOT NULL, CHECK >= 0 | Sum of all charges |
| pre_auth_id | VARCHAR(255) | NOT NULL | Gateway pre-auth reference |
| pre_auth_amount_cents | INTEGER | NOT NULL, CHECK >= 0 | Held amount |
| captured_amount_cents | INTEGER | CHECK >= 0 | Amount captured (null if pending) |
| idempotency_key | VARCHAR(255) | NOT NULL | Key for gateway calls |
| status | settlement_status | NOT NULL, DEFAULT 'pending' | pending/completed/failed |
| gateway_response | JSONB | | Raw gateway response |
| raw_event | JSONB | NOT NULL | Original event payload |
| created_at | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | Creation timestamp |
| updated_at | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | Last update |

### 4.2 Indexes

| Index | Columns | Purpose |
|-------|---------|---------|
| PRIMARY KEY | id | Unique lookup |
| uq_booking_id | booking_id | Idempotency enforcement |
| idx_settlements_user_id | user_id | Query by user |
| idx_settlements_status | status | Filter by status |
| idx_settlements_created_at | created_at | Time-based queries |

### 4.3 Triggers

| Trigger | Event | Action |
|---------|-------|--------|
| update_settlements_updated_at | BEFORE UPDATE | Set updated_at = NOW() |

---

## 5. Repository Layer (`repositories/settlement.repository.ts`)

### 5.1 SettlementRepository Class

#### Internal Helper

| Function | Purpose |
|----------|---------|
| `rowToSettlement(row)` | Maps snake_case DB row to camelCase Settlement object |

#### Methods

| Method | Signature | Description |
|--------|-----------|-------------|
| `create` | `(input: CreateSettlementInput) → Promise<Settlement \| null>` | Insert with ON CONFLICT DO NOTHING |
| `findByBookingId` | `(bookingId: string) → Promise<Settlement \| null>` | Lookup by booking ID |
| `findById` | `(id: string) → Promise<Settlement \| null>` | Lookup by settlement UUID |
| `updateCompleted` | `(id: string, capturedAmountCents: number, gatewayResponse: Record<string, unknown>) → Promise<Settlement>` | Mark as completed |
| `updateFailed` | `(id: string, gatewayResponse: Record<string, unknown>) → Promise<Settlement>` | Mark as failed |

### 5.2 Method Algorithms

**create(input)**
```
1. Build INSERT statement with all fields, status='pending'
2. Use ON CONFLICT (booking_id) DO NOTHING
3. Execute with RETURNING *
4. If row returned → map to Settlement and return
5. If no row (conflict) → return null
```

**updateCompleted(id, capturedAmountCents, gatewayResponse)**
```
1. Execute UPDATE:
   - SET status='completed', captured_amount_cents, gateway_response
   - WHERE id = $1 AND status IN ('pending', 'failed')
   - RETURNING *
2. If no row affected → throw Error("Settlement not found or already completed")
3. Map and return Settlement
```

**updateFailed(id, gatewayResponse)**
```
1. Execute UPDATE:
   - SET status='failed', gateway_response
   - WHERE id = $1 AND status = 'pending'
   - RETURNING *
2. If no row affected → throw Error("Settlement not found or not in pending state")
3. Map and return Settlement
```

---

## 6. Service Layer

### 6.1 ChargeService (`services/charge.service.ts`)

#### Constants

| Constant | Value | Description |
|----------|-------|-------------|
| OVERAGE_RATE_CENTS | 25 | $0.25 per extra unit |
| LATE_FEE_RATE_CENTS | 1500 | $15.00 per late hour |

#### Interface: ChargeCalculationInput

| Field | Type | Description |
|-------|------|-------------|
| baseFareCents | number | Base fare from booking |
| includedUnits | number | Units included in fare |
| actualUnits | number | Actual units consumed |
| scheduledEnd | Date | Scheduled end time |
| actualEnd | Date | Actual end time |

#### Function: calculateCharge

**Signature:**
```
calculateCharge(input: ChargeCalculationInput) → ChargeBreakdown
```

**Algorithm:**
```
1. Destructure input fields

2. Calculate extra units:
   extraUnits = max(0, actualUnits - includedUnits)

3. Calculate overage charge:
   overageChargeCents = extraUnits × OVERAGE_RATE_CENTS

4. Calculate late duration:
   lateMs = actualEnd.getTime() - scheduledEnd.getTime()
   lateHours = max(0, ceil(lateMs / (1000 × 60 × 60)))

5. Calculate late fee:
   lateFeeCents = lateHours × LATE_FEE_RATE_CENTS

6. Calculate total:
   totalAmountCents = baseFareCents + overageChargeCents + lateFeeCents

7. Return { baseFareCents, overageChargeCents, lateFeeCents, totalAmountCents }
```

---

### 6.2 GatewayService (`services/gateway.service.ts`)

#### Constructor

**Signature:**
```
constructor(gatewayConfig?: Partial<GatewayServiceConfig>)
```

**Config Fields:**
| Field | Type | Default Source | Description |
|-------|------|----------------|-------------|
| baseUrl | string | config.gateway.baseUrl | Gateway endpoint |
| timeoutMs | number | config.gateway.timeoutMs | Request timeout |
| maxRetries | number | config.gateway.maxRetries | Max retry attempts |
| initialDelayMs | number | config.gateway.initialDelayMs | Initial backoff |

#### Method: capture

**Signature:**
```
capture(request: CaptureRequest, traceId: string, forceFailure: boolean = false) → Promise<CaptureResponse>
```

**Algorithm:**
```
1. Initialize lastError = null

2. Loop attempt = 0 to maxRetries:
   a. Log: "Gateway call attempt" with attempt, preAuthId, idempotencyKey, forceFailure
   b. Try:
      - response = makeRequest(request, traceId, forceFailure)
      - Log: "Gateway response received" with success, idempotent
      - Return response
   c. Catch error:
      - Store as lastError
      - Log warn: "Gateway call failed"
      - If more retries:
        - Calculate backoff delay
        - Log: "Retrying after backoff" with delayMs
        - Sleep for delay

3. Log error: "All gateway retries exhausted"
4. Throw GatewayError("Payment capture failed after all retries", { lastError })
```

#### Private Method: calculateBackoff

**Algorithm:**
```
exponential = initialDelayMs × 2^attempt
jitter = random() × exponential
return floor(exponential + jitter)
```

#### Private Method: makeRequest

**Algorithm:**
```
1. Create AbortController with timeout
2. Build headers:
   - Content-Type: application/json
   - X-Trace-Id: traceId
   - X-Force-Failure: 'true' (if forceFailure)
3. Try:
   - POST to {baseUrl}/capture with JSON body
   - Parse JSON response
   - If !response.ok → throw Error(data.error or status)
   - Return data
4. Catch:
   - If AbortError → throw "Gateway request timed out"
   - Else rethrow
5. Finally: clear timeout
```

---

### 6.3 SettlementService (`services/settlement.service.ts`)

#### Interface: ProcessResult

| Field | Type | Description |
|-------|------|-------------|
| settlement | Settlement | The settlement record |
| isNew | boolean | true if newly created, false if existing |

#### Constructor

**Signature:**
```
constructor(
  repository: SettlementRepository = settlementRepository,
  gateway: GatewayService = gatewayService
)
```

#### Method: processBookingCompleted

**Signature:**
```
processBookingCompleted(
  event: BookingCompletedEvent,
  traceId: string,
  forceFailure: boolean = false
) → Promise<ProcessResult>
```

**Algorithm:**
```
1. Log: "Processing booking completed event"

2. Check existing settlement:
   existing = repository.findByBookingId(event.bookingId)
   If existing AND status='completed':
     - Log: "Settlement already completed, returning existing"
     - Return { settlement: existing, isNew: false }

3. Calculate charges:
   charges = calculateCharge({
     baseFareCents, includedUnits, actualUnits,
     scheduledEnd: new Date(event.scheduledEnd),
     actualEnd: new Date(event.actualEnd)
   })
   Log: "Charge calculated" with breakdown

4. Generate idempotency key:
   idempotencyKey = "settlement_" + event.bookingId

5. Create or retrieve settlement record:
   If existing AND status='failed':
     - Log: "Re-attempting previously failed settlement"
     - settlement = existing
   Else:
     - created = repository.create({ ...event, ...charges, idempotencyKey })
     - If created is null (conflict):
       - conflicted = repository.findByBookingId(event.bookingId)
       - If conflicted.status='completed':
         - Log: "Settlement completed by concurrent request"
         - Return { settlement: conflicted, isNew: false }
       - Else (still pending):
         - Log warn: "Settlement in progress by concurrent request"
         - Throw ConflictError("Settlement is currently being processed")
     - settlement = created
     - Log: "Settlement record created"

6. Capture payment:
   Try:
     gatewayResponse = gateway.capture(
       { preAuthId, amountCents: totalAmountCents, idempotencyKey },
       traceId,
       forceFailure
     )
     completed = repository.updateCompleted(id, totalAmountCents, gatewayResponse)
     Log: "Settlement completed successfully"
     Return { settlement: completed, isNew: !existing }

   Catch GatewayError:
     failed = repository.updateFailed(id, { error, details })
     Log error: "Settlement failed after gateway retries"
     Rethrow error
```

**State Transitions:**
```
                    ┌─────────────┐
                    │   (start)   │
                    └──────┬──────┘
                           │ create
                           ▼
                    ┌─────────────┐
          ┌────────│   pending   │────────┐
          │        └─────────────┘        │
          │ gateway success       gateway failure
          ▼                               ▼
   ┌─────────────┐                ┌─────────────┐
   │  completed  │                │   failed    │
   └─────────────┘                └──────┬──────┘
         │                               │
         │ (immutable)                   │ retry succeeds
         ▼                               ▼
      (end)                        ┌─────────────┐
                                   │  completed  │
                                   └─────────────┘
```

#### Method: getSettlement

**Signature:**
```
getSettlement(bookingId: string) → Promise<Settlement | null>
```

**Algorithm:**
```
1. Return repository.findByBookingId(bookingId)
```

---

## 7. Controller Layer

### 7.1 EventsController (`controllers/events.controller.ts`)

#### Constructor

```
constructor(service: SettlementService = settlementService)
```

#### Method: processBookingCompleted

**Signature:**
```
processBookingCompleted(req: Request, res: Response, next: NextFunction) → Promise<void>
```

**Algorithm:**
```
1. Extract traceId from req.traceId
2. Extract forceFailure from X-Force-Failure header

3. Try:
   a. Validate request body:
      validation = validateBookingCompletedEvent(req.body)
      If not valid → throw ValidationError(message, errors)

   b. Cast body to BookingCompletedEvent

   c. Process settlement:
      { settlement, isNew } = service.processBookingCompleted(event, traceId, forceFailure)

   d. Determine status code:
      statusCode = isNew ? 201 : 200

   e. Return successResponse(settlement, traceId)

4. Catch GatewayError:
   - Return 502 with GATEWAY_ERROR response

5. Catch other:
   - Pass to next(error) for error handler
```

#### Private Methods

| Method | Purpose |
|--------|---------|
| `successResponse(settlement, traceId)` | Build ApiResponse with SettlementDto |
| `toDto(settlement)` | Map Settlement entity to SettlementDto |

---

### 7.2 SettlementsController (`controllers/settlements.controller.ts`)

#### Constructor

```
constructor(service: SettlementService = settlementService)
```

#### Method: getSettlement

**Signature:**
```
getSettlement(req: Request, res: Response, next: NextFunction) → Promise<void>
```

**Algorithm:**
```
1. Extract traceId from req.traceId
2. Extract bookingId from req.params

3. Try:
   a. settlement = service.getSettlement(bookingId)
   b. If null → throw NotFoundError("Settlement not found for bookingId: ...")
   c. Return 200 with successResponse(settlement, traceId)

4. Catch:
   - Pass to next(error)
```

---

## 8. Middleware

### 8.1 RequestId Middleware (`middlewares/requestId.middleware.ts`)

**Purpose:** Generate or extract trace ID for request correlation

**Extends Express.Request:**
```
declare global {
  namespace Express {
    interface Request {
      traceId: string;
    }
  }
}
```

**Algorithm:**
```
1. traceId = req.headers['x-trace-id'] OR generate uuid v4
2. req.traceId = traceId
3. res.setHeader('X-Trace-Id', traceId)
4. next()
```

### 8.2 Error Handler Middleware (`middlewares/errorHandler.middleware.ts`)

**Purpose:** Catch unhandled errors and return standard error response

**Algorithm:**
```
1. Extract traceId from req (default 'unknown')

2. Log error with message, stack, name

3. If error instanceof AppError:
   - Return error.statusCode with:
     - success: false
     - error: { code: error.code, message, details }
     - meta: { traceId, timestamp }

4. Else (unknown error):
   - Return 500 with:
     - success: false
     - error: { code: INTERNAL_ERROR, message: "An unexpected error occurred" }
     - meta: { traceId, timestamp }
```

---

## 9. Input Validation (`validators/events.validator.ts`)

### 9.1 ValidationResult Interface

| Field | Type | Description |
|-------|------|-------------|
| valid | boolean | Whether validation passed |
| errors | Record<string, string>? | Field → error message map |

### 9.2 validateBookingCompletedEvent Function

**Signature:**
```
validateBookingCompletedEvent(body: unknown) → ValidationResult
```

**Validation Rules:**

| Field | Type | Rules |
|-------|------|-------|
| body | object | Must be non-null object |
| event | string | Required, non-empty, must equal "BookingCompleted" |
| bookingId | string | Required, non-empty |
| userId | string | Required, non-empty |
| scheduledEnd | string | Required, valid ISO8601 date |
| actualEnd | string | Required, valid ISO8601 date |
| preAuthId | string | Required, non-empty |
| includedUnits | integer | Required, >= 0 |
| actualUnits | integer | Required, >= 0 |
| baseFareCents | integer | Required, >= 0 |
| preAuthAmountCents | integer | Required, >= 0 |

**Algorithm:**
```
1. If body is null or not object → return { valid: false, errors: { body: "..." } }

2. For each string field [event, bookingId, userId, scheduledEnd, actualEnd, preAuthId]:
   - If not string or empty → add error

3. If event ≠ "BookingCompleted" → add error

4. For each integer field [includedUnits, actualUnits, baseFareCents, preAuthAmountCents]:
   - If not Number.isInteger() or < 0 → add error

5. For each date field [scheduledEnd, actualEnd]:
   - If string, parse with new Date()
   - If isNaN(date.getTime()) → add error

6. Return { valid: errors.length === 0, errors: errors or undefined }
```

---

## 10. Configuration (`config.ts`)

### 10.1 Config Interface

```
Config {
  port: number
  nodeEnv: string
  db: {
    host, port, database, user, password, maxConnections
  }
  gateway: {
    baseUrl, timeoutMs, maxRetries, initialDelayMs
  }
  logging: {
    level
  }
}
```

### 10.2 Environment Variables

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| PORT | number | 3000 | Server port |
| NODE_ENV | string | development | Environment |
| DB_HOST | string | localhost | Database host |
| DB_PORT | number | 5432 | Database port |
| DB_NAME | string | settlement | Database name |
| DB_USER | string | postgres | Database user |
| DB_PASSWORD | string | postgres | Database password |
| DB_MAX_CONNECTIONS | number | 10 | Connection pool size |
| GATEWAY_URL | string | http://localhost:3001 | Gateway endpoint |
| GATEWAY_TIMEOUT_MS | number | 3000 | Gateway timeout |
| GATEWAY_MAX_RETRIES | number | 3 | Max retry attempts |
| GATEWAY_INITIAL_DELAY_MS | number | 200 | Initial backoff delay |
| LOG_LEVEL | string | info | Logging level |

---

## 11. Payment Gateway Mock (`payment-gateway-mock/src/index.ts`)

### 11.1 Configuration

| Variable | Type | Default | Description |
|----------|-------|---------|-------------|
| PORT | number | 3001 | Server port |
| FAILURE_RATE | float | 0.15 | Random failure probability (15%) |
| MIN_DELAY_MS | number | 500 | Min simulated delay |
| MAX_DELAY_MS | number | 2000 | Max simulated delay |

### 11.2 In-Memory Cache

| Type | Description |
|------|-------------|
| `CaptureResult` | Stored successful/failed result |
| `'processing'` | Marker for in-flight requests |
| `Map<string, CaptureResult \| 'processing'>` | Idempotency cache |

### 11.3 Capture Endpoint: POST /capture

**Algorithm:**
```
1. Extract traceId from X-Trace-Id header (default 'unknown')
2. Extract forceFailure from X-Force-Failure header
3. Parse body: { preAuthId, amountCents, idempotencyKey }
4. Log: "Capture request received"

5. Check cache:
   existing = captures.get(idempotencyKey)
   
   If existing === 'processing':
     - Log warn: "Request already in progress"
     - Return 409 { success: false, error: "...already being processed" }
   
   If existing is CaptureResult:
     - Log: "Returning idempotent response"
     - Return (existing.success ? 200 : 500) with { ...existing, idempotent: true }

6. Mark as processing:
   captures.set(idempotencyKey, 'processing')

7. Simulate delay:
   await randomDelay() // 500-2000ms

8. Determine failure:
   If forceFailure OR random() < FAILURE_RATE:
     - captures.delete(idempotencyKey) // Allow retry
     - Log warn: "Simulated failure"
     - Return 500 { success: false, captureId: '', error: "Internal Server Error" }

9. Success:
   - captureId = "cap_" + uuid().slice(0,8)
   - result = { success: true, captureId, preAuthId, capturedAmountCents, idempotent: false }
   - captures.set(idempotencyKey, result)
   - Log: "Capture successful"
   - Return 200 with result
```

### 11.4 Idempotency Behavior

| Cache State | On New Request | Response |
|-------------|----------------|----------|
| Not in cache | Mark 'processing', process | 200 or 500 (new) |
| 'processing' | Reject immediately | 409 Conflict |
| CaptureResult (success) | Return cached | 200 + idempotent: true |
| CaptureResult (failure) | Return cached | 500 + idempotent: true |

**Note:** Failures are cached in this mock. In production, failures would typically NOT be cached to allow retries.

---

## 12. Error Handling Matrix

### 12.1 Controller Error Handling

| Error Type | Caught In | HTTP Response |
|------------|-----------|---------------|
| ValidationError | EventsController | 400 |
| NotFoundError | ErrorHandler | 404 |
| ConflictError | ErrorHandler | 409 |
| GatewayError | EventsController | 502 |
| Other Error | ErrorHandler | 500 |

### 12.2 Gateway Retry Decisions

| Gateway Response | Retry? | Final Action |
|------------------|--------|--------------|
| 200 Success | No | Complete settlement |
| 409 Conflict | No | Should not happen (idempotency) |
| 500 Error | Yes | Retry with backoff |
| Timeout | Yes | Retry with backoff |
| All retries fail | - | Mark failed, throw GatewayError |

---

## 13. Logging Specification

### 13.1 Log Format (pino)

| Field | Type | Always Present |
|-------|------|----------------|
| level | string | Yes |
| time | number (epoch ms) | Yes |
| traceId | string (UUID) | Yes (when available) |
| msg | string | Yes |
| bookingId | string | When available |
| settlementId | string | When available |
| attempt | number | During retries |
| error | string | On errors |

### 13.2 Log Events by Component

**SettlementService:**
| Event | Level | Fields |
|-------|-------|--------|
| Processing booking completed event | info | traceId, bookingId, userId |
| Settlement already completed | info | traceId, bookingId, settlementId |
| Charge calculated | info | traceId, bookingId, charge breakdown |
| Re-attempting previously failed | info | traceId, bookingId, settlementId |
| Settlement record created | info | traceId, bookingId, settlementId |
| Settlement completed by concurrent request | info | traceId, bookingId, settlementId |
| Settlement in progress by concurrent request | warn | traceId, bookingId |
| Settlement completed successfully | info | traceId, bookingId, settlementId |
| Settlement failed after gateway retries | error | traceId, bookingId, settlementId, error |

**GatewayService:**
| Event | Level | Fields |
|-------|-------|--------|
| Gateway call attempt | info | traceId, attempt, preAuthId, idempotencyKey, forceFailure |
| Gateway response received | info | traceId, attempt, success, idempotent |
| Gateway call failed | warn | traceId, attempt, error |
| Retrying after backoff | info | traceId, delayMs, nextAttempt |
| All gateway retries exhausted | error | traceId, error, totalAttempts |

---

## 14. Test Specifications

### 14.1 Unit Tests: ChargeService

| Test Case | Input | Expected Output |
|-----------|-------|-----------------|
| No overage, on time | units: 150/200, onTime | total = baseFare |
| Overage only | units: 237/200, onTime | overage = 37 × 25 = 925 |
| Late only (1.5 hrs) | units: 200/200, 1.5hr late | lateFee = ceil(1.5) × 1500 = 3000 |
| Both charges | units: 237/200, 1.5hr late | 8500 + 925 + 3000 = 12425 |
| 1 minute late | 1 min late | lateFee = 1 × 1500 (ceiling) |
| Exactly on time | 0 ms late | lateFee = 0 |
| Under usage | units: 100/200 | overage = 0 |

### 14.2 Integration Tests: Idempotency

| Test Case | Action | Expected |
|-----------|--------|----------|
| First request | POST event | 201 Created |
| Duplicate request | Same event (after complete) | 200 OK, same settlementId |
| 10 concurrent requests | Same event | Exactly 1 DB row |
| Failed then retry | Force fail, then normal | Final status = completed |
| Concurrent during processing | Same event while pending | 409 Conflict |

---

## 15. API Specification Summary

### 15.1 Settlement Service Endpoints

| Endpoint | Method | Request | Success | Errors |
|----------|--------|---------|---------|--------|
| /events/booking-completed | POST | BookingCompletedEvent | 201/200 + Settlement | 400, 409, 502 |
| /settlements/{bookingId} | GET | - | 200 + Settlement | 404 |

### 15.2 Payment Gateway Mock Endpoints

| Endpoint | Method | Request | Success | Errors |
|----------|--------|---------|---------|--------|
| /capture | POST | CaptureRequest | 200 + CaptureResponse | 409, 500 |

---

## 16. Docker Configuration Summary

### 16.1 Services

| Service | Image | Port | Depends On |
|---------|-------|------|------------|
| postgres | postgres:15-alpine | 5432 | - |
| payment-gateway | ./payment-gateway-mock | 3001 | - |
| settlement-service | ./settlement-service | 3000 | postgres (healthy), payment-gateway |

### 16.2 Healthchecks

| Service | Check | Interval |
|---------|-------|----------|
| postgres | pg_isready -U postgres | 5s |

### 16.3 Volumes

| Volume | Mount | Purpose |
|--------|-------|---------|
| postgres_data | /var/lib/postgresql/data | Data persistence |
| migrations | /docker-entrypoint-initdb.d | Auto-run migrations |
