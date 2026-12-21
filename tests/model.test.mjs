import { test } from 'node:test';
import assert from 'node:assert/strict';
import { money, total, reference, periodBounds, recent, enabled } from '../model.js';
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
