import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openDb } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const state = { db: null }; // set once the database is open

// The key is read from the environment on the server only. It is never sent to the browser.
const sarvamKey = () => (process.env.SARVAM_API_KEY || '').trim();
const hasSarvamKey = () => Boolean(sarvamKey());
const SARVAM_BASE = (process.env.SARVAM_API_BASE || 'https://api.sarvam.ai').replace(/\/+$/, '');
const TTS_MODEL = (process.env.SARVAM_TTS_MODEL || '').trim(); // empty = Sarvam's default (bulbul:v3)
const TTS_SPEAKER = (process.env.SARVAM_TTS_SPEAKER || '').trim(); // empty = the model's default voice
const TTS_TIMEOUT_MS = 15000;
const TTS_MAX_CHARS = 2500; // Sarvam's limit per request

// ElevenLabs (primary low-latency streaming TTS + optional Conversational AI Agent)
const elevenKey = () => (process.env.ELEVENLABS_API_KEY || '').trim();
const hasElevenKey = () => Boolean(elevenKey());
const ELEVEN_BASE = () => (process.env.ELEVENLABS_API_BASE || 'https://api.elevenlabs.io').replace(/\/+$/, '');
const ELEVEN_VOICE_ID = () => (process.env.ELEVENLABS_VOICE_ID || '21m00Tcm4TlvDq8ikWAM').trim();
const ELEVEN_TTS_MODEL = () => (process.env.ELEVENLABS_TTS_MODEL || 'eleven_flash_v2_5').trim();
const ELEVEN_AGENT_ID = () => (process.env.ELEVENLABS_AGENT_ID || '').trim();
const hasElevenAgent = () => hasElevenKey() && Boolean(ELEVEN_AGENT_ID());
const ELEVEN_TIMEOUT_MS = 10000;
// Languages accepted cleanly by ElevenLabs Flash v2.5 ISO 639-1 language_code (others auto-detect from script).
const ELEVEN_LANGS = new Set(['en', 'hi', 'ta']);

// Languages Sarvam TTS supports.
const TTS_LANGS = new Set(['bn-IN', 'en-IN', 'gu-IN', 'hi-IN', 'kn-IN', 'ml-IN', 'mr-IN', 'od-IN', 'pa-IN', 'ta-IN', 'te-IN']);

app.disable('x-powered-by');

// Tells the client which voice engine to use. Never exposes any key itself.
app.get('/api/config', (_req, res) => {
  res.json({
    sarvam: hasSarvamKey(),
    ask: hasSarvamKey(),
    translate: hasSarvamKey(),
    elevenlabs: hasElevenKey(),
    elevenAgent: hasElevenAgent(),
    ttsProvider: hasElevenKey() ? 'elevenlabs' : (hasSarvamKey() ? 'sarvam' : 'browser'),
  });
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, db: state.db ? state.db.kind : 'unavailable' });
});

// ---------- Text to speech (Sarvam Bulbul) ----------
// POST /api/tts  {text, lang}  ->  audio/wav bytes
// Errors are JSON {error}: 400 bad input, 503 key not set, 402/429 passed through from Sarvam,
// 502 other Sarvam failures, 504 timeout. public/js/voice.js falls back to the browser voice on any error.

function normLang(lang) {
  const l = String(lang || '').trim();
  const code = l.length === 2 ? `${l.toLowerCase()}-IN` : l.slice(0, 2).toLowerCase() + l.slice(2).toUpperCase();
  if (code === 'or-IN') return 'od-IN'; // Odia: Sarvam uses od-IN
  return TTS_LANGS.has(code) ? code : null;
}

async function callSarvamTts(body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TTS_TIMEOUT_MS);
  try {
    const res = await fetch(`${SARVAM_BASE}/text-to-speech`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'api-subscription-key': sarvamKey() },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    let data = null;
    try { data = await res.json(); } catch { /* non-JSON error body */ }
    return { status: res.status, ok: res.ok, data };
  } finally {
    clearTimeout(timer);
  }
}

const sarvamMessage = (data) =>
  (typeof data?.error === 'string' ? data.error : data?.error?.message) || data?.message || data?.detail || '';

async function callElevenTtsStream(text, lang) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ELEVEN_TIMEOUT_MS);
  const voiceId = ELEVEN_VOICE_ID();
  const body = { text, model_id: ELEVEN_TTS_MODEL() };
  const iso = String(lang || '').slice(0, 2).toLowerCase();
  if (ELEVEN_LANGS.has(iso)) body.language_code = iso;
  try {
    const url = `${ELEVEN_BASE()}/v1/text-to-speech/${encodeURIComponent(voiceId)}/stream?output_format=mp3_44100_128`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
        'xi-api-key': elevenKey(),
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    return { res, cleanup: () => clearTimeout(timer) };
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

app.get('/api/elevenlabs/session', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!hasElevenAgent()) return res.json({ ok: false, configured: false, reason: 'not_configured' });
  if (!allow(`el-sess:${req.ip}`, 20, 60e3)) return res.status(429).json({ ok: false, configured: true, reason: 'busy' });

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const url = `${ELEVEN_BASE()}/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(ELEVEN_AGENT_ID())}`;
    const r = await fetch(url, {
      method: 'GET',
      headers: { 'xi-api-key': elevenKey() },
      signal: ctrl.signal,
    });
    let data = null;
    try { data = await r.json(); } catch { /* non-JSON */ }
    if (!r.ok || typeof data?.signed_url !== 'string' || !data.signed_url) {
      console.warn(`ElevenLabs session failed ${r.status}`);
      return res.status(r.status === 429 ? 429 : 502).json({ ok: false, configured: true, reason: 'error' });
    }
    return res.json({ ok: true, configured: true, signedUrl: data.signed_url });
  } catch (err) {
    const timedOut = err?.name === 'AbortError';
    console.warn(`ElevenLabs session ${timedOut ? 'timeout' : 'network error'}: ${err?.message}`);
    return res.status(timedOut ? 504 : 502).json({ ok: false, configured: true, reason: timedOut ? 'timeout' : 'error' });
  } finally {
    clearTimeout(timer);
  }
});

app.post('/api/tts', express.json({ limit: '32kb' }), async (req, res) => {
  if (!hasElevenKey() && !hasSarvamKey()) return res.status(503).json({ error: 'key not set' });

  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!text) return res.status(400).json({ error: 'text is required' });
  if (text.length > TTS_MAX_CHARS) return res.status(400).json({ error: `text is longer than ${TTS_MAX_CHARS} characters` });
  const lang = normLang(req.body?.lang || 'hi-IN');
  if (!lang) return res.status(400).json({ error: `lang not supported: ${req.body?.lang}` });

  const wantProvider = String(req.body?.provider || '').trim().toLowerCase();
  let elevenFallback = '';
  // Prefer ElevenLabs Flash v2.5 streaming when configured (unless caller explicitly asks for Sarvam).
  if (hasElevenKey() && wantProvider !== 'sarvam') {
    let cleanup = () => {};
    try {
      const out = await callElevenTtsStream(text, lang);
      cleanup = out.cleanup;
      const up = out.res;
      if (up.ok && up.body) {
        res.set({
          'Content-Type': up.headers.get('content-type') || 'audio/mpeg',
          'Cache-Control': 'no-store',
          'X-Voice-Engine': 'elevenlabs',
        });
        const stream = Readable.fromWeb(up.body);
        stream.on('end', cleanup);
        stream.on('error', () => { cleanup(); if (!res.headersSent) res.status(502).end(); else res.end(); });
        res.on('close', () => { cleanup(); stream.destroy(); });
        stream.pipe(res);
        return;
      }
      const errText = await up.text().catch(() => '');
      cleanup();
      elevenFallback = `elevenlabs-${up.status}`;
      console.warn(`ElevenLabs TTS failed ${up.status}: ${errText.slice(0, 160)}`);
      if (!hasSarvamKey()) {
        if (up.status === 402 || up.status === 401) return res.status(402).json({ error: 'voice credits used up' });
        if (up.status === 429) return res.status(429).json({ error: 'too many voice requests, try again shortly' });
        return res.status(502).json({ error: 'voice service failed' });
      }
    } catch (err) {
      cleanup();
      const timedOut = err?.name === 'AbortError';
      elevenFallback = timedOut ? 'elevenlabs-timeout' : 'elevenlabs-error';
      console.warn(`ElevenLabs TTS ${timedOut ? 'timeout' : 'network error'}: ${err?.message}`);
      if (!hasSarvamKey()) return res.status(timedOut ? 504 : 502).json({ error: timedOut ? 'voice service timed out' : 'voice service unreachable' });
    }
  }

  if (!hasSarvamKey()) return res.status(503).json({ error: 'key not set' });

  const body = { text, language_code: lang };
  if (TTS_MODEL) body.model = TTS_MODEL;
  if (TTS_SPEAKER) body.speaker = TTS_SPEAKER;

  let result;
  try {
    result = await callSarvamTts(body);
    // Older Sarvam API versions named the field target_language_code: retry once with that name.
    if ((result.status === 400 || result.status === 422) && /language/i.test(sarvamMessage(result.data))) {
      const { language_code: _ignored, ...rest } = body;
      result = await callSarvamTts({ ...rest, target_language_code: lang });
    }
  } catch (err) {
    const timedOut = err?.name === 'AbortError';
    console.warn(`TTS ${timedOut ? 'timeout' : 'network error'}: ${err?.message}`);
    return res.status(timedOut ? 504 : 502).json({ error: timedOut ? 'voice service timed out' : 'voice service unreachable' });
  }

  if (!result.ok) {
    const msg = sarvamMessage(result.data) || `Sarvam returned ${result.status}`;
    console.warn(`TTS failed ${result.status}: ${msg}`);
    if (result.status === 402) return res.status(402).json({ error: 'voice credits used up', detail: msg });
    if (result.status === 429) {
      const retry = Number(result.data?.retry_after) || undefined;
      if (retry) res.set('Retry-After', String(retry));
      return res.status(429).json({ error: 'too many voice requests, try again shortly', detail: msg });
    }
    if (result.status === 400 || result.status === 422) return res.status(400).json({ error: 'voice service rejected the request', detail: msg });
    return res.status(502).json({ error: 'voice service failed', detail: msg });
  }

  const audios = Array.isArray(result.data?.audios) ? result.data.audios : [];
  if (!audios.length || typeof audios[0] !== 'string') return res.status(502).json({ error: 'voice service returned no audio' });

  // Sarvam returns base64 WAV. Long text can come back in several chunks; join the first one's header with the rest's samples.
  const wav = joinWavs(audios.map((a) => Buffer.from(a, 'base64')));
  const headers = { 'Content-Type': 'audio/wav', 'Content-Length': String(wav.length), 'Cache-Control': 'no-store', 'X-Voice-Engine': 'sarvam' };
  if (elevenFallback) headers['X-Voice-Fallback'] = elevenFallback;
  res.set(headers);
  return res.send(wav);
});

