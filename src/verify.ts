// Fails (exit 1) if any seat was sold twice or money and tickets disagree.
import { loadConfig } from './config.js';
import { createDb } from './db.js';

const db = createDb(loadConfig().databaseUrl, 1);
const one = async (sql: string) => Number((await db.query(sql)).rows[0].n);
const result = {
  seatsSold: await one(`SELECT count(DISTINCT seat_id) n FROM tickets WHERE status='active'`),
  doubleBookedSeats: await one(
    `SELECT count(*) n FROM (SELECT seat_id FROM tickets WHERE status='active'
     GROUP BY seat_id HAVING count(*) > 1) d`),
  paidOrdersWithoutCharge: await one(
    `SELECT count(*) n FROM orders o WHERE status='paid' AND NOT EXISTS
     (SELECT 1 FROM stub_charges c WHERE c.provider_key=o.id::text AND refunded_at IS NULL)`),
  chargesWithoutPaidOrder: await one(
    `SELECT count(*) n FROM stub_charges c WHERE refunded_at IS NULL AND NOT EXISTS
     (SELECT 1 FROM orders o WHERE o.id::text=c.provider_key AND status='paid')`),
};
console.table(result);
await db.end();
if (result.doubleBookedSeats || result.paidOrdersWithoutCharge || result.chargesWithoutPaidOrder) process.exit(1);
