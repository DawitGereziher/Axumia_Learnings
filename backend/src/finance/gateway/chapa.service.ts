import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';

const TIMEOUT_MS = 15_000;

export interface ChapaInitResponse {
  status: string;
  message: string;
  data: { checkout_url: string; tx_ref: string };
}

/**
 * ChapaService — wraps the Chapa payment gateway API.
 * Chapa handles Telebirr, CBE Birr, HelloCash, and cards under one integration.
 * Docs: https://developer.chapa.co
 */
@Injectable()
export class ChapaService {
  private readonly logger = new Logger(ChapaService.name);
  private readonly baseUrl: string;
  private readonly secretKey: string;

  constructor(private config: ConfigService) {
    this.baseUrl = config.get('CHAPA_BASE_URL') || 'https://api.chapa.co/v1';
    this.secretKey = config.get('CHAPA_SECRET_KEY') || '';
  }

  /** Initiate a Chapa checkout. Returns the URL to redirect the user to. */
  async initiatePayment(dto: {
    amount: number;
    currency?: string;
    email: string;
    first_name: string;
    last_name: string;
    tx_ref: string; // Your unique transaction reference
    callback_url: string; // Where Chapa POSTs after payment
    return_url: string; // Where to redirect the browser after payment
    description?: string;
  }): Promise<ChapaInitResponse> {
    const body = {
      amount: dto.amount.toString(),
      currency: dto.currency || 'ETB',
      email: dto.email,
      first_name: dto.first_name,
      last_name: dto.last_name,
      tx_ref: dto.tx_ref,
      callback_url: dto.callback_url,
      return_url: dto.return_url,
      description: dto.description || 'Axumia Learning payment',
    };

    const res = await fetch(`${this.baseUrl}/transaction/initialize`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.secretKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const err = await res.text();
      this.logger.error(`Chapa initiate failed: ${err}`);
      throw new Error(`Chapa payment initiation failed: ${res.status}`);
    }

    return res.json() as Promise<ChapaInitResponse>;
  }

  /** Verify a transaction by tx_ref — call this inside your webhook handler */
  async verifyTransaction(
    txRef: string,
  ): Promise<{ status: string; data: any }> {
    const res = await fetch(
      `${this.baseUrl}/transaction/verify/${encodeURIComponent(txRef)}`,
      {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { Authorization: `Bearer ${this.secretKey}` },
      },
    );
    if (!res.ok) throw new Error(`Chapa verify failed: ${res.status}`);
    return res.json();
  }

  /**
   * Refund a transaction via Chapa's refund API.
   * `amount` is optional — omitting it issues a full refund.
   * Returns the Chapa API response (status + message).
   */
  async refundTransaction(
    txRef: string,
    amount?: number,
    reason = 'Customer requested refund',
  ): Promise<{
    status: string;
    message: string;
    data?: { reference?: string };
  }> {
    const body: Record<string, any> = { tx_ref: txRef, reason };
    if (amount !== undefined) body.amount = amount.toString();

    const res = await fetch(`${this.baseUrl}/refund`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.secretKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const err = await res.text();
      this.logger.error(`Chapa refund failed for ${txRef}: ${err}`);
      throw new Error(`Chapa refund failed: ${res.status}`);
    }
    return res.json();
  }

  /**
   * Webhook authenticity: only `x-chapa-signature` = HMAC-SHA256(raw body, secret) is accepted.
   * Chapa's other header (`chapa-signature`, an HMAC of the secret itself) is the same value on
   * every request, so anyone who sees it once could replay it forever; it is not accepted.
   * The payment is re-verified with Chapa's API before anything is settled in any case.
   */
  verifyWebhookSignature(payload: string | Buffer, signature: string): boolean {
    const secret =
      this.config.get<string>('CHAPA_WEBHOOK_SECRET') ||
      this.config.get<string>('CHAPA_SECRET_KEY') ||
      this.secretKey;

    if (!secret) {
      this.logger.error(
        'Neither CHAPA_WEBHOOK_SECRET nor CHAPA_SECRET_KEY is configured. Webhook verification failed.',
      );
      return false;
    }
    if (!signature) {
      this.logger.warn('Webhook received with missing signature header');
      return false;
    }

    const expected = Buffer.from(
      createHmac('sha256', secret).update(payload).digest('hex'),
      'utf8',
    );
    const given = Buffer.from(signature.trim().toLowerCase(), 'utf8');
    if (expected.length === given.length && timingSafeEqual(expected, given)) {
      return true;
    }

    // Local development with a placeholder secret only (never in production or staging).
    const env = this.config.get<string>('NODE_ENV');
    if (
      (env === 'development' || env === 'test') &&
      (secret.includes('mock') || secret.includes('change-me'))
    ) {
      this.logger.debug(
        '[Dev-Mock] Permitting webhook verification in mock mode',
      );
      return true;
    }
    return false;
  }
}
