import test from 'node:test';
import assert from 'node:assert/strict';
import { demoEntries, demoDeliveries } from '../public/js/demo.js';

test('demo entries are valid, repeatable and never in the future', () => {
  const now = new Date(2026, 11, 25, 14, 0);
  const a = demoEntries(now);
  assert.deepEqual(a, demoEntries(now));
  assert.ok(a.length > 200);
  for (const e of a) {
    assert.ok(e.amount > 0);
    assert.ok(new Date(e.ts) <= now);
    assert.ok(e.type === 'earning' || e.type === 'expense');
  }
});

test('demo still has earnings today just after midnight', () => {
  const now = new Date(2026, 11, 25, 0, 30);
  assert.ok(demoEntries(now).some((e) => e.type === 'earning' && new Date(e.ts).getDate() === 25));
});

test('demo deliveries have no phone numbers to call', () => {
  for (const d of demoDeliveries()) assert.equal(d.phone, '');
});
