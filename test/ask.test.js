// POST /api/ask against a fake Sarvam server (no real API calls, no credit used).
// Skipped with TEST_PG=1: it writes usage counters, which must not land in a real database.
import { test as nodeTest, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startServer } from './helpers.js';

const test = process.env.TEST_PG ? nodeTest.skip : nodeTest;
let s;
let fake;
let reply = { status: 200, body: {} }; // what the fake Sarvam answers next
let lastRequest = null;

const chat = (content, usage = { prompt_tokens: 400, completion_tokens: 60 }) =>
  ({ status: 200, body: { choices: [{ message: { role: 'assistant', content } }], usage } });

before(async () => {
  if (process.env.TEST_PG) return;
  fake = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      lastRequest = { url: req.url, key: req.headers['api-subscription-key'], body: JSON.parse(raw || '{}') };
      if (reply.hang) return; // never answers: tests the 8 s timeout
      res.writeHead(reply.status, { 'Content-Type': 'application/json' });
      res.end(typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body));
    });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  process.env.SARVAM_API_BASE = `http://127.0.0.1:${fake.address().port}`;
  process.env.ASK_DAILY_LIMIT = '1000';
  s = await startServer();
  process.env.SARVAM_API_KEY = 'test-sarvam-key'; // helpers clear it; the server reads it per request
});
after(async () => {
  await s?.stop();
  if (!fake) return;
  fake.closeAllConnections?.();
  await new Promise((r) => fake.close(r));
});

const ask = (body, ip) => s.req('POST', '/api/ask', { body, ip });

test('config says ask:true when the key is set', async () => {
  assert.deepEqual((await s.req('GET', '/api/config')).data, {
    sarvam: true,
    ask: true,
    translate: true,
    elevenlabs: false,
    elevenAgent: false,
    ttsProvider: 'sarvam',
  });
});