// Joins WAV buffers: keeps the first file's header and appends the audio data of the others.
function joinWavs(bufs) {
  if (bufs.length === 1) return bufs[0];
  const dataOf = (b) => {
    const at = b.indexOf('data');
    return at >= 0 ? b.subarray(at + 8) : b;
  };
  const first = bufs[0];
  const headerEnd = first.indexOf('data') + 8;
  if (headerEnd < 8) return Buffer.concat(bufs);
  const data = Buffer.concat(bufs.map(dataOf));
  const out = Buffer.concat([first.subarray(0, headerEnd), data]);
  out.writeUInt32LE(out.length - 8, 4); // RIFF size
  out.writeUInt32LE(data.length, headerEnd - 4); // data chunk size
  return out;
}

// ---------- Speech to text (Sarvam Saarika) ----------
// POST /api/stt?lang=hi-IN   body: raw recording bytes (audio/webm, audio/mp4, audio/ogg, audio/wav)
//   -> {transcript, lang}
// Errors are JSON {error}: 400 bad input, 413 too big, 429 too many, 503 key not set, 502 Sarvam failure,
// 504 timeout. public/js/voice.js switches to the phone recogniser on any error.
const STT_MODEL = (process.env.SARVAM_STT_MODEL || '').trim(); // empty = Sarvam's default (saarika)
const STT_TIMEOUT_MS = 12000; // below the client's 15 s so the rider gets an answer, not a hang
const STT_MAX_BYTES = 4 * 1024 * 1024; // the client stops recording well before this
const sttBody = express.raw({ type: () => true, limit: STT_MAX_BYTES });

app.post('/api/stt', (req, res, next) => {
  if (!hasSarvamKey()) return res.status(503).json({ error: 'key not set' });
  if (!allow(`stt:${req.ip}`, 30, 60e3)) return res.status(429).json({ error: 'too many voice requests, try again shortly' });
  return sttBody(req, res, next);
}, async (req, res) => {
  const audio = Buffer.isBuffer(req.body) ? req.body : null;
  if (!audio || audio.length < 1000) return res.status(400).json({ error: 'audio is required' });
  const lang = normLang(req.query.lang || 'hi-IN');
  if (!lang) return res.status(400).json({ error: `lang not supported: ${req.query.lang}` });

  const type = String(req.get('content-type') || 'audio/webm').split(';')[0].trim().toLowerCase();
  const ext = { 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/mpeg': 'mp3' }[type] || 'webm';
  const form = new FormData();
  form.append('file', new Blob([audio], { type }), `speech.${ext}`);
  form.append('language_code', lang);
  if (STT_MODEL) form.append('model', STT_MODEL);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), STT_TIMEOUT_MS);
  let status;
  let data = null;
  try {
    const r = await fetch(`${SARVAM_BASE}/speech-to-text`, {
      method: 'POST',
      headers: { 'api-subscription-key': sarvamKey() },
      body: form,
      signal: ctrl.signal,
    });
    status = r.status;
    try { data = await r.json(); } catch { /* non-JSON error body */ }
  } catch (err) {
    const timedOut = err?.name === 'AbortError';
    console.warn(`STT ${timedOut ? 'timeout' : 'network error'}: ${err?.message}`);
    return res.status(timedOut ? 504 : 502).json({ error: timedOut ? 'voice service timed out' : 'voice service unreachable' });
  } finally {
    clearTimeout(timer);
  }

  if (status < 200 || status >= 300) {
    const msg = sarvamMessage(data) || `Sarvam returned ${status}`;
    console.warn(`STT failed ${status}: ${msg}`);
    if (status === 402) return res.status(402).json({ error: 'voice credits used up', detail: msg });
    if (status === 429) return res.status(429).json({ error: 'too many voice requests, try again shortly', detail: msg });
    if (status === 400 || status === 422) return res.status(400).json({ error: 'voice service rejected the request', detail: msg });
    return res.status(502).json({ error: 'voice service failed', detail: msg });
  }

  const transcript = typeof data?.transcript === 'string' ? data.transcript.trim() : '';
  res.set('Cache-Control', 'no-store');
  return res.json({ transcript, lang: data?.language_code || lang });
});

// =====================================================================================
// Rider data: OTP login, profile, entry sync, summary, receipts, SOS, account, admin.
// The phone's IndexedDB is the source of truth for the UI; this is the synced copy.
// Never log phone numbers, OTPs, tokens or DATABASE_URL.
// =====================================================================================

const smsKey = () => (process.env.SMS_API_KEY || '').trim();
const adminToken = () => (process.env.ADMIN_TOKEN || '').trim();
const FAST2SMS_URL = 'https://www.fast2sms.com/dev/bulkV2';

