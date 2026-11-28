import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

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
  res.json({ ok: true });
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

// Malformed JSON sent to an /api route: answer in JSON, not an HTML error page.
app.use('/api', (err, _req, res, next) => {
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'body must be JSON' });
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'body too large' });
  return next(err);
});

app.use(express.static(path.join(__dirname, 'public')));

app.listen(PORT, HOST, (err) => {
  if (err) {
    console.error(`Could not start Veloce on port ${PORT}: ${err.message}`);
    process.exit(1);
  }
  console.log(`Veloce running on http://localhost:${PORT} (Sarvam ${hasSarvamKey() ? 'enabled' : 'key not set, browser voice'})`);
});
