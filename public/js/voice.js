// Veloce voice: speech-to-text and text-to-speech.
//
//   listen({ lang })      -> Promise<string>   what the rider said
//   speak(text, { lang }) -> Promise<void>     resolves when speaking finishes
//
// Uses Sarvam through our own server (./api/stt, ./api/tts) when ./api/config says { sarvam: true }.
// Otherwise, or if the config can't be read (offline, GitHub Pages, no server), it uses the
// browser Web Speech API. Errors are rejected as Error objects with a .code the UI can switch on:
//   'offline'     no internet, so speech-to-text can't run: show the typed input
//   'unsupported' this browser has no speech recognition: show the typed input
//   'permission'  microphone permission denied
//   'no-mic'      no microphone found or it is busy
//   'no-speech'   nothing was heard
//   'stt-failed'  the voice service failed; asking again uses the browser voice
//   'aborted'     a newer listen()/speak() call replaced this one
//   'no-tts'      this phone can't speak: show the text on screen
//   'tts-failed'  speaking failed: show the text on screen
// lang: 'hi' | 'en' | 'hi-IN' | 'en-IN' (any 'xx-IN' passes through). Default 'hi-IN'.

const LISTEN_MAX_MS = 10000;      // hard stop for one utterance
const NO_SPEECH_MS = 4500;        // give up if nothing is said
const END_SILENCE_MS = 750;       // stop recording quickly once the rider finishes speaking
const CONFIG_TIMEOUT_MS = 2500;
const STT_TIMEOUT_MS = 15000;
const TTS_TIMEOUT_MS = 10000;

const MESSAGES = {
  offline: 'Voice needs internet, type instead / आवाज़ के लिए इंटरनेट चाहिए, टाइप करें',
  unsupported: 'Voice is not supported in this browser, type instead / टाइप करें',
  permission: 'Microphone permission is blocked. Allow it in browser settings / माइक की अनुमति दें',
  'no-mic': 'No microphone found / माइक नहीं मिला',
  'no-speech': "Didn't hear anything, please try again / फिर से बोलें",
  'stt-failed': "Couldn't understand, please say it again / फिर से बोलें",
  aborted: 'Stopped',
  'no-tts': 'This phone cannot speak, showing text instead',
  'tts-failed': 'Could not speak, showing text instead',
};

function voiceError(code, detail) {
  const err = new Error(MESSAGES[code] || code);
  err.code = code;
  if (detail) err.detail = String(detail);
  return err;
}

function normLang(lang) {
  const l = String(lang || '').trim();
  if (/^[a-z]{2}-IN$/i.test(l)) return l.slice(0, 2).toLowerCase() + '-IN';
  if (/^en/i.test(l)) return 'en-IN';
  return 'hi-IN';
}

const isOffline = () => globalThis.navigator?.onLine === false;