const PHONE_RE = /^\+91[6-9]\d{9}$/;
const OTP_TTL_MS = 5 * 60e3;
const OTP_MAX_TRIES = 5;
const OTP_RESEND_MS = 30e3;
const OTP_MAX_PER_HOUR = 5;
const SESSION_TTL_MS = 90 * 864e5;
const MAX_SYNC = 500;
const MAX_DAYS = 90;
// Code hashes are keyed with a server secret. Without OTP_SECRET a per-process key is used,
// so a restart only invalidates codes that are still pending (they last 5 minutes anyway).
const OTP_KEY = (process.env.OTP_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');

if (process.env.TRUST_PROXY || process.env.RENDER) app.set('trust proxy', 1); // real client IP behind Render's proxy

const nowIso = () => new Date().toISOString();
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hashCode = (phone, code) => crypto.createHmac('sha256', OTP_KEY).update(`${phone}:${code}`).digest('hex');
const safeEqual = (a, b) => {
  const x = Buffer.from(sha256(String(a)));
  const y = Buffer.from(sha256(String(b)));
  return crypto.timingSafeEqual(x, y);
};
const maskPhone = (phone) => {
  const d = String(phone).slice(-10);
  return `+91 ${d.slice(0, 2)}XXXXX${d.slice(7)}`;
};
const round2 = (v) => Math.round(v * 100) / 100;
const chars = (s) => [...s].length;
const isPlainObject = (v) => v && typeof v === 'object' && !Array.isArray(v);
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Riders are in India: "today" on the server is the IST calendar day.
const IST_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
const istDay = (d = new Date()) => IST_DAY.format(d);
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const istMidnightIso = (day) => new Date(`${day}T00:00:00+05:30`).toISOString();
const fmtDay = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const inr = (v) => `₹${round2(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

// ---------- small in-memory rate limiter (per process) ----------
const buckets = new Map();
function allow(key, max, windowMs) {
  const t = Date.now();
  const b = buckets.get(key);
  if (!b || t - b.start >= windowMs) {
    buckets.set(key, { start: t, count: 1, windowMs });
    return true;
  }
  b.count += 1;
  return b.count <= max;
}
setInterval(() => {
  const t = Date.now();
  for (const [k, b] of buckets) if (t - b.start >= b.windowMs) buckets.delete(k);
}, 60e3).unref();

// ---------- Fast2SMS ----------
async function fast2sms(body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(FAST2SMS_URL, {
      method: 'POST',
      headers: { authorization: smsKey(), 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    let data = null;
    try { data = await res.json(); } catch { /* non-JSON */ }
    if (!res.ok || data?.return !== true) {
      console.warn(`SMS failed: HTTP ${res.status}${data?.status_code ? ` code ${data.status_code}` : ''}`);
      return false;
    }
    return true;
  } catch (err) {
    console.warn(`SMS ${err?.name === 'AbortError' ? 'timeout' : 'network error'}`);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// ---------- validation ----------
function normPhone(p) {
  const s = String(p ?? '').replace(/[\s-]/g, '');
  const full = /^[6-9]\d{9}$/.test(s) ? `+91${s}` : s;
  return PHONE_RE.test(full) ? full : null;
}

function validateProfile(body) {
  if (!isPlainObject(body)) return { error: 'body must be an object' };
  const out = {};
  const str = (k, max) => {
    if (body[k] == null) { out[k] = ''; return null; }
    if (typeof body[k] !== 'string') return `${k} must be text`;
    const v = body[k].trim();
    if (chars(v) > max) return `${k} must be ${max} characters or less`;
    out[k] = v;
    return null;
  };
  let err = null;
  if ('name' in body) err = err || str('name', 60);
  if ('lang' in body) err = err || str('lang', 10);
  if ('vehicleNo' in body) err = err || str('vehicleNo', 20);
  if (err) return { error: err };
  if ('age' in body) {
    const a = body.age;
    if (a == null || a === '') out.age = null;
    else {
      const n = Number(a);
      if (!Number.isInteger(n) || n < 14 || n > 100) return { error: 'age must be a whole number from 14 to 100' };
      out.age = n;
    }
  }
  if ('insurance' in body) {
    const ins = body.insurance ?? {};
    if (!isPlainObject(ins)) return { error: 'insurance must be an object' };
    const clean = {};
    for (const k of ['company', 'policy', 'expiry']) {
      if (ins[k] == null) continue;
      if (typeof ins[k] !== 'string' || chars(ins[k]) > 100) return { error: `insurance.${k} must be text, 100 characters or less` };
      clean[k] = ins[k].trim();
    }
    out.insurance = clean;
  }
  if ('contacts' in body) {
    const list = body.contacts ?? [];
    if (!Array.isArray(list)) return { error: 'contacts must be a list' };
    if (list.length > 2) return { error: 'at most 2 emergency contacts' };
    const clean = [];
    for (const c of list) {
      if (!isPlainObject(c)) return { error: 'each contact needs a name and phone' };
      const name = typeof c.name === 'string' ? c.name.trim() : '';
      if (chars(name) > 60) return { error: 'contact name must be 60 characters or less' };
      const phone = normPhone(c.phone);
      if (!phone) return { error: 'contact phone must be a +91 mobile number' };
      clean.push({ name, phone });
    }
    out.contacts = clean;
  }
  return { value: out };
}

const CID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
function validEntry(e) {
  if (!isPlainObject(e)) return null;
  if (typeof e.cid !== 'string' || !CID_RE.test(e.cid)) return null;
  if (e.type !== 'earning' && e.type !== 'expense') return null;
  const amount = Number(e.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e7) return null;
  const ts = Date.parse(e.ts);
  const updated = Date.parse(e.updatedAt ?? e.ts);
  if (!Number.isFinite(ts) || !Number.isFinite(updated)) return null;
  if (typeof e.day !== 'string' || !DAY_RE.test(e.day) || Number.isNaN(Date.parse(`${e.day}T00:00:00Z`))) return null;
  const text = (v, max) => (typeof v === 'string' && v ? [...v].slice(0, max).join('') : null);
  return {
    cid: e.cid,
    type: e.type,
    amount: round2(amount),
    platform: text(e.platform, 40),
    category: text(e.category, 40),
    text: text(e.text, 500) || '',
    ts: new Date(ts).toISOString(),
    day: e.day,
    deleted: e.deleted === true || e.deleted === 1,
    updatedAt: new Date(updated).toISOString(),
  };
}

function profileOut(u) {
  const parse = (s, fallback) => { try { return JSON.parse(s); } catch { return fallback; } };
  return {
    name: u.name || '',
    age: u.age == null ? null : Number(u.age),
    lang: u.lang || '',
    vehicleNo: u.vehicle_no || '',
    insurance: parse(u.insurance_json, {}),
    contacts: parse(u.contacts_json, []),
    phoneMasked: u.phone_masked,
  };
}

function parseDays(v, fallback = 7) {
  if (v == null || v === '') return fallback;
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= MAX_DAYS ? n : null;
}

// Per-day totals for the last `days` IST days, zero-filled.
async function summaryFor(db, userId, days) {
  const to = istDay();
  const from = addDays(to, -(days - 1));
  const rows = new Map((await db.summary(userId, from, to)).map((r) => [r.day, r]));
  const list = [];
  const total = { earned: 0, spent: 0, net: 0, trips: 0 };
  for (let i = 0; i < days; i++) {
    const day = addDays(from, i);
    const r = rows.get(day) || { day, earned: 0, spent: 0, trips: 0 };
    const row = { day, earned: round2(r.earned), spent: round2(r.spent), trips: r.trips };
    list.push(row);
    total.earned += row.earned;
    total.spent += row.spent;
    total.trips += row.trips;
  }
  total.earned = round2(total.earned);
  total.spent = round2(total.spent);
  total.net = round2(total.earned - total.spent);
  return { from, to, days: list, total };
}

// ---------- routes ----------
const api = express.Router();
api.use(express.json({ limit: '64kb' }));
api.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!state.db) return res.status(503).json({ ok: false, error: 'database unavailable, try again shortly' });
  return next();
});

async function auth(req, res, next) {
  const m = /^Bearer\s+([A-Za-z0-9_-]{20,100})$/.exec(req.get('authorization') || '');
  if (!m) return res.status(401).json({ error: 'not signed in' });
  const tokenHash = sha256(m[1]);
  const user = await state.db.getSessionUser(tokenHash, nowIso());
  if (!user) return res.status(401).json({ error: 'not signed in' });
  if (Date.now() - Date.parse(user.last_seen_at) > 5 * 60e3) await state.db.touchUser(user.id, nowIso());
  req.user = user;
  req.tokenHash = tokenHash;
  return next();
}

// POST /api/otp/send {phone:"+91XXXXXXXXXX"} -> {ok:true} | {ok:true, demo:true, code} | {ok:false, error}
api.post('/otp/send', async (req, res) => {
  const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
  if (!PHONE_RE.test(phone)) return res.status(400).json({ ok: false, error: 'Enter a valid 10-digit mobile number' });
  if (!allow(`send:${req.ip}`, 20, 10 * 60e3)) return res.status(429).json({ ok: false, error: 'Too many requests. Try again in a few minutes.' });

  const db = state.db;
  const t = Date.now();
  const row = await db.getOtp(phone);
  if (row) {
    const wait = OTP_RESEND_MS - (t - Date.parse(row.last_sent_at));
    if (wait > 0) {
      const s = Math.ceil(wait / 1000);
      res.set('Retry-After', String(s));
      return res.status(429).json({ ok: false, error: `Please wait ${s} seconds before asking for a new code` });
    }
  }
  const sameHour = row && t - Date.parse(row.hour_start) < 3600e3;
  const sends = sameHour ? Number(row.sends_hour) : 0;
  if (sends >= OTP_MAX_PER_HOUR) return res.status(429).json({ ok: false, error: 'Too many codes for this number. Try again in an hour.' });

  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const now = new Date(t).toISOString();
  await db.putOtp({
    phone,
    codeHash: hashCode(phone, code),
    expiresAt: new Date(t + OTP_TTL_MS).toISOString(),
    lastSentAt: now,
    sendsHour: sends + 1,
    hourStart: sameHour ? row.hour_start : now,
  });

  if (!smsKey()) return res.json({ ok: true, demo: true, code });
  const sent = await fast2sms({ route: 'otp', variables_values: code, numbers: phone.slice(3) });
  if (!sent) return res.status(502).json({ ok: false, error: 'Could not send the SMS. Try again.' });
  return res.json({ ok: true });
});

// POST /api/otp/verify {phone, code} -> {ok:true, token, profile} | {ok:false, error}
api.post('/otp/verify', async (req, res) => {
  const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : String(req.body?.code ?? '');
  if (!PHONE_RE.test(phone)) return res.status(400).json({ ok: false, error: 'Enter a valid 10-digit mobile number' });
  if (!/^\d{6}$/.test(code)) return res.status(400).json({ ok: false, error: 'Enter all 6 digits' });
  if (!allow(`verify:${req.ip}`, 30, 10 * 60e3)) return res.status(429).json({ ok: false, error: 'Too many tries. Try again in a few minutes.' });

  const db = state.db;
  const row = await db.getOtp(phone);
  if (!row || !row.code_hash || Date.parse(row.expires_at) <= Date.now()) {
    return res.status(400).json({ ok: false, error: 'Code expired. Ask for a new one.' });
  }
  if (Number(row.attempts) >= OTP_MAX_TRIES) {
    return res.status(429).json({ ok: false, error: 'Too many wrong tries. Ask for a new code.' });
  }
  if (!safeEqual(hashCode(phone, code), row.code_hash)) {
    await db.bumpOtpAttempts(phone);
    const left = OTP_MAX_TRIES - Number(row.attempts) - 1;
    return res.status(400).json({ ok: false, error: left > 0 ? `Wrong code. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many wrong tries. Ask for a new code.' });
  }

  const now = nowIso();
  await db.burnOtp(phone, now);
  let user = await db.getUserByPhone(phone);
  if (!user) user = await db.createUser({ id: crypto.randomUUID(), phone, phoneMasked: maskPhone(phone), now });
  await db.touchUser(user.id, now);
  const token = crypto.randomBytes(32).toString('base64url');
  await db.createSession({ tokenHash: sha256(token), userId: user.id, now, expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString() });
  return res.json({ ok: true, token, profile: profileOut(user) });
});

