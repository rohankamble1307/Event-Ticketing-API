# Decisions and tradeoffs

- **Redis is the fast path, Postgres is the guarantee.** Redis can lose holds on restart.
  The unique index then lets one buyer win and the other gets a 409 (and is not left charged).
- **All-or-nothing Lua script instead of one `SET NX` per seat.** No partial holds to clean up.
  Cost: on Redis Cluster all seats of an event share one hash slot.
- **No database transaction open while charging.** A lease on the order stops parallel charges
  without tying up a pool connection. Cost: a crashed checkout blocks retries until the lease ends (30 s).
- **The order id is the provider's idempotency key.** A retry after a timeout or crash
  reuses the same charge. Cost: one order can only ever have one charge.
- **5xx results are not stored against the Idempotency-Key**, so the client can retry. A decline (402)
  is stored; a new attempt needs a new key.
- **Sold seats stay marked in Redis with no expiry.** Much faster rejections. Cost: memory per sold
  seat, and a future refund feature must delete the mark.
- **Why not only `SELECT ... FOR UPDATE`?** It works, but hot seats cause lock waits, and a
  10-minute hold cannot live inside a transaction. (I did not benchmark this alternative.)
