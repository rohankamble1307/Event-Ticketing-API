import type { Db } from './db.js';
import type { PaymentStub } from './payment.js';

/** Expire stale orders, then refund any money taken for orders that will never get tickets. */
export async function sweep(db: Db, payment: PaymentStub): Promise<void> {
  await db.query(
    `UPDATE orders SET status = 'expired'
     WHERE status = 'pending' AND expires_at < now()
       AND (checkout_locked_until IS NULL OR checkout_locked_until < now())`,
  );
  const orphaned = await db.query(
    `SELECT c.provider_key FROM stub_charges c
     JOIN orders o ON o.id::text = c.provider_key
     WHERE o.status IN ('expired', 'failed') AND c.refunded_at IS NULL`,
  );
  for (const row of orphaned.rows) await payment.refund(row.provider_key);
}
