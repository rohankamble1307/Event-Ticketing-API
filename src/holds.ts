import { randomUUID } from 'node:crypto';
import type { Db } from './db.js';
import type { HoldStore } from './holdStore.js';
import type { Reply } from './types.js';

export async function createHold(
  db: Db,
  holds: HoldStore,
  ttlMs: number,
  eventId: number,
  requested: number[],
): Promise<Reply> {
  const seatIds = [...new Set(requested)].sort((a, b) => a - b);

  // Redis first: a losing buyer is turned away without touching Postgres.
  const orderId = randomUUID();
  let held: number[];
  try {
    held = await holds.acquire(eventId, seatIds, orderId, ttlMs);
  } catch {
    return { status: 503, body: { error: 'seat holds are unavailable, try again' } };
  }
  if (held.length > 0) {
    return { status: 409, body: { error: 'seats taken', seats: held } };
  }

  try {
    const found = await db.query(
      `SELECT e.price_cents FROM seats s JOIN events e ON e.id = s.event_id
       WHERE s.event_id = $1 AND s.id = ANY($2::bigint[])`,
      [eventId, seatIds],
    );
    if (found.rowCount !== seatIds.length) {
      await holds.release(eventId, seatIds, orderId);
      return { status: 404, body: { error: 'unknown event or seat' } };
    }

    const sold = await db.query(
      `SELECT seat_id FROM tickets WHERE status = 'active' AND seat_id = ANY($1::bigint[])`,
      [seatIds],
    );
    if (sold.rowCount) {
      // Redis lost its "sold" marks (restart): put them back.
      const soldIds = sold.rows.map((r) => Number(r.seat_id));
      await holds.release(eventId, seatIds, orderId);
      await holds.markSold(eventId, soldIds, 'sold');
      return { status: 409, body: { error: 'seats taken', seats: soldIds } };
    }

    const total = found.rows[0].price_cents * seatIds.length;
    // One statement, so the order and its seats are saved together.
    const inserted = await db.query(
      `WITH o AS (
         INSERT INTO orders (id, event_id, total_cents, expires_at)
         VALUES ($1, $2, $3, now() + $4 * interval '1 millisecond')
         RETURNING id, expires_at
       ), s AS (
         INSERT INTO order_seats (order_id, seat_id) SELECT o.id, unnest($5::bigint[]) FROM o
       )
       SELECT expires_at FROM o`,
      [orderId, eventId, total, ttlMs, seatIds],
    );
    return {
      status: 201,
      body: { orderId, seats: seatIds, totalCents: total, expiresAt: inserted.rows[0].expires_at },
    };
  } catch (error) {
    await holds.release(eventId, seatIds, orderId).catch(() => {});
    throw error;
  }
}
