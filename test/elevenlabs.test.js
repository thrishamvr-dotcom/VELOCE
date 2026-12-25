// ElevenLabs streaming TTS + Conversational AI signed URL tests (mocked upstream, no real API calls).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startServer } from './helpers.js';

let s;
let fakeEleven;
let fakeSarvam;
let lastElevenReq = null;
let elevenMode = 'ok';

const FAKE_MP3 = Buffer.from([0xff, 0xfb, 0x90, 0x00, 0x01, 0x02, 0x03, 0x04]);
const FAKE_WAV = Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt \x10\x00\x00\x00data\x00\x00\x00\x00', 'binary');

before(async () => {
  fakeEleven = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      lastElevenReq = {
        method: req.method,
        url: req.url,
        key: req.headers['xi-api-key'],
        body: raw ? JSON.parse(raw) : null,
      };
      if (req.url.startsWith('/v1/convai/conversation/get-signed-url')) {
        if (elevenMode === 'session_fail') {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ detail: 'boom' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ signed_url: 'wss://api.elevenlabs.io/v1/convai/conversation?agent_id=test&token=abc' }));
        return;
      }
      if (req.url.includes('/text-to-speech/')) {
        if (elevenMode === 'tts_fail') {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ detail: 'upstream error' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'audio/mpeg' });
        res.end(FAKE_MP3);
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });

  fakeSarvam = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ audios: [FAKE_WAV.toString('base64')] }));
    });
  });

  await Promise.all([
    new Promise((r) => fakeEleven.listen(0, '127.0.0.1', r)),
    new Promise((r) => fakeSarvam.listen(0, '127.0.0.1', r)),
  ]);

  process.env.ELEVENLABS_API_BASE = `http://127.0.0.1:${fakeEleven.address().port}`;
  process.env.SARVAM_API_BASE = `http://127.0.0.1:${fakeSarvam.address().port}`;
  s = await startServer();
  process.env.ELEVENLABS_API_KEY = 'test-eleven-key';
  process.env.ELEVENLABS_AGENT_ID = 'agent_test_123';
});

after(async () => {
  await s?.stop();
  for (const srv of [fakeEleven, fakeSarvam]) {
    if (!srv) continue;
    srv.closeAllConnections?.();
    await new Promise((r) => srv.close(r));
  }
});

test('config reports elevenlabs and elevenAgent when configured', async () => {
  process.env.SARVAM_API_KEY = '';
  const cfg = await s.req('GET', '/api/config');
  assert.deepEqual(cfg.data, {
    sarvam: false,
    ask: false,
    translate: false,
    elevenlabs: true,
    elevenAgent: true,
    ttsProvider: 'elevenlabs',
  });
});

test('POST /api/tts streams ElevenLabs Flash v2.5 audio', async () => {
  elevenMode = 'ok';
  const res = await fetch(`${s.base}/api/tts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'Swiggy order 120 saved', lang: 'en-IN' }),
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'audio/mpeg');
  assert.equal(res.headers.get('x-voice-engine'), 'elevenlabs');
  const buf = Buffer.from(await res.arrayBuffer());
  assert.deepEqual(buf, FAKE_MP3);
  assert.equal(lastElevenReq.key, 'test-eleven-key');
  assert.match(lastElevenReq.url, /\/v1\/text-to-speech\/.+\/stream\?optimize_streaming_latency=4&output_format=mp3_44100_128/);
  assert.equal(lastElevenReq.body.model_id, 'eleven_flash_v2_5');
  assert.equal(lastElevenReq.body.language_code, 'en');
});

test('POST /api/tts falls back to Sarvam if ElevenLabs fails and Sarvam key is set', async () => {
  elevenMode = 'tts_fail';
  process.env.SARVAM_API_KEY = 'test-sarvam-key';
  const res = await fetch(`${s.base}/api/tts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'नमस्ते', lang: 'hi-IN' }),
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'audio/wav');
  assert.equal(res.headers.get('x-voice-engine'), 'sarvam');
  process.env.SARVAM_API_KEY = '';
});

test('GET /api/elevenlabs/session returns signedUrl without exposing API key', async () => {
  elevenMode = 'ok';
  const r = await s.req('GET', '/api/elevenlabs/session');
  assert.equal(r.status, 200);
  assert.equal(r.data.ok, true);
  assert.equal(r.data.configured, true);
  assert.match(r.data.signedUrl, /^wss:\/\//);
  assert.ok(!JSON.stringify(r.data).includes('test-eleven-key'));
  assert.equal(lastElevenReq.url, '/v1/convai/conversation/get-signed-url?agent_id=agent_test_123');
});

test('GET /api/elevenlabs/session returns 502 on upstream failure', async () => {
  elevenMode = 'session_fail';
  const r = await s.req('GET', '/api/elevenlabs/session');
  assert.equal(r.status, 502);
  assert.deepEqual(r.data, { ok: false, configured: true, reason: 'error' });
});