async function fetchWithTimeout(url, options = {}, ms = 10000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

// ---------- config: Sarvam or browser? ----------

let configPromise = null;
let sttBroken = false;
let ttsBroken = false;

function getConfig() {
  if (!configPromise) {
    configPromise = (async () => {
      let res;
      try {
        res = await fetchWithTimeout('./api/config', { cache: 'no-store' }, CONFIG_TIMEOUT_MS);
      } catch {
        configPromise = null; // network error: check again next time we're online
        return { sarvam: false, elevenlabs: false, elevenAgent: false, ttsProvider: 'browser' };
      }
      try {
        if (!res.ok) return { sarvam: false, elevenlabs: false, elevenAgent: false, ttsProvider: 'browser' };
        const data = await res.json(); // GitHub Pages returns an HTML 404, so this throws
        const sarvam = data?.sarvam === true;
        const elevenlabs = data?.elevenlabs === true;
        const elevenAgent = data?.elevenAgent === true;
        return {
          sarvam,
          elevenlabs,
          elevenAgent,
          ttsProvider: data?.ttsProvider || (elevenlabs ? 'elevenlabs' : (sarvam ? 'sarvam' : 'browser')),
        };
      } catch {
        return { sarvam: false, elevenlabs: false, elevenAgent: false, ttsProvider: 'browser' };
      }
    })();
  }
  return configPromise;
}

async function sarvamAvailable() {
  if (isOffline()) return false;
  return (await getConfig()).sarvam;
}

async function serverTtsAvailable() {
  if (isOffline()) return false;
  const c = await getConfig();
  return c.elevenlabs || c.sarvam;
}

// ---------- one active voice session at a time ----------

let active = null; // { abort() } for the current listen
let speaking = null; // { abort() } for the current speak

export function stopListening() {
  if (active) active.abort();
}

export function stopSpeaking() {
  if (speaking) speaking.abort();
  try { globalThis.speechSynthesis?.cancel(); } catch { /* ignore */ }
}

// ---------- listen ----------

export async function listen({ lang } = {}) {
  const language = normLang(lang);
  stopListening();
  stopSpeaking(); // don't let the mic hear our own voice

  if (isOffline()) throw voiceError('offline');

  const canRecord = globalThis.MediaRecorder && globalThis.navigator?.mediaDevices?.getUserMedia;
  const hasSR = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
  const sarvamOk = async () => !sttBroken && canRecord && (await sarvamAvailable());
  // Phone recogniser first (instant, free); Sarvam only when the phone has none or can't do this language
  if (hasSR) {
    try { return await browserListen(language); } catch (err) {
      if (err?.code === 'unsupported' && (await sarvamOk())) return sarvamListen(language);
      throw err;
    }
  }
  if (await sarvamOk()) return sarvamListen(language);
  return browserListen(language);
}

const SR_ERRORS = {
  'not-allowed': 'permission',
  'service-not-allowed': 'permission',
  'audio-capture': 'no-mic',
  'no-speech': 'no-speech',
  network: 'offline',
  aborted: 'aborted',
  'language-not-supported': 'unsupported',
};

function browserListen(language) {
  const SR = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
  if (!SR) return Promise.reject(voiceError('unsupported'));

  return new Promise((resolve, reject) => {
    const rec = new SR();
    rec.lang = language;
    rec.interimResults = false;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    let done = false;
    let transcript = '';
    const session = {};
    const finish = (err, text) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (active === session) active = null;
      if (err) reject(err); else resolve(text);
    };
    session.abort = () => {
      try { rec.abort(); } catch { /* ignore */ }
      finish(voiceError('aborted'));
    };

    rec.onresult = (e) => {
      const parts = [];
      let final = false;
      for (let i = 0; i < e.results.length; i++) {
        parts.push(e.results[i][0]?.transcript || '');
        if (e.results[i].isFinal) final = true;
      }
      transcript = parts.join(' ').replace(/\s+/g, ' ').trim();
      if (final && transcript) {
        try { rec.stop(); } catch { /* ignore */ }
        finish(null, transcript);
      }
    };
    rec.onerror = (e) => finish(voiceError(SR_ERRORS[e.error] || 'stt-failed', e.error));
    rec.onend = () => (transcript ? finish(null, transcript) : finish(voiceError('no-speech')));

    const timer = setTimeout(() => { try { rec.stop(); } catch { /* ignore */ } }, LISTEN_MAX_MS);
    active = session;
    try {
      rec.start();
    } catch (err) {
      finish(voiceError('unsupported', err?.message));
    }
  });
}

async function sarvamListen(language) {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
  } catch (err) {
    const denied = err?.name === 'NotAllowedError' || err?.name === 'SecurityError';
    throw voiceError(denied ? 'permission' : 'no-mic', err?.message);
  }

  let blob;
  try {
    blob = await record(stream);
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
  if (!blob || blob.size < 1000) throw voiceError('no-speech');

  let data;
  try {
    const res = await fetchWithTimeout(`./api/stt?lang=${encodeURIComponent(language)}`, {
      method: 'POST',
      headers: { 'Content-Type': blob.type || 'audio/webm' },
      body: blob,
    }, STT_TIMEOUT_MS);
    if (!res.ok) throw new Error(`stt HTTP ${res.status}`);
    data = await res.json();
  } catch (err) {
    if (isOffline()) throw voiceError('offline');
    sttBroken = true; // use the browser voice from now on in this session
    throw voiceError('stt-failed', err?.message);
  }
  const text = String(data?.transcript || '').trim();
  if (!text) throw voiceError('no-speech');
  return text;
}

// Records until the rider stops talking (simple loudness check), or the time limits hit.
function record(stream) {
  return new Promise((resolve, reject) => {
    const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    const mimeType = types.find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
    let rec;
    try {
      rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    } catch (err) {
      reject(voiceError('no-mic', err?.message));
      return;
    }

    const chunks = [];
    let aborted = false;
    let ctx = null;
    let poll = null;
    const started = Date.now();
    let heardAt = 0;
    let lastLoud = 0;
    const session = {};

    const cleanup = () => {
      clearInterval(poll);
      clearTimeout(hardStop);
      if (ctx) ctx.close().catch(() => {});
      if (active === session) active = null;
    };
    const stop = () => { if (rec.state !== 'inactive') rec.stop(); };
    session.abort = () => { aborted = true; stop(); };

    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onerror = (e) => { cleanup(); reject(voiceError('no-mic', e?.error?.message)); };
    rec.onstop = () => {
      cleanup();
      if (aborted) reject(voiceError('aborted'));
      else if (!heardAt && ctx) reject(voiceError('no-speech'));
      else resolve(new Blob(chunks, { type: rec.mimeType || mimeType || 'audio/webm' }));
    };

    const hardStop = setTimeout(stop, LISTEN_MAX_MS);
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (AC) {
      try {
        ctx = new AC();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const buf = new Float32Array(analyser.fftSize);
        poll = setInterval(() => {
          analyser.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
          const rms = Math.sqrt(sum / buf.length);
          const now = Date.now();
          if (rms > 0.02) { lastLoud = now; if (!heardAt) heardAt = now; }
          if (heardAt && now - lastLoud > END_SILENCE_MS) stop();
          if (!heardAt && now - started > NO_SPEECH_MS) stop();
        }, 100);
      } catch {
        ctx = null; // no loudness check: rely on the time limit
      }
    }

    active = session;
    rec.start(250);
  });
}

