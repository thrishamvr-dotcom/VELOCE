// API tests against the real server (SQLite in a temp folder; TEST_PG=1 runs them on DATABASE_URL).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, istToday } from './helpers.js';

let s;
before(async () => { s = await startServer(); });
after(async () => { await s?.stop(); });

const entry = (over = {}) => ({
  cid: `c-${Math.random().toString(36).slice(2, 12)}`,
  type: 'earning', amount: 100, platform: 'Swiggy', category: 'order', text: 'swiggy 100',
  ts: new Date().toISOString(), day: istToday(), deleted: false, updatedAt: '2026-01-01T00:00:00.000Z',
  ...over,
});

test('health and config still work', async () => {
  const h = await s.req('GET', '/api/health');
  assert.equal(h.status, 200);
  assert.equal(h.data.ok, true);
  assert.equal(h.data.db, process.env.TEST_PG ? 'postgres' : 'sqlite');
  assert.deepEqual((await s.req('GET', '/api/config')).data, {
    sarvam: false,
    ask: false,
    translate: false,
    elevenlabs: false,
    elevenAgent: false,
    ttsProvider: 'browser',
  });
  assert.deepEqual((await s.req('GET', '/api/elevenlabs/session')).data, {
    ok: false,
    configured: false,
    reason: 'not_configured',
  });
  assert.deepEqual((await s.req('POST', '/api/ask', { body: { q: 'hi', lang: 'en' } })).data, { ok: false, reason: 'no_key' });
  assert.equal((await s.req('POST', '/api/tts', { body: { text: 'hi' } })).status, 503);
});

