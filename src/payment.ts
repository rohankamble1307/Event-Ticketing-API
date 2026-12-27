import { setTimeout as sleep } from 'node:timers/promises';
import type { PaymentMode } from './config.js';
import type { Db } from './db.js';

export class PaymentTimeout extends Error {}
export class PaymentUnavailable extends Error {}
export class PaymentDeclined extends Error {}

/**
 * Fake provider. Like real ones, it takes an idempotency key: charging the
 * same key twice creates one charge.
 */
export class PaymentStub {
  constructor(
    private db: Db,
    public mode: PaymentMode,
    private delayMs: number,
    private timeoutMs: number,
  ) {}

  async charge(providerKey: string, amountCents: number): Promise<void> {
    if (this.mode === 'down') throw new PaymentUnavailable();
    if (this.mode === 'decline') throw new PaymentDeclined();
    await sleep(this.delayMs);
    await this.db.query(
      `INSERT INTO stub_charges (provider_key, amount_cents) VALUES ($1, $2)
       ON CONFLICT (provider_key) DO NOTHING`,
      [providerKey, amountCents],
    );
    // The nasty case: money moved, but the caller never hears back.
    if (this.mode === 'timeout') {
      await sleep(this.timeoutMs);
      throw new PaymentTimeout();
    }
  }

  async refund(providerKey: string): Promise<void> {
    await this.db.query(
      'UPDATE stub_charges SET refunded_at = now() WHERE provider_key = $1 AND refunded_at IS NULL',
      [providerKey],
    );
  }
}
