// 1,000 buyers fight over the same 50 seats for 30 seconds.
import http from 'k6/http';
import { Counter, Rate, Trend } from 'k6/metrics';

const API = __ENV.API || 'http://localhost:3000';
const H = { 'Content-Type': 'application/json' };
const holdMs = new Trend('hold_ms', true);
const checkoutMs = new Trend('checkout_ms', true);
const bought = new Counter('orders_paid');
const unexpected = new Rate('unexpected_errors');

// 409 means "someone else got the seat": correct behaviour, not an error.
http.setResponseCallback(http.expectedStatuses(200, 201, 409));

export const options = {
  vus: 1000,
  duration: '30s',
  summaryTrendStats: ['med', 'p(95)', 'max', 'count'],
  thresholds: { unexpected_errors: ['rate<0.01'] },
};

export default function () {
  const seat = 1 + Math.floor(Math.random() * 50);
  const hold = http.post(`${API}/events/1/holds`, JSON.stringify({ seats: [seat] }), { headers: H });
  holdMs.add(hold.timings.duration);
  unexpected.add(![201, 409].includes(hold.status));
  if (hold.status !== 201) return;
  const orderId = hold.json('orderId');
  const res = http.post(`${API}/orders/${orderId}/checkout`, '{}', {
    headers: { ...H, 'Idempotency-Key': `buy-${orderId}` },
  });
  checkoutMs.add(res.timings.duration);
  unexpected.add(res.status !== 200);
  if (res.status === 200) bought.add(1);
}