api.get('/profile', auth, (req, res) => res.json({ ok: true, profile: profileOut(req.user) }));

api.put('/profile', auth, async (req, res) => {
  const { value, error } = validateProfile(req.body);
  if (error) return res.status(400).json({ error });
  const user = await state.db.updateProfile(req.user.id, value, nowIso());
  return res.json({ ok: true, profile: profileOut(user) });
});

// POST /api/entries/sync {entries:[...], since?} -> {ok, serverTime, changes, accepted, rejected}
api.post('/entries/sync', auth, async (req, res) => {
  const list = req.body?.entries ?? [];
  if (!Array.isArray(list)) return res.status(400).json({ error: 'entries must be a list' });
  if (list.length > MAX_SYNC) return res.status(413).json({ error: `at most ${MAX_SYNC} entries per call` });
  const since = req.body?.since;
  if (since != null && !Number.isFinite(Date.parse(since))) return res.status(400).json({ error: 'since must be a date' });

  const serverTime = nowIso(); // taken before writing, so the next `since` never misses a row
  const byCid = new Map();
  const rejected = [];
  for (const raw of list) {
    const e = validEntry(raw);
    if (!e) { rejected.push(typeof raw?.cid === 'string' ? raw.cid.slice(0, 64) : null); continue; }
    const prev = byCid.get(e.cid);
    if (!prev || e.updatedAt > prev.updatedAt) byCid.set(e.cid, e);
  }
  const rows = [...byCid.values()];
  if (rows.length) await state.db.upsertEntries(req.user.id, rows, serverTime);

  // Changes since the client's last sync, minus the rows it just sent us unchanged.
  const all = await state.db.changesSince(req.user.id, since ? new Date(Date.parse(since)).toISOString() : null);
  const changes = all.filter((c) => byCid.get(c.cid)?.updatedAt !== c.updatedAt);
  return res.json({ ok: true, serverTime, changes, accepted: rows.length, rejected });
});

// GET /api/summary?days=7 -> {from, to, days:[{day, earned, spent, trips}], total:{earned, spent, net, trips}}
api.get('/summary', auth, async (req, res) => {
  const days = parseDays(req.query.days);
  if (!days) return res.status(400).json({ error: `days must be a whole number from 1 to ${MAX_DAYS}` });
  return res.json({ ok: true, ...(await summaryFor(state.db, req.user.id, days)) });
});

// POST /api/receipt {days} -> {id, url:"/r/<id>"}
api.post('/receipt', auth, async (req, res) => {
  const days = parseDays(req.body?.days);
  if (!days) return res.status(400).json({ error: `days must be a whole number from 1 to ${MAX_DAYS}` });
  if (!allow(`receipt:${req.user.id}`, 30, 60 * 60e3)) return res.status(429).json({ error: 'Too many receipts. Try again later.' });
  const s = await summaryFor(state.db, req.user.id, days);
  const id = crypto.randomBytes(12).toString('base64url');
  await state.db.addReceipt({
    id, userId: req.user.id, fromDay: s.from, toDay: s.to,
    earned: s.total.earned, spent: s.total.spent, trips: s.total.trips, createdAt: nowIso(),
  });
  return res.json({ ok: true, id, url: `/r/${id}` });
});

// Automated Outbound Voice Call (Twilio Voice)
async function triggerOutboundVoiceCall({ to, who, where, vehicleNo }) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_PHONE_NUMBER;
  if (!sid || !token || !from || !to) return false;
  try {
    const safeWho = String(who).replace(/[<>&"']/g, ' '); // the rider's name goes inside XML
    const twiml = `<Response><Say voice="Polly.Aditi">Emergency alert from Veloce! Rider ${safeWho} needs immediate assistance. An accident or emergency has been reported. Live GPS location has been sent to your phone via SMS. Please check your messages and assist now.</Say></Response>`;
    const params = new URLSearchParams({ To: to, From: from, Twiml: twiml });
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Calls.json`, {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + Buffer.from(`${sid}:${token}`).toString('base64'),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });
    return res.ok;
  } catch (err) {
    console.warn('Twilio voice call error:', err?.message);
    return false;
  }
}

// POST /api/sos {lat, lng} -> {sent:true} | {sent:false, reason}
api.post('/sos', auth, async (req, res) => {
  const coord = (v, max) => (v == null || v === '' ? null : (Number.isFinite(Number(v)) && Math.abs(Number(v)) <= max ? Number(v) : undefined));
  const lat = coord(req.body?.lat, 90);
  const lng = coord(req.body?.lng, 180);
  if (lat === undefined || lng === undefined) return res.status(400).json({ error: 'lat/lng must be numbers' });
  const u = req.user;
  await state.db.addSos({ id: crypto.randomUUID(), userId: u.id, lat, lng, ts: nowIso() });

  if (!smsKey()) return res.json({ ok: true, sent: false, reason: 'key not set' });
  const contacts = profileOut(u).contacts || [];
  const numbers = contacts.map((c) => c.phone.slice(3));
  if (!numbers.length) return res.json({ ok: true, sent: false, reason: 'no contacts' });
  if (!allow(`sos:${u.id}`, 5, 10 * 60e3)) return res.status(429).json({ ok: true, sent: false, reason: 'too many SOS messages, call instead' });
  const where = lat != null && lng != null ? `https://maps.google.com/?q=${lat.toFixed(5)},${lng.toFixed(5)}` : 'location not available';
  const who = u.name || 'a Veloce rider';
  const message = `SOS from ${who}. Needs help now. Location: ${where}${u.vehicle_no ? ` Vehicle: ${u.vehicle_no}` : ''} - Veloce`;
  // 1. Fast2SMS automated SMS
  const sent = await fast2sms({ route: 'q', message, language: 'english', flash: 0, numbers: numbers.join(',') });

  // 2. Automated Phone Call to primary emergency contact
  const primaryPhone = contacts[0]?.phone;
  if (primaryPhone) {
    triggerOutboundVoiceCall({ to: primaryPhone, who, where, vehicleNo: u.vehicle_no }).catch(() => {});
  }

  return res.json(sent ? { ok: true, sent: true } : { ok: true, sent: false, reason: 'sms failed' });
});

// DELETE /api/session -> sign out this token only
api.delete('/session', auth, async (req, res) => {
  await state.db.deleteSession(req.tokenHash);
  return res.json({ ok: true });
});

// DELETE /api/account -> the rider and all their data
api.delete('/account', auth, async (req, res) => {
  await state.db.deleteUser(req.user.id);
  return res.json({ ok: true });
});

// ---------- POST /api/ask: Sarvam chat turns a rider's question into a place search or a short answer ----------
// Body {q, lang, ctx:{lat?, lng?, dest?, destLat?, destLng?}}. No login needed.
// Always HTTP 200: {ok:true, type, reply, ...} or {ok:false, reason: no_key | limit | busy | bad_input | error}.

const ASK_MODEL = (process.env.SARVAM_CHAT_MODEL || '').trim() || 'sarvam-105b';
const ASK_TIMEOUT_MS = 8000;
const ASK_MAX_Q = 300;
const askDailyLimit = () => {
  const n = Number((process.env.ASK_DAILY_LIMIT || '').trim() || 300); // blank = default, 0 = off
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 300;
};
const ASK_LANGS = { en: 'English', hi: 'Hindi', mr: 'Marathi', bn: 'Bengali', ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam', gu: 'Gujarati', pa: 'Punjabi' };
const ASK_KINDS = new Set(['fuel', 'hospital', 'atm', 'toilet', 'puncture', 'police', 'hotel', 'food', 'tea', 'pharmacy', 'parking', 'ev_charging', 'mechanic', 'other']);
const ASK_NEAR = new Set(['me', 'destination', 'place']);
// Rupee estimate per token (input ₹10 / 1M, output ₹25 / 1M) and the credit we budget against.
const askCost = (inTok, outTok) => (inTok * 10) / 1e6 + (outTok * 25) / 1e6;
const ASK_BUDGET_INR = 100;
const ASK_WARN_INR = 80;

const ASK_SYSTEM = `You are "Veloce", a voice helper for Indian delivery and bike-taxi riders. Reply with ONLY one JSON object and no other text:
{"type":"place"|"answer"|"unknown","kind":"fuel"|"hospital"|"atm"|"toilet"|"puncture"|"police"|"hotel"|"food"|"tea"|"pharmacy"|"parking"|"ev_charging"|"mechanic"|"other","query":"short English search words for OpenStreetMap","near":"me"|"destination"|"place","place":"place name or null","radius_km":5,"reply":"short spoken answer"}
Rules:
- type "place": the rider wants to find something somewhere. Fill kind, query (e.g. "lodge", "biryani", "petrol pump"), near ("me" = around the rider now, "destination" = around where they are going, "place" = around a named place, put its name in "place"; otherwise place is null), and radius_km (1 to 100, use 5 if not said). The reply says you are looking, e.g. "Finding petrol pumps near you."
- type "answer": a general question you can answer directly (road tips, traffic rules, simple facts, help with the app). Leave out kind, query, near, place, radius_km.
- type "unknown": you can't help.
- "reply" is in the rider's language, at most 2 short sentences, simple spoken words, no markdown, no lists.
- Never invent shop names, phone numbers, prices or distances. For places the app looks them up itself.
- For an emergency or accident, tell them to press the SOS button or call 112.`;

// Today's ask count, cached in memory and loaded from the database once per IST day.
const askDay = { day: null, asks: 0 };
async function askCountToday() {
  const day = istDay();
  if (askDay.day !== day) {
    let asks = 0;
    try { if (state.db) asks = (await state.db.getAskDay(day)).asks; } catch { /* count from zero */ }
    if (askDay.day !== day) Object.assign(askDay, { day, asks });
  }
  return askDay;
}
function recordAsk(day, u) {
  state.db?.addAskUsage(day, u).catch((err) => console.warn(`Ask usage not saved: ${err?.code || ''} ${err?.message}`));
}

// First complete {...} object in text, ignoring braces inside strings.
function firstJsonObject(text) {
  for (let start = text.indexOf('{'); start >= 0; start = text.indexOf('{', start + 1)) {
    let depth = 0;
    let inStr = false;
    for (let i = start; i < text.length; i++) {
      const c = text[i];
      if (inStr) {
        if (c === '\\') i++;
        else if (c === '"') inStr = false;
      } else if (c === '"') inStr = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) {
        try { return JSON.parse(text.slice(start, i + 1)); } catch { break; }
      }
    }
  }
  return null;
}

function cleanAskReply(raw) {
  const text = String(raw || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/i, '') // reasoning cut off by max_tokens
    .replace(/```(?:json)?/gi, '');
  const o = firstJsonObject(text);
  if (!isPlainObject(o)) return null;
  const type = ['place', 'answer', 'unknown'].includes(o.type) ? o.type : 'unknown';
  const reply = typeof o.reply === 'string'
    ? [...o.reply.replace(/[*_#`>]+/g, '').replace(/\s+/g, ' ').trim()].slice(0, 300).join('')
    : '';
  if (type !== 'place') return { type, reply };
  const kind = ASK_KINDS.has(o.kind) ? o.kind : 'other';
  let near = ASK_NEAR.has(o.near) ? o.near : 'me';
  const place = near === 'place' && typeof o.place === 'string' && o.place.trim() ? [...o.place.trim()].slice(0, 80).join('') : null;
  if (near === 'place' && !place) near = 'me';
  const query = typeof o.query === 'string' && o.query.trim() ? [...o.query.trim()].slice(0, 60).join('') : kind.replace('_', ' ');
  const r = Number(o.radius_km);
  const radius = Number.isFinite(r) ? Math.min(100, Math.max(1, Math.round(r * 10) / 10)) : 5;
  return { type, kind, query, near, place, radius_km: radius, reply };
}

