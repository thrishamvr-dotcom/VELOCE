import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import crypto from 'node:crypto';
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

// Languages Sarvam TTS supports.
const TTS_LANGS = new Set(['bn-IN', 'en-IN', 'gu-IN', 'hi-IN', 'kn-IN', 'ml-IN', 'mr-IN', 'od-IN', 'pa-IN', 'ta-IN', 'te-IN']);

app.disable('x-powered-by');

// Tells the client which voice engine to use. Never exposes the key itself.
app.get('/api/config', (_req, res) => {
  res.json({ sarvam: hasSarvamKey() });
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

app.post('/api/tts', express.json({ limit: '32kb' }), async (req, res) => {
  if (!hasSarvamKey()) return res.status(503).json({ error: 'key not set' });

  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!text) return res.status(400).json({ error: 'text is required' });
  if (text.length > TTS_MAX_CHARS) return res.status(400).json({ error: `text is longer than ${TTS_MAX_CHARS} characters` });
  const lang = normLang(req.body?.lang || 'hi-IN');
  if (!lang) return res.status(400).json({ error: `lang not supported: ${req.body?.lang}` });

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
  res.set({ 'Content-Type': 'audio/wav', 'Content-Length': String(wav.length), 'Cache-Control': 'no-store' });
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

// POST /api/sos {lat, lng} -> {sent:true} | {sent:false, reason}
api.post('/sos', auth, async (req, res) => {
  const coord = (v, max) => (v == null || v === '' ? null : (Number.isFinite(Number(v)) && Math.abs(Number(v)) <= max ? Number(v) : undefined));
  const lat = coord(req.body?.lat, 90);
  const lng = coord(req.body?.lng, 180);
  if (lat === undefined || lng === undefined) return res.status(400).json({ error: 'lat/lng must be numbers' });
  const u = req.user;
  await state.db.addSos({ id: crypto.randomUUID(), userId: u.id, lat, lng, ts: nowIso() });

  if (!smsKey()) return res.json({ ok: true, sent: false, reason: 'key not set' });
  const numbers = profileOut(u).contacts.map((c) => c.phone.slice(3));
  if (!numbers.length) return res.json({ ok: true, sent: false, reason: 'no contacts' });
  if (!allow(`sos:${u.id}`, 5, 10 * 60e3)) return res.status(429).json({ ok: true, sent: false, reason: 'too many SOS messages, call instead' });
  const where = lat != null && lng != null ? `https://maps.google.com/?q=${lat.toFixed(5)},${lng.toFixed(5)}` : 'location not available';
  const who = u.name || 'a Veloce rider';
  const message = `SOS from ${who}. Needs help now. Location: ${where}${u.vehicle_no ? ` Vehicle: ${u.vehicle_no}` : ''} - Veloce`;
  const sent = await fast2sms({ route: 'q', message, language: 'english', flash: 0, numbers: numbers.join(',') });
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
app.get('/admin', async (req, res) => {
  const want = adminToken();
  if (!want) return res.status(404).json({ error: 'not found' });
  const bearer = /^Bearer\s+(.+)$/.exec(req.get('authorization') || '')?.[1];
  const given = bearer || (typeof req.query.key === 'string' ? req.query.key : '');
  res.set('Cache-Control', 'no-store');
  if (!given || !safeEqual(given, want)) return res.status(401).json({ error: 'admin token required' });
  if (!state.db) return res.status(503).json({ error: 'database unavailable' });

  htmlHeaders(res);
  const stats = await state.db.adminStats(istMidnightIso(istDay()));
  const riders = await state.db.latestRiders(50);
  const when = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '-');
  const tiles = [['Total riders', stats.riders], ['Signups today', stats.signupsToday], ['Entries synced', stats.entries], ['SOS events', stats.sos], ['Receipts', stats.receipts]]
    .map(([k, v]) => `<dt>${k}</dt><dd>${Number(v).toLocaleString('en-IN')}</dd>`).join('');
  const rows = riders.map((r) => `<tr><td>${escapeHtml(r.name || '-')}</td><td>${escapeHtml(r.phone_masked)}</td><td>${escapeHtml(r.lang || '-')}</td>
<td>${escapeHtml(when(r.created_at))}</td><td>${escapeHtml(when(r.last_seen_at))}</td><td class="n">${r.entry_count}</td></tr>`).join('');
  return res.type('html').send(page('Veloce admin', `<div class="card" style="max-width:960px">
<h1>Veloce admin</h1><p>Database: ${escapeHtml(state.db.kind)}. Times in IST.</p>
<dl>${tiles}</dl>
<h2 style="font-size:18px">Latest ${riders.length} riders</h2>
<div style="overflow-x:auto"><table><thead><tr><th>Name</th><th>Phone</th><th>Language</th><th>Signed up</th><th>Last active</th><th class="n">Entries</th></tr></thead>
<tbody>${rows || '<tr><td colspan="6">No riders yet</td></tr>'}</tbody></table></div></div>`));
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
    const prune = setInterval(() => state.db?.pruneExpired(nowIso()).catch(() => {}), 60 * 60e3);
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