// ---------- speak ----------

export async function speak(text, { lang } = {}) {
  const say = String(text ?? '').trim();
  if (!say) return;
  const language = normLang(lang);
  stopListening();
  stopSpeaking();

  if (!ttsBroken && globalThis.Audio && (await serverTtsAvailable())) {
    try {
      await sarvamSpeak(say, language);
      return;
    } catch (err) {
      if (err?.code === 'aborted') throw err;
      if (!isOffline()) ttsBroken = true;
      // fall through to the browser voice
    }
  }
  await browserSpeak(say, language);
}

async function sarvamSpeak(text, language) {
  const res = await fetchWithTimeout('./api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, lang: language }),
  }, TTS_TIMEOUT_MS);
  if (!res.ok) throw voiceError('tts-failed', `tts HTTP ${res.status}`);
  const blob = await res.blob();
  if (!blob.size) throw voiceError('tts-failed', 'empty audio');

  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  audio.preload = 'auto';
  return new Promise((resolve, reject) => {
    let done = false;
    const session = {};
    const finish = (err) => {
      if (done) return;
      done = true;
      URL.revokeObjectURL(url);
      if (speaking === session) speaking = null;
      if (err) reject(err); else resolve();
    };
    session.abort = () => { try { audio.pause(); } catch { /* ignore */ } finish(voiceError('aborted')); };
    speaking = session;
    audio.onended = () => finish();
    audio.onerror = () => finish(voiceError('tts-failed', 'audio playback error'));
    Promise.resolve(audio.play()).catch((err) => finish(voiceError('tts-failed', err?.message)));
  });
}

// Voices load asynchronously in Chrome; wait briefly for them.
function loadVoices(synth) {
  const now = synth.getVoices?.() || [];
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      synth.removeEventListener?.('voiceschanged', done);
      resolve(synth.getVoices?.() || []);
    };
    const timer = setTimeout(done, 1000);
    synth.addEventListener?.('voiceschanged', done);
  });
}

function pickVoice(voices, language) {
  const norm = (v) => String(v.lang || '').replace('_', '-').toLowerCase();
  const want = language.toLowerCase();
  const prefix = want.slice(0, 2);
  const offline = isOffline();
  const rank = (list) => (offline ? [...list].sort((a, b) => (b.localService ? 1 : 0) - (a.localService ? 1 : 0)) : list);
  return (
    rank(voices.filter((v) => norm(v) === want))[0] ||
    rank(voices.filter((v) => norm(v).startsWith(prefix)))[0] ||
    rank(voices.filter((v) => norm(v) === 'en-in'))[0] ||
    null
  );
}

async function browserSpeak(text, language) {
  const synth = globalThis.speechSynthesis;
  const Utterance = globalThis.SpeechSynthesisUtterance;
  if (!synth || !Utterance) throw voiceError('no-tts');

  const voice = pickVoice(await loadVoices(synth), language);

  return new Promise((resolve, reject) => {
    const u = new Utterance(text);
    u.lang = voice?.lang || language;
    if (voice) u.voice = voice;
    u.rate = 0.95;

    let done = false;
    const session = {};
    const finish = (err) => {
      if (done) return;
      done = true;
      clearTimeout(safety);
      if (speaking === session) speaking = null;
      if (err) reject(err); else resolve();
    };
    session.abort = () => finish(voiceError('aborted'));
    // Some browsers never fire onend; don't leave the caller waiting forever.
    const safety = setTimeout(() => finish(), Math.max(4000, text.length * 120) + 3000);

    u.onend = () => finish();
    u.onerror = (e) => {
      const stopped = e?.error === 'interrupted' || e?.error === 'canceled';
      finish(voiceError(stopped ? 'aborted' : 'tts-failed', e?.error));
    };

    speaking = session;
    try {
      synth.speak(u);
      synth.resume?.(); // Chrome sometimes starts paused
    } catch (err) {
      finish(voiceError('tts-failed', err?.message));
    }
  });
}
