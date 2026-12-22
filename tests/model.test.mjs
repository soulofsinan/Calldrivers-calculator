import { test } from 'node:test';
import assert from 'node:assert/strict';
import { money, total, reference, periodBounds, recent, enabled, whatsappReceipt, whatsappLink } from '../model.js';
test('13% of the net, rounded only once', () => {
  assert.equal(money(total([73000, 30000])), '₹120.90');
  assert.equal(total([5000]), 0);
  assert.equal(total([5050]), 7);
  assert.equal(total([5050, 5050]), 13);
  assert.equal(total(Array(20).fill(100000000000)), 259999987000);
});
test('monthly and daily boundaries in India', () => {
  assert.deepEqual(
    periodBounds('2024-02-12', 'month').map((d) => d.toISOString()),
    ['2024-01-31T18:30:00.000Z', '2024-02-29T18:30:00.000Z'],
  );
  assert.equal(periodBounds('2026-12-31', 'day')[1].toISOString(), '2026-12-31T18:30:00.000Z');
});
test('stale GPS, missing GPS and legacy access', () => {
  const fix = { updatedAt: { toMillis: () => 0 } };
  assert.ok(recent(fix, 299999));
  assert.ok(!recent(fix, 300000));
  assert.ok(!recent(undefined));
  assert.deepEqual(['active', 'approved', 'pending', 'blocked', 'unknown'].map(enabled), [
    true,
    true,
    true,
    false,
    false,
  ]);
});

test('shared CD number format', () => {
  assert.equal(reference(1), 'CD00000001');
  assert.equal(reference(2), 'CD00000002');
  assert.equal(reference(13456789), 'CD13456789');
  assert.equal(reference(undefined), '');
});

test('WhatsApp receipt preserves ref and amount for retries', ()=>{
  const expected='_@szinaan · Ref: CD00000003_\n(580 − 50) × 13%\n*TOTAL = ₹68.90*';
  assert.equal(whatsappReceipt([58000], '@szinaan', 3),expected);
  const link=new URL(whatsappLink([58000], 'szinaan', 3));
  assert.equal(link.origin,'https://wa.me');assert.equal(link.searchParams.get('text'),expected);
  assert.equal(whatsappReceipt([73000,30000], 'driver', 1),'_@driver · Ref: CD00000001_\n(730 + 300 − 100) × 13%\n*TOTAL = ₹120.90*');
});
