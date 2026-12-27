import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDb } from './db.js';
import { createRedis, HoldStore } from './holdStore.js';
import { PaymentStub } from './payment.js';
import { sweep } from './sweeper.js';

const config = loadConfig();
const db = createDb(config.databaseUrl, config.poolMax);
const redis = createRedis(config.redisUrl);
const payment = new PaymentStub(db, config.paymentMode, config.paymentDelayMs, config.paymentTimeoutMs);
const app = await buildApp({
  db,
  holds: new HoldStore(redis),
  payment,
  leaseMs: config.checkoutLeaseMs,
  holdTtlMs: config.holdTtlMs,
});

const timer = setInterval(() => {
  sweep(db, payment).catch((error) => console.error('sweep:', error.message));
}, 5_000);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    clearInterval(timer);
    await app.close();
    await db.end();
    redis.disconnect();
  });
}

await app.listen({ port: config.port, host: '0.0.0.0', backlog: 4096 });
console.log(`listening on :${config.port}, docs at /docs`);
