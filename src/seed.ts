// Seeds one event with a 2,000-seat venue. Pass --reset to wipe all data first.
import { loadConfig } from './config.js';
import { createDb } from './db.js';
import { createRedis } from './holdStore.js';

const config = loadConfig();
const db = createDb(config.databaseUrl, 1);

if (process.argv.includes('--reset')) {
  await db.query(
    'TRUNCATE stub_charges, idempotency_keys, tickets, order_seats, orders, seats, events RESTART IDENTITY',
  );
  const redis = createRedis(config.redisUrl);
  const keys = await redis.keys('hold:*');
  if (keys.length) await redis.del(...keys);
  redis.disconnect();
}

const { rows } = await db.query('SELECT 1 FROM events LIMIT 1');
if (!rows.length) {
  await db.query(`INSERT INTO events (name, price_cents) VALUES ('Popular Show', 5000)`);
  // 4 sections x 20 rows x 25 seats = 2000
  await db.query(
    `INSERT INTO seats (event_id, section, row_label, number)
     SELECT 1, s, chr(64 + r), n
     FROM unnest(ARRAY['A','B','C','D']) s, generate_series(1, 20) r, generate_series(1, 25) n`,
  );
  console.log('seeded event 1 with 2000 seats');
}
await db.end();
