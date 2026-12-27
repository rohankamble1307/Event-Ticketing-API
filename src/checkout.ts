import { createHash, randomUUID } from 'node:crypto';
import { transaction, type Db } from './db.js';
import type { HoldStore } from './holdStore.js';
import { PaymentDeclined, PaymentTimeout, PaymentUnavailable, type PaymentStub } from './payment.js';
import type { Reply } from './types.js';

export interface CheckoutDeps {
  db: Db;
  holds: HoldStore;
  payment: PaymentStub;
  leaseMs: number;
  /** Test hook: simulate a crash after the charge but before saving. */
  afterCharge?: () => Promise<void> | void;
}

const stable = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
};

export async function checkout(
  deps: CheckoutDeps,
  orderId: string,
  key: string,
  body: unknown,
): Promise<Reply> {
  const { db, holds, payment } = deps;
  const hash = createHash('sha256').update(`${orderId}|${stable(body ?? {})}`).digest('hex');

  const exists = await db.query('SELECT 1 FROM orders WHERE id = $1', [orderId]);
  if (!exists.rowCount) return { status: 404, body: { error: 'order not found' } };

  await db.query(
    `INSERT INTO idempotency_keys (key, order_id, request_hash) VALUES ($1, $2, $3)
     ON CONFLICT (key) DO NOTHING`,
    [key, orderId, hash],
  );
  const stored = async () =>
    (await db.query('SELECT * FROM idempotency_keys WHERE key = $1', [key])).rows[0];
  const record = await stored();
  if (record.request_hash !== hash) {
    return { status: 422, body: { error: 'Idempotency-Key was used with a different request' } };
  }
  if (record.response_status) return { status: record.response_status, body: record.response_body };

  const remember = async (reply: Reply): Promise<Reply> => {
    await db.query(
      `UPDATE idempotency_keys SET response_status = $2, response_body = $3
       WHERE key = $1 AND response_status IS NULL`,
      [key, reply.status, JSON.stringify(reply.body)],
    );
    return reply;
  };

  // Claim the order. Only the claim holder may charge.
  const token = randomUUID();
  const claim = await db.query(
    `UPDATE orders
     SET checkout_token = $2, checkout_locked_until = now() + $3 * interval '1 millisecond'
     WHERE id = $1 AND status = 'pending' AND expires_at > now()
       AND (checkout_locked_until IS NULL OR checkout_locked_until < now())
     RETURNING event_id, total_cents`,
    [orderId, token, deps.leaseMs],
  );

  if (!claim.rowCount) {
    const again = await stored();
    if (again.response_status) return { status: again.response_status, body: again.response_body };
    const { rows } = await db.query(
      'SELECT status, checkout_locked_until > now() AS locked FROM orders WHERE id = $1',
      [orderId],
    );
    if (rows[0].status === 'paid') return remember({ status: 409, body: { error: 'order already paid' } });
    if (rows[0].status === 'pending' && rows[0].locked) {
      return { status: 409, body: { error: 'checkout already in progress, retry shortly' } };
    }
    if (rows[0].status === 'pending') {
      // Expire only if it really is past its time and nobody is paying for it.
      const expired = await db.query(
        `UPDATE orders SET status = 'expired'
         WHERE id = $1 AND status = 'pending' AND expires_at <= now()
           AND (checkout_locked_until IS NULL OR checkout_locked_until < now())`,
        [orderId],
      );
      if (!expired.rowCount) {
        return { status: 409, body: { error: 'checkout already in progress, retry shortly' } };
      }
    }
    await payment.refund(orderId);
    return remember({ status: 409, body: { error: 'order expired or failed' } });
  }

  const eventId = Number(claim.rows[0].event_id);
  const amount: number = claim.rows[0].total_cents;
  const releaseLease = () =>
    db.query(
      `UPDATE orders SET checkout_token = NULL, checkout_locked_until = NULL
       WHERE id = $1 AND checkout_token = $2`,
      [orderId, token],
    );

  const fail = async (error: string): Promise<Reply> => {
    const failed = await db.query(
      `UPDATE orders SET status = 'failed' WHERE id = $1 AND checkout_token = $2`,
      [orderId, token],
    );
    // Another checkout took this order over: its charge is not ours to refund.
    if (!failed.rowCount) return { status: 409, body: { error: 'checkout was taken over, retry' } };
    await payment.refund(orderId);
    return remember({ status: 409, body: { error } });
  };

  try {
    const seats = await db.query('SELECT seat_id FROM order_seats WHERE order_id = $1 ORDER BY seat_id', [
      orderId,
    ]);
    const seatIds = seats.rows.map((r) => Number(r.seat_id));

    // Cheap check so we rarely charge and then have to refund.
    const sold = await db.query(
      `SELECT 1 FROM tickets WHERE status = 'active' AND seat_id = ANY($1::bigint[]) LIMIT 1`,
      [seatIds],
    );
    if (sold.rowCount) return await fail('seat already sold');

    let holdOk = true;
    try {
      holdOk = await holds.confirm(eventId, seatIds, orderId, deps.leaseMs);
    } catch {
      // Redis is down. Carry on: Postgres still prevents a double-booking.
    }
    if (!holdOk) return await fail('seat hold was lost');

    // provider key = order id, so every retry of this order is the same charge
    await payment.charge(orderId, amount);
    await deps.afterCharge?.();

    const reply = await transaction(db, async (tx): Promise<Reply> => {
      const locked = await tx.query(
        `SELECT 1 FROM orders WHERE id = $1 AND checkout_token = $2 AND status = 'pending' FOR UPDATE`,
        [orderId, token],
      );
      if (!locked.rowCount) {
        return { status: 409, body: { error: 'checkout was taken over, retry' } };
      }
      const tickets = await tx.query(
        `INSERT INTO tickets (order_id, seat_id) SELECT $1, unnest($2::bigint[]) RETURNING id, seat_id`,
        [orderId, seatIds],
      );
      await tx.query(
        `UPDATE orders SET status = 'paid', checkout_token = NULL, checkout_locked_until = NULL WHERE id = $1`,
        [orderId],
      );
      const paid: Reply = {
        status: 200,
        body: {
          orderId,
          status: 'paid',
          totalCents: amount,
          tickets: tickets.rows.map((t) => ({ id: Number(t.id), seatId: Number(t.seat_id) })),
        },
      };
      // Saved in the same transaction as the tickets: both happen or neither does.
      await tx.query(
        'UPDATE idempotency_keys SET response_status = $2, response_body = $3 WHERE key = $1',
        [key, paid.status, JSON.stringify(paid.body)],
      );
      return paid;
    });

    if (reply.status === 200) await holds.markSold(eventId, seatIds, orderId).catch(() => {});
    return reply;
  } catch (error) {
    if ((error as { constraint?: string }).constraint === 'one_active_ticket_per_seat') {
      return fail('seat already sold');
    }
    await releaseLease();
    if (error instanceof PaymentDeclined) {
      return remember({ status: 402, body: { error: 'payment declined' } });
    }
    // Not stored: the client should retry with the same key.
    if (error instanceof PaymentTimeout) {
      return { status: 504, body: { error: 'payment timed out, retry with the same Idempotency-Key' } };
    }
    if (error instanceof PaymentUnavailable) {
      return { status: 502, body: { error: 'payment provider unavailable, retry later' } };
    }
    throw error;
  }
}
