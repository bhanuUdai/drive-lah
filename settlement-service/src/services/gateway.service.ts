import { config } from '../config';
import { logger } from '../utils/logger';
import { GatewayError } from '../utils/errors';
import { CaptureRequest, CaptureResponse } from '../types/gateway.types';

interface GatewayServiceConfig {
  baseUrl: string;
  timeoutMs: number;
  maxRetries: number;
  initialDelayMs: number;
}

export class GatewayService {
  private config: GatewayServiceConfig;

  constructor(gatewayConfig?: Partial<GatewayServiceConfig>) {
    this.config = {
      baseUrl: gatewayConfig?.baseUrl || config.gateway.baseUrl,
      timeoutMs: gatewayConfig?.timeoutMs || config.gateway.timeoutMs,
      maxRetries: gatewayConfig?.maxRetries || config.gateway.maxRetries,
      initialDelayMs: gatewayConfig?.initialDelayMs || config.gateway.initialDelayMs,
    };
  }

  async capture(request: CaptureRequest, traceId: string, forceFailure: boolean = false): Promise<CaptureResponse> {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= this.config.maxRetries; attempt++) {
      try {
        logger.info(
          { traceId, attempt, preAuthId: request.preAuthId, idempotencyKey: request.idempotencyKey, forceFailure },
          'Gateway call attempt'
        );

        const response = await this.makeRequest(request, traceId, forceFailure);

        logger.info(
          { traceId, attempt, success: response.success, idempotent: response.idempotent },
          'Gateway response received'
        );

        return response;
      } catch (error) {
        lastError = error as Error;
        logger.warn(
          { traceId, attempt, error: lastError.message },
          'Gateway call failed'
        );

        if (attempt < this.config.maxRetries) {
          const delay = this.calculateBackoff(attempt);
          logger.info({ traceId, delayMs: delay, nextAttempt: attempt + 1 }, 'Retrying after backoff');
          await this.sleep(delay);
        }
      }
    }

    logger.error(
      { traceId, error: lastError?.message, totalAttempts: this.config.maxRetries + 1 },
      'All gateway retries exhausted'
    );

    throw new GatewayError('Payment capture failed after all retries', {
      lastError: lastError?.message,
    });
  }

  private calculateBackoff(attempt: number): number {
    const exponential = this.config.initialDelayMs * Math.pow(2, attempt);
    const jitter = Math.random() * exponential;
    return Math.floor(exponential + jitter);
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private async makeRequest(request: CaptureRequest, traceId: string, forceFailure: boolean = false): Promise<CaptureResponse> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.config.timeoutMs);

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Trace-Id': traceId,
    };
    if (forceFailure) {
      headers['X-Force-Failure'] = 'true';
    }

    try {
      const response = await fetch(`${this.config.baseUrl}/capture`, {
        method: 'POST',
        headers,
        body: JSON.stringify(request),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      const data = (await response.json()) as CaptureResponse;

      if (!response.ok) {
        throw new Error(data.error || `Gateway returned ${response.status}`);
      }

      return data;
    } catch (error) {
      clearTimeout(timeoutId);

      if ((error as Error).name === 'AbortError') {
        throw new Error('Gateway request timed out');
      }

      throw error;
    }
  }
}

export const gatewayService = new GatewayService();
