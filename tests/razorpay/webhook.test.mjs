// node --test tests/razorpay/webhook.test.mjs   (Node 22.18 or newer)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { handle } from '../../supabase/functions/razorpay-webhook/handler.ts';

const SECRET = 'test-secret', USER = '11111111-2222-3333-4444-555555555555';
const PAID = Date.UTC(2026, 11, 25) / 1000;
const sign = (raw, secret = SECRET) => createHmac('sha256', secret).update(raw).digest('hex');
const message = (over = {}, event = 'payment.captured') => ({ event, payload: { payment: { entity: {
  order_id: 'order_1', status: 'captured', currency: 'INR', amount: 15000, created_at: PAID, notes: { userId: USER, plan: 'monthly' }, ...over } } } });
function shop(row = null) {
  const s = { row, saves: 0, get: async () => s.row, save: async r => { s.row = r; s.saves++; } };
  return s;
}
async function send(msg, store, { signature, secret = SECRET, method = 'POST' } = {}) {
  const raw = typeof msg === 'string' ? msg : JSON.stringify(msg);
  const sig = signature === undefined ? sign(raw) : signature;
  const res = await handle(new Request('https://x.test/', { method, headers: sig === null ? {} : { 'x-razorpay-signature': sig }, body: method === 'POST' ? raw : undefined }), secret, store);
  return { code: res.status, ...(await res.json()) };
}

test('fake messages never give a plan', async () => {
  const raw = JSON.stringify(message());
  for (const signature of [null, '', 'abc', '0'.repeat(64), sign(raw, 'wrong-secret'), sign(raw + ' '), 'zz'.repeat(32)]) {
    const s = shop();
    assert.equal((await send(raw, s, { signature })).code, 401, String(signature));
    assert.equal(s.saves, 0);
  }
});
test('a changed message is refused even with a real signature', async () => {
  const s = shop();
  const r = await send(message({ amount: 149900 }), s, { signature: sign(JSON.stringify(message())) });
  assert.equal(r.code, 401); assert.equal(s.saves, 0);
});
test('nothing is accepted while the secret is missing', async () => {
  for (const secret of [undefined, '']) { const s = shop(); assert.equal((await handle(new Request('https://x.test/', { method: 'POST', body: '{}' }), secret, s)).status, 500); assert.equal(s.saves, 0); }
});
test('real payments give the plan that was paid for', async () => {
  let s = shop(); assert.equal((await send(message(), s)).status, 'success');
  assert.deepEqual([s.row.user_id, s.row.plan_type, s.row.status, s.row.expires_at.slice(0, 10), s.row.razorpay_order_id], [USER, 'monthly', 'active', '2027-01-25', 'order_1']);
  s = shop(); await send(message({ amount: 149900, notes: { userId: USER, plan: 'annual' } }), s);
  assert.deepEqual([s.row.plan_type, s.row.expires_at.slice(0, 10)], ['yearly', '2027-12-25']);
});
test('paying the monthly price but asking for a year gives a month', async () => {
  const s = shop(); await send(message({ notes: { userId: USER, plan: 'annual' } }), s);
  assert.deepEqual([s.row.plan_type, s.row.expires_at.slice(0, 10)], ['monthly', '2027-01-25']);
});
test('the same payment reported twice counts once', async () => {
  const s = shop(); await send(message(), s); const first = s.row.expires_at;
  assert.equal((await send(message(), s)).status, 'already recorded');
  await send({ ...message(), event: 'order.paid' }, s);
  assert.equal(s.saves, 1); assert.equal(s.row.expires_at, first);
});
test('renewing works and a running plan is never shortened', async () => {
  let s = shop({ plan_type: 'monthly', status: 'active', expires_at: '2026-12-27T00:00:00Z', razorpay_order_id: 'order_0' });
  await send(message(), s); assert.equal(s.row.expires_at.slice(0, 10), '2027-01-25');
  s = shop({ plan_type: 'yearly', status: 'active', expires_at: '2027-06-01T00:00:00Z', razorpay_order_id: 'order_0' });
  await send(message(), s); assert.equal(s.row.expires_at.slice(0, 10), '2027-06-01');
});
test('signed messages that are not a plan payment change nothing', async () => {
  for (const m of [message({}, 'payment.failed'), message({ status: 'authorized' }), message({ amount: 100 }), message({ amount: 'constructor' }), message({ currency: 'USD' }), message({ order_id: null }), message({ notes: {} }), message({ notes: { userId: 'someone@example.com' } }), message({ notes: [] }), { event: 'order.paid', payload: {} }, 'not json', 'null']) {
    const s = shop(); const r = await send(m, s); assert.equal(r.code, 200, JSON.stringify(m)); assert.equal(r.status, 'ignored'); assert.equal(s.saves, 0);
  }
  assert.equal((await send('', shop(), { method: 'GET' })).code, 405);
});
test('a database problem asks Razorpay to try again', async () => {
  const s = shop(); s.save = async () => { throw new Error('down'); };
  assert.equal((await send(message(), s)).code, 500);
});
