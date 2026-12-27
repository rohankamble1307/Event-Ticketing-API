import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify from 'fastify';
import { checkout, type CheckoutDeps } from './checkout.js';
import { createHold } from './holds.js';

export interface AppDeps extends CheckoutDeps {
  holdTtlMs: number;
}

const idParam = { type: 'object', properties: { id: { type: 'integer', minimum: 1 } }, required: ['id'] };
const orderParam = { type: 'object', properties: { id: { type: 'string', format: 'uuid' } }, required: ['id'] };

export async function buildApp(deps: AppDeps) {
  const app = Fastify({ logger: false });
  await app.register(swagger, { openapi: { info: { title: 'Ticketing API', version: '1.0.0' } } });
  await app.register(swaggerUi, { routePrefix: '/docs' });

  app.get('/health', async () => {
    await deps.db.query('SELECT 1');
    return { ok: true };
  });

  app.get<{ Params: { id: number }; Querystring: { limit: number } }>(
    '/events/:id/seats',
    {
      schema: {
        summary: 'Seats that are not sold yet (some may be on hold)',
        params: idParam,
        querystring: {
          type: 'object',
          properties: { limit: { type: 'integer', minimum: 1, maximum: 2000, default: 100 } },
        },
      },
    },
    async (req) => {
      const { rows } = await deps.db.query(
        `SELECT s.id::int, s.section, s.row_label AS row, s.number FROM seats s
         WHERE s.event_id = $1 AND NOT EXISTS
           (SELECT 1 FROM tickets t WHERE t.seat_id = s.id AND t.status = 'active')
         ORDER BY s.id LIMIT $2`,
        [req.params.id, req.query.limit],
      );
      return { seats: rows };
    },
  );

  app.post<{ Params: { id: number }; Body: { seats: number[] } }>(
    '/events/:id/holds',
    {
      schema: {
        summary: 'Hold seats for 10 minutes',
        params: idParam,
        body: {
          type: 'object',
          required: ['seats'],
          properties: {
            seats: { type: 'array', minItems: 1, maxItems: 8, items: { type: 'integer', minimum: 1 } },
          },
        },
      },
    },
    async (req, reply) => {
      const out = await createHold(deps.db, deps.holds, deps.holdTtlMs, req.params.id, req.body.seats);
      return reply.code(out.status).send(out.body);
    },
  );

  app.post<{ Params: { id: string }; Headers: { 'idempotency-key': string } }>(
    '/orders/:id/checkout',
    {
      schema: {
        summary: 'Pay for held seats (safe to retry)',
        params: orderParam,
        headers: {
          type: 'object',
          required: ['idempotency-key'],
          properties: { 'idempotency-key': { type: 'string', minLength: 8, maxLength: 200 } },
        },
      },
    },
    async (req, reply) => {
      const out = await checkout(deps, req.params.id, req.headers['idempotency-key'], req.body);
      return reply.code(out.status).send(out.body);
    },
  );

  app.get<{ Params: { id: string } }>(
    '/orders/:id',
    { schema: { summary: 'Order status', params: orderParam } },
    async (req, reply) => {
      const { rows } = await deps.db.query(
        'SELECT id, status, total_cents AS "totalCents", expires_at AS "expiresAt" FROM orders WHERE id = $1',
        [req.params.id],
      );
      return rows[0] ?? reply.code(404).send({ error: 'order not found' });
    },
  );

  return app;
}