test('place question: validated place fields', async () => {
  reply = chat('{"type":"place","kind":"hotel","query":"lodge","near":"me","place":null,"radius_km":50,"reply":"Finding hotels near you."}');
  const r = await ask({ q: 'nearest hotel within 50 km', lang: 'en', ctx: { lat: 11.25, lng: 75.78 } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data, { ok: true, type: 'place', kind: 'hotel', query: 'lodge', near: 'me', place: null, radius_km: 50, reply: 'Finding hotels near you.' });
  // What we sent Sarvam
  assert.equal(lastRequest.url, '/v1/chat/completions');
  assert.equal(lastRequest.key, 'test-sarvam-key');
  assert.equal(lastRequest.body.model, 'sarvam-105b');
  assert.equal(lastRequest.body.temperature, 0.2);
  assert.equal(lastRequest.body.max_tokens, 300);
  assert.equal(lastRequest.body.reasoning_effort, null);
  assert.equal(lastRequest.body.messages[0].role, 'system');
  assert.match(lastRequest.body.messages[1].content, /lat 11\.25, lng 75\.78/);
});

test('think tags, code fences and junk fields are cleaned up', async () => {
  reply = chat('<think>user wants fuel</think>\n```json\n{"type":"place","kind":"rocket","near":"mars","radius_km":500,"reply":"**Finding** fuel {near} you."}\n```');
  const r = await ask({ q: 'petrol', lang: 'ml', ctx: { dest: 'Kozhikode' } });
  assert.deepEqual(r.data, { ok: true, type: 'place', kind: 'other', query: 'other', near: 'me', place: null, radius_km: 100, reply: 'Finding fuel {near} you.' });
  assert.match(lastRequest.body.messages[1].content, /Malayalam/);
  assert.match(lastRequest.body.messages[1].content, /going to: Kozhikode/);

  reply = chat('{"type":"place","kind":"fuel","near":"place","place":"","radius_km":0.2,"reply":"ok"}');
  const r2 = await ask({ q: 'x', lang: 'en' });
  assert.equal(r2.data.near, 'me', 'near=place without a place name falls back to me');
  assert.equal(r2.data.radius_km, 1);

  reply = chat('{"type":"place","kind":"atm","reply":"ok"}');
  assert.equal((await ask({ q: 'atm', lang: 'en' })).data.radius_km, 5, 'default radius');
});

test('answer: only type and reply; long replies trimmed to 300', async () => {
  reply = chat(`{"type":"answer","kind":"fuel","reply":"${'हाँ '.repeat(200)}"}`);
  const r = await ask({ q: 'is helmet compulsory for pillion', lang: 'hi' });
  assert.deepEqual(Object.keys(r.data).sort(), ['ok', 'reply', 'type']);
  assert.equal(r.data.type, 'answer');
  assert.ok([...r.data.reply].length <= 300);
});

test('unparseable model output -> ok:true, type unknown', async () => {
  reply = chat('Sorry, I cannot do JSON today.');
  assert.deepEqual((await ask({ q: 'hello', lang: 'en' })).data, { ok: true, type: 'unknown', reply: '' });
  reply = chat(null); // reasoning ran out of tokens
  assert.deepEqual((await ask({ q: 'hello', lang: 'en' })).data, { ok: true, type: 'unknown', reply: '' });
});

test('Sarvam errors -> HTTP 200 {ok:false}', async () => {
  reply = { status: 500, body: { error: { message: 'boom' } } };
  let r = await ask({ q: 'hi', lang: 'en' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data, { ok: false, reason: 'error' });
  reply = { status: 429, body: { error: { message: 'slow down' } } };
  assert.deepEqual((await ask({ q: 'hi', lang: 'en' })).data, { ok: false, reason: 'busy' });
  reply = { status: 200, body: 'not json' };
  assert.deepEqual((await ask({ q: 'hi', lang: 'en' })).data, { ok: false, reason: 'error' });
});

test('timeout after 8 s -> error', { timeout: 15000 }, async () => {
  reply = { hang: true };
  const t = Date.now();
  const r = await ask({ q: 'hi', lang: 'en' });
  assert.deepEqual(r.data, { ok: false, reason: 'error' });
  assert.ok(Date.now() - t >= 7900 && Date.now() - t < 11000);
  reply = chat('{"type":"answer","reply":"ok"}');
});

test('bad input', async () => {
  for (const body of [{}, { q: '' }, { q: 'x'.repeat(301) }, { q: 42 }]) {
    const r = await ask(body);
    assert.equal(r.status, 200);
    assert.deepEqual(r.data, { ok: false, reason: 'bad_input' }, JSON.stringify(body).slice(0, 40));
  }
});

test('15 per minute per IP -> busy', async () => {
  reply = chat('{"type":"answer","reply":"ok"}');
  const results = [];
  for (let i = 0; i < 16; i++) results.push((await ask({ q: '' }, '10.77.0.1')).data.reason);
  assert.equal(results.filter((x) => x === 'busy').length, 1);
  assert.equal(results.at(-1), 'busy');
});

test('usage is saved; daily limit stops calls; admin box shows it', async () => {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const before = await s.db.getAskDay(day);
  assert.ok(before.asks >= 10);
  assert.ok(before.failures >= 4);
  assert.ok(before.inputTokens >= 400 * 5);

  // Limit: equal to today's count -> refused without calling Sarvam.
  process.env.ASK_DAILY_LIMIT = String(before.asks);
  lastRequest = null;
  assert.deepEqual((await ask({ q: 'hi', lang: 'en' })).data, { ok: false, reason: 'limit' });
  assert.equal(lastRequest, null, 'Sarvam not called');
  process.env.ASK_DAILY_LIMIT = '1000';

  let page = (await s.req('GET', '/admin', { token: 'test-admin-token' })).data;
  assert.match(page, /Sarvam usage/);
  assert.match(page, new RegExp(`Asks today</dt><dd>${before.asks} / 1,000`));
  assert.doesNotMatch(page, /Warning: estimated Sarvam spend/);

  // ₹80+ estimated: 8M input tokens = ₹80, plus some output -> red warning.
  await s.db.addAskUsage('2000-01-01', { asks: 1, inputTokens: 8e6, outputTokens: 1e5 });
  page = (await s.req('GET', '/admin', { token: 'test-admin-token' })).data;
  assert.match(page, /Warning: estimated Sarvam spend ₹82\.\d\d is over ₹80/);
  assert.match(page, /left of ₹100<\/dt><dd>₹1[5-8]\.\d\d/);
});
