const num = (name: string, fallback: number): number => {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${name} must be a number, got "${raw}"`);
  return value;
};

export type PaymentMode = 'ok' | 'timeout' | 'down' | 'decline';

export const loadConfig = () => ({
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://app:app@localhost:5432/tickets',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  port: num('PORT', 3000),
  poolMax: num('PG_POOL_MAX', 10),
  holdTtlMs: num('HOLD_TTL_MS', 600_000),
  checkoutLeaseMs: num('CHECKOUT_LEASE_MS', 30_000),
  paymentTimeoutMs: num('PAYMENT_TIMEOUT_MS', 2_000),
  paymentDelayMs: num('PAYMENT_DELAY_MS', 20),
  paymentMode: (process.env.PAYMENT_MODE ?? 'ok') as PaymentMode,
});

export type Config = ReturnType<typeof loadConfig>;
