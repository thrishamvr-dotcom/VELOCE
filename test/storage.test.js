import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as storage from '../public/js/storage.js';

const { addEntry, getToday, getSettings, saveSettings } = storage;

test('exports exactly the four storage functions', () => {
  assert.deepEqual(Object.keys(storage).sort(), ['addEntry', 'getSettings', 'getToday', 'saveSettings']);
});

test('settings start empty, then save and merge', async () => {
  assert.deepEqual(await getSettings(), {});
  await saveSettings({ name: 'Ravi', language: 'hi', platforms: ['Swiggy', 'Rapido'] });
  await saveSettings({ emergencyContact: '+919876543210' });
  const s = await getSettings();
  assert.equal(s.name, 'Ravi');
  assert.equal(s.language, 'hi');
  assert.deepEqual(s.platforms, ['Swiggy', 'Rapido']);
  assert.equal(s.emergencyContact, '+919876543210');
  assert.ok(s.updatedAt);
});

test('getToday is empty before any entries', async () => {
  assert.deepEqual(await getToday(), { trips: 0, earnings: 0, expenses: 0, net: 0, entries: [] });
});

test('addEntry stores entries and getToday totals them', async () => {
  const saved = await addEntry({ type: 'earning', amount: 45, platform: 'Swiggy', category: 'order', text: 'Swiggy order 45' });
  assert.ok(saved.id);
  assert.equal(saved.platform, 'Swiggy');
  assert.match(saved.day, /^\d{4}-\d{2}-\d{2}$/);

  await addEntry({ type: 'earning', amount: 120, platform: 'Rapido', category: 'ride' });
  await addEntry({ type: 'earning', amount: 20, platform: null, category: 'tip' }); // not a trip
  await addEntry({ type: 'expense', amount: 200, category: 'fuel' });
  await addEntry({ type: 'expense', amount: 60.5, category: 'food' });

  const today = await getToday();
  assert.equal(today.trips, 2);
  assert.equal(today.earnings, 185);
  assert.equal(today.expenses, 260.5);
  assert.equal(today.net, -75.5);
  assert.equal(today.entries.length, 5);
  assert.equal(today.entries[0].amount, 45); // oldest first
});

test('entries from another day are not in today', async () => {
  const before = (await getToday()).entries.length;
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
  await addEntry({ type: 'earning', amount: 999, platform: 'Zomato', ts: yesterday.toISOString() });
  const today = await getToday();
  assert.equal(today.entries.length, before);
  assert.ok(!today.entries.some((e) => e.amount === 999));
  const thatDay = await getToday(yesterday);
  assert.equal(thatDay.earnings, 999);
  assert.equal(thatDay.trips, 1); // default category 'order' counts as a trip
});

test('addEntry rejects bad input', async () => {
  await assert.rejects(addEntry(null), TypeError);
  await assert.rejects(addEntry({ type: 'gift', amount: 10 }), TypeError);
  await assert.rejects(addEntry({ type: 'earning', amount: 0 }), TypeError);
  await assert.rejects(addEntry({ type: 'earning', amount: -5 }), TypeError);
  await assert.rejects(addEntry({ type: 'earning', amount: 'abc' }), TypeError);
  await assert.rejects(addEntry({ type: 'expense', amount: 10, ts: 'not a date' }), TypeError);
});

test('a parser result can be saved directly', async () => {
  const { parseEntry } = await import('../public/js/parser.js');
  const saved = await addEntry(parseEntry('petrol do sau rupaye'));
  assert.equal(saved.type, 'expense');
  assert.equal(saved.amount, 200);
  assert.equal(saved.category, 'fuel');
});

test('saveSettings rejects non-objects', async () => {
  await assert.rejects(saveSettings(null), TypeError);
  await assert.rejects(saveSettings(['a']), TypeError);
});
