import express, { Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import pino from 'pino';

const app = express();
app.use(express.json());

const PORT = parseInt(process.env.PORT || '3001', 10);
const FAILURE_RATE = parseFloat(process.env.FAILURE_RATE || '0.15');
const MIN_DELAY_MS = parseInt(process.env.MIN_DELAY_MS || '500', 10);
const MAX_DELAY_MS = parseInt(process.env.MAX_DELAY_MS || '2000', 10);

function randomDelay(): Promise<void> {
  const delay = MIN_DELAY_MS + Math.random() * (MAX_DELAY_MS - MIN_DELAY_MS);
  return new Promise(resolve => setTimeout(resolve, delay));
}

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  transport:
    process.env.NODE_ENV === 'development'
      ? {
          target: 'pino-pretty',
          options: { colorize: true, translateTime: 'SYS:standard', ignore: 'pid,hostname' },
        }
      : undefined,
  base: { service: 'payment-gateway-mock' },
});

interface CaptureRequest {
  preAuthId: string;
  amountCents: number;
  idempotencyKey: string;
}

interface CaptureResult {
  success: boolean;
  captureId: string;
  preAuthId: string;
  capturedAmountCents: number;
  idempotent: boolean;
  error?: string;
}

type CacheEntry = CaptureResult | 'processing';

const captures = new Map<string, CacheEntry>();

app.post('/capture', async (req: Request, res: Response) => {
  const traceId = (req.headers['x-trace-id'] as string) || 'unknown';
  const forceFailure = req.headers['x-force-failure'] === 'true';
  const { preAuthId, amountCents, idempotencyKey } = req.body as CaptureRequest;

  logger.info({ traceId, idempotencyKey, preAuthId, amountCents }, 'Capture request received');

  // Check cache BEFORE processing
  const existing = captures.get(idempotencyKey);

  if (existing === 'processing') {
    // Another request is currently processing this key
    logger.warn({ traceId, idempotencyKey }, 'Request already in progress');
    return res.status(409).json({
      success: false,
      error: 'Request with this idempotency key is already being processed',
      idempotent: false,
    });
  }

  if (existing && typeof existing === 'object') {
    // Completed result exists - replay it
    logger.info({ traceId, idempotencyKey, captureId: existing.captureId }, 'Returning idempotent response');
    const statusCode = existing.success ? 200 : 500;
    return res.status(statusCode).json({ ...existing, idempotent: true });
  }

  // Mark as processing to prevent concurrent duplicates
  captures.set(idempotencyKey, 'processing');

  // Simulate realistic payment processing delay (500ms - 2000ms)
  await randomDelay();

  if (forceFailure || Math.random() < FAILURE_RATE) {
    // Remove processing state on failure (allow retry)
    captures.delete(idempotencyKey);

    const result: CaptureResult = {
      success: false,
      captureId: '',
      preAuthId,
      capturedAmountCents: 0,
      idempotent: false,
      error: 'Internal Server Error',
    };

    logger.warn({ traceId, idempotencyKey, forced: forceFailure }, 'Simulated failure');

    return res.status(500).json(result);
  }

  const captureId = `cap_${uuidv4().slice(0, 8)}`;
  const result: CaptureResult = {
    success: true,
    captureId,
    preAuthId,
    capturedAmountCents: amountCents,
    idempotent: false,
  };

  captures.set(idempotencyKey, result);

  logger.info({ traceId, idempotencyKey, captureId, amountCents }, 'Capture successful');

  return res.status(200).json(result);
});

app.listen(PORT, () => {
  logger.info({ port: PORT, failureRate: FAILURE_RATE }, 'Payment gateway mock started');
});
