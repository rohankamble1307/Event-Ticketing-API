import { Redis } from 'ioredis';

export const createRedis = (url: string): Redis => {
  // Fail fast when Redis is down instead of queueing requests behind a reconnect.
  const redis = new Redis(url, { maxRetriesPerRequest: 1 });
  redis.on('error', (error) => console.error('redis:', error.message));
  return redis;
};

// All seats or none: Redis runs a script atomically, so two overlapping
// requests can never each grab half of the other's seats.
const ACQUIRE = `
local taken = {}
for i, key in ipairs(KEYS) do
  if redis.call('EXISTS', key) == 1 then table.insert(taken, i) end
end
if #taken > 0 then return taken end
for _, key in ipairs(KEYS) do redis.call('SET', key, ARGV[1], 'NX', 'PX', ARGV[2]) end
return {}
`;

// Delete only if the hold is still ours.
const RELEASE = `
for _, key in ipairs(KEYS) do
  if redis.call('GET', key) == ARGV[1] then redis.call('DEL', key) end
end
return 1
`;

// Before charging: every seat must be ours or free (Redis restarted). Extends the hold.
const CONFIRM = `
for _, key in ipairs(KEYS) do
  local owner = redis.call('GET', key)
  if owner and owner ~= ARGV[1] then return 0 end
end
for _, key in ipairs(KEYS) do
  local ttl = math.max(redis.call('PTTL', key), tonumber(ARGV[2]))
  redis.call('SET', key, ARGV[1], 'PX', ttl)
end
return 1
`;

const keys = (eventId: number, seatIds: number[]) =>
  seatIds.map((seat) => `hold:{${eventId}}:${seat}`);

export class HoldStore {
  constructor(private redis: Redis) {}

  /** Returns the seat ids that are already held; empty means we got them all. */
  async acquire(eventId: number, seatIds: number[], orderId: string, ttlMs: number) {
    const k = keys(eventId, seatIds);
    const taken = (await this.redis.eval(ACQUIRE, k.length, ...k, orderId, ttlMs)) as number[];
    return taken.map((index) => seatIds[index - 1]!);
  }

  async release(eventId: number, seatIds: number[], orderId: string): Promise<void> {
    const k = keys(eventId, seatIds);
    await this.redis.eval(RELEASE, k.length, ...k, orderId);
  }

  /** Keep sold seats marked (no expiry) so later buyers are turned away by Redis alone. */
  async markSold(eventId: number, seatIds: number[], orderId: string): Promise<void> {
    const pairs = keys(eventId, seatIds).flatMap((key) => [key, orderId]);
    await this.redis.mset(...pairs);
  }

  async confirm(eventId: number, seatIds: number[], orderId: string, minTtlMs: number) {
    const k = keys(eventId, seatIds);
    return (await this.redis.eval(CONFIRM, k.length, ...k, orderId, minTtlMs)) === 1;
  }
}
