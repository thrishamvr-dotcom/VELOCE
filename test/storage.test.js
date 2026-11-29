import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as storage from '../public/js/storage.js';

const { addEntry, getToday, getRange, getSettings, saveSettings, deleteEntry, getUnsynced, markSynced, applyServerChanges, clearAll } = storage;

test('exports exactly the storage functions', () => {
  assert.deepEqual(Object.keys(storage).sort(), ['addEntry', 'applyServerChanges', 'clearAll', 'deleteEntry', 'getRange', 'getSettings', 'getToday', 'getUnsynced', 'markSynced', 'saveSettings']);
});

test('getRange returns entries from the last N local days, sorted by time', async () => {
  // Fixed dates far from "today" so other tests' entries don't interfere.
  const at = (d, h) => new Date(2030, 0, d, h).toISOString(); // Jan d 2030, h:00 local
  await addEntry({ type: 'earning', amount: 15, platform: 'Swiggy', ts: at(15, 18) });
  await addEntry({ type: 'expense', amount: 9, category: 'food', ts: at(9, 13) }); // 7th day back
  await addEntry({ type: 'earning', amount: 14, platform: 'Zomato', ts: at(14, 9) });
  await addEntry({ type: 'earning', amount: 8, platform: 'Rapido', ts: at(8, 10) }); // 8th day back
  await addEntry({ type: 'earning', amount: 1515, platform: 'Swiggy', ts: at(15, 7) }); // earlier the same day
  await addEntry({ type: 'earning', amount: 16, platform: 'Swiggy', ts: at(16, 7) }); // the next day: excluded

  const now = new Date(2030, 0, 15, 21);
  assert.deepEqual((await getRange(1, now)).map((e) => e.amount), [1515, 15]);
  assert.deepEqual((await getRange(7, now)).map((e) => e.amount), [9, 14, 1515, 15]);
  assert.deepEqual((await getRange(8, now)).map((e) => e.amount), [8, 9, 14, 1515, 15]);
  assert.deepEqual((await getRange(2.9, now)).map((e) => e.amount), [14, 1515, 15]); // whole days only
  assert.equal((await getRange(7)).every((e) => e.ts >= new Date(Date.now() - 8 * 864e5).toISOString()), true);
});

test('getRange crosses a month boundary', async () => {
  await addEntry({ type: 'earning', amount: 301, platform: 'Ola', ts: new Date(2030, 2, 30, 12).toISOString() }); // 30 Mar
  await addEntry({ type: 'earning', amount: 402, platform: 'Ola', ts: new Date(2030, 3, 2, 12).toISOString() }); // 2 Apr
  assert.deepEqual((await getRange(5, new Date(2030, 3, 3))).map((e) => e.amount), [301, 402]);
});

test('getRange rejects bad input', async () => {
  for (const bad of [0, -3, 'abc', NaN, undefined]) await assert.rejects(getRange(bad), TypeError, String(bad));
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

test('new entries get a cid, updatedAt and synced:false', async () => {
  const e = await addEntry({ type: 'earning', amount: 77, platform: 'Uber' });
  assert.match(e.cid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.ok(Date.parse(e.updatedAt));
  assert.equal(e.synced, false);
  assert.equal(e.deleted, false);
  assert.ok((await getUnsynced()).some((u) => u.cid === e.cid));
});

test('markSynced, then edits after the send stay unsynced', async () => {
  const a = await addEntry({ type: 'earning', amount: 31 });
  const b = await addEntry({ type: 'earning', amount: 32 });
  assert.equal(await markSynced([a.cid]), 1);
  assert.equal(await markSynced([{ cid: b.cid, updatedAt: '1999-01-01T00:00:00.000Z' }]), 0, 'changed since that version: not marked');
  const left = (await getUnsynced()).map((e) => e.cid);
  assert.ok(!left.includes(a.cid));
  assert.ok(left.includes(b.cid));
  await assert.rejects(markSynced('nope'), TypeError);
});

test('deleteEntry is a soft delete that syncs', async () => {
  const at = new Date(2031, 4, 5, 10).toISOString();
  const e = await addEntry({ type: 'expense', amount: 40, category: 'food', ts: at });
  await markSynced([e.cid]);
  assert.equal(await deleteEntry(e.cid), true);
  assert.equal(await deleteEntry(e.cid), false, 'already deleted');
  assert.equal(await deleteEntry('no-such-cid'), false);
  assert.equal((await getToday(new Date(at))).entries.length, 0, 'hidden from getToday');
  assert.equal((await getRange(1, new Date(at))).length, 0, 'hidden from getRange');
  const u = (await getUnsynced()).find((x) => x.cid === e.cid);
  assert.equal(u.deleted, true, 'still there, waiting to sync the delete');
});

test('applyServerChanges: adds new, newer wins, older loses', async () => {
  const day = '2032-02-02';
  const ts = new Date(2032, 1, 2, 12).toISOString();
  const mine = await addEntry({ type: 'earning', amount: 10, ts });
  const n = await applyServerChanges([
    { cid: 'server-only-1', type: 'earning', amount: 250, platform: 'Ola', category: 'ride', text: '', ts, day, deleted: false, updatedAt: '2032-02-02T12:00:00.000Z' },
    { ...mine, amount: 11, updatedAt: '2000-01-01T00:00:00.000Z' }, // older than ours: ignored
    { cid: 'bad', type: 'gift', amount: 1, ts, day }, // invalid: ignored
  ]);
  assert.equal(n, 1);
  let list = await getRange(1, new Date(ts));
  assert.deepEqual(list.map((e) => e.amount).sort((x, y) => x - y), [10, 250]);
  assert.equal(list.find((e) => e.cid === 'server-only-1').synced, true);

  await applyServerChanges([{ ...mine, amount: 12, updatedAt: '2099-01-01T00:00:00.000Z' }]);
  list = await getRange(1, new Date(ts));
  assert.equal(list.find((e) => e.cid === mine.cid).amount, 12, 'newer server copy replaced ours');
  assert.equal(list.find((e) => e.cid === mine.cid).id, mine.id, 'same local record');

  await applyServerChanges([{ ...mine, amount: 12, deleted: true, updatedAt: '2099-06-01T00:00:00.000Z' }]);
  assert.equal((await getRange(1, new Date(ts))).some((e) => e.cid === mine.cid), false, 'server delete applied');
});

test('clearAll wipes entries and settings', async () => {
  await addEntry({ type: 'earning', amount: 5 });
  await saveSettings({ name: 'Temp' });
  await clearAll();
  assert.deepEqual(await getSettings(), {});
  assert.equal((await getUnsynced()).length, 0);
  assert.equal((await getToday()).entries.length, 0);
});