test('OTP demo flow: send, verify, new rider, resend limit', async () => {
  const phone = s.randomPhone();
  const sent = await s.req('POST', '/api/otp/send', { body: { phone } });
  assert.equal(sent.status, 200);
  assert.equal(sent.data.ok, true);
  assert.equal(sent.data.demo, true);
  assert.match(sent.data.code, /^\d{6}$/);

  const again = await s.req('POST', '/api/otp/send', { body: { phone } });
  assert.equal(again.status, 429, 'resend within 30 s is refused');
  assert.equal(again.data.ok, false);

  const ver = await s.req('POST', '/api/otp/verify', { body: { phone, code: sent.data.code } });
  assert.equal(ver.data.ok, true);
  assert.match(ver.data.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(ver.data.profile.phoneMasked, `+91 ${phone.slice(3, 5)}XXXXX${phone.slice(10)}`);
  assert.equal(ver.data.profile.name, '');

  const reuse = await s.req('POST', '/api/otp/verify', { body: { phone, code: sent.data.code } });
  assert.equal(reuse.data.ok, false, 'a code works only once');

  const rows = await s.db._all('SELECT code_hash FROM otps WHERE phone = ?', [phone]);
  assert.notEqual(rows[0].code_hash, sent.data.code, 'only a hash is stored');
  const sess = await s.db._all('SELECT token_hash FROM sessions');
  assert.ok(sess.every((r) => r.token_hash !== ver.data.token), 'only token hashes are stored');

  // Logging in again keeps the same rider.
  await s.db._run('UPDATE otps SET last_sent_at = ? WHERE phone = ?', ['2000-01-01T00:00:00.000Z', phone]);
  const second = await s.login(phone);
  assert.ok(second.token);
  const users = await s.db._all('SELECT COUNT(*) AS n FROM users WHERE phone = ?', [phone]);
  assert.equal(Number(users[0].n), 1);
});

test('OTP rejects bad phones and codes', async () => {
  for (const phone of ['9876543210', '+915876543210', '+9198765', '+91987654321x', 42]) {
    const r = await s.req('POST', '/api/otp/send', { body: { phone } });
    assert.equal(r.status, 400, String(phone));
    assert.equal(r.data.ok, false);
  }
  const r = await s.req('POST', '/api/otp/verify', { body: { phone: s.randomPhone(), code: '12' } });
  assert.equal(r.data.ok, false);
});

test('wrong code counts down, then locks after 5 tries', async () => {
  const phone = s.randomPhone();
  const { data } = await s.req('POST', '/api/otp/send', { body: { phone } });
  const wrong = data.code === '000000' ? '111111' : '000000';
  for (let i = 1; i <= 5; i++) {
    const r = await s.req('POST', '/api/otp/verify', { body: { phone, code: wrong } });
    assert.equal(r.data.ok, false);
    if (i === 1) assert.match(r.data.error, /4 tries left/);
  }
  const right = await s.req('POST', '/api/otp/verify', { body: { phone, code: data.code } });
  assert.equal(right.data.ok, false, 'even the right code fails after 5 wrong tries');
  assert.match(right.data.error, /Too many/);
});

test('expired code is refused', async () => {
  const phone = s.randomPhone();
  const { data } = await s.req('POST', '/api/otp/send', { body: { phone } });
  await s.db._run('UPDATE otps SET expires_at = ? WHERE phone = ?', [new Date(Date.now() - 1000).toISOString(), phone]);
  const r = await s.req('POST', '/api/otp/verify', { body: { phone, code: data.code } });
  assert.equal(r.data.ok, false);
  assert.match(r.data.error, /expired/);
});

test('5 sends per phone per hour', async () => {
  const phone = s.randomPhone();
  for (let i = 0; i < 5; i++) {
    const r = await s.req('POST', '/api/otp/send', { body: { phone } });
    assert.equal(r.data.ok, true, `send ${i + 1}`);
    await s.db._run('UPDATE otps SET last_sent_at = ? WHERE phone = ?', ['2000-01-01T00:00:00.000Z', phone]); // skip the 30 s wait
  }
  const r = await s.req('POST', '/api/otp/send', { body: { phone } });
  assert.equal(r.status, 429);
  assert.match(r.data.error, /hour/);
});

test('per-IP limit on OTP sends', async () => {
  let last;
  for (let i = 0; i < 21; i++) last = await s.req('POST', '/api/otp/send', { body: { phone: s.randomPhone() }, ip: '10.9.9.9' });
  assert.equal(last.status, 429);
});

test('data routes need a token (401 JSON)', async () => {
  const routes = [['GET', '/api/profile'], ['PUT', '/api/profile'], ['POST', '/api/entries/sync'], ['GET', '/api/summary'],
    ['POST', '/api/receipt'], ['POST', '/api/sos'], ['DELETE', '/api/account'], ['DELETE', '/api/session']];
  for (const [m, url] of routes) {
    const r = await s.req(m, url, { body: m === 'GET' ? undefined : {} });
    assert.equal(r.status, 401, `${m} ${url}`);
    assert.equal(typeof r.data.error, 'string');
    const bad = await s.req(m, url, { body: m === 'GET' ? undefined : {}, token: 'x'.repeat(43) });
    assert.equal(bad.status, 401, `${m} ${url} with a made-up token`);
  }
});

test('profile save, read and validation', async () => {
  const { token } = await s.login();
  const p = { name: 'Ravi Kumar', age: 27, lang: 'hi-IN', vehicleNo: 'KA 01 AB 1234',
    insurance: { company: 'Acko', policy: 'P1', expiry: '2027-03-01' },
    contacts: [{ name: 'Amma', phone: '+919876543210' }, { name: 'Raju', phone: '9123456789' }] };
  const put = await s.req('PUT', '/api/profile', { token, body: p });
  assert.equal(put.status, 200);
  const got = (await s.req('GET', '/api/profile', { token })).data.profile;
  assert.equal(got.name, 'Ravi Kumar');
  assert.equal(got.age, 27);
  assert.equal(got.vehicleNo, 'KA 01 AB 1234');
  assert.deepEqual(got.insurance, p.insurance);
  assert.deepEqual(got.contacts[1], { name: 'Raju', phone: '+919123456789' });

  await s.req('PUT', '/api/profile', { token, body: { lang: 'ta-IN' } }); // partial update keeps the rest
  const after2 = (await s.req('GET', '/api/profile', { token })).data.profile;
  assert.equal(after2.lang, 'ta-IN');
  assert.equal(after2.name, 'Ravi Kumar');

  for (const bad of [{ name: 'x'.repeat(61) }, { contacts: [1, 2, 3].map(() => ({ name: 'a', phone: '+919876543210' })) },
    { contacts: [{ name: 'a', phone: '+15551234567' }] }, { age: 7 }, { insurance: 'yes' }]) {
    const r = await s.req('PUT', '/api/profile', { token, body: bad });
    assert.equal(r.status, 400, JSON.stringify(bad).slice(0, 60));
    assert.equal(typeof r.data.error, 'string');
  }
});

test('entry sync: upsert, last write wins, soft delete, pulls changes', async () => {
  const { token } = await s.login();
  const a = entry({ amount: 120 });
  const b = entry({ type: 'expense', amount: 50, category: 'fuel', platform: null });

  const first = await s.req('POST', '/api/entries/sync', { token, body: { entries: [a, b] } });
  assert.equal(first.status, 200);
  assert.equal(first.data.ok, true);
  assert.equal(first.data.accepted, 2);
  assert.deepEqual(first.data.changes, [], 'what we just sent is not echoed back');
  const since = first.data.serverTime;

  // Same cid again with an older updatedAt: ignored.
  await s.req('POST', '/api/entries/sync', { token, body: { entries: [{ ...a, amount: 999, updatedAt: '2025-01-01T00:00:00.000Z' }] } });
  // Newer updatedAt: wins.
  await s.req('POST', '/api/entries/sync', { token, body: { entries: [{ ...b, amount: 60, updatedAt: '2026-02-01T00:00:00.000Z' }] } });
  // Soft delete of a.
  await s.req('POST', '/api/entries/sync', { token, body: { entries: [{ ...a, deleted: true, updatedAt: '2026-03-01T00:00:00.000Z' }] } });

  // A second phone (no since) pulls everything.
  const fresh = await s.req('POST', '/api/entries/sync', { token, body: { entries: [] } });
  const byCid = Object.fromEntries(fresh.data.changes.map((e) => [e.cid, e]));
  assert.equal(byCid[a.cid].amount, 120, 'older write did not overwrite');
  assert.equal(byCid[a.cid].deleted, true);
  assert.equal(byCid[b.cid].amount, 60, 'newer write won');
  assert.equal(byCid[b.cid].updatedAt, '2026-02-01T00:00:00.000Z');

  // Since the first sync: both changed.
  const inc = await s.req('POST', '/api/entries/sync', { token, body: { entries: [], since } });
  assert.deepEqual(inc.data.changes.map((e) => e.cid).sort(), [a.cid, b.cid].sort());

  // Invalid entries are reported, valid ones in the same call still saved.
  const mixed = await s.req('POST', '/api/entries/sync', { token, body: { entries: [entry({ amount: -5, cid: 'bad-amount-1' }), entry()] } });
  assert.equal(mixed.data.accepted, 1);
  assert.deepEqual(mixed.data.rejected, ['bad-amount-1']);

  const tooMany = await s.req('POST', '/api/entries/sync', { token, body: { entries: Array.from({ length: 501 }, () => ({})) } });
  assert.equal(tooMany.status, 413);

  // Riders can't see each other's entries.
  const other = await s.login();
  const theirs = await s.req('POST', '/api/entries/sync', { token: other.token, body: { entries: [] } });
  assert.deepEqual(theirs.data.changes, []);
});

test('summary totals by day, deleted entries excluded', async () => {
  const { token } = await s.login();
  const today = istToday();
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 864e5).toISOString().slice(0, 10);
  await s.req('POST', '/api/entries/sync', { token, body: { entries: [
    entry({ amount: 200 }), entry({ amount: 150.5, category: 'ride' }), entry({ amount: 30, category: 'tip' }),
    entry({ type: 'expense', amount: 80, category: 'fuel' }),
    entry({ amount: 500, deleted: true }),
    entry({ amount: 400, day: yesterday }),
    entry({ amount: 1000, day: '2020-01-01' }), // outside the range
  ] } });

  const r = await s.req('GET', '/api/summary?days=7', { token });
  assert.equal(r.status, 200);
  assert.equal(r.data.days.length, 7);
  assert.equal(r.data.to, today);
  const t = r.data.days.at(-1);
  assert.deepEqual(t, { day: today, earned: 380.5, spent: 80, trips: 2 });
  assert.deepEqual(r.data.days.at(-2), { day: yesterday, earned: 400, spent: 0, trips: 1 });
  assert.deepEqual(r.data.total, { earned: 780.5, spent: 80, net: 700.5, trips: 3 });

  assert.equal((await s.req('GET', '/api/summary?days=30', { token })).data.days.length, 30);
  assert.equal((await s.req('GET', '/api/summary?days=abc', { token })).status, 400);
});

