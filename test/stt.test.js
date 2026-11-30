// POST /api/stt against a fake Sarvam server (no real API calls, no credit used).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startServer } from './helpers.js';

let s;
let fake;
let reply = { status: 200, body: {} }; // what the fake Sarvam answers next
let lastRequest = null;

before(async () => {
  fake = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      lastRequest = { url: req.url, key: req.headers['api-subscription-key'], type: req.headers['content-type'], raw: Buffer.concat(chunks).toString('latin1') };
      res.writeHead(reply.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  process.env.SARVAM_API_BASE = `http://127.0.0.1:${fake.address().port}`;
  s = await startServer();
});
after(async () => {
  await s?.stop();
  fake.closeAllConnections?.();
  await new Promise((r) => fake.close(r));
});

const audio = Buffer.alloc(4000, 7);
const stt = (lang, { body = audio, type = 'audio/webm;codecs=opus', ip } = {}) =>
  fetch(`${s.base}/api/stt${lang ? `?lang=${lang}` : ''}`, {
    method: 'POST',
    headers: { 'Content-Type': type, 'X-Forwarded-For': ip || `10.1.0.${Math.floor(Math.random() * 250) + 1}` },
    body,
  }).then(async (r) => ({ status: r.status, data: await r.json() }));

test('no key: 503, Sarvam never called', async () => {
  process.env.SARVAM_API_KEY = '';
  lastRequest = null;
  assert.equal((await stt('hi-IN')).status, 503);
  assert.equal(lastRequest, null);
  process.env.SARVAM_API_KEY = 'test-sarvam-key';
});

test('sends the recording as multipart and returns the transcript', async () => {
  reply = { status: 200, body: { request_id: 'x', transcript: ' petrol pump kahan hai ', language_code: 'hi-IN' } };
  const r = await stt('hi');
  assert.equal(r.status, 200);
  assert.deepEqual(r.data, { transcript: 'petrol pump kahan hai', lang: 'hi-IN' });
  assert.equal(lastRequest.url, '/speech-to-text');
  assert.equal(lastRequest.key, 'test-sarvam-key');
  assert.match(lastRequest.type, /^multipart\/form-data/);
  assert.match(lastRequest.raw, /name="language_code"\r\n\r\nhi-IN/);
  assert.match(lastRequest.raw, /name="file"; filename="speech\.webm"/);
});

test('bad input: missing audio or unsupported language', async () => {
  assert.equal((await stt('hi-IN', { body: Buffer.alloc(10) })).status, 400);
  assert.equal((await stt('xx-YY')).status, 400);
});

test('Sarvam errors map to clear statuses', async () => {
  reply = { status: 402, body: { error: { message: 'no credits' } } };
  assert.equal((await stt('ta-IN')).status, 402);
  reply = { status: 500, body: {} };
  assert.equal((await stt('ta-IN')).status, 502);
});
