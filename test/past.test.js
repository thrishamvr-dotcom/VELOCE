import test from 'node:test';
import assert from 'node:assert/strict';
import { groupTrips, tripTotals, pastT, PAST_LANGS, PAST_WORDS, dayMonth } from '../public/js/past.js';
import { demoEntries } from '../public/js/demo.js';

const e = (day, hour, amount, o = {}) => ({ type: 'earning', category: 'order', amount, day, ts: `${day}T${hour}:00:00.000Z`, ...o });

test('past deliveries: newest first, day totals, no petrol, tips or deleted entries', () => {
  const g = groupTrips([
    e('2026-12-24', '09', 50), e('2026-12-25', '08', 60), e('2026-12-25', '10', 40, { category: 'ride' }),
    e('2026-12-25', '11', 90, { type: 'expense', category: 'petrol' }), e('2026-12-25', '12', 20, { category: 'tip' }),
    e('2026-12-24', '10', 70, { deleted: true }),
  ]);
  assert.deepEqual(g.map((d) => [d.day, d.total, d.trips.map((t) => t.amount)]), [['2026-12-25', 100, [40, 60]], ['2026-12-24', 50, [50]]]);
  assert.deepEqual(tripTotals(g), { n: 3, money: 150 });
});

test('past deliveries: all 10 languages have every line', () => {
  assert.equal(PAST_LANGS.length, 10);
  for (const l of PAST_LANGS) {
    for (let i = 0; i < 20; i += 1) assert.ok(pastT(l, i, { n: 3, a: 'x' }).trim(), `${l} ${i}`);
    assert.equal(new Set(Array.from({ length: 12 }, (_, m) => dayMonth(l, new Date(2026, m, 5)))).size, 12, `${l}: 12 different months`);
    assert.match(pastT(l, 13, { n: 42 }), /42/);
    assert.match(pastT(l, 18, { n: 42, a: '900' }), /42.*900|900.*42/);
    assert.match(pastT(l, 7), PAST_WORDS, `${l}: saying the page title opens it`);
  }
  assert.doesNotMatch('pending deliveries', PAST_WORDS);
});

test('demo trips say where they went', () => {
  assert.ok(demoEntries(new Date(2026, 11, 25, 14)).filter((x) => x.type === 'earning').every((x) => x.place));
});