test('receipt: public page shows first name and masked phone only', async () => {
  const { token, phone } = await s.login();
  await s.req('PUT', '/api/profile', { token, body: { name: 'Sunita Devi <b>' } });
  await s.req('POST', '/api/entries/sync', { token, body: { entries: [entry({ amount: 1234 }), entry({ type: 'expense', amount: 234, category: 'fuel' })] } });
  const r = await s.req('POST', '/api/receipt', { token, body: { days: 7 } });
  assert.equal(r.status, 200);
  assert.match(r.data.url, /^\/r\/[A-Za-z0-9_-]{16}$/);

  const page = await s.req('GET', r.data.url);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /html/);
  assert.match(page.data, /Verified by Veloce/);
  assert.match(page.data, /Sunita/);
  assert.doesNotMatch(page.data, /Devi/, 'first name only');
  assert.ok(page.data.includes(`+91 ${phone.slice(3, 5)}XXXXX${phone.slice(10)}`));
  assert.ok(!page.data.includes(phone.slice(3)), 'full phone never shown');
  assert.match(page.data, /₹1,234/);
  assert.match(page.data, /₹1,000/); // net

  assert.equal((await s.req('GET', '/r/doesnotexist123')).status, 404);
});

test('SOS is logged; without SMS key it is not sent', async () => {
  const { token } = await s.login();
  const r = await s.req('POST', '/api/sos', { token, body: { lat: 12.97, lng: 77.59 } });
  assert.deepEqual(r.data, { ok: true, sent: false, reason: 'key not set' });
  assert.equal((await s.req('POST', '/api/sos', { token, body: { lat: 'north' } })).status, 400);
  const n = await s.db._all('SELECT COUNT(*) AS n FROM sos_events WHERE lat = ?', [12.97]);
  assert.ok(Number(n[0].n) >= 1);
});

