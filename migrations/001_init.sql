-- Up Migration
CREATE TABLE events (
  id           BIGSERIAL PRIMARY KEY,
  name         TEXT NOT NULL,
  price_cents  INTEGER NOT NULL CHECK (price_cents >= 0)
);

CREATE TABLE seats (
  id        BIGSERIAL PRIMARY KEY,
  event_id  BIGINT NOT NULL REFERENCES events(id),
  section   TEXT NOT NULL,
  row_label TEXT NOT NULL,
  number    INTEGER NOT NULL,
  UNIQUE (event_id, section, row_label, number)
);

CREATE TABLE orders (
  id                    UUID PRIMARY KEY,
  event_id              BIGINT NOT NULL REFERENCES events(id),
  status                TEXT NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'paid', 'expired', 'failed')),
  total_cents           INTEGER NOT NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at            TIMESTAMPTZ NOT NULL,
  -- lease: only one checkout may talk to the payment provider at a time
  checkout_token        UUID,
  checkout_locked_until TIMESTAMPTZ
);
CREATE INDEX orders_pending_expiry ON orders (expires_at) WHERE status = 'pending';

CREATE TABLE order_seats (
  order_id UUID NOT NULL REFERENCES orders(id),
  seat_id  BIGINT NOT NULL REFERENCES seats(id),
  PRIMARY KEY (order_id, seat_id)
);

CREATE TABLE tickets (
  id       BIGSERIAL PRIMARY KEY,
  order_id UUID NOT NULL REFERENCES orders(id),
  seat_id  BIGINT NOT NULL REFERENCES seats(id),
  status   TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'refunded'))
);
-- The final guarantee: one active ticket per seat, enforced by Postgres.
CREATE UNIQUE INDEX one_active_ticket_per_seat ON tickets (seat_id) WHERE status = 'active';

CREATE TABLE idempotency_keys (
  key             TEXT PRIMARY KEY,
  order_id        UUID NOT NULL REFERENCES orders(id),
  request_hash    TEXT NOT NULL,
  response_status INTEGER,
  response_body   JSONB,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Stands in for the payment provider's own ledger (a real one lives outside this DB).
CREATE TABLE stub_charges (
  provider_key TEXT PRIMARY KEY,
  amount_cents INTEGER NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  refunded_at  TIMESTAMPTZ
);

-- Down Migration
DROP TABLE stub_charges, idempotency_keys, tickets, order_seats, orders, seats, events;