function askUserMessage(q, langName, ctx) {
  const lines = [`Rider's language: ${langName}. Write "reply" in ${langName}.`];
  if (ctx.lat != null && ctx.lng != null) lines.push(`Rider is at lat ${ctx.lat}, lng ${ctx.lng}.`);
  if (ctx.dest) lines.push(`Rider is going to: ${ctx.dest}.`);
  if (ctx.destLat != null && ctx.destLng != null) lines.push(`Destination is at lat ${ctx.destLat}, lng ${ctx.destLng}.`);
  lines.push(`Rider said: ${q}`);
  return lines.join('\n');
}

app.post('/api/ask', express.json({ limit: '16kb' }), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const fail = (reason) => res.json({ ok: false, reason });
  if (!hasSarvamKey()) return fail('no_key');
  if (!allow(`ask:${req.ip}`, 15, 60e3)) return fail('busy');

  const q = typeof req.body?.q === 'string' ? req.body.q.replace(/\s+/g, ' ').trim() : '';
  if (!q || chars(q) > ASK_MAX_Q) return fail('bad_input');
  const lang = String(req.body?.lang || 'en').slice(0, 2).toLowerCase();
  const langName = ASK_LANGS[lang] || 'English';
  const c = isPlainObject(req.body?.ctx) ? req.body.ctx : {};
  const coord = (v, max) => (v != null && v !== '' && Number.isFinite(Number(v)) && Math.abs(Number(v)) <= max ? Number(v) : null);
  const ctx = {
    lat: coord(c.lat, 90), lng: coord(c.lng, 180),
    dest: typeof c.dest === 'string' ? [...c.dest.replace(/\s+/g, ' ').trim()].slice(0, 100).join('') : '',
    destLat: coord(c.destLat, 90), destLng: coord(c.destLng, 180),
  };

  const today = await askCountToday();
  if (today.asks >= askDailyLimit()) return fail('limit');
  today.asks += 1; // reserve before the call, so parallel asks can't overshoot the limit
  const day = today.day;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ASK_TIMEOUT_MS);
  let status = 0;
  let data = null;
  try {
    const r = await fetch(`${SARVAM_BASE}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'api-subscription-key': sarvamKey() },
      body: JSON.stringify({
        model: ASK_MODEL,
        temperature: 0.2,
        max_tokens: 300,
        // sarvam-105b thinks by default and spends all 300 tokens on it (content comes back null).
        // null turns thinking off: the JSON answer comes straight back in ~0.5 s.
        reasoning_effort: null,
        messages: [{ role: 'system', content: ASK_SYSTEM }, { role: 'user', content: askUserMessage(q, langName, ctx) }],
      }),
      signal: ctrl.signal,
    });
    status = r.status;
    try { data = await r.json(); } catch { data = null; }
  } catch (err) {
    console.warn(`Ask ${err?.name === 'AbortError' ? 'timeout' : 'network error'}`);
    recordAsk(day, { asks: 1, failures: 1 });
    return fail('error');
  } finally {
    clearTimeout(timer);
  }

  const inputTokens = Number(data?.usage?.prompt_tokens) || 0;
  const outputTokens = Number(data?.usage?.completion_tokens) || 0;
  if (status < 200 || status >= 300 || !data) {
    console.warn(`Ask failed: Sarvam ${status} ${sarvamMessage(data)}`.trim());
    recordAsk(day, { asks: 1, inputTokens, outputTokens, failures: 1 });
    return fail(status === 429 ? 'busy' : 'error');
  }
  const parsed = cleanAskReply(data?.choices?.[0]?.message?.content);
  recordAsk(day, { asks: 1, inputTokens, outputTokens, failures: parsed ? 0 : 1 });
  return res.json({ ok: true, ...(parsed || { type: 'unknown', reply: '' }) });
});

// ---------- Chai Point: voice-first rider community (route alerts, tips, feelings, moods) ----------
const COMMUNITY_KINDS = new Set(['alert', 'tip', 'feeling', 'mood']);
const COMMUNITY_MOODS = new Set(['good', 'busy', 'tough', 'tired']);
const COMMUNITY_TTL_MS = {
  alert: 6 * 3600e3,     // road alerts expire after 6 hours
  tip: 24 * 3600e3,      // hot-zone tips last 24 hours
  feeling: 7 * 24 * 3600e3, // rider feelings stay for 7 days
  mood: 12 * 3600e3,     // shift mood pulses last 12 hours
};
const TRANSLATE_LANGS = new Set(['en-IN', 'hi-IN', 'mr-IN', 'bn-IN', 'ta-IN', 'te-IN', 'kn-IN', 'ml-IN', 'gu-IN', 'pa-IN']);
const TRANSLATE_NAMES = {
  'en-IN': 'English', 'hi-IN': 'Hindi', 'mr-IN': 'Marathi', 'bn-IN': 'Bengali',
  'ta-IN': 'Tamil', 'te-IN': 'Telugu', 'kn-IN': 'Kannada', 'ml-IN': 'Malayalam',
  'gu-IN': 'Gujarati', 'pa-IN': 'Punjabi',
};
const translateCache = new Map(); // `${to}|${from}|${text}` -> translated text
const presence = new Map(); // cid -> { lat, lng, dest, ts }
const PRESENCE_TTL_MS = 90e3;

const cleanText = (v, max) => [...String(v ?? '').replace(/\s+/g, ' ').trim()].slice(0, max).join('');
const roundCoord = (v, max) => {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || Math.abs(n) > max) return null;
  // Round to 3 decimals (~110m) so rider homes/exact pins stay private
  return Math.round(n * 1000) / 1000;
};
function distKm(aLat, aLng, bLat, bLng) {
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLng = ((bLng - aLng) * Math.PI) / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}
function sameRoute(destA, destB) {
  const a = String(destA || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').trim();
  const b = String(destB || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').trim();
  if (!a || !b) return false;
  if (a.includes(b) || b.includes(a)) return true;
  const wa = new Set(a.split(/\s+/).filter((w) => w.length >= 3));
  const wb = b.split(/\s+/).filter((w) => w.length >= 3);
  return wb.some((w) => wa.has(w));
}
function updatePresence(cid, lat, lng, dest) {
  const now = Date.now();
  for (const [k, v] of presence) {
    if (now - v.ts > PRESENCE_TTL_MS) presence.delete(k);
  }
  const safeId = cleanText(cid, 64);
  if (safeId) presence.set(safeId, { lat, lng, dest, ts: now });
  let nearbyCount = 0;
  let onMyRoute = 0;
  for (const [k, v] of presence) {
    if (k === safeId) continue;
    if (lat != null && lng != null && v.lat != null && v.lng != null && distKm(lat, lng, v.lat, v.lng) <= 5) nearbyCount += 1;
    if (dest && sameRoute(dest, v.dest)) onMyRoute += 1;
  }
  return { onlineNow: presence.size, nearbyCount, onMyRoute };
}

// POST /api/translate { text, from?, to } -> { ok, text, cached? }
app.post('/api/translate', express.json({ limit: '8kb' }), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!hasSarvamKey()) return res.json({ ok: false, reason: 'no_key' });
  if (!allow(`tr:${req.ip}`, 80, 60e3)) return res.json({ ok: false, reason: 'busy' });
  const text = cleanText(req.body?.text, 300);
  const to = normLang(req.body?.to || '');
  const rawFrom = String(req.body?.from || 'auto').trim();
  const from = rawFrom === 'auto' ? 'auto' : (normLang(rawFrom) || 'auto');
  if (!text || !to || !TRANSLATE_LANGS.has(to)) return res.json({ ok: false, reason: 'bad_input' });
  if (from !== 'auto' && from === to) return res.json({ ok: true, text, same: true });

  const cacheKey = `${to}|${from}|${text}`;
  if (translateCache.has(cacheKey)) return res.json({ ok: true, text: translateCache.get(cacheKey), cached: true });

  const remember = (out) => {
    const cleaned = cleanText(out, 360);
    if (!cleaned) return null;
    if (translateCache.size >= 500) translateCache.delete(translateCache.keys().next().value);
    translateCache.set(cacheKey, cleaned);
    return cleaned;
  };

  // 1) Try Sarvam native /translate API (best for Indian languages & colloquial speech)
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const r = await fetch(`${SARVAM_BASE}/translate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'api-subscription-key': sarvamKey() },
        body: JSON.stringify({
          input: text,
          source_language_code: from,
          target_language_code: to,
          mode: 'colloquial',
          model: (process.env.SARVAM_TRANSLATE_MODEL || '').trim() || 'mayura:v1',
        }),
        signal: ctrl.signal,
      });
      if (r.ok) {
        const j = await r.json().catch(() => null);
        const out = remember(j?.translated_text);
        if (out) return res.json({ ok: true, text: out, engine: 'sarvam-translate' });
      }
    } finally { clearTimeout(timer); }
  } catch { /* fall through to chat completion fallback */ }

  // 2) Fallback: Sarvam chat model translation (handles mixed/informal scripts smoothly)
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const r = await fetch(`${SARVAM_BASE}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'api-subscription-key': sarvamKey() },
        body: JSON.stringify({
          model: ASK_MODEL,
          temperature: 0.1,
          max_tokens: 220,
          reasoning_effort: null,
          messages: [
            { role: 'system', content: `Translate the rider message into natural, everyday ${TRANSLATE_NAMES[to] || 'English'}. Reply with ONLY the translated sentence, nothing else.` },
            { role: 'user', content: text },
          ],
        }),
        signal: ctrl.signal,
      });
      if (r.ok) {
        const j = await r.json().catch(() => null);
        const raw = String(j?.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^["'“”]+|["'“”]+$/g, '');
        const out = remember(raw);
        if (out) return res.json({ ok: true, text: out, engine: 'sarvam-chat' });
      }
    } finally { clearTimeout(timer); }
  } catch { /* return error below */ }

  return res.json({ ok: false, reason: 'error' });
});

app.get('/api/community', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!state.db) return res.status(503).json({ ok: false, error: 'Database unavailable' });
  try {
    const lat = roundCoord(req.query?.lat, 90);
    const lng = roundCoord(req.query?.lng, 180);
    const dest = cleanText(req.query?.dest, 80);
    const cid = cleanText(req.query?.cid, 64) || `ip:${req.ip}`;
    const live = updatePresence(cid, lat, lng, dest);
    const now = nowIso();
    const posts = await state.db.listCommunityPosts(now, 40);
    const moods = await state.db.communityMoodCounts(now);
    const moodTotal = moods.good + moods.busy + moods.tough + moods.tired;
    return res.json({
      ok: true,
      posts,
      moods,
      activeRiders: Math.max(moodTotal, new Set(posts.map((p) => p.author)).size),
      ...live,
    });
  } catch (err) {
    console.error(`Community GET failed: ${err?.message || err}`);
    return res.status(500).json({ ok: false, error: 'Could not load Chai Point' });
  }
});

app.post('/api/community', express.json({ limit: '16kb' }), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!state.db) return res.status(503).json({ ok: false, error: 'Database unavailable' });
  if (!allow(`community:${req.ip}`, 20, 60e3)) return res.status(429).json({ ok: false, error: 'Too many notes, wait a minute' });
  const b = isPlainObject(req.body) ? req.body : {};
  const kind = COMMUNITY_KINDS.has(b.kind) ? b.kind : 'tip';
  const mood = COMMUNITY_MOODS.has(b.mood) ? b.mood : null;
  const text = cleanText(b.text, 280);
  if (kind === 'mood' && !mood) return res.status(400).json({ ok: false, error: 'Pick a mood' });
  if (kind !== 'mood' && !text) return res.status(400).json({ ok: false, error: 'Say or write a short note first' });
  const anon = b.anon === true;
  const rawAuthor = cleanText(b.author, 32).replace(/[^\p{L}\p{N}\s'-]/gu, '');
  const author = anon ? 'Anonymous Rider' : (rawAuthor.split(' ')[0] || 'Rider');
  const area = cleanText(b.area, 40);
  const lang = /^[a-z]{2}-IN$/i.test(String(b.lang || '')) ? String(b.lang).slice(0, 2).toLowerCase() + '-IN' : 'en-IN';
  // Anonymous notes carry no location: name-free but pinned to a street is not anonymous
  const lat = anon ? null : roundCoord(b.lat, 90);
  const lng = anon ? null : roundCoord(b.lng, 180);
  const nowMs = Date.now();
  const post = {
    id: crypto.randomUUID(),
    kind,
    mood,
    author,
    area,
    text,
    lang,
    lat,
    lng,
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + (COMMUNITY_TTL_MS[kind] || COMMUNITY_TTL_MS.tip)).toISOString(),
    react: { safe: 0, same: 0, help: 0 },
  };
  try {
    await state.db.addCommunityPost(post);
    const moods = await state.db.communityMoodCounts(nowIso());
    return res.status(201).json({ ok: true, post, moods });
  } catch (err) {
    console.error(`Community POST failed: ${err?.message || err}`);
    return res.status(500).json({ ok: false, error: 'Could not share note' });
  }
});

app.post('/api/community/:id/react', express.json({ limit: '4kb' }), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!state.db) return res.status(503).json({ ok: false, error: 'Database unavailable' });
  if (!allow(`react:${req.ip}`, 60, 60e3)) return res.status(429).json({ ok: false, error: 'Too many taps' });
  const reaction = String(req.body?.reaction || '');
  if (!['safe', 'same', 'help'].includes(reaction)) return res.status(400).json({ ok: false, error: 'Invalid reaction' });
  try {
    const post = await state.db.reactCommunityPost(String(req.params.id || ''), reaction);
    if (!post) return res.status(404).json({ ok: false, error: 'Note not found' });
    return res.json({ ok: true, post });
  } catch (err) {
    console.error(`Community react failed: ${err?.message || err}`);
    return res.status(500).json({ ok: false, error: 'Could not save reaction' });
  }
});

app.post('/api/community/:id/clear', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!state.db) return res.status(503).json({ ok: false, error: 'Database unavailable' });
  if (!allow(`clear:${req.ip}`, 20, 60e3)) return res.status(429).json({ ok: false, error: 'Too many taps' });
  try {
    const ok = await state.db.clearCommunityAlert(String(req.params.id || ''), nowIso());
    return res.json({ ok });
  } catch (err) {
    console.error(`Community clear failed: ${err?.message || err}`);
    return res.status(500).json({ ok: false, error: 'Could not clear alert' });
  }
});

app.use('/api', api);

// Unknown /api route or any /api error: JSON, never an HTML page.
app.use('/api', (_req, res) => res.status(404).json({ error: 'not found' }));
app.use('/api', (err, _req, res, _next) => {
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'body must be JSON' });
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'body too large' });
  console.error(`API error: ${err?.code || ''} ${err?.message || err}`);
  return res.status(500).json({ error: 'server error' });
});

// ---------- public receipt page ----------
const PAGE_CSS = `:root{--bg:#f6f5f2;--card:#fff;--ink:#1b1b1f;--mute:#6b6b74;--line:#e4e2dc;--ok:#127a4a}
@media (prefers-color-scheme:dark){:root{--bg:#121214;--card:#1c1c20;--ink:#f1f1f3;--mute:#a0a0aa;--line:#2e2e34;--ok:#4cc38a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:24px 16px}
.card{max-width:520px;margin:0 auto;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:24px}
.badge{display:inline-block;color:var(--ok);border:1px solid currentColor;border-radius:99px;padding:2px 12px;font-weight:600;font-size:14px}
h1{font-size:22px;margin:12px 0 4px}p{margin:4px 0;color:var(--mute)}dl{display:grid;grid-template-columns:1fr auto;gap:8px 16px;margin:20px 0}
dt{color:var(--mute)}dd{margin:0;font-weight:600;text-align:right;font-variant-numeric:tabular-nums}.net{border-top:1px solid var(--line);padding-top:8px}
small{display:block;color:var(--mute);margin-top:16px}table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:6px 4px;border-bottom:1px solid var(--line)}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}`;

function page(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${escapeHtml(title)}</title><style>${PAGE_CSS}</style></head><body>${body}</body></html>`;
}

function htmlHeaders(res) {
  res.set({ 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" });
}

app.get('/r/:id', async (req, res) => {
  htmlHeaders(res);
  const notFound = () => res.status(404).type('html').send(page('Receipt not found', '<div class="card"><h1>Receipt not found</h1><p>This link is wrong or the rider deleted their account.</p></div>'));
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(req.params.id) || !state.db) return notFound();
  const r = await state.db.getReceipt(req.params.id);
  if (!r) return notFound();
  const first = (r.name || '').trim().split(/\s+/)[0] || 'Veloce rider';
  const issued = new Date(r.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
  res.set('Cache-Control', 'private, max-age=300');
  return res.type('html').send(page('Veloce income receipt', `<div class="card">
<span class="badge">✓ Verified by Veloce</span>
<h1>${escapeHtml(first)}</h1>
<p>${escapeHtml(r.phone_masked)}</p>
<p>Period: ${escapeHtml(fmtDay(r.from_day))} to ${escapeHtml(fmtDay(r.to_day))}</p>
<dl><dt>Earned</dt><dd>${inr(r.earned)}</dd><dt>Spent</dt><dd>${inr(r.spent)}</dd>
<dt>Trips</dt><dd>${Number(r.trips)}</dd><dt class="net">Net income</dt><dd class="net">${inr(r.earned - r.spent)}</dd></dl>
<small>Issued ${escapeHtml(issued)}. Totals of the entries the rider recorded in the Veloce app and synced to Veloce's server for this period.</small>
</div>`));
});

// ---------- admin ----------
// ADMIN_TOKEN via "Authorization: Bearer", ?key= or a form field "key". 404 when ADMIN_TOKEN isn't set.
// Sets req.adminKey so the page can put it in its links and forms.
function adminAuth(req, res, next) {
  const want = adminToken();
  if (!want) return res.status(404).json({ error: 'not found' });
  const bearer = /^Bearer\s+(.+)$/.exec(req.get('authorization') || '')?.[1];
  const given = bearer || (typeof req.query.key === 'string' ? req.query.key : '') || (typeof req.body?.key === 'string' ? req.body.key : '');
  res.set('Cache-Control', 'no-store');
  if (!given || !safeEqual(given, want)) return res.status(401).json({ error: 'admin token required' });
  if (!state.db) return res.status(503).json({ error: 'database unavailable' });
  req.adminKey = given;
  return next();
}
const adminForm = express.urlencoded({ extended: false, limit: '16kb' });
const adminWhen = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '-');
const keyQ = (req) => `key=${encodeURIComponent(req.adminKey)}`;
const keyField = (req) => `<input type="hidden" name="key" value="${escapeHtml(req.adminKey)}">`;
const RIDER_ID_RE = /^[0-9a-f-]{36}$/i;

app.get('/admin', adminAuth, async (req, res) => {
  htmlHeaders(res);
  const stats = await state.db.adminStats(istMidnightIso(istDay()));
  const riders = await state.db.latestRiders(50);
  const when = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '-');
  const tiles = [['Total riders', stats.riders], ['Signups today', stats.signupsToday], ['Entries synced', stats.entries], ['SOS events', stats.sos], ['Receipts', stats.receipts]]
    .map(([k, v]) => `<dt>${k}</dt><dd>${Number(v).toLocaleString('en-IN')}</dd>`).join('');
  const ask = await state.db.getAskDay(istDay());
  const askAll = await state.db.askTotals();
  const spentToday = askCost(ask.inputTokens, ask.outputTokens);
  const spentAll = askCost(askAll.inputTokens, askAll.outputTokens);
  const rupees = (v) => `₹${v.toFixed(2)}`;
  const askRows = [
    ['Asks today', `${ask.asks.toLocaleString('en-IN')} / ${askDailyLimit().toLocaleString('en-IN')}`],
    ['Failures today', ask.failures.toLocaleString('en-IN')],
    ['All-time asks', askAll.asks.toLocaleString('en-IN')],
    ['All-time failures', askAll.failures.toLocaleString('en-IN')],
    ['Tokens today (in / out)', `${ask.inputTokens.toLocaleString('en-IN')} / ${ask.outputTokens.toLocaleString('en-IN')}`],
    ['Tokens all-time (in / out)', `${askAll.inputTokens.toLocaleString('en-IN')} / ${askAll.outputTokens.toLocaleString('en-IN')}`],
    ['Est. spent today', rupees(spentToday)],
    ['Est. spent total', rupees(spentAll)],
    [`Est. left of ₹${ASK_BUDGET_INR}`, rupees(Math.max(0, ASK_BUDGET_INR - spentAll))],
  ].map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd>`).join('');
  const askWarn = spentAll > ASK_WARN_INR
    ? `<p style="color:#fff;background:#c62828;border-radius:8px;padding:8px 12px;margin:8px 0">Warning: estimated Sarvam spend ${rupees(spentAll)} is over ₹${ASK_WARN_INR}. Top up or lower ASK_DAILY_LIMIT.</p>`
    : '';
  const askBox = `<section style="border:1px solid var(--line);border-radius:12px;padding:12px 16px;margin:16px 0">
<h2 style="font-size:18px;margin:4px 0">Sarvam usage</h2>${askWarn}
<dl>${askRows}</dl><p>Model ${escapeHtml(ASK_MODEL)}. Estimate: input ₹10 and output ₹25 per million tokens. Day resets at midnight IST.</p></section>`;
  const rows = riders.map((r) => `<tr><td><a href="./admin/rider/${encodeURIComponent(r.id)}?${keyQ(req)}">${escapeHtml(r.name || '(no name)')}</a></td><td>${escapeHtml(r.phone_masked)}</td><td>${escapeHtml(r.lang || '-')}</td>
<td>${escapeHtml(when(r.created_at))}</td><td>${escapeHtml(when(r.last_seen_at))}</td><td class="n">${r.entry_count}</td></tr>`).join('');
  return res.type('html').send(page('Veloce admin', `<div class="card" style="max-width:960px">
<h1>Veloce admin</h1><p>Database: ${escapeHtml(state.db.kind)}. Times in IST.</p>
<dl>${tiles}</dl>
${askBox}
<h2 style="font-size:18px">Latest ${riders.length} riders</h2>
<div style="overflow-x:auto"><table><thead><tr><th>Name</th><th>Phone</th><th>Language</th><th>Signed up</th><th>Last active</th><th class="n">Entries</th></tr></thead>
<tbody>${rows || '<tr><td colspan="6">No riders yet</td></tr>'}</tbody></table></div></div>`));
});

// ---------- admin: one rider (edit / delete entries, edit profile, delete rider) ----------
// Plain HTML forms, no JavaScript (the page CSP allows none). Each POST redirects back with a message.
const ADMIN_MSGS = { saved: 'Entry saved.', deleted: 'Entry deleted.', profile: 'Profile saved.', missing: 'Entry not found.', confirm: 'Tick the box to confirm deleting the rider.' };

function riderUrl(req, id, params = {}) {
  const q = new URLSearchParams({ key: req.adminKey, ...params });
  return `/admin/rider/${encodeURIComponent(id)}?${q}`;
}

async function adminRider(req, res) {
  if (!RIDER_ID_RE.test(req.params.id)) return null;
  const user = await state.db.getUser(req.params.id);
  if (!user) {
    htmlHeaders(res);
    res.status(404).type('html').send(page('Rider not found', `<div class="card"><h1>Rider not found</h1><p><a href="/admin?${keyQ(req)}">Back to admin</a></p></div>`));
    return null;
  }
  return user;
}

const ADMIN_CSS = `<style>
.ad input,.ad select{font:inherit;font-size:14px;padding:4px 6px;border:1px solid var(--line);border-radius:6px;background:var(--card);color:var(--ink);max-width:100%}
.ad button{font:inherit;font-size:14px;padding:4px 10px;border-radius:6px;border:1px solid var(--line);background:var(--bg);color:var(--ink);cursor:pointer}
.ad button.del{color:#c62828;border-color:#c62828}.ad tr.gone td{opacity:.45;text-decoration:line-through}
.ad .msg{background:#127a4a;color:#fff;border-radius:8px;padding:8px 12px}.ad .err{background:#c62828;color:#fff;border-radius:8px;padding:8px 12px}
.ad .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;margin:8px 0}.ad label{display:flex;flex-direction:column;font-size:13px;color:var(--mute);gap:2px}
.ad section{border:1px solid var(--line);border-radius:12px;padding:12px 16px;margin:16px 0}
</style>`;

app.get('/admin/rider/:id', adminAuth, async (req, res) => {
  const user = await adminRider(req, res);
  if (!user) return res.headersSent ? undefined : res.status(404).json({ error: 'not found' });
  htmlHeaders(res);
  const p = profileOut(user);
  const entries = await state.db.adminEntries(user.id, 200);
  const week = await summaryFor(state.db, user.id, 7);
  const msg = ADMIN_MSGS[req.query.msg] ? `<p class="msg">${escapeHtml(ADMIN_MSGS[req.query.msg])}</p>` : '';
  const err = typeof req.query.err === 'string' && req.query.err ? `<p class="err">${escapeHtml(req.query.err.slice(0, 200))}</p>` : '';
  const action = (suffix) => `/admin/rider/${encodeURIComponent(user.id)}${suffix}`;

  const rows = entries.map((e, i) => {
    const f = `e${i}`;
    const opt = (v) => `<option value="${v}"${e.type === v ? ' selected' : ''}>${v}</option>`;
    const inp = (name, value, extra = '') => `<input form="${f}" name="${name}" value="${escapeHtml(value ?? '')}" ${extra}>`;
    return `<tr${e.deleted ? ' class="gone"' : ''}>
<td>${escapeHtml(adminWhen(e.ts))}</td>
<td><select form="${f}" name="type"${e.deleted ? ' disabled' : ''}>${opt('earning')}${opt('expense')}</select></td>
<td>${inp('amount', e.amount, `type="number" step="0.01" min="0.01" required style="width:90px"${e.deleted ? ' disabled' : ''}`)}</td>
<td>${inp('platform', e.platform, `maxlength="40" style="width:90px"${e.deleted ? ' disabled' : ''}`)}</td>
<td>${inp('category', e.category, `maxlength="40" style="width:80px"${e.deleted ? ' disabled' : ''}`)}</td>
<td>${inp('day', e.day, `type="date" required${e.deleted ? ' disabled' : ''}`)}</td>
<td>${inp('text', e.text, `maxlength="500" style="width:140px"${e.deleted ? ' disabled' : ''}`)}</td>
<td>${e.deleted ? 'deleted' : `<form id="${f}" method="post" action="${action(`/entry/${encodeURIComponent(e.cid)}`)}">${keyField(req)}<button>Save</button></form>
<form method="post" action="${action(`/entry/${encodeURIComponent(e.cid)}/delete`)}" style="display:inline">${keyField(req)}<button class="del">Delete</button></form>`}</td></tr>`;
  }).join('');

  return res.type('html').send(page(`Rider: ${p.name || 'no name'}`, `${ADMIN_CSS}<div class="card ad" style="max-width:1100px">
<p><a href="/admin?${keyQ(req)}">← All riders</a></p>
<h1>${escapeHtml(p.name || '(no name)')}</h1>
<p>${escapeHtml(p.phoneMasked)} · signed up ${escapeHtml(adminWhen(user.created_at))} · last active ${escapeHtml(adminWhen(user.last_seen_at))}</p>
<p>Last 7 days: earned ${inr(week.total.earned)}, spent ${inr(week.total.spent)}, net ${inr(week.total.net)}, ${week.total.trips} trips.</p>
${msg}${err}
<section><h2 style="font-size:18px;margin:4px 0">Profile</h2>
<form method="post" action="${action('/profile')}">${keyField(req)}<div class="grid">
<label>Name<input name="name" maxlength="60" value="${escapeHtml(p.name)}"></label>
<label>Age<input name="age" type="number" min="14" max="100" value="${p.age ?? ''}"></label>
<label>Language<input name="lang" maxlength="10" value="${escapeHtml(p.lang)}" placeholder="hi-IN"></label>
<label>Vehicle number<input name="vehicleNo" maxlength="20" value="${escapeHtml(p.vehicleNo)}"></label>
</div><button>Save profile</button></form>
<p>Emergency contacts: ${p.contacts.length ? p.contacts.map((c) => escapeHtml(`${c.name || 'Contact'} ${maskPhone(c.phone)}`)).join(', ') : 'none'}</p></section>
<section><h2 style="font-size:18px;margin:4px 0">Entries (latest ${entries.length})</h2>
<p>Edits and deletes reach the rider's phone on its next sync.</p>
<div style="overflow-x:auto"><table><thead><tr><th>Logged</th><th>Type</th><th>Amount ₹</th><th>Platform</th><th>Category</th><th>Day</th><th>Said</th><th></th></tr></thead>
<tbody>${rows || '<tr><td colspan="8">No entries</td></tr>'}</tbody></table></div></section>
<section><h2 style="font-size:18px;margin:4px 0;color:#c62828">Delete rider</h2>
<p>Removes this rider, their entries, SOS events, receipts and sessions. Cannot be undone.</p>
<form method="post" action="${action('/delete')}">${keyField(req)}
<label style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" name="confirm" value="yes" required> Yes, delete this rider and all their data</label>
<p><button class="del">Delete rider</button></p></form></section>
</div>`));
});

app.post('/admin/rider/:id/profile', adminForm, adminAuth, async (req, res) => {
  const user = await adminRider(req, res);
  if (!user) return res.headersSent ? undefined : res.status(404).json({ error: 'not found' });
  const b = req.body || {};
  const { value, error } = validateProfile({ name: b.name ?? '', age: b.age ?? '', lang: b.lang ?? '', vehicleNo: b.vehicleNo ?? '' });
  if (error) return res.redirect(303, riderUrl(req, user.id, { err: error }));
  await state.db.updateProfile(user.id, value, nowIso());
  return res.redirect(303, riderUrl(req, user.id, { msg: 'profile' }));
});

app.post('/admin/rider/:id/entry/:cid', adminForm, adminAuth, async (req, res) => {
  const user = await adminRider(req, res);
  if (!user) return res.headersSent ? undefined : res.status(404).json({ error: 'not found' });
  const [old] = await state.db._all('SELECT * FROM entries WHERE user_id = ? AND cid = ?', [user.id, req.params.cid]);
  if (!old || Number(old.deleted) === 1) return res.redirect(303, riderUrl(req, user.id, { msg: 'missing' }));
  const b = req.body || {};
  const now = nowIso();
  const e = validEntry({
    cid: old.cid, type: b.type, amount: b.amount, platform: (b.platform || '').trim(), category: (b.category || '').trim(),
    text: b.text || '', ts: new Date(old.ts).toISOString(), day: b.day, deleted: false, updatedAt: now,
  });
  if (!e) return res.redirect(303, riderUrl(req, user.id, { err: 'Check the entry: type, an amount above 0 and a valid day are needed.' }));
  const ok = await state.db.adminUpdateEntry(user.id, old.cid, e, now);
  return res.redirect(303, riderUrl(req, user.id, { msg: ok ? 'saved' : 'missing' }));
});

app.post('/admin/rider/:id/entry/:cid/delete', adminForm, adminAuth, async (req, res) => {
  const user = await adminRider(req, res);
  if (!user) return res.headersSent ? undefined : res.status(404).json({ error: 'not found' });
  const ok = await state.db.adminDeleteEntry(user.id, req.params.cid, nowIso());
  return res.redirect(303, riderUrl(req, user.id, { msg: ok ? 'deleted' : 'missing' }));
});

app.post('/admin/rider/:id/delete', adminForm, adminAuth, async (req, res) => {
  const user = await adminRider(req, res);
  if (!user) return res.headersSent ? undefined : res.status(404).json({ error: 'not found' });
  if (req.body?.confirm !== 'yes') return res.redirect(303, riderUrl(req, user.id, { msg: 'confirm' }));
  await state.db.deleteUser(user.id);
  return res.redirect(303, `/admin?${keyQ(req)}`);
});

app.use(express.static(path.join(__dirname, 'public')));

// Any other error outside /api: plain JSON, no stack trace.
app.use((err, _req, res, _next) => {
  console.error(`Error: ${err?.code || ''} ${err?.message || err}`);
  if (res.headersSent) return;
  res.status(500).json({ error: 'server error' });
});

// ---------- start ----------
async function connectDb() {
  try {
    state.db = await openDb();
    console.log(`Database ready: ${state.db.kind === 'postgres' ? 'Postgres (DATABASE_URL)' : 'SQLite (DATA_DIR)'}`);
    const prune = setInterval(() => {
      const ts = nowIso();
      state.db?.pruneExpired(ts).catch(() => {});
      state.db?.pruneCommunity?.(ts).catch(() => {});
    }, 60 * 60e3);
    prune.unref();
    return true;
  } catch (err) {
    // Message only: a pg error never contains the password, but we don't print the URL either.
    console.error(`Database not available (${err?.code || ''} ${err?.message || err}). Retrying in 30 s; voice still works.`);
    return false;
  }
}

// start({port}) -> {server, port, db, close}. Used by `node server.js` and by the tests.
export async function start({ port = PORT, host = HOST } = {}) {
  if (!(await connectDb())) {
    const retry = setInterval(async () => { if (await connectDb()) clearInterval(retry); }, 30e3);
    retry.unref();
  }
  const server = await new Promise((resolve, reject) => {
    const s = app.listen(port, host, (err) => (err ? reject(err) : resolve(s)));
  });
  const actual = server.address().port;
  console.log(`Veloce running on http://localhost:${actual} (Sarvam ${hasSarvamKey() ? 'enabled' : 'key not set, browser voice'}; SMS ${smsKey() ? 'enabled' : 'key not set, demo OTP'})`);
  return {
    server,
    port: actual,
    db: state.db,
    async close() {
      await new Promise((r) => server.close(r));
      await state.db?.close();
      state.db = null;
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  start().catch((err) => {
    console.error(`Could not start Veloce on port ${PORT}: ${err.message}`);
    process.exit(1);
  });
}