test('admin page needs ADMIN_TOKEN and never shows full phones', async () => {
  const { token, phone } = await s.login();
  await s.req('PUT', '/api/profile', { token, body: { name: 'Admin Check' } });
  assert.equal((await s.req('GET', '/admin')).status, 401);
  assert.equal((await s.req('GET', '/admin?key=wrong')).status, 401);
  const viaKey = await s.req('GET', '/admin?key=test-admin-token');
  assert.equal(viaKey.status, 200);
  assert.match(viaKey.data, /Total riders/);
  assert.match(viaKey.data, /Admin Check/);
  assert.ok(!viaKey.data.includes(phone.slice(3)), 'no full phone numbers');
  const viaBearer = await s.req('GET', '/admin', { token: 'test-admin-token' });
  assert.equal(viaBearer.status, 200);
});

test('delete account removes the rider and all their data', async () => {
  const { token, phone } = await s.login();
  await s.req('POST', '/api/entries/sync', { token, body: { entries: [entry()] } });
  await s.req('POST', '/api/sos', { token, body: {} });
  await s.req('POST', '/api/receipt', { token, body: { days: 7 } });
  const id = (await s.db._all('SELECT id FROM users WHERE phone = ?', [phone]))[0].id;

  const del = await s.req('DELETE', '/api/account', { token });
  assert.deepEqual(del.data, { ok: true });
  assert.equal((await s.req('GET', '/api/profile', { token })).status, 401);
  for (const table of ['entries', 'sessions', 'sos_events', 'receipts']) {
    const n = await s.db._all(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`, [id]);
    assert.equal(Number(n[0].n), 0, table);
  }
  assert.equal((await s.db._all('SELECT COUNT(*) AS n FROM users WHERE id = ?', [id]))[0].n == 0, true);
});

test('logout ends only that session', async () => {
  const { token } = await s.login();
  assert.equal((await s.req('DELETE', '/api/session', { token })).status, 200);
  assert.equal((await s.req('GET', '/api/profile', { token })).status, 401);
});

test('API errors are JSON', async () => {
  const nf = await s.req('GET', '/api/nope');
  assert.equal(nf.status, 404);
  assert.deepEqual(nf.data, { error: 'not found' });
  const bad = await s.req('POST', '/api/otp/send', { body: '{"phone":' });
  assert.equal(bad.status, 400);
  assert.equal(bad.data.error, 'body must be JSON');
  const big = await s.req('POST', '/api/otp/send', { body: JSON.stringify({ phone: 'x'.repeat(70000) }) });
  assert.equal(big.status, 413);
});

// ---------- admin edits ----------
const form = (obj) => ({ body: new URLSearchParams(obj).toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, redirect: 'manual' });
const KEY = 'test-admin-token';

test('admin rider routes need the admin key', async () => {
  const { token } = await s.login();
  const id = (await s.db._all('SELECT user_id FROM sessions WHERE token_hash IS NOT NULL LIMIT 1'))[0].user_id;
  assert.ok(token);
  assert.equal((await s.req('GET', `/admin/rider/${id}`)).status, 401);
  for (const path of ['/profile', '/entry/abcdefgh', '/entry/abcdefgh/delete', '/delete']) {
    const r = await s.req('POST', `/admin/rider/${id}${path}`, form({ key: 'wrong', confirm: 'yes' }));
    assert.equal(r.status, 401, path);
  }
  assert.equal((await s.req('GET', '/admin/rider/not-a-uuid?key=' + KEY)).status, 404);
});

test('admin edits and deletes entries; the rider phone gets the changes on sync', async () => {
  const { token, phone } = await s.login();
  const id = (await s.db._all('SELECT id FROM users WHERE phone = ?', [phone]))[0].id;
  const a = entry({ amount: 5000, text: 'typo' });
  const b = entry({ amount: 80 });
  const first = await s.req('POST', '/api/entries/sync', { token, body: { entries: [a, b] } });
  const since = first.data.serverTime;

  const list = await s.req('GET', `/admin?key=${KEY}`);
  assert.ok(list.data.includes(`/admin/rider/${id}?key=`), 'rider list links to the rider page');

  const pageBefore = await s.req('GET', `/admin/rider/${id}?key=${KEY}`);
  assert.equal(pageBefore.status, 200);
  assert.match(pageBefore.data, /value="5000"/);
  assert.ok(!pageBefore.data.includes(phone.slice(3)), 'no full phone on the rider page');

  // Edit 5000 -> 500
  const ed = await s.req('POST', `/admin/rider/${id}/entry/${a.cid}`, form({ key: KEY, type: 'earning', amount: '500', platform: 'Swiggy', category: 'order', day: a.day, text: 'fixed' }));
  assert.equal(ed.status, 303);
  assert.match(ed.headers.get('location'), /msg=saved/);
  // Bad edit is refused with a message
  const bad = await s.req('POST', `/admin/rider/${id}/entry/${a.cid}`, form({ key: KEY, type: 'earning', amount: '-1', day: a.day }));
  assert.match(bad.headers.get('location'), /err=/);
  // Delete b
  const del = await s.req('POST', `/admin/rider/${id}/entry/${b.cid}/delete`, form({ key: KEY }));
  assert.match(del.headers.get('location'), /msg=deleted/);

  // The phone's next sync (with since) pulls both changes.
  const pull = await s.req('POST', '/api/entries/sync', { token, body: { entries: [], since } });
  const got = Object.fromEntries(pull.data.changes.map((e) => [e.cid, e]));
  assert.equal(got[a.cid].amount, 500);
  assert.equal(got[a.cid].text, 'fixed');
  assert.ok(got[a.cid].updatedAt > a.updatedAt, 'newer than the phone copy, so last-write-wins keeps it');
  assert.equal(got[b.cid].deleted, true);

  // An old phone copy can't undo the admin edit.
  await s.req('POST', '/api/entries/sync', { token, body: { entries: [a] } });
  const sum = await s.req('GET', '/api/summary?days=1', { token });
  assert.equal(sum.data.total.earned, 500, 'edited amount counted, deleted entry gone');
});

test('admin edits a rider profile and deletes a rider', async () => {
  const { token, phone } = await s.login();
  const id = (await s.db._all('SELECT id FROM users WHERE phone = ?', [phone]))[0].id;
  await s.req('PUT', '/api/profile', { token, body: { name: 'Wrong Name', contacts: [{ name: 'Amma', phone: '+919876543210' }] } });

  const p = await s.req('POST', `/admin/rider/${id}/profile`, form({ key: KEY, name: 'Right Name', age: '30', lang: 'te-IN', vehicleNo: 'TS 09 AB 1234' }));
  assert.match(p.headers.get('location'), /msg=profile/);
  const prof = (await s.req('GET', '/api/profile', { token })).data.profile;
  assert.equal(prof.name, 'Right Name');
  assert.equal(prof.age, 30);
  assert.equal(prof.lang, 'te-IN');
  assert.equal(prof.contacts.length, 1, 'contacts untouched');
  const badP = await s.req('POST', `/admin/rider/${id}/profile`, form({ key: KEY, name: 'x'.repeat(61) }));
  assert.match(badP.headers.get('location'), /err=/);

  // Delete without the confirm box: nothing happens.
  const no = await s.req('POST', `/admin/rider/${id}/delete`, form({ key: KEY }));
  assert.match(no.headers.get('location'), /msg=confirm/);
  assert.equal((await s.req('GET', '/api/profile', { token })).status, 200);

  const yes = await s.req('POST', `/admin/rider/${id}/delete`, form({ key: KEY, confirm: 'yes' }));
  assert.equal(yes.status, 303);
  assert.match(yes.headers.get('location'), /^\/admin\?key=/);
  assert.equal((await s.req('GET', '/api/profile', { token })).status, 401);
  assert.equal((await s.req('GET', `/admin/rider/${id}?key=${KEY}`)).status, 404);
});
