import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ChapaService } from './chapa.service';
import { assertMockPaymentsAllowed, resolvePaymentMode } from './payment-mode';
import { fromMinor } from '../money';

export interface GatewayRefundResult {
  ok: boolean;
  reference: string | null;
  message: string;
}

/**
 * The one place that decides between Chapa and the local mock (development and tests only).
 * Finance code calls this instead of ChapaService so the mock rules live in one spot.
 */
@Injectable()
export class PaymentGatewayService {
  private readonly logger = new Logger(PaymentGatewayService.name);

  constructor(
    private readonly config: ConfigService,
    readonly chapa: ChapaService,
  ) {}

  isMock(): boolean {
    return (
      resolvePaymentMode({
        NODE_ENV: this.config.get<string>('NODE_ENV'),
        PAYMENTS_MOCK_MODE: this.config.get<string>('PAYMENTS_MOCK_MODE'),
        CHAPA_SECRET_KEY: this.config.get<string>('CHAPA_SECRET_KEY'),
      }) === 'mock'
    );
  }

  /** Throws (503) if a no-payment path is reached in production. */
  assertMockAllowed(): void {
    try {
      assertMockPaymentsAllowed({
        NODE_ENV: this.config.get<string>('NODE_ENV'),
      });
    } catch {
      this.logger.error(
        'CRITICAL: mock payment path reached in production — refusing',
      );
      throw new ServiceUnavailableException(
        'Payment processing is currently unavailable. Please contact support.',
      );
    }
  }

  /** Ask the gateway to refund part or all of a payment. Never throws; failures are returned. */
  async refund(
    txRef: string,
    amountMinor: bigint,
    reason: string,
  ): Promise<GatewayRefundResult> {
    if (this.isMock()) {
      this.assertMockAllowed();
      return {
        ok: true,
        reference: `mock-refund-${txRef}`,
        message: '[Mock] refund accepted',
      };
    }
    try {
      const result = await this.chapa.refundTransaction(
        txRef,
        Number(fromMinor(amountMinor)),
        reason,
      );
      const ok = String(result.status).toLowerCase() === 'success';
      return {
        ok,
        reference: result.data?.reference ?? null,
        message: result.message || result.status,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`Chapa refund failed for ${txRef}: ${message}`);
      return { ok: false, reference: null, message };
    }
  }
}
