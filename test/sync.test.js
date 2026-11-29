// public/js/sync.js end to end: fake browser storage + the real server on SQLite.
import 'fake-indexeddb/auto';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

let s;
let sync;
let storage;
before(async () => {
  s = await startServer();
  globalThis.location = { href: `${s.base}/` };
  storage = await import('../public/js/storage.js');
  sync = await import('../public/js/sync.js');
});
after(async () => { await s?.stop(); });

test('exports the sync functions', () => {
  assert.deepEqual(Object.keys(sync).sort(),
    ['getToken', 'logout', 'makeReceipt', 'pullProfile', 'pushProfile', 'sendSos', 'setToken', 'syncNow']);
});

test('signed out: everything is a quiet no-op', async () => {
  assert.equal(sync.getToken(), null);
  assert.deepEqual(await sync.syncNow(), { ok: false, reason: 'signed out' });
  assert.deepEqual(await sync.sendSos({ lat: 1, lng: 2 }), { sent: false, reason: 'signed out' });
  assert.equal(await sync.makeReceipt(7), null);
  assert.equal(await sync.pullProfile(), null);
});

test('no backend (e.g. GitHub Pages returns HTML): no-op, no throw', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('<html>404</html>', { status: 404, headers: { 'content-type': 'text/html' } });
  localStorage.setItem('veloce.token', 'x'.repeat(43));
  try {
    const r = await sync.syncNow();
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'no backend');
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    assert.equal((await sync.syncNow()).reason, 'offline');
  } finally {
    globalThis.fetch = realFetch;
    localStorage.removeItem('veloce.token');
  }
});

test('login, push entries + profile, lose the phone, get it all back', async () => {
  const { token, phone } = await s.login();
  await storage.saveSettings({ name: 'Meena', age: 31, lang: 'kn-IN', vehicleNo: 'KA 05 MN 4321',
    insurance: { company: 'Acko', policy: 'X9', expiry: '2027-01-01' }, contacts: [{ name: 'Anil', phone: '+919811122233' }] });
  const a = await storage.addEntry({ type: 'earning', amount: 640, platform: 'Rapido', category: 'ride' });
  const b = await storage.addEntry({ type: 'expense', amount: 90, category: 'fuel' });

  sync.setToken(token);
  assert.equal(sync.getToken(), token);
  assert.deepEqual(await sync.pushProfile(), { ok: true });
  const r = await sync.syncNow();
  assert.equal(r.ok, true);
  assert.equal((await storage.getUnsynced()).length, 0);

  await storage.deleteEntry(b.cid);
  assert.equal((await sync.syncNow()).pushed, 1, 'the delete is pushed');

  const summary = await s.req('GET', '/api/summary?days=1', { token });
  assert.equal(summary.data.total.earned, 640);
  assert.equal(summary.data.total.spent, 0, 'deleted expense not counted');

  const receipt = await sync.makeReceipt(7);
  assert.match(receipt.url, new RegExp(`^${s.base}/r/`));
  assert.equal((await fetch(receipt.url)).status, 200);

  assert.deepEqual(await sync.sendSos({ lat: 12.9, lng: 77.6 }), { sent: false, reason: 'key not set' });

  // New phone: empty storage, same rider logs in again.
  await sync.logout({ keepData: true }); // token gone, data kept (we wipe it ourselves below)
  assert.equal(sync.getToken(), null);
  await storage.clearAll();
  await s.db._run('UPDATE otps SET last_sent_at = ? WHERE phone = ?', ['2000-01-01T00:00:00.000Z', phone]); // skip the 30 s resend wait
  const again = await s.login(phone);
  sync.setToken(again.token);
  const back = await sync.syncNow();
  assert.equal(back.ok, true);
  const rows = await storage.getRange(1);
  assert.deepEqual(rows.map((e) => e.cid), [a.cid], 'live entries restored, deleted one stays hidden');
  const p = await sync.pullProfile();
  assert.equal(p.name, 'Meena');
  const settings = await storage.getSettings();
  assert.equal(settings.vehicleNo, 'KA 05 MN 4321');
  assert.equal(settings.contactPhone, '+919811122233');

  await sync.logout();
  assert.deepEqual(await storage.getSettings(), {}, 'logout wipes this phone');
  assert.equal((await s.req('GET', '/api/profile', { token: again.token })).status, 401, 'session ended on the server');
});
