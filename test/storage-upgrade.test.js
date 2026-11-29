// A phone that already has v1 data (no cid) upgrades to v2 without losing entries.
import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';

function makeV1() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('veloce', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      const store = db.createObjectStore('entries', { keyPath: 'id', autoIncrement: true });
      store.createIndex('day', 'day');
      db.createObjectStore('settings');
      const now = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
      store.add({ type: 'earning', amount: 300, platform: 'Swiggy', category: 'order', text: 'old', ts: now.toISOString(), day });
      store.add({ type: 'expense', amount: 40, platform: null, category: 'food', text: '', ts: now.toISOString(), day });
      req.transaction.objectStore('settings').put({ name: 'Old Rider' }, 'settings');
    };
    req.onsuccess = () => { req.result.close(); resolve(); };
    req.onerror = () => reject(req.error);
  });
}

test('v1 entries survive the upgrade and get cids', async () => {
  await makeV1();
  const storage = await import('../public/js/storage.js');
  const today = await storage.getToday();
  assert.equal(today.earnings, 300);
  assert.equal(today.expenses, 40);
  assert.equal((await storage.getSettings()).name, 'Old Rider');

  const unsynced = await storage.getUnsynced();
  assert.equal(unsynced.length, 2, 'old entries will be uploaded on first sync');
  for (const e of unsynced) {
    assert.match(e.cid, /^[0-9a-f-]{36}$/);
    assert.equal(e.updatedAt, e.ts);
    assert.equal(e.deleted, false);
  }
  assert.notEqual(unsynced[0].cid, unsynced[1].cid);
  const added = await storage.addEntry({ type: 'earning', amount: 1 });
  assert.ok(added.cid);
});
