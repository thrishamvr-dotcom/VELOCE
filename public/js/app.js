// Veloce app (new UI). Built screen by screen.
// Backend modules from Claude Code: ./voice.js, ./parser.js, ./storage.js
import { getSettings, saveSettings, addEntry, getToday, getRange } from './storage.js';
import { setToken, getToken, syncNow, pushProfile, sendSos as serverSos, makeReceipt, logout } from './sync.js';
import { parseEntry, parseIntent } from './parser.js';
import { nearbyIntent, answerNearby, nT, KINDS, kindName, getPosition, geocode } from './nearby.js';
import { pastT, renderPast, PAST_WORDS } from './past.js';
import { openRideMode, rideTitle, SOS_WORDS as SOS_ANY_LANG } from './ridemode.js';
import { answerAsk, QUESTION, PLACE_CUE } from './ask.js';
import { renderDeliveries, announceNext, stopHeard } from './deliveries.js';
import { parseOrderSpeech, looksLikeOrder, checkOrder, sayCheck, showCheck, pT, DEFAULT_COSTS } from './profit.js';
import { listen, speak, stopListening, stopSpeaking } from './voice.js';
import { openIncomeStatsView } from './income.js';
import { openChaiPoint, chaiPointLabel } from './chaipoint.js';
import { startDemo, endDemo } from './demo.js';

const $ = (id) => document.getElementById(id);

// The free online voice refuses requests that carry this site's address, so never send it.
if (!document.querySelector('meta[name="referrer"]')) {
  const m = document.createElement('meta'); m.name = 'referrer'; m.content = 'no-referrer'; document.head.prepend(m);
}

// ---------- Clean speech ----------
// Voices read symbols aloud ("exclamation", "question mark", "dot") when the text has
// punctuation or when the phone falls back to a voice for another language.
// So: strip symbols, and only speak when a matching voice exists (or Sarvam is on).
function speakable(text) {
  return String(text)
    .replace(/[✀-➿☀-⛿\u{1F300}-\u{1FAFF}✓✔]/gu, ' ')   // emoji / tick marks
    .replace(/['’`]/g, '')                                              // You're -> Youre (no pause)
    .replace(/[!?¿¡।॥…“”"()\[\]{}<>*_#~|\\/^=+]/g, ' ')                // symbols voices read out
    .replace(/[–—-]/g, ' ')
    .replace(/[,.;:]/g, ' ')                                            // some voices (e.g. Malayalam) read "dot", "comma"
    .replace(/\s{2,}/g, ' ')
    .trim();
}
let voiceConfig = null;
async function getVoiceConfig() {
  if (voiceConfig !== null) return voiceConfig;
  try {
    const r = await fetch('./api/config', { cache: 'no-store' });
    if (r.ok && (r.headers.get('content-type') || '').includes('json')) {
      const d = await r.json();
      voiceConfig = {
        sarvam: d?.sarvam === true,
        elevenlabs: d?.elevenlabs === true,
        elevenAgent: d?.elevenAgent === true,
        ttsProvider: d?.ttsProvider || (d?.elevenlabs ? 'elevenlabs' : (d?.sarvam ? 'sarvam' : 'browser')),
      };
      return voiceConfig;
    }
  } catch { /* offline or no backend */ }
  voiceConfig = { sarvam: false, elevenlabs: false, elevenAgent: false, ttsProvider: 'browser' };
  return voiceConfig;
}
async function hasSarvam() { return (await getVoiceConfig()).sarvam; }
// Warm config cache on load so the first voice reply never stalls on /api/config.
setTimeout(() => { getVoiceConfig().catch(() => {}); }, 0);
let voiceList = [];
function voicesReady() {
  const synth = window.speechSynthesis;
  if (!synth) return Promise.resolve([]);
  const v = synth.getVoices();
  if (v.length) { voiceList = v; return Promise.resolve(v); }
  // Android Chrome loads voices slowly and sometimes never fires 'voiceschanged': poll for up to 2.5 s.
  return new Promise((res) => {
    let n = 0;
    const done = () => { clearInterval(poll); voiceList = synth.getVoices(); res(voiceList); };
    const poll = setInterval(() => { if (synth.getVoices().length || ++n >= 10) done(); }, 250);
    synth.addEventListener('voiceschanged', done, { once: true });
  });
}
// Speak only clean text, always in the asked language:
// 1) Sarvam (if the server has a key)  2) this device's voice for that language
// 3) an online voice for that language (for laptops/phones with no Malayalam, Tamil... voice).
// Never falls back to an English voice, so nothing is read wrongly.
async function hasLocalVoice(lang) {
  const want = lang.slice(0, 2).toLowerCase();
  return (await voicesReady()).some((v) => String(v.lang).toLowerCase().replace('_', '-').startsWith(want));
}
// One audio element for the whole app, "unlocked" on the first tap so Android lets it play later.
const voiceAudio = new Audio();
voiceAudio.preload = 'auto';
const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
const voiceInfo = { engine: '-', unlocked: false, lastError: '' };
function unlockVoice() {
  if (voiceInfo.unlocked) return;
  voiceInfo.unlocked = true;
  try {
    const s = window.speechSynthesis;
    if (s) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; s.speak(u); }
  } catch { /* ignore */ }
  try { voiceAudio.src = SILENT_WAV; Promise.resolve(voiceAudio.play()).catch(() => { }); } catch { /* ignore */ }
  voicesReady();
}
document.addEventListener('pointerdown', unlockVoice, { capture: true });
document.addEventListener('keydown', unlockVoice, { capture: true });

// ---------- Dark / Light Mode Theme ----------
// Light by default for everyone. Dark only when the rider picks it (toggle or Settings).
// A new key: earlier versions auto-saved 'dark' from the phone's setting, which must not stick.
const THEME_KEY = 'veloce_theme_choice';
function getTheme() {
  try { return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'; } catch { return 'light'; }
}

function setTheme(theme, chosen = true) {
  const isDark = theme === 'dark';
  document.body.classList.toggle('dark-mode', isDark);
  if (chosen) {
    try { localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light'); } catch { /* storage off */ }
    try { saveSettings({ theme }); } catch {}
  }
  const btn = $('hm-theme-btn');
  if (btn) btn.textContent = isDark ? '☀️' : '🌙';
  const incBtn = $('inc-theme-btn');
  if (incBtn) incBtn.textContent = isDark ? '☀️' : '🌙';
}

function toggleTheme() {
  const current = document.body.classList.contains('dark-mode') ? 'dark' : 'light';
  setTheme(current === 'dark' ? 'light' : 'dark');
}
try { setTheme(getTheme(), false); } catch {}
setTimeout(() => {
  $('hm-theme-btn')?.addEventListener('click', toggleTheme);
}, 200);

let onlineSayCancel = null;
function onlineSay(text, lang) {
  return new Promise((done) => {
    if (onlineSayCancel) onlineSayCancel();
    const a = voiceAudio;
    try { a.pause(); } catch { /* ignore */ }
    let finished = false;
    const t = setTimeout(() => end(), 9000);
    function end() {
      if (finished) return;
      finished = true;
      clearTimeout(t);
      a.onended = null; a.onerror = null;
      if (onlineSayCancel === end) onlineSayCancel = null;
      done();
    }
    onlineSayCancel = () => { try { a.pause(); a.currentTime = 0; } catch { /* ignore */ } end(); };
    a.onended = end;
    a.onerror = () => { voiceInfo.lastError = 'online voice refused'; end(); };
    a.src = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${lang.slice(0, 2)}&q=${encodeURIComponent(text.slice(0, 190))}`;
    Promise.resolve(a.play()).catch((e) => { voiceInfo.lastError = `online voice blocked: ${e?.name || e}`; end(); });
  });
}

// Android-safe device voice: never cancel-and-speak in the same instant (Android Chrome silently drops it),
// and report false if speech didn't actually start, so talk() can switch to the online voice.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function deviceSpeak(text, lang) {
  const synth = window.speechSynthesis;
  if (!synth || !window.SpeechSynthesisUtterance) return false;
  const voices = await voicesReady();
  const norm = (v) => String(v.lang).toLowerCase().replace('_', '-');
  const want = lang.toLowerCase();
  const voice = voices.find((v) => norm(v) === want) || voices.find((v) => norm(v).startsWith(want.slice(0, 2)));
  if (!voice) return false;
  if (synth.speaking || synth.pending) { try { synth.cancel(); } catch { /* ignore */ } await sleep(80); }
  return new Promise((res) => {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice; u.lang = voice.lang; u.rate = 0.95; u.volume = 1;
    let started = false; let finished = false;
    const fin = (ok) => { if (finished) return; finished = true; clearTimeout(watch); clearTimeout(cap); res(ok); };
    u.onstart = () => { started = true; };
    u.onend = () => fin(true);
    u.onerror = (e) => { voiceInfo.lastError = `device voice: ${e?.error || 'error'}`; fin(started || e?.error === 'interrupted' || e?.error === 'canceled'); };
    // Didn't start within 800 ms -> treat as dropped and move straight to fallback
    const watch = setTimeout(() => { if (!started && !synth.speaking) { try { synth.cancel(); } catch { /* ignore */ } voiceInfo.lastError = 'device voice did not start'; fin(false); } }, 800);
    const cap = setTimeout(() => fin(true), Math.max(4000, text.length * 120) + 3000);
    try { synth.speak(u); synth.resume?.(); } catch { fin(false); }
  });
}
// Track every speech recognizer the app opens, so speaking switches the mic off everywhere (no self-hearing)
const liveRecs = new Set();
['SpeechRecognition', 'webkitSpeechRecognition'].forEach((k) => {
  const Orig = window[k];
  if (!Orig || Orig.__veloceWrapped) return;
  function Tracked(...args) {
    const r = new Orig(...args);
    liveRecs.add(r);
    try { r.addEventListener('end', () => liveRecs.delete(r)); } catch { /* ignore */ }
    return r;
  }
  Tracked.prototype = Orig.prototype;
  Tracked.__veloceWrapped = true;
  window[k] = Tracked;
});
let talkSeq = 0; // a newer talk() or an interrupt makes older ones stop (no overlapping voices)
function stopActiveAudio() {
  try { if (onlineSayCancel) onlineSayCancel(); } catch {}
  try { window.speechSynthesis?.cancel(); } catch {}
  try { if (voiceAudio) { voiceAudio.pause(); voiceAudio.currentTime = 0; } } catch {}
  try { stopSpeaking(); } catch {}
}
function interruptSpeech() {
  talkSeq += 1;
  stopActiveAudio();
  speakingNow = 0;
  speakingEvent();
}
// Half-duplex: every mic stops while Veloce speaks (a phone mic hears its own speaker and cuts the answer off).
// To interrupt, the rider taps the orb.
function micOffForSpeech() { liveRecs.forEach((r) => { try { r.abort(); } catch { /* ignore */ } }); liveRecs.clear(); }
let speakingNow = 0;
const speakingEvent = () => window.dispatchEvent(new CustomEvent('veloce-speaking', { detail: speakingNow > 0 }));
async function talk(text, lang) {
  const clean = speakable(text);
  if (!clean) return;
  const mine = ++talkSeq;
  // Always silence any previously playing voice immediately so two voices never coincide
  stopActiveAudio();
  speakingNow += 1; speakingEvent(); micOffForSpeech();
  try {
    const cfg = await getVoiceConfig();
    if (mine !== talkSeq) return;
    // Server TTS first when ElevenLabs or Sarvam is configured
    if ((cfg.elevenlabs || cfg.sarvam) && navigator.onLine !== false) {
      if (cfg.elevenlabs) {
        try { await speak(clean, { lang }); voiceInfo.engine = 'server voice'; return; } catch (e) { if (e?.code === 'aborted' || mine !== talkSeq) return; }
      }
    }
    // Phone voice next (instant, free); Sarvam voice only when this phone has no voice for the language
    if (mine !== talkSeq) return;
    if (await deviceSpeak(clean, lang)) { voiceInfo.engine = 'phone voice'; return; }
    if (mine !== talkSeq) return; // something newer is on screen: don't speak this late
    if (cfg.sarvam && !cfg.elevenlabs) {
      if (mine !== talkSeq) return;
      try { await speak(clean, { lang }); voiceInfo.engine = 'Sarvam'; return; } catch (e) { if (e?.code === 'aborted' || mine !== talkSeq) return; }
    }
    if (mine === talkSeq && navigator.onLine !== false) { voiceInfo.engine = 'online voice'; await onlineSay(clean, lang); }
  } catch { /* the words are on screen */ } finally {
    speakingNow = Math.max(0, speakingNow - 1);
    if (mine === talkSeq) speakingNow = 0;
    speakingEvent();
  }
}

function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  const nav = id === 'home' || id === 'past'; // the toolbar belongs to these two
  $('toolbar').hidden = !nav;
  $('app').classList.toggle('has-nav', nav);
  document.querySelectorAll('#toolbar [data-opt]').forEach((b) => b.classList.toggle('on', b.dataset.opt === id));
}

function toast(msg, ms = 2600) {
  const t = document.createElement('div');
  t.className = 'toast2';
  t.setAttribute('role', 'status');
  t.textContent = msg;
  $('app').append(t);
  setTimeout(() => t.remove(), ms);
}

// ---------- STEP 1 -> Language setup / Home (skip phone/OTP login step) ----------
$('start').addEventListener('click', () => {
  goNext();
});

$('try-demo').addEventListener('click', async () => {
  const b = $('try-demo');
  if (b.disabled) return;
  b.disabled = true;
  try {
    // Use the visitor's area for the sample deliveries if location comes quickly
    const here = await Promise.race([getPosition().catch(() => null), new Promise((r) => { setTimeout(() => r(null), 2500); })]);
    if (!(await startDemo({ here }))) { toast('This phone already has a rider. Please log in.'); return; }
    clearInterval(slideTimer);
    goNext();
  } catch { toast('Could not start the demo. Please try again.'); } finally { b.disabled = false; }
});
$('demo-exit').addEventListener('click', async () => {
  try { await endDemo(); } catch { /* storage unavailable */ }
  window.location.reload();
});

// ---------- Carousel ----------
const carousel = $('carousel');
const dots = [...document.querySelectorAll('#dots .dot')];
let slideTimer = null;
let current = 0;

function goTo(i, smooth = true) {
  current = (i + dots.length) % dots.length;
  carousel.scrollTo({ left: current * carousel.clientWidth, behavior: smooth ? 'smooth' : 'auto' });
  dots.forEach((d, k) => d.classList.toggle('on', k === current));
}
function startCarousel() {
  clearInterval(slideTimer);
  slideTimer = setInterval(() => goTo(current + 1), 3500);
}
dots.forEach((d, k) => d.addEventListener('click', () => { goTo(k); startCarousel(); }));
let scrollT;
carousel.addEventListener('scroll', () => {
  clearTimeout(scrollT);
  scrollT = setTimeout(() => {
    const i = Math.round(carousel.scrollLeft / carousel.clientWidth);
    if (i !== current) { current = i; dots.forEach((d, k) => d.classList.toggle('on', k === i)); }
  }, 80);
});
carousel.addEventListener('pointerdown', () => clearInterval(slideTimer)); // user is swiping

// ---------- OTP login ----------
// Backend contract (server.js, built by Claude Code):
//   POST ./api/otp/send   {phone}        -> {ok:true} or {ok:true, demo:true, code:'123456'} when no SMS key
//   POST ./api/otp/verify {phone, code}  -> {ok:true} | {ok:false, error}
// If there is no server (e.g. GitHub Pages), the app falls back to an on-device demo code.
const otp = { phone: '', localCode: null, resendTimer: null, server: null };

async function api(path, body) {
  try {
    const res = await fetch(path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const type = res.headers.get('content-type') || '';
    if (!type.includes('application/json')) return null; // no backend route
    return { status: res.status, data: await res.json() };
  } catch {
    return null; // offline or no server
  }
}

$('phone').addEventListener('input', (e) => {
  e.target.value = e.target.value.replace(/\D/g, '').slice(0, 10);
  $('phone-err').textContent = '';
});

$('phone-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const phone = $('phone').value;
  if (!/^[6-9]\d{9}$/.test(phone)) {
    $('phone-err').textContent = 'Enter a valid 10-digit mobile number';
    return;
  }
  $('send-otp').disabled = true;
  $('send-otp').textContent = 'Sending…';
  await sendOtp(phone);
  $('send-otp').disabled = false;
  $('send-otp').textContent = 'Send OTP';
});

async function sendOtp(phone) {
  otp.phone = phone;
  otp.localCode = null;
  const r = await api('./api/otp/send', { phone: '+91' + phone });
  let demoCode = null;
  if (!r) {
    otp.localCode = String(Math.floor(100000 + Math.random() * 900000));
    demoCode = otp.localCode;
  } else if (!r.data.ok) {
    $('phone-err').textContent = r.data.error || 'Could not send OTP. Try again.';
    return;
  } else if (r.data.demo) {
    demoCode = r.data.code;
  }
  $('otp-to').textContent = `+91 ${phone.slice(0, 5)} ${phone.slice(5)}`;
  $('otp-demo').hidden = !demoCode;
  if (demoCode) $('otp-demo').textContent = `Demo mode (SMS key not set). Your code is ${demoCode}`;
  $('phone-form').hidden = true;
  $('otp-form').hidden = false;
  $('otp-err').textContent = '';
  clearBoxes();
  boxes[0].focus();
  startResendTimer();
}

const boxes = [...document.querySelectorAll('#otp-boxes input')];
function clearBoxes() { boxes.forEach((b) => (b.value = '')); }
function code() { return boxes.map((b) => b.value).join(''); }

boxes.forEach((b, i) => {
  b.addEventListener('input', () => {
    const digits = b.value.replace(/\D/g, '');
    if (digits.length > 1) { // pasted or autofilled the whole code
      digits.slice(0, 6).split('').forEach((d, k) => { if (boxes[k]) boxes[k].value = d; });
      boxes[Math.min(digits.length, 6) - 1].focus();
    } else {
      b.value = digits;
      if (digits && boxes[i + 1]) boxes[i + 1].focus();
    }
    $('otp-err').textContent = '';
    if (code().length === 6) $('otp-form').requestSubmit();
  });
  b.addEventListener('keydown', (e) => {
    if (e.key === 'Backspace' && !b.value && boxes[i - 1]) boxes[i - 1].focus();
  });
});

$('otp-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const c = code();
  if (c.length !== 6) { $('otp-err').textContent = 'Enter all 6 digits'; return; }
  $('verify-otp').disabled = true;
  $('verify-otp').textContent = 'Verifying…';
  let ok = false;
  let err = 'Wrong code. Please try again.';
  if (otp.localCode) {
    ok = c === otp.localCode;
  } else {
    const r = await api('./api/otp/verify', { phone: '+91' + otp.phone, code: c });
    if (r) { ok = !!r.data.ok; if (r.data.error) err = r.data.error; if (ok) otp.server = r.data; }
    else err = 'No connection. Try again.';
  }
  $('verify-otp').disabled = false;
  $('verify-otp').textContent = 'Verify';
  if (!ok) {
    $('otp-err').textContent = err;
    $('otp-boxes').classList.remove('shake'); void $('otp-boxes').offsetWidth; $('otp-boxes').classList.add('shake');
    clearBoxes(); boxes[0].focus();
    return;
  }
  clearInterval(otp.resendTimer);
  clearInterval(slideTimer);
  try {
    await endDemo(); // demo data must never reach a real account
    const prev = await getSettings();
    const phone = '+91' + otp.phone;
    const switched = Boolean(prev.phone && prev.phone !== phone);
    // A different number on this phone = a different rider: send the previous rider's entries to
    // their own account, then wipe this phone so nothing mixes into the new account.
    if (switched) await logout({ keepData: false });
    const fresh = switched
      ? { name: '', age: '', lang: '', contacts: [], vehicleNo: '', insurance: {}, contactName: '', contactPhone: '' } : {};
    await saveSettings({ ...fresh, phone, verified: true, loginAt: new Date().toISOString() });
    const srv = otp.server;
    if (srv?.token) {
      // Returning rider on a new phone: bring back their saved profile from the server
      const p = srv.profile || {};
      const back = {};
      if (p.name) back.name = p.name;
      if (p.age != null) back.age = p.age;
      if (p.lang) back.lang = p.lang;
      if (p.vehicleNo) back.vehicleNo = p.vehicleNo;
      if (p.insurance && Object.keys(p.insurance).length) back.insurance = p.insurance;
      if (Array.isArray(p.contacts) && p.contacts.length) {
        back.contacts = p.contacts; back.contactName = p.contacts[0].name; back.contactPhone = p.contacts[0].phone;
      }
      if (Object.keys(back).length) await saveSettings(back);
      setToken(srv.token); // starts syncing: pulls this rider's entries from the server
      syncNow().then((r) => { if (r?.pulled && $('home').classList.contains('active')) { refreshToday(); refreshWeek(); } });
    }
    otp.server = null;
  } catch { /* storage unavailable */ }
  toast('Logged in ✓');
  goNext();
});

function startResendTimer() {
  let s = 30;
  const btn = $('resend');
  btn.disabled = true;
  btn.textContent = `Resend in ${s}s`;
  clearInterval(otp.resendTimer);
  otp.resendTimer = setInterval(() => {
    s -= 1;
    if (s <= 0) { clearInterval(otp.resendTimer); btn.disabled = false; btn.textContent = 'Resend OTP'; }
    else btn.textContent = `Resend in ${s}s`;
  }, 1000);
}
$('resend').addEventListener('click', () => sendOtp(otp.phone));
$('change-num').addEventListener('click', () => {
  clearInterval(otp.resendTimer);
  $('otp-form').hidden = true;
  $('phone-form').hidden = false;
  $('phone').focus();
});

// ---------- Voice input for phone number and OTP ----------
// Turns speech like "98765 43210", "nine eight seven…", "double five", "नौ आठ सात" into digits.
const DIGIT_WORDS = {
  zero: 0, oh: 0, o: 0, one: 1, two: 2, to: 2, too: 2, three: 3, four: 4, for: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  शून्य: 0, ज़ीरो: 0, जीरो: 0, एक: 1, दो: 2, तीन: 3, चार: 4, पांच: 5, पाँच: 5, छह: 6, छः: 6, छे: 6, सात: 7, आठ: 8, नौ: 9,
  shunya: 0, ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, che: 6, saat: 7, aath: 8, nau: 9,
};
const NATIVE_ZERO = [0x966, 0x9E6, 0xA66, 0xAE6, 0xBE6, 0xC66, 0xCE6, 0xD66]; // Deva, Beng, Guru, Gujr, Taml, Telu, Knda, Mlym
function toAsciiDigits(t) {
  return String(t).replace(/[०-९০-৯੦-੯૦-૯௦-௯౦-౯೦-೯൦-൯]/g, (ch) => {
    const c = ch.codePointAt(0);
    const z = NATIVE_ZERO.find((b) => c >= b && c <= b + 9);
    return String(c - z);
  });
}
function spokenDigits(text) {
  const words = toAsciiDigits(text).toLowerCase().replace(/[,.\-]/g, ' ').split(/\s+/).filter(Boolean);
  let out = '';
  let repeat = 1;
  for (const w of words) {
    if (w === 'double' || w === 'डबल') { repeat = 2; continue; }
    if (w === 'triple' || w === 'ट्रिपल') { repeat = 3; continue; }
    let d = '';
    if (/^\d+$/.test(w)) d = w;
    else if (w in DIGIT_WORDS) d = String(DIGIT_WORDS[w]);
    if (d) { out += d.length === 1 ? d.repeat(repeat) : d; repeat = 1; }
  }
  return out;
}

async function voiceDigits(button, want) {
  if (button.classList.contains('listening')) return '';
  button.classList.add('listening');
  try {
    const heard = await listen({ lang: 'hi-IN' }); // understands Indian English and Hindi digits
    return spokenDigits(heard).slice(0, want);
  } catch (err) {
    if (err?.code !== 'aborted') toast(err?.message || 'Could not hear you. Please type.');
    return '';
  } finally {
    button.classList.remove('listening');
  }
}

$('phone-mic')?.addEventListener('click', async () => {
  const num = await voiceDigits($('phone-mic'), 12);
  if (!num) return;
  const ten = num.length > 10 ? num.slice(-10) : num; // drop a spoken 91 / 0 prefix
  $('phone').value = ten;
  $('phone-err').textContent = ten.length === 10 ? '' : `Heard ${ten.length} digits. Please say all 10.`;
  if (/^[6-9]\d{9}$/.test(ten)) $('phone-form').requestSubmit();
});

$('otp-mic')?.addEventListener('click', async () => {
  const c = await voiceDigits($('otp-mic'), 6);
  if (!c) return;
  boxes.forEach((b, i) => (b.value = c[i] || ''));
  if (c.length === 6) $('otp-form').requestSubmit();
  else $('otp-err').textContent = 'Please say all 6 digits';
});

// After login: next screen (built in the next step)
async function goNext() {
  hm.greeted = false; // greet on every fresh login
  let settings = {};
  try { settings = await getSettings(); } catch { /* ignore */ }
  if (settings.name) startHome();
  else startProfile(settings);
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js?v=58').then((reg) => {
    reg.update();
  }).catch(() => { });
}

// ---------- STEP 3: voice profile (language -> name -> age) ----------
const LANGS = {
  'en-IN': 'English', 'hi-IN': 'हिंदी', 'mr-IN': 'मराठी', 'bn-IN': 'বাংলা', 'ta-IN': 'தமிழ்',
  'te-IN': 'తెలుగు', 'kn-IN': 'ಕನ್ನಡ', 'ml-IN': 'മലയാളം', 'gu-IN': 'ગુજરાતી', 'pa-IN': 'ਪੰਜਾਬੀ',
};
// Words people may say for each language (English name, native name, common spellings)
const LANG_WORDS = [
  ['en-IN', /english|अंग्रेज|angrezi|inglish/i], ['hi-IN', /hindi|हिंदी|हिन्दी/i], ['mr-IN', /marathi|मराठी/i],
  ['bn-IN', /bengali|bangla|বাংলা|बंगाली/i], ['ta-IN', /tamil|தமிழ்|तमिल/i], ['te-IN', /telugu|తెలుగు|तेलुगु/i],
  ['kn-IN', /kannada|ಕನ್ನಡ|कन्नड़/i], ['ml-IN', /malayalam|മലയാളം|मलयालम/i], ['gu-IN', /gujarati|ગુજરાતી|गुजराती/i],
  ['pa-IN', /punjabi|ਪੰਜਾਬੀ|पंजाबी/i],
];
// Questions and labels in each language. After a language is picked, everything switches to it.
const Q = {
  lang: {
    'en-IN': ['Which language do you speak?', 'Say it, or tap one below'], 'hi-IN': ['आप कौन सी भाषा बोलते हैं?', 'बोलिए, या नीचे से चुनिए'],
    'mr-IN': ['तुम्ही कोणती भाषा बोलता?', 'सांगा, किंवा खाली निवडा'], 'bn-IN': ['আপনি কোন ভাষায় কথা বলেন?', 'বলুন, অথবা নিচে থেকে বেছে নিন'],
    'ta-IN': ['நீங்கள் எந்த மொழி பேசுவீர்கள்?', 'சொல்லுங்கள், அல்லது கீழே தேர்வு செய்யுங்கள்'], 'te-IN': ['మీరు ఏ భాష మాట్లాడతారు?', 'చెప్పండి, లేదా కింద ఎంచుకోండి'],
    'kn-IN': ['ನೀವು ಯಾವ ಭಾಷೆ ಮಾತನಾಡುತ್ತೀರಿ?', 'ಹೇಳಿ, ಅಥವಾ ಕೆಳಗೆ ಆಯ್ಕೆ ಮಾಡಿ'], 'ml-IN': ['നിങ്ങൾ ഏത് ഭാഷയാണ് സംസാരിക്കുന്നത്?', 'പറയൂ, അല്ലെങ്കിൽ താഴെ നിന്ന് തിരഞ്ഞെടുക്കൂ'],
    'gu-IN': ['તમે કઈ ભાષા બોલો છો?', 'બોલો, અથવા નીચેથી પસંદ કરો'], 'pa-IN': ['ਤੁਸੀਂ ਕਿਹੜੀ ਭਾਸ਼ਾ ਬੋਲਦੇ ਹੋ?', 'ਬੋਲੋ, ਜਾਂ ਹੇਠਾਂ ਚੁਣੋ'],
  },
  name: {
    'en-IN': ["What's your name?", 'Say your name'], 'hi-IN': ['आपका नाम क्या है?', 'अपना नाम बोलिए'],
    'mr-IN': ['तुमचे नाव काय आहे?', 'तुमचे नाव सांगा'], 'bn-IN': ['আপনার নাম কী?', 'আপনার নাম বলুন'],
    'ta-IN': ['உங்கள் பெயர் என்ன?', 'உங்கள் பெயரைச் சொல்லுங்கள்'], 'te-IN': ['మీ పేరు ఏమిటి?', 'మీ పేరు చెప్పండి'],
    'kn-IN': ['ನಿಮ್ಮ ಹೆಸರು ಏನು?', 'ನಿಮ್ಮ ಹೆಸರು ಹೇಳಿ'], 'ml-IN': ['നിങ്ങളുടെ പേര് എന്താണ്?', 'നിങ്ങളുടെ പേര് പറയൂ'],
    'gu-IN': ['તમારું નામ શું છે?', 'તમારું નામ બોલો'], 'pa-IN': ['ਤੁਹਾਡਾ ਨਾਮ ਕੀ ਹੈ?', 'ਆਪਣਾ ਨਾਮ ਦੱਸੋ'],
  },
  age: {
    'en-IN': ['How old are you?', 'Say your age'], 'hi-IN': ['आपकी उम्र कितनी है?', 'अपनी उम्र बोलिए'],
    'mr-IN': ['तुमचे वय किती आहे?', 'तुमचे वय सांगा'], 'bn-IN': ['আপনার বয়স কত?', 'আপনার বয়স বলুন'],
    'ta-IN': ['உங்களுக்கு எத்தனை வயது?', 'உங்கள் வயதைச் சொல்லுங்கள்'], 'te-IN': ['మీ వయస్సు ఎంత?', 'మీ వయస్సు చెప్పండి'],
    'kn-IN': ['ನಿಮ್ಮ ವಯಸ್ಸು ಎಷ್ಟು?', 'ನಿಮ್ಮ ವಯಸ್ಸು ಹೇಳಿ'], 'ml-IN': ['നിങ്ങളുടെ പ്രായം എത്ര?', 'നിങ്ങളുടെ പ്രായം പറയൂ'],
    'gu-IN': ['તમારી ઉંમર કેટલી છે?', 'તમારી ઉંમર બોલો'], 'pa-IN': ['ਤੁਹਾਡੀ ਉਮਰ ਕਿੰਨੀ ਹੈ?', 'ਆਪਣੀ ਉਮਰ ਦੱਸੋ'],
  },
};
// next, back, save, tap-mic, listening, type-here, all-set, ok, years, setup-title
const UI = {
  'en-IN': ['Next', 'Back', 'Save', 'Tap the mic and speak', 'Listening…', 'Or type here', "You're all set", 'got it', 'years', 'Set up your profile'],
  'hi-IN': ['आगे', 'पीछे', 'सेव करें', 'माइक दबाकर बोलिए', 'सुन रहे हैं…', 'या यहाँ लिखें', 'सब तैयार है', 'ठीक है', 'साल', 'अपनी प्रोफ़ाइल बनाएँ'],
  'mr-IN': ['पुढे', 'मागे', 'सेव्ह करा', 'माइक दाबा आणि बोला', 'ऐकत आहे…', 'किंवा इथे टाइप करा', 'सर्व तयार आहे', 'ठीक आहे', 'वर्षे', 'तुमची प्रोफाइल बनवा'],
  'bn-IN': ['পরবর্তী', 'পিছনে', 'সেভ করুন', 'মাইক টিপে বলুন', 'শুনছি…', 'অথবা এখানে লিখুন', 'সব তৈরি', 'ঠিক আছে', 'বছর', 'আপনার প্রোফাইল তৈরি করুন'],
  'ta-IN': ['அடுத்து', 'பின்செல்', 'சேமி', 'மைக்கை அழுத்திப் பேசுங்கள்', 'கேட்கிறேன்…', 'அல்லது இங்கே தட்டச்சு செய்யுங்கள்', 'எல்லாம் தயார்', 'சரி', 'வயது', 'உங்கள் சுயவிவரம்'],
  'te-IN': ['తర్వాత', 'వెనుకకు', 'సేవ్ చేయండి', 'మైక్ నొక్కి మాట్లాడండి', 'వింటున్నాను…', 'లేదా ఇక్కడ టైప్ చేయండి', 'అంతా సిద్ధం', 'సరే', 'సంవత్సరాలు', 'మీ ప్రొఫైల్'],
  'kn-IN': ['ಮುಂದೆ', 'ಹಿಂದೆ', 'ಉಳಿಸಿ', 'ಮೈಕ್ ಒತ್ತಿ ಮಾತನಾಡಿ', 'ಕೇಳುತ್ತಿದ್ದೇನೆ…', 'ಅಥವಾ ಇಲ್ಲಿ ಟೈಪ್ ಮಾಡಿ', 'ಎಲ್ಲಾ ಸಿದ್ಧ', 'ಸರಿ', 'ವರ್ಷ', 'ನಿಮ್ಮ ಪ್ರೊಫೈಲ್'],
  'ml-IN': ['അടുത്തത്', 'പിന്നോട്ട്', 'സേവ് ചെയ്യുക', 'മൈക്ക് അമർത്തി സംസാരിക്കൂ', 'കേൾക്കുന്നു…', 'അല്ലെങ്കിൽ ഇവിടെ ടൈപ്പ് ചെയ്യൂ', 'എല്ലാം തയ്യാർ', 'ശരി', 'വയസ്സ്', 'നിങ്ങളുടെ പ്രൊഫൈൽ'],
  'gu-IN': ['આગળ', 'પાછળ', 'સેવ કરો', 'માઇક દબાવીને બોલો', 'સાંભળી રહ્યા છીએ…', 'અથવા અહીં લખો', 'બધું તૈયાર', 'બરાબર', 'વર્ષ', 'તમારી પ્રોફાઇલ'],
  'pa-IN': ['ਅੱਗੇ', 'ਪਿੱਛੇ', 'ਸੇਵ ਕਰੋ', 'ਮਾਈਕ ਦਬਾ ਕੇ ਬੋਲੋ', 'ਸੁਣ ਰਹੇ ਹਾਂ…', 'ਜਾਂ ਇੱਥੇ ਲਿਖੋ', 'ਸਭ ਤਿਆਰ', 'ਠੀਕ ਹੈ', 'ਸਾਲ', 'ਆਪਣੀ ਪ੍ਰੋਫਾਈਲ'],
};
const ui = (i) => (UI[pf.lang] || UI['en-IN'])[i];
const STEPS = ['lang', 'name', 'age'];
const pf = { step: 0, lang: 'en-IN', name: '', age: '', busy: false };

const qText = (key) => (Q[key][pf.lang] || Q[key]['en-IN']);

function startProfile(settings = {}) {
  try { stopDashboardVoice(); } catch { /* not started yet */ } // one mic at a time: the home listener must not grab the rider's name/age answer
  pf.lang = settings.lang || 'en-IN';
  pf.fromHome = !!settings.fromHome;
  pf.name = settings.name || '';
  pf.age = settings.age ? String(settings.age) : '';
  pf.step = 0;
  show('profile');
  renderStep(true);
}

function renderStep(askAloud = true) {
  const key = STEPS[pf.step];
  document.querySelectorAll('.pf-steps .st').forEach((el, i) => el.classList.toggle('on', i <= pf.step));
  $('pf-count').textContent = `${pf.step + 1} / ${STEPS.length}`;
  const [q, hint] = qText(key);
  $('pf-q').textContent = q;
  $('pf-hint').textContent = hint || (key === 'lang' ? 'Choose your language below' : (key === 'name' ? 'Say your name or type below' : 'Say your age or type below'));
  $('pf-err').textContent = '';
  $('pf-langs').hidden = key !== 'lang';
  $('pf-answer').hidden = key === 'lang';
  if ($('pf-mic')) $('pf-mic').hidden = false;
  if ($('pf-status')) $('pf-status').hidden = false;
  $('pf-back').style.visibility = pf.step === 0 ? 'hidden' : 'visible';
  $('pf-next').textContent = pf.step === STEPS.length - 1 ? ui(2) : ui(0);
  $('pf-back').textContent = ui(1);
  $('pf-kicker').textContent = ui(9);
  document.querySelectorAll('.lang').forEach((b) => b.classList.toggle('on', b.dataset.lang === pf.lang));
  const input = $('pf-input');
  if (key === 'name') {
    input.value = pf.name; input.type = 'text'; input.inputMode = 'text'; input.autocomplete = 'given-name';
    input.placeholder = 'Your full name'; $('pf-label').textContent = q;
    setTimeout(() => input.focus(), 150);
  }
  if (key === 'age') {
    input.value = pf.age; input.type = 'text'; input.inputMode = 'numeric'; input.autocomplete = 'off';
    input.placeholder = 'Age in years'; $('pf-label').textContent = q;
    setTimeout(() => input.focus(), 150);
  }
  setStatus(ui(3));
  if (askAloud) ask(q);
}

function setStatus(t) { if ($('pf-status')) $('pf-status').textContent = t; }

// Speak the question, then listen once for the answer.
async function ask(question) {
  const orb = $('pf-mic');
  orb?.classList.add('listening');
  setStatus(ui(4));
  await talk(question, speakLang());
  listenForAnswer();
}
// Speak in the chosen language (the language question itself is in English).
const speakLang = () => (STEPS[pf.step] === 'lang' ? 'en-IN' : pf.lang);
// For the language question we listen in Hindi (handles "Hindi", "English", "Tamil"... spoken in Indian accents).
const listenLang = () => (STEPS[pf.step] === 'lang' ? 'hi-IN' : pf.lang);

async function listenForAnswer() {
  if (pf.busy) return;
  pf.busy = true;
  const orb = $('pf-mic');
  orb?.classList.add('listening');
  setStatus(ui(4));
  try {
    const heard = await listen({ lang: listenLang() });
    orb?.classList.remove('listening');
    if (heard) handleAnswer(heard);
  } catch (err) {
    orb?.classList.remove('listening');
    if (err?.code !== 'aborted') {
      setStatus(ui(3));
      const m = { permission: 2, 'no-mic': 2, offline: 3, 'no-speech': 4, unsupported: 5 }[err?.code];
      if (m && $('pf-err')) $('pf-err').textContent = pfMsg(m);
    }
  } finally {
    pf.busy = false;
    orb?.classList.remove('listening');
  }
}

$('pf-mic')?.addEventListener('click', () => listenForAnswer());

function handleAnswer(text) {
  const key = STEPS[pf.step];
  setStatus(`“${text}”`);
  if (key === 'lang') {
    const hit = LANG_WORDS.find(([, re]) => re.test(text));
    if (!hit) { $('pf-err').textContent = pfMsg(1); return; }
    chooseLang(hit[0], true);
    return;
  }
  if (key === 'name') {
    const name = cleanName(text);
    if (!name) { $('pf-err').textContent = qText('name')[1]; return; }
    fill(name);
    confirmAndNext(name);
    return;
  }
  if (key === 'age') {
    const age = extractAge(text);
    if (!age) { $('pf-err').textContent = qText('age')[1]; return; }
    fill(String(age));
    confirmAndNext(String(age));
  }
}

function fill(v) {
  const input = $('pf-input');
  input.value = v;
  input.classList.remove('filled'); void input.offsetWidth; input.classList.add('filled');
}

async function confirmAndNext(line) {
  await talk(line, pf.lang);
  next();
}

function chooseLang(code, spoken = false) {
  interruptSpeech();
  pf.lang = code;
  document.querySelectorAll('.lang').forEach((b) => b.classList.toggle('on', b.dataset.lang === code));
  next();
}
document.querySelectorAll('.lang').forEach((b) => b.addEventListener('click', () => { chooseLang(b.dataset.lang, false); }));

// "mera naam Ravi hai" / "my name is Ravi" -> "Ravi"
function cleanName(t) {
  let s = String(t).trim()
    .replace(/^(my name is|my name's|i am|i'm|this is|name is|it's|its)\s+/i, '')
    .replace(/^(mera|meraa)\s+(naam|nam)\s+/i, '').replace(/\s+(hai|he|h)$/i, '')
    .replace(/^(मेरा|माझे|माझं)\s+(नाम|नाव)\s+/, '').replace(/^(আমার নাম|என் பெயர்|నా పేరు|ನನ್ನ ಹೆಸರು|എന്റെ പേര്|મારું નામ|ਮੇਰਾ ਨਾਮ)\s+/, '')
    .replace(/\s+(आहे|আছে|ஆகும்|ఉంది|ಆಗಿದೆ|ആണ്|છે|ਹੈ)$/, '').replace(/\s+है$/, '').replace(/^मैं\s+/, '').replace(/\s+हूँ$|\s+हूं$/, '')
    .replace(/[.,!?।]/g, '').trim();
  s = s.split(/\s+/).slice(0, 3).join(' ');
  return s.replace(/\b\p{L}/gu, (c) => c.toUpperCase()).slice(0, 40);
}

const AGE_WORDS = {
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  'twenty one': 21, 'twenty two': 22, 'twenty three': 23, 'twenty four': 24, 'twenty five': 25, 'twenty six': 26,
  'twenty seven': 27, 'twenty eight': 28, 'twenty nine': 29, 'thirty one': 31, 'thirty two': 32, 'thirty three': 33,
  'thirty four': 34, 'thirty five': 35, 'thirty six': 36, 'thirty seven': 37, 'thirty eight': 38, 'thirty nine': 39,
  अठारह: 18, उन्नीस: 19, बीस: 20, इक्कीस: 21, बाईस: 22, तेईस: 23, चौबीस: 24, पच्चीस: 25, छब्बीस: 26, सत्ताईस: 27,
  अट्ठाईस: 28, उनतीस: 29, तीस: 30, इकतीस: 31, बत्तीस: 32, तैंतीस: 33, चौंतीस: 34, पैंतीस: 35, छत्तीस: 36, सैंतीस: 37,
  अड़तीस: 38, उनतालीस: 39, चालीस: 40, पैंतालीस: 45, पचास: 50, पचपन: 55, साठ: 60,
};
function extractAge(t) {
  t = toAsciiDigits(t);
  const d = String(t).match(/\d{1,2}/);
  let n = d ? +d[0] : null;
  if (n == null) {
    const low = String(t).toLowerCase().replace(/-/g, ' ');
    const keys = Object.keys(AGE_WORDS).sort((a, b) => b.length - a.length);
    const k = keys.find((w) => low.includes(w));
    n = k ? AGE_WORDS[k] : null;
  }
  return n && n >= 15 && n <= 80 ? n : null;
}

async function next() {
  interruptSpeech();
  const key = STEPS[pf.step];
  if (key === 'name') {
    pf.name = cleanName($('pf-input').value) || '';
    if (!pf.name) { $('pf-err').textContent = qText('name')[1]; return; }
  }
  if (key === 'age') {
    const a = extractAge($('pf-input').value);
    if (!a) { $('pf-err').textContent = qText('age')[1] + ' (15–80)'; return; }
    pf.age = String(a);
    return finishProfile();
  }
  pf.step += 1;
  renderStep(true);
}

$('pf-next').addEventListener('click', () => next());
$('pf-back').addEventListener('click', () => { interruptSpeech(); if (pf.step > 0) { pf.step -= 1; renderStep(true); } });
$('pf-input').addEventListener('input', () => { interruptSpeech(); });
$('pf-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); next(); } });

async function finishProfile() {
  try { await saveSettings({ lang: pf.lang, name: pf.name, age: Number(pf.age) }); } catch { /* storage unavailable */ }
  pushProfile(); // to the server (quietly skipped offline / without a backend)
  $('done-title').textContent = `${ui(6)}, ${pf.name}!`;
  const card = $('done-card');
  card.innerHTML = '';
  const d = DONE[pf.lang] || DONE['en-IN'];
  $('done-next').textContent = d[3]; $('done-edit').textContent = d[4];
  [[d[0], pf.name], [d[1], pf.age], [d[2], LANGS[pf.lang]]].forEach(([k, v]) => {
    const row = document.createElement('div');
    row.innerHTML = '<span></span><b></b>';
    row.children[0].textContent = k; row.children[1].textContent = v;
    card.append(row);
  });
  show('profile-done');
  await talk(`${ui(6)}, ${pf.name}`, pf.lang);
}
$('done-edit').addEventListener('click', () => { interruptSpeech(); pf.step = 0; show('profile'); renderStep(true); });

// ---------- STEP 4: safety & vehicle (2 emergency contacts, vehicle number, insurance) ----------
// Keys: title, sub, tip, ec, c1, c2, opt, name, phone, veh, company, ins, policy, expiry, save, back, needC1, badPhone, badVeh, saved
const SF_KEYS = ['title', 'sub', 'tip', 'ec', 'c1', 'c2', 'opt', 'name', 'phone', 'veh', 'company', 'ins', 'policy', 'expiry', 'save', 'back', 'needC1', 'badPhone', 'badVeh', 'saved'];
const SF = {
  'en-IN': ['Safety & vehicle', 'Needed for SOS and your income records', 'Tap a mic to fill any field by voice', 'Emergency contacts', 'Contact 1', 'Contact 2', '(optional)', 'Name', 'Phone number', 'Vehicle number', 'Insurance company', 'Insurance', 'Policy number', 'Expiry date', 'Save', 'Back', 'Add at least one emergency contact', 'Enter a valid 10-digit number', 'Check the vehicle number (e.g. KA 01 AB 1234)', 'Saved'],
  'hi-IN': ['सुरक्षा और वाहन', 'SOS और कमाई के रिकॉर्ड के लिए ज़रूरी', 'किसी भी खाने को आवाज़ से भरने के लिए माइक दबाएँ', 'इमरजेंसी संपर्क', 'संपर्क 1', 'संपर्क 2', '(वैकल्पिक)', 'नाम', 'फ़ोन नंबर', 'गाड़ी नंबर', 'बीमा कंपनी', 'बीमा', 'पॉलिसी नंबर', 'समाप्ति तिथि', 'सेव करें', 'पीछे', 'कम से कम एक इमरजेंसी संपर्क जोड़ें', 'सही 10 अंकों का नंबर डालें', 'गाड़ी नंबर जाँचें (जैसे UP 32 AB 1234)', 'सेव हो गया'],
  'mr-IN': ['सुरक्षा आणि वाहन', 'SOS आणि कमाईच्या नोंदीसाठी आवश्यक', 'आवाजाने भरण्यासाठी माइक दाबा', 'आपत्कालीन संपर्क', 'संपर्क 1', 'संपर्क 2', '(पर्यायी)', 'नाव', 'फोन नंबर', 'वाहन क्रमांक', 'विमा कंपनी', 'विमा', 'पॉलिसी क्रमांक', 'मुदत संपण्याची तारीख', 'सेव्ह करा', 'मागे', 'किमान एक आपत्कालीन संपर्क जोडा', 'योग्य 10 अंकी नंबर टाका', 'वाहन क्रमांक तपासा (उदा. MH 12 AB 1234)', 'सेव्ह झाले'],
  'bn-IN': ['নিরাপত্তা ও গাড়ি', 'SOS ও আয়ের হিসাবের জন্য দরকার', 'কণ্ঠে পূরণ করতে মাইক টিপুন', 'জরুরি যোগাযোগ', 'যোগাযোগ ১', 'যোগাযোগ ২', '(ঐচ্ছিক)', 'নাম', 'ফোন নম্বর', 'গাড়ির নম্বর', 'বিমা কোম্পানি', 'বিমা', 'পলিসি নম্বর', 'মেয়াদ শেষের তারিখ', 'সেভ করুন', 'পিছনে', 'অন্তত একটি জরুরি যোগাযোগ দিন', 'সঠিক ১০ সংখ্যার নম্বর দিন', 'গাড়ির নম্বর দেখুন (যেমন WB 02 AB 1234)', 'সেভ হয়েছে'],
  'ta-IN': ['பாதுகாப்பு & வாகனம்', 'SOS மற்றும் வருமான பதிவுகளுக்குத் தேவை', 'குரலால் நிரப்ப மைக்கை அழுத்தவும்', 'அவசர தொடர்புகள்', 'தொடர்பு 1', 'தொடர்பு 2', '(விருப்பம்)', 'பெயர்', 'தொலைபேசி எண்', 'வாகன எண்', 'காப்பீட்டு நிறுவனம்', 'காப்பீடு', 'பாலிசி எண்', 'காலாவதி தேதி', 'சேமி', 'பின்', 'குறைந்தது ஒரு அவசர தொடர்பைச் சேர்க்கவும்', 'சரியான 10 இலக்க எண்ணை உள்ளிடவும்', 'வாகன எண்ணைச் சரிபார்க்கவும் (எ.கா. TN 01 AB 1234)', 'சேமிக்கப்பட்டது'],
  'te-IN': ['భద్రత & వాహనం', 'SOS మరియు ఆదాయ రికార్డుల కోసం అవసరం', 'వాయిస్‌తో నింపడానికి మైక్ నొక్కండి', 'అత్యవసర పరిచయాలు', 'పరిచయం 1', 'పరిచయం 2', '(ఐచ్ఛికం)', 'పేరు', 'ఫోన్ నంబర్', 'వాహన నంబర్', 'బీమా సంస్థ', 'బీమా', 'పాలసీ నంబర్', 'గడువు తేదీ', 'సేవ్ చేయండి', 'వెనుకకు', 'కనీసం ఒక అత్యవసర పరిచయాన్ని జోడించండి', 'సరైన 10 అంకెల నంబర్ ఇవ్వండి', 'వాహన నంబర్ చూడండి (ఉదా. TS 09 AB 1234)', 'సేవ్ అయింది'],
  'kn-IN': ['ಸುರಕ್ಷತೆ ಮತ್ತು ವಾಹನ', 'SOS ಮತ್ತು ಆದಾಯ ದಾಖಲೆಗಳಿಗೆ ಬೇಕು', 'ಧ್ವನಿಯಿಂದ ತುಂಬಲು ಮೈಕ್ ಒತ್ತಿ', 'ತುರ್ತು ಸಂಪರ್ಕಗಳು', 'ಸಂಪರ್ಕ 1', 'ಸಂಪರ್ಕ 2', '(ಐಚ್ಛಿಕ)', 'ಹೆಸರು', 'ಫೋನ್ ಸಂಖ್ಯೆ', 'ವಾಹನ ಸಂಖ್ಯೆ', 'ವಿಮಾ ಕಂಪನಿ', 'ವಿಮೆ', 'ಪಾಲಿಸಿ ಸಂಖ್ಯೆ', 'ಮುಕ್ತಾಯ ದಿನಾಂಕ', 'ಉಳಿಸಿ', 'ಹಿಂದೆ', 'ಕನಿಷ್ಠ ಒಂದು ತುರ್ತು ಸಂಪರ್ಕ ಸೇರಿಸಿ', 'ಸರಿಯಾದ 10 ಅಂಕಿಯ ಸಂಖ್ಯೆ ನೀಡಿ', 'ವಾಹನ ಸಂಖ್ಯೆ ಪರಿಶೀಲಿಸಿ (ಉದಾ. KA 01 AB 1234)', 'ಉಳಿಸಲಾಗಿದೆ'],
  'ml-IN': ['സുരക്ഷയും വാഹനവും', 'SOS-നും വരുമാന രേഖകൾക്കും ആവശ്യം', 'ശബ്ദത്തിൽ പൂരിപ്പിക്കാൻ മൈക്ക് അമർത്തുക', 'അടിയന്തര കോൺടാക്റ്റുകൾ', 'കോൺടാക്റ്റ് 1', 'കോൺടാക്റ്റ് 2', '(ഐച്ഛികം)', 'പേര്', 'ഫോൺ നമ്പർ', 'വാഹന നമ്പർ', 'ഇൻഷുറൻസ് കമ്പനി', 'ഇൻഷുറൻസ്', 'പോളിസി നമ്പർ', 'കാലാവധി തീയതി', 'സേവ് ചെയ്യുക', 'പിന്നോട്ട്', 'കുറഞ്ഞത് ഒരു അടിയന്തര കോൺടാക്റ്റ് ചേർക്കുക', 'ശരിയായ 10 അക്ക നമ്പർ നൽകുക', 'വാഹന നമ്പർ പരിശോധിക്കുക (ഉദാ. KL 07 AB 1234)', 'സേവ് ചെയ്തു'],
  'gu-IN': ['સુરક્ષા અને વાહન', 'SOS અને કમાણીના રેકોર્ડ માટે જરૂરી', 'અવાજથી ભરવા માઇક દબાવો', 'ઇમરજન્સી સંપર્ક', 'સંપર્ક 1', 'સંપર્ક 2', '(વૈકલ્પિક)', 'નામ', 'ફોન નંબર', 'વાહન નંબર', 'વીમા કંપની', 'વીમો', 'પોલિસી નંબર', 'સમાપ્તિ તારીખ', 'સેવ કરો', 'પાછળ', 'ઓછામાં ઓછો એક ઇમરજન્સી સંપર્ક ઉમેરો', 'સાચો 10 અંકનો નંબર નાખો', 'વાહન નંબર તપાસો (દા.ત. GJ 01 AB 1234)', 'સેવ થયું'],
  'pa-IN': ['ਸੁਰੱਖਿਆ ਅਤੇ ਵਾਹਨ', 'SOS ਅਤੇ ਕਮਾਈ ਦੇ ਰਿਕਾਰਡ ਲਈ ਜ਼ਰੂਰੀ', 'ਆਵਾਜ਼ ਨਾਲ ਭਰਨ ਲਈ ਮਾਈਕ ਦਬਾਓ', 'ਐਮਰਜੈਂਸੀ ਸੰਪਰਕ', 'ਸੰਪਰਕ 1', 'ਸੰਪਰਕ 2', '(ਵਿਕਲਪਿਕ)', 'ਨਾਮ', 'ਫ਼ੋਨ ਨੰਬਰ', 'ਵਾਹਨ ਨੰਬਰ', 'ਬੀਮਾ ਕੰਪਨੀ', 'ਬੀਮਾ', 'ਪਾਲਿਸੀ ਨੰਬਰ', 'ਮਿਆਦ ਖਤਮ ਹੋਣ ਦੀ ਮਿਤੀ', 'ਸੇਵ ਕਰੋ', 'ਪਿੱਛੇ', 'ਘੱਟੋ-ਘੱਟ ਇੱਕ ਐਮਰਜੈਂਸੀ ਸੰਪਰਕ ਜੋੜੋ', 'ਸਹੀ 10 ਅੰਕਾਂ ਦਾ ਨੰਬਰ ਦਿਓ', 'ਵਾਹਨ ਨੰਬਰ ਜਾਂਚੋ (ਜਿਵੇਂ PB 10 AB 1234)', 'ਸੇਵ ਹੋ ਗਿਆ'],
};
const sf = (key) => (SF[pf.lang] || SF['en-IN'])[SF_KEYS.indexOf(key)];

async function startSafety() {
  let s = {};
  try { s = await getSettings(); } catch { /* ignore */ }
  if (s.lang) pf.lang = s.lang;
  document.querySelectorAll('#safety [data-t]').forEach((el) => { el.textContent = sf(el.dataset.t); });
  const c = s.contacts || [];
  $('c1-name').value = c[0]?.name || '';
  $('c1-phone').value = (c[0]?.phone || '').replace(/^\+91/, '');
  $('c2-name').value = c[1]?.name || '';
  $('c2-phone').value = (c[1]?.phone || '').replace(/^\+91/, '');
  $('veh').value = s.vehicleNo || '';
  $('veh').placeholder = (sf('badVeh').match(/[A-Z]{2} \d{2} [A-Z]{2} \d{4}/) || ['KA 01 AB 1234'])[0];
  $('ins-co').value = s.insurance?.company || '';
  $('ins-no').value = s.insurance?.policy || '';
  $('ins-exp').value = s.insurance?.expiry || '';
  $('sf-err').textContent = '';

  const INS_ASK = {
    'en-IN': ['Do you have vehicle insurance?', 'Yes, enter details', 'No, skip to main page'],
    'ml-IN': ['വാഹന ഇൻഷുറൻസ് ഉണ്ടോ?', 'ഉണ്ട്, വിവരങ്ങൾ നൽകാം', 'ഇല്ല, മെയിൻ പേജിലേക്ക് പോകുക'],
    'hi-IN': ['क्या आपके पास वाहन बीमा है?', 'हाँ, जानकारी भरें', 'नहीं, मुख्य पेज पर जाएँ'],
    'ta-IN': ['வாகனக் காப்பீடு உள்ளதா?', 'ஆம், விவரங்கள் தருகிறேன்', 'இல்லை, முதன்மைப் பக்கம் செல்லவும்'],
    'te-IN': ['వాహన బీమా ఉందా?', 'అవును, వివరాలు ఇవ్వండి', 'లేదు, ప్రధాన పేజీకి వెళ్లండి'],
    'kn-IN': ['ವಾಹನ ವಿಮೆ ಇದೆಯೇ?', 'ಹೌದು, ವಿವರ ನಮೂದಿಸಿ', 'ಇಲ್ಲ, ಮುಖ್ಯ ಪುಟಕ್ಕೆ ಹೋಗಿ'],
    'bn-IN': ['গাড়ির বিমা আছে?', 'হ্যাঁ, বিবরণ দিন', 'না, মূল পেজে যান'],
    'mr-IN': ['वाहन विमा आहे का?', 'होय, माहिती भरा', 'नाही, मुख्य पृष्ठावर जा'],
    'gu-IN': ['વાહન વીમો છે?', 'હા, વિગત આપો', 'ના, મુખ્ય પૃષ્ઠ પર જાઓ'],
    'pa-IN': ['ਵਾਹਨ ਬੀਮਾ ਹੈ?', 'ਹਾਂ, ਵੇਰਵਾ ਦਿਓ', 'ਨਹੀਂ, ਮੁੱਖ ਪੰਨੇ ਤੇ ਜਾਓ'],
  };
  const [askQ, btnYes, btnNo] = INS_ASK[pf.lang] || INS_ASK['en-IN'];
  if ($('ins-ask-q')) $('ins-ask-q').textContent = askQ;
  if ($('ins-yes')) $('ins-yes').textContent = btnYes;
  if ($('ins-no-btn')) $('ins-no-btn').textContent = btnNo;

  const hasIns = Boolean(s.insurance?.policy || s.insurance?.company || s.insurance?.expiry);
  if ($('ins-fields')) $('ins-fields').hidden = !hasIns;
  if ($('ins-yes')) $('ins-yes').classList.toggle('on', hasIns);
  if ($('ins-no-btn')) $('ins-no-btn').classList.remove('on');

  updateTiles();
  setSafetyPage(1);
  show('safety');
}

$('ins-yes')?.addEventListener('click', () => {
  $('ins-yes')?.classList.add('on');
  $('ins-no-btn')?.classList.remove('on');
  if ($('ins-fields')) $('ins-fields').hidden = false;
  $('ins-no')?.focus();
});
$('ins-no-btn')?.addEventListener('click', () => {
  $('ins-no-btn')?.classList.add('on');
  $('ins-yes')?.classList.remove('on');
  if ($('ins-fields')) $('ins-fields').hidden = true;
  if ($('ins-co')) $('ins-co').value = '';
  if ($('ins-no')) $('ins-no').value = '';
  if ($('ins-exp')) $('ins-exp').value = '';
  saveSafety();
});

$('done-next').addEventListener('click', () => { if (pf.fromHome) { startHome(); return; } sfFromHome = false; startSafety(); });


// Vehicle numbers: "KA 01 AB 1234", "k a zero one a b one two three four", BH series "22 BH 1234 AA"
const LETTER_WORDS = { ay: 'A', bee: 'B', be: 'B', see: 'C', cee: 'C', dee: 'D', ee: 'E', ef: 'F', jee: 'G', ji: 'G', aitch: 'H', eye: 'I', jay: 'J', kay: 'K', el: 'L', em: 'M', en: 'N', pee: 'P', cue: 'Q', queue: 'Q', are: 'R', ar: 'R', es: 'S', tee: 'T', you: 'U', vee: 'V', ex: 'X', why: 'Y', zed: 'Z', zee: 'Z' };
function spokenCode(text) {
  const words = toAsciiDigits(text).toLowerCase().replace(/[,.\-]/g, ' ').split(/\s+/).filter(Boolean);
  return words.map((w) => (w in DIGIT_WORDS ? String(DIGIT_WORDS[w]) : (LETTER_WORDS[w] || w))).join('').toUpperCase().replace(/[^A-Z0-9]/g, '');
}
function formatVehicle(raw) {
  const s = String(raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
  let m = s.match(/^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{1,4})$/);
  if (m) return [m[1], m[2].padStart(2, '0'), m[3], m[4]].filter(Boolean).join(' ');
  m = s.match(/^(\d{2})(BH)(\d{4})([A-Z]{1,2})$/);
  if (m) return `${m[1]} BH ${m[3]} ${m[4]}`;
  return null;
}

// One mic per field
document.querySelectorAll('.fmic').forEach((btn) => btn.addEventListener('click', async () => {
  if (btn.classList.contains('listening')) return;
  const input = $(btn.dataset.for);
  const kind = btn.dataset.kind;
  btn.classList.add('listening');
  try {
    const lang = kind === 'vehicle' || kind === 'code' ? 'en-IN' : pf.lang;
    const heard = await listen({ lang });
    let v = heard;
    if (kind === 'name') v = cleanName(heard);
    else if (kind === 'phone') { const d = spokenDigits(heard); v = d.length > 10 ? d.slice(-10) : d; }
    else if (kind === 'vehicle') v = formatVehicle(spokenCode(heard)) || spokenCode(heard);
    else if (kind === 'code') v = spokenCode(heard);
    else v = String(heard).trim();
    input.value = v;
    input.classList.remove('filled'); void input.offsetWidth; input.classList.add('filled');
    input.closest('.fin').classList.remove('bad');
    updateTiles();
  } catch (err) {
    if (err?.code !== 'aborted') toast(err?.message || 'Could not hear you. Please type.');
  } finally {
    btn.classList.remove('listening');
  }
}));

['c1-phone', 'c2-phone'].forEach((id) => $(id).addEventListener('input', (e) => {
  e.target.value = e.target.value.replace(/\D/g, '').slice(0, 10);
}));
$('veh').addEventListener('blur', () => { const f = formatVehicle($('veh').value); if (f) $('veh').value = f; });

async function saveSafety() {
  const err = $('sf-err');
  document.querySelectorAll('#safety .fin').forEach((f) => f.classList.remove('bad'));
  const bad = (id, msg) => { $(id).closest('.fin').classList.add('bad'); err.textContent = msg; $(id).focus(); };
  const okPhone = (p) => /^[6-9]\d{9}$/.test(p);

  const c1 = { name: cleanName($('c1-name').value), phone: $('c1-phone').value };
  const c2 = { name: cleanName($('c2-name').value), phone: $('c2-phone').value };
  if (!c1.name) return bad('c1-name', sf('needC1'));
  if (!okPhone(c1.phone)) return bad('c1-phone', sf('badPhone'));
  if ((c2.name || c2.phone) && !okPhone(c2.phone)) return bad('c2-phone', sf('badPhone'));
  const vehRaw = $('veh').value.trim();
  const veh = vehRaw ? formatVehicle(vehRaw) : '';
  if (vehRaw && !veh) return bad('veh', sf('badVeh'));
  err.textContent = '';

  const contacts = [{ name: c1.name, phone: '+91' + c1.phone }];
  if (c2.phone) contacts.push({ name: c2.name || 'Contact 2', phone: '+91' + c2.phone });
  const hasInsOpen = $('ins-fields') && !$('ins-fields').hidden;
  const insurance = hasInsOpen ? {
    company: $('ins-co').value.trim(),
    policy: $('ins-no').value.trim().toUpperCase(),
    expiry: $('ins-exp').value,
  } : {};
  try {
    await saveSettings({
      contacts, vehicleNo: veh || '', insurance,
      contactName: contacts[0].name, contactPhone: contacts[0].phone, // used by SOS
    });
  } catch { /* storage unavailable */ }
  pushProfile();
  toast(`${sf('saved')} ✓`);
  await talk(sf('saved'), pf.lang);
  startHome();
}

// Live summary tiles at the top of the safety screen
const TILE_TXT = {
  'en-IN': ['added', 'Add your vehicle', 'Insured till', 'No insurance added'],
  'hi-IN': ['जोड़े गए', 'गाड़ी नंबर जोड़ें', 'बीमा वैध:', 'बीमा नहीं जोड़ा'],
};
const tileTxt = (i) => (TILE_TXT[pf.lang] || TILE_TXT['en-IN'])[i];
function updateTiles() {
  if (!document.getElementById('t-contacts')) return; // summary tiles removed
  const okPhone = (p) => /^[6-9]\d{9}$/.test(p);
  const n = [okPhone($('c1-phone').value), okPhone($('c2-phone').value)].filter(Boolean).length;
  $('t-contacts').textContent = n;
  const cf = $('t-contacts-foot');
  cf.textContent = n ? `${n} ${tileTxt(0)}` : sf('needC1');
  cf.classList.toggle('ok', n > 0);
  const veh = formatVehicle($('veh').value);
  $('t-veh').textContent = veh || '—';
  const exp = $('ins-exp').value;
  const f = $('t-ins-foot');
  if (exp) {
    const d = new Date(exp + 'T00:00:00');
    f.textContent = `${tileTxt(2)} ${d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}`;
    f.classList.toggle('ok', d > new Date());
  } else { f.textContent = veh ? tileTxt(3) : tileTxt(1); f.classList.remove('ok'); }
}
['c1-phone', 'c2-phone', 'veh', 'ins-exp'].forEach((id) => {
  $(id).addEventListener('input', updateTiles);
  $(id).addEventListener('change', updateTiles);
});
document.querySelectorAll('#safety .fmic').forEach((b) => b.addEventListener('click', () => setTimeout(updateTiles, 50)));
// Clear the error as soon as the rider fixes a field
document.querySelectorAll('#safety .fin input').forEach((inp) => inp.addEventListener('input', () => {
  inp.closest('.fin').classList.remove('bad');
  $('sf-err').textContent = '';
}));

// ---------- Safety split into 2 pages: 1 = emergency contacts, 2 = vehicle & insurance ----------
const SF2 = { // [page-1 subtitle, page-2 title, next]
  'en-IN': ['Your family gets your location in an emergency', 'Vehicle & insurance', 'Next'],
  'hi-IN': ['आपात स्थिति में आपकी लोकेशन परिवार को भेजी जाएगी', 'गाड़ी और बीमा', 'आगे'],
  'mr-IN': ['आणीबाणीत तुमचे लोकेशन कुटुंबाला पाठवले जाईल', 'वाहन आणि विमा', 'पुढे'],
  'bn-IN': ['জরুরি অবস্থায় আপনার লোকেশন পরিবারকে পাঠানো হবে', 'গাড়ি ও বিমা', 'পরবর্তী'],
  'ta-IN': ['அவசர நேரத்தில் உங்கள் இருப்பிடம் குடும்பத்திற்கு அனுப்பப்படும்', 'வாகனம் & காப்பீடு', 'அடுத்து'],
  'te-IN': ['అత్యవసర సమయంలో మీ లొకేషన్ కుటుంబానికి పంపబడుతుంది', 'వాహనం & బీమా', 'తర్వాత'],
  'kn-IN': ['ತುರ್ತು ಸಂದರ್ಭದಲ್ಲಿ ನಿಮ್ಮ ಸ್ಥಳ ಕುಟುಂಬಕ್ಕೆ ಕಳುಹಿಸಲಾಗುತ್ತದೆ', 'ವಾಹನ ಮತ್ತು ವಿಮೆ', 'ಮುಂದೆ'],
  'ml-IN': ['അടിയന്തര ഘട്ടത്തിൽ നിങ്ങളുടെ ലൊക്കേഷൻ കുടുംബത്തിന് അയയ്ക്കും', 'വാഹനവും ഇൻഷുറൻസും', 'അടുത്തത്'],
  'gu-IN': ['કટોકટીમાં તમારું લોકેશન પરિવારને મોકલાશે', 'વાહન અને વીમો', 'આગળ'],
  'pa-IN': ['ਐਮਰਜੈਂਸੀ ਵਿੱਚ ਤੁਹਾਡੀ ਲੋਕੇਸ਼ਨ ਪਰਿਵਾਰ ਨੂੰ ਭੇਜੀ ਜਾਵੇਗੀ', 'ਵਾਹਨ ਅਤੇ ਬੀਮਾ', 'ਅੱਗੇ'],
};
const sf2 = (i) => (SF2[pf.lang] || SF2['en-IN'])[i];
let sfPage = 1;
let sfFromHome = false;

function setSafetyPage(n) {
  sfPage = n;
  document.querySelectorAll('#safety .sf-card').forEach((c) => { c.hidden = c.dataset.page !== String(n); });
  document.querySelectorAll('#safety .sf-pages span').forEach((d, i) => d.classList.toggle('on', i === n - 1));
  $('sf-title').textContent = n === 1 ? sf('ec') : sf2(1);
  $('sf-subtxt').textContent = n === 1 ? sf2(0) : sf('sub');
  $('sf-save').textContent = n === 1 ? sf2(2) : sf('save');
  $('sf-err').textContent = '';
  document.querySelector('#safety .sf-body').scrollTop = 0;
}

function validateContacts() {
  const err = $('sf-err');
  document.querySelectorAll('#safety .fin').forEach((f) => f.classList.remove('bad'));
  const bad = (id, msg) => { $(id).closest('.fin').classList.add('bad'); err.textContent = msg; $(id).focus(); return false; };
  const okPhone = (p) => /^[6-9]\d{9}$/.test(p);
  if (!cleanName($('c1-name').value)) return bad('c1-name', sf('needC1'));
  if (!okPhone($('c1-phone').value)) return bad('c1-phone', sf('badPhone'));
  if (($('c2-name').value.trim() || $('c2-phone').value) && !okPhone($('c2-phone').value)) return bad('c2-phone', sf('badPhone'));
  err.textContent = '';
  return true;
}

$('sf-save').addEventListener('click', () => {
  if (sfPage === 1) { if (validateContacts()) setSafetyPage(2); return; }
  saveSafety();
});
$('sf-back').addEventListener('click', () => {
  if (sfPage === 2) setSafetyPage(1);
  else if (sfFromHome) startHome(); else show('profile-done');
});

// ---------- Profile: every line in the chosen language ----------
// [try again, didn't catch language, mic blocked, no internet, didn't hear]
const PF_MSG = {
  'en-IN': ['Tap the mic to try again', 'Didn’t catch the language. Tap one below', 'Allow the microphone to speak', 'No internet. Type your answer', 'Didn’t hear you. Tap the mic and speak', 'This browser can’t hear you. Open the link in Chrome'],
  'hi-IN': ['फिर से बोलने के लिए माइक दबाइए', 'भाषा समझ नहीं आई। नीचे से चुनिए', 'बोलने के लिए माइक की अनुमति दीजिए', 'इंटरनेट नहीं है। जवाब लिखिए', 'आवाज़ नहीं आई। माइक दबाकर बोलिए', 'यह ब्राउज़र आवाज़ नहीं सुन सकता। लिंक Chrome में खोलें'],
  'mr-IN': ['पुन्हा बोलण्यासाठी माइक दाबा', 'भाषा समजली नाही। खाली निवडा', 'बोलण्यासाठी माइकला परवानगी द्या', 'इंटरनेट नाही। उत्तर टाइप करा', 'आवाज ऐकू आला नाही। माइक दाबून बोला', 'हा ब्राउझर आवाज ऐकू शकत नाही. लिंक Chrome मध्ये उघडा'],
  'bn-IN': ['আবার বলতে মাইক টিপুন', 'ভাষা বোঝা যায়নি। নিচে থেকে বেছে নিন', 'বলার জন্য মাইকের অনুমতি দিন', 'ইন্টারনেট নেই। উত্তর লিখুন', 'শুনতে পাইনি। মাইক টিপে বলুন', 'এই ব্রাউজার আপনার কথা শুনতে পারে না। লিংকটি Chrome-এ খুলুন'],
  'ta-IN': ['மீண்டும் பேச மைக்கை அழுத்துங்கள்', 'மொழி புரியவில்லை. கீழே தேர்வு செய்யுங்கள்', 'பேச மைக் அனுமதி தாருங்கள்', 'இணையம் இல்லை. பதிலைத் தட்டச்சு செய்யுங்கள்', 'கேட்கவில்லை. மைக்கை அழுத்திப் பேசுங்கள்', 'இந்த உலாவியால் உங்கள் குரலைக் கேட்க முடியாது. இணைப்பை Chrome-இல் திறக்கவும்'],
  'te-IN': ['మళ్ళీ మాట్లాడటానికి మైక్ నొక్కండి', 'భాష అర్థం కాలేదు. కింద ఎంచుకోండి', 'మాట్లాడటానికి మైక్ అనుమతి ఇవ్వండి', 'ఇంటర్నెట్ లేదు. సమాధానం టైప్ చేయండి', 'వినిపించలేదు. మైక్ నొక్కి మాట్లాడండి', 'ఈ బ్రౌజర్ మీ మాట వినలేదు. లింక్‌ను Chromeలో తెరవండి'],
  'kn-IN': ['ಮತ್ತೆ ಮಾತನಾಡಲು ಮೈಕ್ ಒತ್ತಿ', 'ಭಾಷೆ ಅರ್ಥವಾಗಲಿಲ್ಲ. ಕೆಳಗೆ ಆಯ್ಕೆ ಮಾಡಿ', 'ಮಾತನಾಡಲು ಮೈಕ್ ಅನುಮತಿ ನೀಡಿ', 'ಇಂಟರ್ನೆಟ್ ಇಲ್ಲ. ಉತ್ತರ ಟೈಪ್ ಮಾಡಿ', 'ಕೇಳಿಸಲಿಲ್ಲ. ಮೈಕ್ ಒತ್ತಿ ಮಾತನಾಡಿ', 'ಈ ಬ್ರೌಸರ್ ನಿಮ್ಮ ಧ್ವನಿಯನ್ನು ಕೇಳಲಾಗದು. ಲಿಂಕ್ ಅನ್ನು Chrome ನಲ್ಲಿ ತೆರೆಯಿರಿ'],
  'ml-IN': ['വീണ്ടും സംസാരിക്കാൻ മൈക്ക് അമർത്തൂ', 'ഭാഷ മനസ്സിലായില്ല. താഴെ നിന്ന് തിരഞ്ഞെടുക്കൂ', 'സംസാരിക്കാൻ മൈക്കിന് അനുമതി നൽകൂ', 'ഇന്റർനെറ്റ് ഇല്ല. ഉത്തരം ടൈപ്പ് ചെയ്യൂ', 'കേട്ടില്ല. മൈക്ക് അമർത്തി സംസാരിക്കൂ', 'ഈ ബ്രൗസറിന് നിങ്ങളുടെ ശബ്ദം കേൾക്കാനാവില്ല. ലിങ്ക് Chrome-ൽ തുറക്കൂ'],
  'gu-IN': ['ફરી બોલવા માટે માઇક દબાવો', 'ભાષા સમજાઈ નહીં. નીચેથી પસંદ કરો', 'બોલવા માટે માઇકની પરવાનગી આપો', 'ઇન્ટરનેટ નથી. જવાબ લખો', 'અવાજ સંભળાયો નહીં. માઇક દબાવીને બોલો', 'આ બ્રાઉઝર તમારો અવાજ સાંભળી શકતું નથી. લિંક Chrome માં ખોલો'],
  'pa-IN': ['ਦੁਬਾਰਾ ਬੋਲਣ ਲਈ ਮਾਈਕ ਦਬਾਓ', 'ਭਾਸ਼ਾ ਸਮਝ ਨਹੀਂ ਆਈ। ਹੇਠਾਂ ਚੁਣੋ', 'ਬੋਲਣ ਲਈ ਮਾਈਕ ਦੀ ਇਜਾਜ਼ਤ ਦਿਓ', 'ਇੰਟਰਨੈੱਟ ਨਹੀਂ ਹੈ। ਜਵਾਬ ਲਿਖੋ', 'ਆਵਾਜ਼ ਨਹੀਂ ਆਈ। ਮਾਈਕ ਦਬਾ ਕੇ ਬੋਲੋ', 'ਇਹ ਬ੍ਰਾਊਜ਼ਰ ਤੁਹਾਡੀ ਆਵਾਜ਼ ਨਹੀਂ ਸੁਣ ਸਕਦਾ। ਲਿੰਕ Chrome ਵਿੱਚ ਖੋਲ੍ਹੋ'],
};
const pfMsg = (i) => (PF_MSG[pf.lang] || PF_MSG['en-IN'])[i];

// "You're all set" screen: [name, age, language, continue, edit]
const DONE = {
  'en-IN': ['Name', 'Age', 'Language', 'Continue', 'Edit'],
  'hi-IN': ['नाम', 'उम्र', 'भाषा', 'आगे बढ़ें', 'बदलें'],
  'mr-IN': ['नाव', 'वय', 'भाषा', 'पुढे चला', 'बदला'],
  'bn-IN': ['নাম', 'বয়স', 'ভাষা', 'এগিয়ে যান', 'বদলান'],
  'ta-IN': ['பெயர்', 'வயது', 'மொழி', 'தொடரவும்', 'மாற்று'],
  'te-IN': ['పేరు', 'వయస్సు', 'భాష', 'కొనసాగించండి', 'మార్చండి'],
  'kn-IN': ['ಹೆಸರು', 'ವಯಸ್ಸು', 'ಭಾಷೆ', 'ಮುಂದುವರಿಸಿ', 'ಬದಲಿಸಿ'],
  'ml-IN': ['പേര്', 'പ്രായം', 'ഭാഷ', 'തുടരുക', 'മാറ്റുക'],
  'gu-IN': ['નામ', 'ઉંમર', 'ભાષા', 'આગળ વધો', 'બદલો'],
  'pa-IN': ['ਨਾਮ', 'ਉਮਰ', 'ਭਾਸ਼ਾ', 'ਜਾਰੀ ਰੱਖੋ', 'ਬਦਲੋ'],
};

// =================== HOME: 1 revenue, 2 SOS, 3 income receipt, 4 vehicle & insurance ===================
const H = {
  'en-IN': ['Hi', "Today's earnings", 'Earned', 'Spent', 'in hand', 'Trips', 'Tap and speak', 'Listening…', '{a} earned, saved', '{a} spent, saved', 'Didn’t get the amount. Say it again', 'Earned or spent?', 'SOS', 'Hold 3 seconds to alert your family', 'Sending your location…', 'Cancel', 'Add an emergency contact first', 'Income receipt', 'Last 7 days', 'Last 30 days', 'Vehicle & insurance', 'Insurance: {d} days left', 'Insurance expired', 'Add insurance details', 'No entries yet today', 'Today you earned {e}, spent {s}. In hand {n}', 'Call 112', 'rupees', 'Edit', 'Share', 'Back', 'Where would you like to go today?', 'Tap the mic and say your route', 'Listening for your route…', 'Tap the mic to check another route'],
  'hi-IN': ['नमस्ते', 'आज की कमाई', 'कमाया', 'खर्च', 'हाथ में', 'ट्रिप', 'माइक दबाकर बोलिए', 'सुन रहे हैं…', '{a} कमाई, सेव हो गया', '{a} खर्च, सेव हो गया', 'रकम समझ नहीं आई। फिर से बोलिए', 'कमाया या खर्च किया?', 'SOS', 'परिवार को अलर्ट करने के लिए 3 सेकंड दबाएँ', 'आपकी लोकेशन भेज रहे हैं…', 'रद्द करें', 'पहले एक इमरजेंसी कॉन्टैक्ट जोड़ें', 'कमाई की रसीद', 'पिछले 7 दिन', 'पिछले 30 दिन', 'गाड़ी और बीमा', 'बीमा: {d} दिन बाकी', 'बीमा खत्म हो गया', 'बीमा की जानकारी जोड़ें', 'आज अभी कोई एंट्री नहीं', 'आज आपने {e} कमाए, {s} खर्च किए। हाथ में {n}', '112 पर कॉल करें', 'रुपये', 'बदलें', 'शेयर करें', 'पीछे', 'आज आप कहाँ जाना चाहते हैं?', 'माइक दबाकर अपना रूट बोलिए', 'आपका रूट सुन रहे हैं…', 'दूसरा रूट देखने के लिए माइक दबाएँ'],
  'mr-IN': ['नमस्कार', 'आजची कमाई', 'कमावले', 'खर्च', 'हातात', 'ट्रिप', 'माइक दाबा आणि बोला', 'ऐकत आहे…', '{a} कमाई, सेव्ह झाले', '{a} खर्च, सेव्ह झाले', 'रक्कम समजली नाही. पुन्हा सांगा', 'कमावले की खर्च केले?', 'SOS', 'कुटुंबाला सावध करण्यासाठी 3 सेकंद दाबा', 'तुमचे लोकेशन पाठवत आहे…', 'रद्द करा', 'आधी एक आपत्कालीन संपर्क जोडा', 'कमाईची पावती', 'मागील 7 दिवस', 'मागील 30 दिवस', 'वाहन आणि विमा', 'विमा: {d} दिवस बाकी', 'विमा संपला', 'विम्याची माहिती जोडा', 'आज अजून नोंद नाही', 'आज तुम्ही {e} कमावले, {s} खर्च केले. हातात {n}', '112 ला कॉल करा', 'रुपये', 'बदला', 'शेअर करा', 'मागे', 'आज तुम्हाला कुठे जायचे आहे?', 'माइक दाबा आणि तुमचा मार्ग सांगा', 'तुमचा मार्ग ऐकत आहे…', 'दुसरा मार्ग पाहण्यासाठी माइक दाबा'],
  'bn-IN': ['নমস্কার', 'আজকের আয়', 'আয়', 'খরচ', 'হাতে', 'ট্রিප්', 'মাইক টিপে বলুন', 'শুনছি…', '{a} আয়, সেভ হয়েছে', '{a} খরচ, সেভ হয়েছে', 'টাকার অঙ্ক বোঝা যায়নি। আবার বলুন', 'আয় না খরচ?', 'SOS', 'পরিবারকে সতর্ক করতে 3 সেকেন্ড চেপে ধরুন', 'আপনার লোকেশন পাঠানো হচ্ছে…', 'বাতিল', 'আগে একটি জরুরি যোগাযোগ যোগ করুন', 'আয়ের রসিদ', 'গত 7 দিন', 'গত 30 দিন', 'গাড়ি ও বিমা', 'বিমা: আর {d} দিন', 'বিমার মেয়াদ শেষ', 'বিমার তথ্য যোগ করুন', 'আজ এখনও কোনো হিসাব নেই', 'আজ আপনি {e} আয় করেছেন, {s} খরচ করেছেন। হাতে {n}', '112-এ কল করুন', 'টাকা', 'বদলান', 'শেয়ার করুন', 'পিছনে', 'আজ আপনি কোথায় যেতে চান?', 'মাইক টিপে আপনার রুট বলুন', 'আপনার রুট শুনছি…', 'অন্য রুট দেখতে মাইক টিপুন'],
  'ta-IN': ['வணக்கம்', 'இன்றைய வருமானம்', 'வருமானம்', 'செலவு', 'கையில்', 'பயணங்கள்', 'மைக்கை அழுத்திப் பேசுங்கள்', 'கேட்கிறேன்…', '{a} வருமானம், சேமிக்கப்பட்டது', '{a} செலவு, சேமிக்கப்பட்டது', 'தொகை புரியவில்லை. மீண்டும் சொல்லுங்கள்', 'வருமானமா செலவா?', 'SOS', 'குடும்பத்தை எச்சரிக்க 3 விநாடி அழுத்திப் பிடியுங்கள்', 'உங்கள் இருப்பிடத்தை அனுப்புகிறோம்…', 'ரத்து', 'முதலில் ஒரு அவசர தொடர்பைச் சேர்க்கவும்', 'வருமான ரசீது', 'கடந்த 7 நாட்கள்', 'கடந்த 30 நாட்கள்', 'வாகனம் & காப்பீடு', 'காப்பீடு: இன்னும் {d} நாட்கள்', 'காப்பீடு காலாவதியானது', 'காப்பீட்டு விவரங்களைச் சேர்க்கவும்', 'இன்று இன்னும் பதிவு இல்லை', 'இன்று நீங்கள் {e} சம்பாதித்தீர்கள், {s} செலவு செய்தீர்கள். கையில் {n}', '112-ஐ அழைக்கவும்', 'ரூபாய்', 'மாற்று', 'பகிர்', 'பின்செல்', 'இன்று எங்கு செல்ல விரும்புகிறீர்கள்?', 'மைக்கை அழுத்தி வழியைக் கூறுங்கள்', 'உங்கள் வழியைக் கேட்கிறேன்…', 'மற்றொரு வழியைப் பார்க்க மைக்கை அழுத்தவும்'],
  'te-IN': ['నమస్తే', 'ఈరోజు సంపాదన', 'సంపాదన', 'ఖర్చు', 'చేతిలో', 'ట్రిప్పులు', 'మైక్ నొక్కి మాట్లాడండి', 'వింటున్నాను…', '{a} సంపాదన, సేవ్ అయింది', '{a} ఖర్చు, సేవ్ అయింది', 'మొత్తం అర్థం కాలేదు. మళ్ళీ చెప్పండి', 'సంపాదనా లేక ఖర్చా?', 'SOS', 'కుటుంబాన్ని అప్రమత్తం చేయడానికి 3 సెకన్లు నొక్కి పట్టుకోండి', 'మీ లొకేషన్ పంపుతున్నాం…', 'రద్దు', 'ముందుగా ఒక అత్యవసర కాంటాక్ట్ జోడించండి', 'ఆదాయ రసీదు', 'గత 7 రోజులు', 'గత 30 రోజులు', 'వాహనం & బీమా', 'బీమా: ఇంకా {d} రోజులు', 'బీమా గడువు ముగిసింది', 'బీమా వివరాలు జోడించండి', 'ఈరోజు ఇంకా ఎంట్రీలు లేవు', 'ఈరోజు మీరు {e} సంపాదించారు, {s} ఖర్చు చేశారు. చేతిలో {n}', '112 కి కాల్ చేయండి', 'రూపాయలు', 'మార్చు', 'షేర్ చేయండి', 'వెనుకకు', 'ఈరోజు మీరు ఎక్కడికి వెళ్లాలనుకుంటున్నారు?', 'మైక్ నొక్కి మీ రూట్ చెప్పండి', 'మీ రూట్ వింటున్నాను…', 'మరో రూట్ చూడటానికి మైక్ నొక్కండి'],
  'kn-IN': ['ನಮಸ್ಕಾರ', 'ಇಂದಿನ ಗಳಿಕೆ', 'ಗಳಿಕೆ', 'ಖರ್ಚು', 'ಕೈಯಲ್ಲಿ', 'ಟ್ರಿಪ್‌ಗಳು', 'ಮೈಕ್ ಒತ್ತಿ ಮಾತನಾಡಿ', 'ಕೇಳುತ್ತಿದ್ದೇನೆ…', '{a} ಗಳಿಕೆ, ಉಳಿಸಲಾಗಿದೆ', '{a} ಖರ್ಚು, ಉಳಿಸಲಾಗಿದೆ', 'ಮೊತ್ತ ಅರ್ಥವಾಗಲಿಲ್ಲ. ಮತ್ತೆ ಹೇಳಿ', 'ಗಳಿಕೆಯೋ ಖರ್ಚೋ?', 'SOS', 'ಕುಟುಂಬಕ್ಕೆ ಎಚ್ಚರಿಕೆ ನೀಡಲು 3 ಸೆಕೆಂಡ್ ಒತ್ತಿ ಹಿಡಿಯಿರಿ', 'ನಿಮ್ಮ ಸ್ಥಳ ಕಳುಹಿಸಲಾಗುತ್ತಿದೆ…', 'ರದ್ದು', 'ಮೊದಲು ಒಂದು ತುರ್ತು ಸಂಪರ್ಕ ಸೇರಿಸಿ', 'ಆದಾಯ ರಸೀದಿ', 'ಕಳೆದ 7 ದಿನ', 'ಕಳೆದ 30 ದಿನ', 'ವಾಹನ ಮತ್ತು ವಿಮೆ', 'ವಿಮೆ: ಇನ್ನೂ {d} ದಿನ', 'ವಿಮೆ ಅವಧಿ ಮುಗಿದಿದೆ', 'ವಿಮೆ ವಿವರ ಸೇರಿಸಿ', 'ಇಂದು ಇನ್ನೂ ನಮೂದುಗಳಿಲ್ಲ', 'ಇಂದು ನೀವು {e} ಗಳಿಸಿದ್ದೀರಿ, {s} ಖರ್ಚು ಮಾಡಿದ್ದೀರಿ. ಕೈಯಲ್ಲಿ {n}', '112 ಗೆ ಕರೆ ಮಾಡಿ', 'ರೂಪಾಯಿ', 'ಬದಲಿಸಿ', 'ಹಂಚಿಕೊಳ್ಳಿ', 'ಹಿಂದೆ', 'ಇಂದು ನೀವು ಎಲ್ಲಿಗೆ ಹೋಗಲು ಬಯಸುತ್ತೀರಿ?', 'ಮೈಕ್ ಒತ್ತಿ ನಿಮ್ಮ ಮಾರ್ಗ ಹೇಳಿ', 'ನಿಮ್ಮ ಮಾರ್ಗ ಕೇಳುತ್ತಿದ್ದೇನೆ…', 'ಮತ್ತೊಂದು ಮಾರ್ಗ ನೋಡಲು ಮೈಕ್ ಒತ್ತಿ'],
  'ml-IN': ['നമസ്കാരം', 'ഇന്നത്തെ വരുമാനം', 'വരുമാനം', 'ചെലവ്', 'കയ്യിൽ', 'ട്രിപ്പുകൾ', 'മൈക്ക് അമർത്തി സംസാരിക്കൂ', 'കേൾക്കുന്നു…', '{a} വരുമാനം, സേവ് ചെയ്തു', '{a} ചെലവ്, സേവ് ചെയ്തു', 'തുക മനസ്സിലായില്ല. വീണ്ടും പറയൂ', 'വരുമാനമോ ചെലവോ?', 'SOS', 'കുടുംബത്തെ അറിയിക്കാൻ 3 സെക്കൻഡ് അമർത്തിപ്പിടിക്കൂ', 'നിങ്ങളുടെ ലൊക്കേഷൻ അയയ്ക്കുന്നു…', 'റദ്ദാക്കുക', 'ആദ്യം ഒരു അടിയന്തര കോൺടാക്റ്റ് ചേർക്കൂ', 'വരുമാന രസീത്', 'കഴിഞ്ഞ 7 ദിവസം', 'കഴിഞ്ഞ 30 ദിവസം', 'വാഹനവും ഇൻഷുറൻസും', 'ഇൻഷുറൻസ്: ഇനി {d} ദിവസം', 'ഇൻഷുറൻസ് കാലാവധി കഴിഞ്ഞു', 'ഇൻഷുറൻസ് വിവരങ്ങൾ ചേർക്കൂ', 'ഇന്ന് ഇതുവരെ എൻട്രികളില്ല', 'ഇന്ന് നിങ്ങൾ {e} സമ്പാദിച്ചു, {s} ചെലവാക്കി. കയ്യിൽ {n}', '112-ൽ വിളിക്കൂ', 'രൂപ', 'മാറ്റുക', 'ഷെയർ ചെയ്യുക', 'പിന്നോട്ട്', 'ഇന്ന് എങ്ങോട്ടാണ് പോകേണ്ടത്?', 'മൈക്ക് അമർത്തി റൂട്ട് പറയൂ', 'നിങ്ങളുടെ റൂട്ട് കേൾക്കുന്നു…', 'മറ്റൊരു റൂട്ട് നോക്കാൻ മൈക്ക് അമർത്തുക'],
  'gu-IN': ['નમસ્તે', 'આજની કમાણી', 'કમાણી', 'ખર્ચ', 'હાથમાં', 'ટ્રિપ', 'માઇક દબાવીને બોલો', 'સાંભળી રહ્યા છીએ…', '{a} કમાણી, સેવ થઈ ગયું', '{a} ખર્ચ, સેવ થઈ ગયું', 'રકમ સમજાઈ નહીં. ફરી બોલો', 'કમાણી કે ખર્ચ?', 'SOS', 'પરિવારને સાવધ કરવા 3 સેકન્ડ દબાવી રાખો', 'તમારું લોકેશન મોકલી રહ્યા છીએ…', 'રદ કરો', 'પહેલા એક ઇમરજન્સી સંપર્ક ઉમેરો', 'કમાણીની રસીદ', 'છેલ્લા 7 દિવસ', 'છેલ્લા 30 દિવસ', 'વાહન અને વીમો', 'વીમો: હજુ {d} દિવસ', 'વીમાની મુદત પૂરી થઈ', 'વીમાની વિગતો ઉમેરો', 'આજે હજુ કોઈ એન્ટ્રી નથી', 'આજે તમે {e} કમાયા, {s} ખર્ચ્યા. હાથમાં {n}', '112 પર કૉલ કરો', 'રૂપિયા', 'બદલો', 'શેર કરો', 'પાછળ', 'આજે તમે ક્યાં જવા માંગો છો?', 'માઇક દબાવીને તમારો રૂટ બોલો', 'તમારો રૂટ સાંભળી રહ્યા છીએ…', 'બીજો રૂટ જોવા માટે માઇક દબાવો'],
  'pa-IN': ['ਸਤ ਸ੍ਰੀ ਅਕਾਲ', 'ਅੱਜ ਦੀ ਕਮਾਈ', 'ਕਮਾਈ', 'ਖਰਚਾ', 'ਹੱਥ ਵਿੱਚ', 'ਟ੍ਰਿਪ', 'ਮਾਈਕ ਦਬਾ ਕੇ ਬੋਲੋ', 'ਸੁਣ ਰਹੇ ਹਾਂ…', '{a} ਕਮਾਈ, ਸੇਵ ਹੋ ਗਿਆ', '{a} ਖਰਚਾ, ਸੇਵ ਹੋ ਗਿਆ', 'ਰਕਮ ਸਮਝ ਨਹੀਂ ਆਈ। ਦੁਬਾਰਾ ਬੋਲੋ', 'ਕਮਾਈ ਜਾਂ ਖਰਚਾ?', 'SOS', 'ਪਰਿਵਾਰ ਨੂੰ ਸੁਚੇਤ ਕਰਨ ਲਈ 3 ਸਕਿੰਟ ਦਬਾ ਕੇ ਰੱਖੋ', 'ਤੁਹਾਡੀ ਲੋਕੇਸ਼ਨ ਭੇਜ ਰਹੇ ਹਾਂ…', 'ਰੱਦ ਕਰੋ', 'ਪਹਿਲਾਂ ਇੱਕ ਐਮਰਜੈਂਸੀ ਸੰਪਰਕ ਜੋੜੋ', 'ਕਮਾਈ ਦੀ ਰਸੀਦ', 'ਪਿਛਲੇ 7 ਦਿਨ', 'ਪਿਛਲੇ 30 ਦਿਨ', 'ਵਾਹਨ ਅਤੇ ਬੀਮਾ', 'ਬੀਮਾ: {d} ਦਿਨ ਬਾਕੀ', 'ਬੀਮੇ ਦੀ ਮਿਆਦ ਖਤਮ', 'ਬੀਮੇ ਦੀ ਜਾਣਕਾਰੀ ਜੋੜੋ', 'ਅੱਜ ਹਾਲੇ ਕੋਈ ਐਂਟਰੀ ਨਹੀਂ', 'ਅੱਜ ਤੁਸੀਂ {e} ਕਮਾਏ, {s} ਖਰਚੇ। ਹੱਥ ਵਿੱਚ {n}', '112 ਤੇ ਕਾਲ ਕਰੋ', 'ਰੁਪਏ', 'ਬਦਲੋ', 'ਸ਼ੇਅਰ ਕਰੋ', 'ਪਿੱਛੇ', 'ਅੱਜ ਤੁਸੀਂ ਕਿੱਥੇ ਜਾਣਾ ਚਾਹੁੰਦੇ ਹੋ?', 'ਮਾਈਕ ਦਬਾ ਕੇ ਆਪਣਾ ਰੂਟ ਬੋਲੋ', 'ਤੁਹਾਡਾ ਰੂਟ ਸੁਣ ਰਹੇ ਹਾਂ…', 'ਦੂਜਾ ਰੂਟ ਦੇਖਣ ਲਈ ਮਾਈਕ ਦਬਾਓ'],
};
const hT = (i, vars = {}) => String((H[pf.lang] || H['en-IN'])[i]).replace(/\{(\w)\}/g, (_, k) => vars[k] ?? '');
const inr = (n) => '₹' + Math.round(n).toLocaleString('en-IN');
const MINUS = { 'en-IN': 'minus', 'hi-IN': 'माइनस', 'mr-IN': 'मायनस', 'bn-IN': 'মাইনাস', 'ta-IN': 'மைனஸ்', 'te-IN': 'మైనస్', 'kn-IN': 'ಮೈನಸ್', 'ml-IN': 'മൈനസ്', 'gu-IN': 'માઇનસ', 'pa-IN': 'ਮਾਈਨਸ' };
const sayAmt = (n) => `${n < 0 ? `${MINUS[pf.lang] || 'minus'} ` : ''}${Math.abs(Math.round(n))} ${hT(27)}`;
const hm = { s: {}, pending: null, busy: false };

let hmGreeted = false;
let hmRouteWired = false;

const ROUTE_GREET = {
  'en-IN': (name) => `Hello${name ? ' ' + name : ''}, how are you? Where would you like to go today?`,
  'ml-IN': (name) => `നമസ്കാരം${name ? ' ' + name : ''}, സുഖമാണോ? ഇന്ന് എങ്ങോട്ടാണ് പോകേണ്ടത്?`,
  'hi-IN': (name) => `नमस्ते${name ? ' ' + name : ''}, आप कैसे हैं? आज आप कहाँ जाना चाहते हैं?`,
  'ta-IN': (name) => `வணக்கம்${name ? ' ' + name : ''}, எப்படி இருக்கிறீர்கள்? இன்று எங்கு செல்ல விரும்புகிறீர்கள்?`,
  'te-IN': (name) => `నమస్తే${name ? ' ' + name : ''}, ఎలా ఉన్నారు? ఈరోజు మీరు ఎక్కడికి వెళ్లాలనుకుంటున్నారు?`,
  'kn-IN': (name) => `ನಮಸ್ಕಾರ${name ? ' ' + name : ''}, ಹೇಗಿದ್ದೀರಿ? ಇಂದು ನೀವು ಎಲ್ಲಿಗೆ ಹೋಗಲು ಬಯಸುತ್ತೀರಿ?`,
  'bn-IN': (name) => `নমস্কার${name ? ' ' + name : ''}, কেমন আছেন? আজ আপনি কোথায় যেতে চান?`,
  'mr-IN': (name) => `नमस्कार${name ? ' ' + name : ''}, कसे आहात? आज तुम्हाला कुठे जायचे आहे?`,
  'gu-IN': (name) => `નમસ્તે${name ? ' ' + name : ''}, કેમ છો? આજે તમે ક્યાં જવા માંગો છો?`,
  'pa-IN': (name) => `ਸਤ ਸ੍ਰੀ ਅਕਾਲ${name ? ' ' + name : ''}, ਤੁਸੀਂ ਕਿਵੇਂ ਹੋ? ਅੱਜ ਤੁਸੀਂ ਕਿੱਥੇ ਜਾਣਾ ਚਾਹੁੰਦੇ ਹੋ?`,
};

const ROUTE_CONDITIONS = {
  'ml-IN': {
    monsoon: [
      { ico: '🌦️', desc: 'ചെറിയ മഴ', tip: 'റെയിൻകോട്ട് കരുതുക, റോഡിലെ തെന്നൽ ശ്രദ്ധിക്കുക' },
      { ico: '⛅', desc: 'തണുത്ത മൂടിയ കാലാവസ്ഥ', tip: 'തണുത്ത കാറ്റും സുഖകരമായ യാത്രയും' },
      { ico: '🌧️', desc: 'മിതമായ മഴ', tip: 'വളവുകളിൽ വേഗത കുറയ്ക്കുക, ഹെഡ്‌ലൈറ്റ് ഓൺ ചെയ്യുക' },
    ],
    night: [
      { ico: '🌙', desc: 'തെളിഞ്ഞ രാത്രി ആകാശം', tip: 'നല്ല കാഴ്ചയും തണുത്ത കാറ്റും' },
      { ico: '✨', desc: 'ശാന്തവും സുഖകരവുമായ കാലാവസ്ഥ', tip: 'സുഗമമായ യാത്രയ്ക്ക് തെളിഞ്ഞ റോഡുകൾ' },
    ],
    day: [
      { ico: '☀️', desc: 'തെളിഞ്ഞ നല്ല വെയിൽ', tip: 'നല്ല കാഴ്ചയും വരണ്ട റോഡുകളും' },
      { ico: '🌤️', desc: 'ഭാഗികമായി മേഘാവൃതം', tip: 'ചെറിയ കാറ്റും സുഖകരമായ യാത്രയും' },
      { ico: '⛅', desc: 'നേരിയ തണുപ്പുള്ള കാറ്റ്', tip: 'സ്ഥിരമായ കാലാവസ്ഥയും നല്ല റോഡുകളും' },
    ],
    review: (place, temp, desc, tip) => `${place}-ൽ ഇന്ന് ${temp} ഡിഗ്രി ചൂടും ${desc}-ഉം ആണ്. ${tip}.`,
  },
  'hi-IN': {
    monsoon: [
      { ico: '🌦️', desc: 'हल्की बारिश', tip: 'रेनकोट साथ रखें और फिसलन भरी सड़कों पर ध्यान दें' },
      { ico: '⛅', desc: 'सुहावना और बादल', tip: 'ठंडी हवा और आरामदायक राइड' },
      { ico: '🌧️', desc: 'मध्यम बारिश', tip: 'मोड़ों पर गति धीमी करें और हेडलाइट चालू रखें' },
    ],
    night: [
      { ico: '🌙', desc: 'साफ रात का आसमान', tip: 'ठंडी हवा और अच्छा दृश्य' },
      { ico: '✨', desc: 'शांत और सुखद मौसम', tip: 'आसान राइड के लिए साफ सड़कें' },
    ],
    day: [
      { ico: '☀️', desc: 'साफ और धूप', tip: 'सड़कें सूखी हैं और अच्छी दृश्यता है' },
      { ico: '🌤️', desc: 'हल्के बादल', tip: 'हल्की हवा और आरामदायक राइड' },
      { ico: '⛅', desc: 'हल्की हवा और सुहावना मौसम', tip: 'सवारी के लिए अच्छा मौसम' },
    ],
    review: (place, temp, desc, tip) => `${place} के लिए आज तापमान ${temp} डिग्री और ${desc} है। ${tip}।`,
  },
  'ta-IN': {
    monsoon: [
      { ico: '🌦️', desc: 'லேசான மழை', tip: 'மழைக்கோட் எடுத்துச் செல்லவும், வழுக்கும் சாலைகளில் கவனம் தேவை' },
      { ico: '⛅', desc: 'குளிர்ந்த மேகமூட்டம்', tip: 'இதமான காற்று மற்றும் சுகமான பயணம்' },
      { ico: '🌧️', desc: 'மிதமான மழை', tip: 'வளைவுகளில் மெதுவாகச் செல்லவும்' },
    ],
    night: [
      { ico: '🌙', desc: 'தெளிவான இரவு வானம்', tip: 'நல்ல பார்வை மற்றும் குளிர்ந்த காற்று' },
      { ico: '✨', desc: 'அமைதியான இனிமையான வானிலை', tip: 'இனிய பயணம்' },
    ],
    day: [
      { ico: '☀️', desc: 'தெளிவான வெயில்', tip: 'நல்ல பார்வைத்திறன் மற்றும் காய்ந்த சாலைகள்' },
      { ico: '🌤️', desc: 'பகுதி மேகமூட்டம்', tip: 'லேசான காற்று மற்றும் சுகமான பயணம்' },
      { ico: '⛅', desc: 'இதமான தென்றல்', tip: 'பயணத்திற்கு ஏற்ற வானிலை' },
    ],
    review: (place, temp, desc, tip) => `${place}-க்கு இன்று வானிலை ${temp} டிகிரி மற்றும் ${desc}. ${tip}.`,
  },
  'te-IN': {
    monsoon: [
      { ico: '🌦️', desc: 'తేలికపాటి వర్షం', tip: 'రెయిన్‌కోట్ తీసుకెళ్లండి, రోడ్లపై జాగ్రత్త' },
      { ico: '⛅', desc: 'చల్లని మేఘావృతం', tip: 'చల్లని గాలి మరియు సుఖకరమైన ప్రయాణం' },
      { ico: '🌧️', desc: 'మితమైన వర్షం', tip: 'మలుపుల వద్ద వేగం తగ్గించండి' },
    ],
    night: [
      { ico: '🌙', desc: 'నిర్మలమైన రాత్రి ఆకాశం', tip: 'చల్లని గాలి మరియు మంచి విజిబిలిటీ' },
      { ico: '✨', desc: 'ప్రశాంతమైన ఆహ్లాదకరమైన వాతావరణం', tip: 'సులభమైన రైడ్' },
    ],
    day: [
      { ico: '☀️', desc: 'స్పష్టమైన ఎండ', tip: 'స్పష్టమైన రోడ్లు మరియు మంచి ప్రయాణం' },
      { ico: '🌤️', desc: 'పాక్షికంగా మేఘావృతం', tip: 'తేలికపాటి గాలి మరియు సుఖకరమైన ప్రయాణం' },
      { ico: '⛅', desc: 'చల్లటి గాలి', tip: 'రైడింగ్ కోసం అనుకూల వాతావరణం' },
    ],
    review: (place, temp, desc, tip) => `${place} కు ఈరోజు వాతావరణం ${temp} డిగ్రీలు మరియు ${desc}. ${tip}.`,
  },
  'kn-IN': {
    monsoon: [
      { ico: '🌦️', desc: 'ಲಘು ಮಳೆ', tip: 'ರೇನ್‌ಕೋಟ್ ಇಟ್ಟುಕೊಳ್ಳಿ, ರಸ್ತೆಯಲ್ಲಿ ಜಾಗರೂಕರಾಗಿರಿ' },
      { ico: '⛅', desc: 'ತಂಪಾದ ಮೋಡ ಕವಿದ ವಾತಾವರಣ', tip: 'ತಂಪಾದ ಗಾಳಿ ಮತ್ತು ಆರಾಮದಾಯಕ ಸವಾರಿ' },
      { ico: '🌧️', desc: 'ಮಧ್ಯಮ ಮಳೆ', tip: 'ತಿರುವುಗಳಲ್ಲಿ ವೇಗ ಕಡಿಮೆ ಮಾಡಿ' },
    ],
    night: [
      { ico: '🌙', desc: 'ಸ್ಪಷ್ಟ ರಾತ್ರಿ ಆಕಾಶ', tip: 'ತಂಪಾದ ಗಾಳಿ ಮತ್ತು ಉತ್ತಮ ಗೋಚರತೆ' },
      { ico: '✨', desc: 'ಶಾಂತ ಮತ್ತು ಆಹ್ಲಾದಕರ ವಾತಾವರಣ', tip: 'ಸುಗಮ ಪ್ರಯಾಣ' },
    ],
    day: [
      { ico: '☀️', desc: 'ಸ್ಪಷ್ಟ ಬಿಸಿಲು', tip: 'ಉತ್ತಮ ಗೋಚರತೆ ಮತ್ತು ಒಣ ರಸ್ತೆಗಳು' },
      { ico: '🌤️', desc: 'ಭಾಗಶಃ ಮೋಡ ಕವಿದಿದೆ', tip: 'ತಂಗಾಳಿ ಮತ್ತು ಆರಾಮದಾಯಕ ಸವಾರಿ' },
      { ico: '⛅', desc: 'ಮೃದುವಾದ ತಂಗಾಳಿ', tip: 'ಸವಾರಿ ಮಾಡಲು ಉತ್ತಮ ವಾತಾವರಣ' },
    ],
    review: (place, temp, desc, tip) => `${place} ಗೆ ಇಂದು ಹವಾಮಾನ ${temp} ಡಿಗ್ರಿ ಮತ್ತು ${desc}. ${tip}.`,
  },
  'bn-IN': {
    monsoon: [
      { ico: '🌦️', desc: 'হালকা বৃষ্টি', tip: 'রেইনকোট সাথে রাখুন, সাবধানে চালান' },
      { ico: '⛅', desc: 'ঠান্ডা ও মেঘলা', tip: 'ঠান্ডা বাতাস ও আরামদায়ক রাইড' },
      { ico: '🌧️', desc: 'মাঝারি বৃষ্টি', tip: 'বাঁকে গতি কমান এবং হেডলাইট জ্বালিয়ে রাখুন' },
    ],
    night: [
      { ico: '🌙', desc: 'পরিষ্কার রাতের আকাশ', tip: 'ঠান্ডা বাতাস ও ভালো দৃশ্যমানতা' },
      { ico: '✨', desc: 'শান্ত ও মনোরম আবহাওয়া', tip: 'সহজ রাইডের জন্য পরিষ্কার রাস্তা' },
    ],
    day: [
      { ico: '☀️', desc: 'পরিষ্কার রোদঝলমলে', tip: 'শুকনো রাস্তা ও পরিষ্কার দৃশ্য' },
      { ico: '🌤️', desc: 'আংশিক মেঘলা', tip: 'মৃদু বাতাস ও আরামদায়ক যাত্রা' },
      { ico: '⛅', desc: 'হালকা হাওয়া', tip: 'রাইডিংয়ের জন্য অনুকূল আবহাওয়া' },
    ],
    review: (place, temp, desc, tip) => `${place}-এ আজ আবহাওয়া ${temp} ডিগ্রি এবং ${desc}। ${tip}।`,
  },
  'mr-IN': {
    monsoon: [
      { ico: '🌦️', desc: 'हलका पाऊस', tip: 'रेनकोट सोबत ठेवा आणि सावधपणे गाडी चालवा' },
      { ico: '⛅', desc: 'थंड आणि ढगाळ', tip: 'गार वारा आणि सुखद प्रवास' },
      { ico: '🌧️', desc: 'मध्यम पाऊस', tip: 'वळणावर वेग कमी करा आणि हेडलाइट चालू ठेवा' },
    ],
    night: [
      { ico: '🌙', desc: 'स्वच्छ रात्रीचे आकाश', tip: 'गार वारा आणि स्पष्ट रस्ता' },
      { ico: '✨', desc: 'शांत आणि आल्हाददायक हवामान', tip: 'सोप्या प्रवासासाठी मोकळे रस्ते' },
    ],
    day: [
      { ico: '☀️', desc: 'स्वच्छ आणि ऊन', tip: 'रस्ते कोरडे आहेत आणि प्रवास सोपा होईल' },
      { ico: '🌤️', desc: 'अंशतः ढगाळ', tip: 'हलकी हवा आणि छान प्रवास' },
      { ico: '⛅', desc: 'मंद वारा', tip: 'प्रवासासाठी उत्तम हवामान' },
    ],
    review: (place, temp, desc, tip) => `${place} साठी आज तापमान ${temp} अंश आणि ${desc} आहे. ${tip}.`,
  },
  'gu-IN': {
    monsoon: [
      { ico: '🌦️', desc: 'હળવો વરસાદ', tip: 'રેઈનકોટ સાથે રાખો અને સાવધાનીથી વાહન ચલાવો' },
      { ico: '⛅', desc: 'ઠંડુ અને વાદળછાયું', tip: 'ઠંડી હવા અને આરામદાયક મુસાફરી' },
      { ico: '🌧️', desc: 'મધ્યમ વરસાદ', tip: 'વળાંક પર ધીમે ચલાવો અને હેડલાઇટ ચાલુ રાખો' },
    ],
    night: [
      { ico: '🌙', desc: 'સ્વચ્છ રાત્રિનું આકાશ', tip: 'ઠંડી હવા અને સારો રસ્તો' },
      { ico: '✨', desc: 'શાંત અને સુખદ વાતાવરણ', tip: 'સરળ સવારી માટે સારા રસ્તા' },
    ],
    day: [
      { ico: '☀️', desc: 'સ્વચ્છ તડકો', tip: 'સૂકા રસ્તા અને સારો પ્રવાસ' },
      { ico: '🌤️', desc: 'અંશતઃ વાદળછાયું', tip: 'હળવી હવા અને સારો પ્રવાસ' },
      { ico: '⛅', desc: 'હળવો પવન', tip: 'સવારી માટે અનુકૂળ હવામાન' },
    ],
    review: (place, temp, desc, tip) => `${place} માટે આજે તાપમાન ${temp} ડિગ્રી અને ${desc} છે. ${tip}.`,
  },
  'pa-IN': {
    monsoon: [
      { ico: '🌦️', desc: 'ਹਲਕੀ ਬਾਰਿਸ਼', tip: 'ਰੇਨਕੋਟ ਨਾਲ ਰੱਖੋ ਅਤੇ ਧਿਆਨ ਨਾਲ ਚਲਾਓ' },
      { ico: '⛅', desc: 'ਠੰਡਾ ਅਤੇ ਬੱਦਲਵਾਈ', tip: 'ਠੰਡੀ ਹਵਾ ਅਤੇ ਵਧੀਆ ਸਫ਼ਰ' },
      { ico: '🌧️', desc: 'ਦਰਮਿਆਨੀ ਬਾਰਿਸ਼', tip: 'ਮੋੜਾਂ ਤੇ ਗਤੀ ਘਟਾਓ ਅਤੇ ਹੈੱਡਲਾਈਟ ਜਗਾਓ' },
    ],
    night: [
      { ico: '🌙', desc: 'ਸਾਫ਼ ਰਾਤ ਦਾ ਅਸਮਾਨ', tip: 'ਠੰਡੀ ਹਵਾ ਅਤੇ ਸਾਫ਼ ਰਸਤਾ' },
      { ico: '✨', desc: 'ਸ਼ਾਂਤ ਅਤੇ ਸੁਹਾਵਣਾ ਮੌਸਮ', tip: 'ਵਧੀਆ ਸਫ਼ਰ' },
    ],
    day: [
      { ico: '☀️', desc: 'ਸਾਫ਼ ਧੁੱਪ', tip: 'ਸੁੱਕੀਆਂ ਸੜਕਾਂ ਅਤੇ ਸਾਫ਼ ਰਸਤਾ' },
      { ico: '🌤️', desc: 'ਅੰਸ਼ਕ ਤੌਰ ਤੇ ਬੱਦਲਵਾਈ', tip: 'ਹਲਕੀ ਹਵਾ ਅਤੇ ਵਧੀਆ ਸਫ਼ਰ' },
      { ico: '⛅', desc: 'ਮੰਦ ਹਵਾ', tip: 'ਸਫ਼ਰ ਲਈ ਵਧੀਆ ਮੌਸਮ' },
    ],
    review: (place, temp, desc, tip) => `${place} ਲਈ ਅੱਜ ਮੌਸਮ ${temp} ਡਿਗਰੀ ਅਤੇ ${desc} ਹੈ। ${tip}.`,
  },
  'en-IN': {
    monsoon: [
      { ico: '🌦️', desc: 'light passing showers', tip: 'Carry a raincoat and watch for wet patches' },
      { ico: '⛅', desc: 'cool and overcast', tip: 'Light breeze and comfortable riding' },
      { ico: '🌧️', desc: 'moderate rain', tip: 'Slow down on turns and keep headlights on' },
    ],
    night: [
      { ico: '🌙', desc: 'clear night sky', tip: 'Cool breeze and good visibility' },
      { ico: '✨', desc: 'calm and pleasant', tip: 'Clear roads for a smooth ride' },
    ],
    day: [
      { ico: '☀️', desc: 'clear and sunny', tip: 'Good visibility and dry roads' },
      { ico: '🌤️', desc: 'partly cloudy', tip: 'Light breeze and comfortable riding' },
      { ico: '⛅', desc: 'mild and breezy', tip: 'Clear roads and steady riding weather' },
    ],
    review: (place, temp, desc, tip) => `For ${place} today, the weather is ${temp} degrees with ${desc}. ${tip}.`,
  },
};

function localRouteWeather(route = '', lang = 'en-IN') {
  const h = new Date().getHours();
  const m = new Date().getMonth();
  const seed = [...route.toLowerCase()].reduce((a, c) => a + c.charCodeAt(0), 0);
  const isMonsoon = m >= 5 && m <= 8;
  const isCool = m === 11 || m <= 1;
  const temp = (isCool ? 24 : isMonsoon ? 26 : 29) + (h >= 12 && h <= 16 ? 3 : (h < 7 || h >= 20 ? -3 : 0)) + (seed % 3) - 1;
  const pack = ROUTE_CONDITIONS[lang] || ROUTE_CONDITIONS['en-IN'];
  const bucket = isMonsoon ? pack.monsoon : ((h >= 19 || h < 6) ? pack.night : pack.day);
  const item = bucket[seed % bucket.length];
  return {
    temp,
    ico: item.ico,
    desc: item.desc,
    tip: item.tip,
    spoken: pack.review(route, temp, item.desc, item.tip),
  };
}

function listenRouteBrowser(lang = 'en-IN') {
  return new Promise((resolve, reject) => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return reject(new Error('no speech'));
    const rec = new SR();
    rec.lang = lang;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    let done = false;
    rec.onresult = (e) => { if (!done) { done = true; resolve(e.results?.[0]?.[0]?.transcript?.trim() || ''); } };
    rec.onerror = () => { if (!done) { done = true; reject(new Error('speech error')); } };
    rec.onend = () => { if (!done) { done = true; reject(new Error('no speech')); } };
    try { rec.start(); } catch (e) { reject(e); }
  });
}

function extractPlace(raw) {
  let s = String(raw).trim();
  s = s.replace(/^(i['’]?m|i am|we['’]?re|we are)?\s*(planning\s+to\s+go|going|heading|travelling|traveling|riding)?\s*(to|towards)?\s*/i, '');
  s = s.replace(/^(to|towards)\s+/i, '');
  s = s.replace(/^(ഞാൻ|ഞങ്ങൾ)?\s*(പോകാൻ\s+ഉദ്ദേശിക്കുന്നത്|പോകുന്നത്|പോകാൻ\s+പ്ലാൻ\s+ചെയ്യുന്നത്)?\s*/u, '');
  s = s.replace(/(ലേക്ക്|ഇലേക്ക്|യിലേക്ക്|റ്റേക്ക്|ത്തേക്ക്)?\s*(ആണ്\s+പോകുന്നത്|പോകുന്നു|പോകാൻ)?$/u, '');
  s = s.replace(/^(मैं|हम)?\s*(जा\s+रहे\s+हैं|जाना\s+चाहते\s+हैं|जा\s+रहा\s+हूँ)?\s*/u, '');
  return s.trim() || raw.trim();
}

const NAV_STEPS = {
  'ml-IN': (place) => [
    {
      ico: '⬆️',
      dist: '400 m',
      txt: `യാത്ര ആരംഭിക്കുന്നു. പ്രധാന റോഡിലൂടെ നേരെ പോവുക.`,
      next: `അടുത്തത്: ${place} സിഗ്നൽ ജംഗ്ഷനിൽ ഇടത്തോട്ട് തിരിയുക`,
      spoken: `യാത്ര ആരംഭിക്കുന്നു. പ്രധാന റോഡിലൂടെ 400 മീറ്റർ നേരെ പോവുക.`
    },
    {
      ico: '↰',
      dist: '150 m',
      txt: `${place} റോഡിലേക്ക് ഇടത്തോട്ട് തിരിയുക.`,
      next: `അടുത്തത്: ഹൈവേയിലൂടെ 1.8 കിലോമീറ്റർ നേരെ`,
      spoken: `അടുത്ത സിഗ്നൽ ജംഗ്ഷനിൽ നിന്ന് ഇടത്തോട്ട് തിരിയുക. തുടർന്ന് ഹൈവേയിലേക്ക് പ്രവേശിക്കുക.`
    },
    {
      ico: '⬆️',
      dist: '1.8 km',
      txt: `റോഡ് ക്ലിയർ ആണ്. 1.8 കി.മീ നേരെ മുന്നോട്ട് പോകുക.`,
      next: `അടുത്തത്: 200 മീറ്ററിൽ വലത്തോട്ട് തിരിയുക`,
      spoken: `റോഡ് ക്ലിയർ ആണ്. 1.8 കിലോമീറ്റർ നേരെ മുന്നോട്ട് പോകുക. വേഗത 45-ൽ താഴെ സൂക്ഷിക്കുക.`
    },
    {
      ico: '↱',
      dist: '200 m',
      txt: `വലത്തോട്ട് തിരിയുക. ${place}-ൽ എത്തിച്ചേരുന്നു.`,
      next: `ലക്ഷ്യസ്ഥാനം എത്തിച്ചേർന്നു`,
      spoken: `200 മീറ്ററിനുള്ളിൽ വലത്തോട്ട് തിരിയുക. നിങ്ങളുടെ ലക്ഷ്യസ്ഥാനമായ ${place}-ൽ എത്തിച്ചേർന്നു. സുരക്ഷിതമായി പാർക്ക് ചെയ്യുക.`
    }
  ],
  'en-IN': (place) => [
    {
      ico: '⬆️',
      dist: '400 m',
      txt: `Starting trip. Head straight on main road.`,
      next: `Next: Turn left towards ${place}`,
      spoken: `Starting navigation to ${place}. Head straight on the main road for 400 meters.`
    },
    {
      ico: '↰',
      dist: '150 m',
      txt: `Turn left at signal towards ${place}.`,
      next: `Next: Continue straight for 1.8 km`,
      spoken: `At the upcoming signal junction, turn left towards ${place}.`
    },
    {
      ico: '⬆️',
      dist: '1.8 km',
      txt: `Continue straight on main road.`,
      next: `Next: Turn right in 200 meters`,
      spoken: `Continue straight for 1.8 kilometers. Road is clear.`
    },
    {
      ico: '↱',
      dist: '200 m',
      txt: `Turn right. You have arrived at ${place}.`,
      next: `Trip completed`,
      spoken: `In 200 meters, turn right. You have arrived at ${place}. Ride completed safely!`
    }
  ],
  'hi-IN': (place) => [
    {
      ico: '⬆️',
      dist: '400 m',
      txt: `यात्रा शुरू। मुख्य सड़क पर सीधे चलें।`,
      next: `आगे: ${place} की ओर बाएं मुड़ें`,
      spoken: `${place} के लिए नेविगेशन शुरू। मुख्य सड़क पर 400 मीटर सीधे चलें।`
    },
    {
      ico: '↰',
      dist: '150 m',
      txt: `सिग्नल से बाएं मुड़ें।`,
      next: `आगे: 1.8 किमी सीधे चलें`,
      spoken: `आगे सिग्नल जंक्शन से ${place} की तरफ बाएं मुड़ें।`
    },
    {
      ico: '⬆️',
      dist: '1.8 km',
      txt: `सड़क साफ़ है। 1.8 किमी सीधे बढ़ें।`,
      next: `आगे: 200 मीटर में दाएं मुड़ें`,
      spoken: `सड़क साफ़ है। 1.8 किलोमीटर सीधे आगे बढ़ें।`
    },
    {
      ico: '↱',
      dist: '200 m',
      txt: `दाएं मुड़ें। आप ${place} पहुंच गए हैं।`,
      next: `यात्रा संपन्न`,
      spoken: `200 मीटर में दाएं मुड़ें। आप ${place} पहुंच चुके हैं।`
    }
  ],
  'ta-IN': (place) => [
    {
      ico: '⬆️',
      dist: '400 m',
      txt: `பயணம் தொடங்குகிறது. நேராக செல்லவும்.`,
      next: `அடுத்து: ${place} நோக்கி இடதுபுறம் திரும்பவும்`,
      spoken: `${place} வழிகாட்டல் தொடங்குகிறது. 400 மீட்டர் நேராக செல்லவும்.`
    },
    {
      ico: '↰',
      dist: '150 m',
      txt: `சிக்னலில் இடதுபுறம் திரும்பவும்.`,
      next: `அடுத்து: 1.8 கி.மீ நேராக செல்லவும்`,
      spoken: `அடுத்த சிக்னல் சந்திப்பில் ${place} நோக்கி இடதுபுறம் திரும்பவும்.`
    },
    {
      ico: '⬆️',
      dist: '1.8 km',
      txt: `சாலை சீராக உள்ளது. நேராக செல்லவும்.`,
      next: `அடுத்து: 200 மீட்டரில் வலதுபுறம்`,
      spoken: `1.8 கிலோமீட்டர் நேராக செல்லவும்.`
    },
    {
      ico: '↱',
      dist: '200 m',
      txt: `வலதுபுறம் திரும்பவும். நீங்கள் ${place} அடைந்துவிட்டீர்கள்.`,
      next: `பயணம் முடிந்தது`,
      spoken: `200 மீட்டரில் வலதுபுறம் திரும்பவும். நீங்கள் ${place} அடைந்துவிட்டீர்கள்!`
    }
  ]
};

let activeNavSteps = [];
let activeNavIdx = 0;
let activeNavLang = 'en-IN';
let activeNavPlace = '';

function renderNavStep() {
  const step = activeNavSteps[activeNavIdx];
  if (!step) return;
  $('hm-nav-ico').textContent = step.ico;
  $('hm-nav-dist').textContent = step.dist;
  $('hm-nav-text').textContent = step.txt;
  $('hm-nav-next').textContent = step.next;
  $('hm-nav-dest').textContent = activeNavPlace;
  const gmapsBtn = $('hm-nav-gmaps');
  if (gmapsBtn) {
    gmapsBtn.href = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(activeNavPlace)}`;
  }
}

async function startVoiceNavigation(place, lang = 'en-IN') {
  activeNavPlace = place;
  activeNavLang = lang;
  const stepsFn = NAV_STEPS[lang] || NAV_STEPS['en-IN'];
  activeNavSteps = stepsFn(place);
  activeNavIdx = 0;

  $('hm-nav-hud').hidden = false;
  $('hm-route-sub').textContent = `Voice navigating to ${place}`;
  renderNavStep();

  await talk(activeNavSteps[0].spoken, lang);
}

function nextNavStep() {
  if (activeNavIdx < activeNavSteps.length - 1) {
    activeNavIdx += 1;
    renderNavStep();
    talk(activeNavSteps[activeNavIdx].spoken, activeNavLang);
  } else {
    talk(activeNavSteps[activeNavSteps.length - 1].spoken, activeNavLang);
  }
}

function repeatNavStep() {
  const step = activeNavSteps[activeNavIdx];
  if (step) talk(step.spoken, activeNavLang);
}

function stopVoiceNavigation() {
  $('hm-nav-hud').hidden = true;
  $('hm-route-sub').textContent = hT(32);
  try { window.speechSynthesis?.cancel(); } catch { }
}

$('hm-nav-stepbtn')?.addEventListener('click', () => { nextNavStep(); });
$('hm-nav-repeat')?.addEventListener('click', () => { repeatNavStep(); });
$('hm-nav-stop')?.addEventListener('click', () => { stopVoiceNavigation(); });

async function showRouteReview(route, lang = 'en-IN') {
  const clean = extractPlace(route);
  if (!clean) return;
  await startVoiceNavigation(clean, lang);
}

let homeVoiceActive = false;
let homeRec = null;

window.addEventListener('veloce-speaking', (e) => { if (!e.detail && homeVoiceActive) setTimeout(runHomeVoice, 400); });
function startDashboardVoice() {
  if (homeVoiceActive) return;
  homeVoiceActive = true;
  runHomeVoice();
}

function stopDashboardVoice() {
  homeVoiceActive = false;
  if (homeRec) {
    try { homeRec.abort(); } catch {}
    homeRec = null;
  }
  $('hm-orb')?.classList.remove('listening');
}

function runHomeVoice() {
  if (!homeVoiceActive) return;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return;
  // If not on home screen or if Ride Mode / SOS is active, don't run dashboard mic
  if (!$('home')?.classList.contains('active') || document.getElementById('ride-mode') || !$('sos-over').hidden || !$('call-over').hidden) {
    return;
  }
  // Never while Veloce is speaking or while the orb itself is listening (one mic at a time)
  if (homeRec || speakingNow > 0 || hm.busy) return;

  const rec = new SR();
  rec.lang = pf.lang || 'en-IN';
  rec.continuous = true;
  rec.interimResults = false;
  rec.maxAlternatives = 1;

  rec.onresult = (e) => {
    if (speakingNow > 0 || hm.busy) return; // never act on our own voice
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (e.results[i].isFinal) {
        const text = String(e.results[i][0].transcript || '').trim();
        if (text) {
          handleDashboardVoice(text);
        }
      }
    }
  };

  rec.onend = () => {
    homeRec = null;
    if (homeVoiceActive && $('home')?.classList.contains('active') && !document.getElementById('ride-mode') && $('sos-over').hidden && $('call-over').hidden) {
      setTimeout(runHomeVoice, 400);
    }
  };

  rec.onerror = (e) => {
    if (e.error === 'not-allowed') {
      homeVoiceActive = false;
    }
  };

  try {
    homeRec = rec;
    rec.start();
    $('hm-orb')?.classList.add('listening');
    if ($('hm-state')) $('hm-state').textContent = hT(7);
  } catch {
    homeRec = null;
  }
}

async function handleDashboardVoice(text) {
  if (!text || hm.busy) return;
  const heard = toAsciiDigits(text).trim();
  $('hm-heard').textContent = `“${heard}”`;
  // Same handling as the orb mic (SOS, nearby, Sarvam questions, deliveries, entries); noise is ignored quietly
  return routeHeard(heard, { quiet: true });
}

function wireRouteVoice() {
  if (hmRouteWired) return;
  hmRouteWired = true;
  $('hm-route-mic')?.addEventListener('click', () => {
    startDashboardVoice();
    orbListen('dest');
  });
  $('hm-dest-go')?.addEventListener('click', () => {
    const val = $('hm-dest-input')?.value?.trim();
    if (val) startRide(val);
  });
  $('hm-dest-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const val = $('hm-dest-input')?.value?.trim();
      if (val) startRide(val);
    }
  });
}

async function startHome() {
  try { hm.s = await getSettings(); } catch { hm.s = {}; }
  if (hm.s.lang) pf.lang = hm.s.lang;
  document.querySelectorAll('#home [data-h], #receipt [data-h], #sos-over [data-h]').forEach((el) => { el.textContent = hT(+el.dataset.h); });
  $('demo-bar').hidden = !hm.s.demo;
  $('hm-hi').textContent = `${hT(0)}, ${hm.s.name || ''}`.replace(/,\s*$/, '');
  renderHero();
  $('hm-amt').placeholder = '₹';
  show('home');
  renderVehicle();
  const callBtn = $('hm-call');
  if (callBtn) {
    const p = hm.s.contacts?.[0]?.phone || hm.s.contactPhone || '';
    const name = hm.s.contacts?.[0]?.name || hm.s.contactName || '';
    callBtn.textContent = name ? `📞 ${name}` : (p ? `📞 ${p}` : hT(26));
    callBtn.onclick = (e) => { e.preventDefault(); window.location.href = `tel:${p || '112'}`; };
  }
  await refreshToday();
  refreshWeek();
  homeEnteredAt = Date.now();
  initLiveStatus();

  wireRouteVoice();
  startDashboardVoice();
}

// ---------- 1. Revenue ----------
async function refreshToday() {
  let t = { earnings: 0, expenses: 0, net: 0, trips: 0, entries: [] };
  try { t = await getToday(); } catch { /* storage unavailable */ }
  hm.today = t;
  $('hd-money').textContent = inr(t.earnings);
  $('hd-trips').textContent = pastT(pf.lang, 19, { n: t.trips });
  updateGoalGauge(t);
  const net = $('hm-net');
  net.textContent = Math.round(Math.abs(t.net)).toLocaleString('en-IN');
  net.classList.toggle('neg', t.net < 0);
  if (t.net < 0) net.textContent = '−' + net.textContent;
  $('hm-earn').textContent = inr(t.earnings);
  $('hm-spend').textContent = inr(t.expenses);
  $('hm-trips').textContent = t.trips;
  const list = $('hm-list');
  list.innerHTML = '';
  const last = t.entries.slice(-5).reverse();
  if (!last.length) { const li = document.createElement('li'); li.className = 'none'; li.textContent = hT(24); list.append(li); }
  for (const e of last) {
    const li = document.createElement('li');
    const what = document.createElement('span');
    // Brand names (Swiggy, Rapido) stay as they are; otherwise show "Earned"/"Spent" in the chosen language
    const name = e.platform ? e.platform.charAt(0).toUpperCase() + e.platform.slice(1) : hT(e.type === 'earning' ? 2 : 3);
    what.textContent = `${new Date(e.ts).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}  ${name}`;
    const amt = document.createElement('b');
    amt.className = e.type === 'earning' ? 'e' : 's';
    amt.textContent = (e.type === 'earning' ? '+' : '−') + inr(e.amount);
    li.append(what, amt); list.append(li);
  }
}

async function saveEntry(entry, heard) {
  try { await addEntry({ ...entry, text: heard || '' }); } catch { return; }
  syncNow();
  $('hm-ask').hidden = true; $('hm-amt').value = '';
  await refreshToday(); refreshWeek();
  await talk(hT(entry.type === 'earning' ? 8 : 9, { a: sayAmt(entry.amount) }), pf.lang);
}

function askWhich(amount) {
  $('hm-ask').hidden = false;
  $('hm-amt').value = amount ? String(amount) : '';
  talk(hT(11), pf.lang);
}

$('hm-mic').addEventListener('click', async () => {
  if (hm.busy) return;
  hm.busy = true;
  const btn = $('hm-mic');
  btn.classList.add('listening'); $('hm-mic-l').textContent = hT(7);
  try {
    const heard = toAsciiDigits(await listen({ lang: pf.lang }));
    $('hm-heard').textContent = `“${heard}”`;
    const intent = parseIntent(heard);
    if (intent === 'sos') { startSosCountdown(); return; }
    if (intent === 'summary') {
      const t = hm.today || {};
      await talk(hT(25, { e: sayAmt(t.earnings || 0), s: sayAmt(t.expenses || 0), n: sayAmt(t.net || 0) }), pf.lang);
      return;
    }
    const entry = parseEntry(heard);
    if (entry) { await saveEntry(entry, heard); return; }
    const num = heard.replace(/[,\s](?=\d{3}\b)/g, '').match(/\d+(\.\d+)?/);
    if (num) askWhich(+num[0]); else { $('hm-heard').textContent = hT(10); talk(hT(10), pf.lang); }
  } catch (err) {
    if (err?.code !== 'aborted') {
      const m = { permission: 2, 'no-mic': 2, offline: 3, 'no-speech': 4, unsupported: 5 }[err?.code];
      $('hm-heard').textContent = pfMsg(m ?? 0);
    }
  } finally {
    btn.classList.remove('listening'); $('hm-mic-l').textContent = hT(6);
    hm.busy = false;
  }
});

function manualAdd(type) {
  const n = Number(toAsciiDigits($('hm-amt').value).replace(/[^\d.]/g, ''));
  if (!n) { $('hm-amt').focus(); return; }
  saveEntry({ type, amount: n, platform: null, category: type === 'earning' ? 'order' : 'other' }, $('hm-heard').textContent);
}
$('hm-add-e').addEventListener('click', () => manualAdd('earning'));
$('hm-add-s').addEventListener('click', () => manualAdd('expense'));
// Tap the big number to type an entry without voice
$('hm-net').addEventListener('click', () => askWhich(''));

// ---------- 2. SOS: Interactive Safety Check (Are you okay? -> Cancel or Call Emergency Contact) ----------
const SOS_I18N = {
  'en-IN': {
    q: 'Are you okay? Are you okay?',
    sub: 'Say "I am okay" to stop, or "help / accident" to call',
    stopped: 'Glad you are okay. SOS cancelled.',
    calling: 'Calling your emergency contact now...',
    btnOk: "I'm okay (Stop SOS)",
    btnCall: 'Call Emergency Contact',
    posRegex: /ok|okay|fine|all good|no problem|safe|cancel|stop|i am okay|i['’]?m okay|i am fine/i,
    negRegex: /accident|crash|crashed|fell|fall|help|hurt|injured|bleed|bleeding|emergency|hospital|ambulance/i,
  },
  'ml-IN': {
    q: 'സുഖമാണോ? കുഴപ്പമൊന്നുമില്ലല്ലോ?',
    sub: '"കുഴപ്പമില്ല" എന്ന് പറഞ്ഞാൽ നിർത്തും, അല്ലെങ്കിൽ അടിയന്തര കോൺടാക്റ്റിലേക്ക് വിളിക്കും',
    stopped: 'ശരി, SOS റദ്ദാക്കി. നിങ്ങൾ സുരക്ഷിതനാണെന്ന് അറിഞ്ഞതിൽ സന്തോഷം.',
    calling: 'അടിയന്തര കോൺടാക്റ്റിലേക്ക് വിളിക്കുന്നു...',
    btnOk: 'കുഴപ്പമില്ല (SOS നിർത്തുക)',
    btnCall: 'ഇപ്പോൾ തന്നെ വിളിക്കുക',
    posRegex: /കുഴപ്പമില്ല|സുഖം|സുഖമാണ്|ഓക്കേ|സാരമില്ല|ശരി|വേണ്ട|നിർത്തുക|സുരക്ഷിത|നല്ലത്|ഫൈൻ|ഓക്കെ|ഒന്നുമില്ല/iu,
    negRegex: /ആക്സിഡന്റ്|ഇടിച്ചു|വീണു|രക്ഷിക്കൂ|സഹായം|അപകടം|ആശുപത്രി|വയ്യ|പരിക്ക്|പോലീസ്|അടിയന്തരം/iu,
  },
  'hi-IN': {
    q: 'क्या आप ठीक हैं? क्या कोई परेशानी है?',
    sub: '"सब ठीक है" बोलें रोकने के लिए, या "मदद" बोलें कॉल करने के लिए',
    stopped: 'ठीक है, SOS रद्द कर दिया गया।',
    calling: 'इमरजेंसी संपर्क को कॉल किया जा रहा है...',
    btnOk: 'सब ठीक है (SOS रोकें)',
    btnCall: 'अभी कॉल करें',
    posRegex: /ठीक|कोई बात नहीं|कैंसिल|रोक|सुरक्षित|सब ठीक|हाँ ठीक/iu,
    negRegex: /एक्सीडेंट|मदद|बचाओ|गिर|टक्कर|चोट|अस्पताल|दर्द/iu,
  },
  'ta-IN': {
    q: 'நீங்கள் நலமாக உள்ளீர்களா? பிரச்சனை ஏதும் இல்லையா?',
    sub: '"நலமாக உள்ளேன்" என்றால் நிற்கும், அல்லது அவசர தொடர்புக்கு அழைக்கும்',
    stopped: 'சரி, SOS ரத்து செய்யப்பட்டது. பாதுகாப்பாக இருங்கள்.',
    calling: 'அவசர தொடர்புக்கு அழைக்கப்படுகிறது...',
    btnOk: 'நலமாக உள்ளேன் (SOS நிறுத்து)',
    btnCall: 'உடனே அழைக்கவும்',
    posRegex: /நலம்|சரி|ஒன்றுமில்லை|ரத்து|பிரச்சனை இல்லை|நன்றாக/iu,
    negRegex: /விபத்து|உதவி|காப்பாற்றுங்கள்|காயம்|மோதி|மருத்துவமனை/iu,
  },
  'te-IN': {
    q: 'మీరు బాగున్నారా? ఏమైనా సమస్యా?',
    sub: '"బాగున్నాను" అంటే ఆగుతుంది, లేదా అత్యవసర కాంటాక్ట్‌కు కాల్ చేస్తుంది',
    stopped: 'సరే, SOS రద్దు చేయబడింది.',
    calling: 'అత్యవసర కాంటాక్ట్‌కు కాల్ చేస్తున్నాం...',
    btnOk: 'బాగున్నాను (SOS ఆపు)',
    btnCall: 'వెంటనే కాల్ చేయండి',
    posRegex: /బాగున్నా|సరే|రద్దు|పర్వాలేదు|ఏమీ లేదు/iu,
    negRegex: /ప్రమాదం|సహాయం|కాపాడండి|గాయం|ఆసుపత్రి/iu,
  },
  'kn-IN': {
    q: 'ನೀವು ಆರಾಮವಾಗಿದ್ದೀರಾ? ಏನಾದರೂ ತೊಂದರೆಯಾಗಿದೆಯೇ?',
    sub: '"ಆರಾಮವಾಗಿದ್ದೇನೆ" ಎಂದರೆ ನಿಲ್ಲುತ್ತದೆ, ಇಲ್ಲವೇ ತುರ್ತು ಸಂಪರ್ಕಕ್ಕೆ ಕರೆ ಮಾಡುತ್ತದೆ',
    stopped: 'ಸರಿ, SOS ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ.',
    calling: 'ತುರ್ತು ಸಂಪರ್ಕಕ್ಕೆ ಕರೆ ಮಾಡಲಾಗುತ್ತಿದೆ...',
    btnOk: 'ಆರಾಮವಾಗಿದ್ದೇನೆ (SOS ನಿಲ್ಲಿಸಿ)',
    btnCall: 'ಈಗಲೇ ಕರೆ ಮಾಡಿ',
    posRegex: /ಆರಾಮ|ಸರಿ|ರದ್ದು|ತೊಂದರೆ ಇಲ್ಲ/iu,
    negRegex: /ಅಪಘಾತ|ಸಹಾಯ|ಕಾಪಾಡಿ|ಗಾಯ|ಆಸ್ಪತ್ರೆ/iu,
  },
  'bn-IN': {
    q: 'আপনি কি ঠিক আছেন? কোনো সমস্যা হয়েছে?',
    sub: '"ঠিক আছি" বললে থামবে, নতুবা জরুরি নম্বরে কল হবে',
    stopped: 'ঠিক আছে, SOS বাতিল করা হয়েছে।',
    calling: 'জরুরি নম্বরে কল করা হচ্ছে...',
    btnOk: 'ঠিক আছি (SOS থামান)',
    btnCall: 'এখনই কল করুন',
    posRegex: /ঠিক আছি|ঠিক|বাতিল|সমস্যা নেই/iu,
    negRegex: /দুর্ঘটনা|সাহায্য|বাঁচাও|আঘাত|হাসপাতাল/iu,
  },
  'mr-IN': {
    q: 'तुम्ही ठीक आहात का? काही अडचण आहे का?',
    sub: '"ठीक आहे" म्हटल्यास थांबेल, नाहीतर आपत्कालीन संपर्काला कॉल जाईल',
    stopped: 'ठीक आहे, SOS रद्द केले आहे.',
    calling: 'आपत्कालीन संपर्काला कॉल करत आहे...',
    btnOk: 'मी ठीक आहे (SOS थांबवा)',
    btnCall: 'आत्ताच कॉल करा',
    posRegex: /ठीक आहे|काही नाही|रद्द|ठीक/iu,
    negRegex: /अपघात|मदत|वाचवा|जखम|दवाखाना/iu,
  },
  'gu-IN': {
    q: 'શું તમે ઠીક છો? કોઈ તકલીફ છે?',
    sub: '"હું ઠીક છું" બોલશો તો રોકાશે, નહીંતર ઇમરજન્સી સંપર્કને કૉલ કરશે',
    stopped: 'ઠીક છે, SOS રદ કરવામાં આવ્યું છે.',
    calling: 'ઇમરજન્સી સંપર્કને કૉલ કરી રહ્યા છીએ...',
    btnOk: 'હું ઠીક છું (SOS રોકો)',
    btnCall: 'હમણાં જ કૉલ કરો',
    posRegex: /ઠીક|વાંધો નથી|રદ/iu,
    negRegex: /અકસ્માત|મદદ|બચાવો|ઇજા|હોસ્પિટલ/iu,
  },
  'pa-IN': {
    q: 'ਕੀ ਤੁਸੀਂ ਠੀਕ ਹੋ? ਕੋਈ ਪਰੇਸ਼ਾਨੀ ਤਾਂ ਨਹੀਂ?',
    sub: '"ਮੈਂ ਠੀਕ ਹਾਂ" ਬੋਲੋ ਰੋਕਣ ਲਈ, ਜਾਂ ਐਮਰਜੈਂਸੀ ਕਾਲ ਕੀਤੀ ਜਾਵੇਗੀ',
    stopped: 'ਠੀਕ ਹੈ, SOS ਰੱਦ ਕਰ ਦਿੱਤਾ ਗਿਆ।',
    calling: 'ਐਮਰਜੈਂਸੀ ਸੰਪਰਕ ਨੂੰ ਕਾਲ ਕੀਤੀ ਜਾ ਰਹੀ ਹੈ...',
    btnOk: 'ਮੈਂ ਠੀਕ ਹਾਂ (SOS ਰੋਕੋ)',
    btnCall: 'ਹੁਣੇ ਕਾਲ ਕਰੋ',
    posRegex: /ਠੀਕ|ਕੋਈ ਗੱਲ ਨਹੀਂ|ਰੱਦ/iu,
    negRegex: /ਹਾਦਸਾ|ਮਦਦ|ਬਚਾਓ|ਸੱਟ|ਹਸਪਤਾਲ/iu,
  },
};

const CRASH_Q = {
  'en-IN': 'Crash detected! Are you okay? 15 seconds countdown',
  'hi-IN': 'दुर्घटना का पता चला! क्या आप ठीक हैं? 15 सेकंड का समय है',
  'ml-IN': 'അപകടം കണ്ടെത്തി! നിങ്ങൾ സുരക്ഷിതനാണോ? 15 സെക്കൻഡ് ബാക്കി',
  'ta-IN': 'விபத்து கண்டறியப்பட்டது! நீங்கள் நலமாக உள்ளீர்களா? 15 வினாடிகள்',
  'te-IN': 'ప్రమాదం గుర్తించబడింది! మీరు బాగున్నారా? 15 సెకన్లు',
  'kn-IN': 'ಅಪಘಾತ ಪತ್ತೆಯಾಗಿದೆ! ನೀವು ಆರಾಮವಾಗಿದ್ದೀರಾ? 15 ಸೆಕೆಂಡುಗಳು',
  'bn-IN': 'দুর্ঘটনা শনাক্ত হয়েছে! আপনি কি ঠিক আছেন? ১৫ সেকেন্ড বাকি',
  'mr-IN': 'अपघात आढळला! तुम्ही ठीक आहात का? 15 सेकंद शिल्लक',
  'gu-IN': 'અકસ્માત જણાયો! શું તમે ઠીક છો? 15 સેકન્ડ',
  'pa-IN': 'ਹਾਦਸਾ ਪਾਇਆ ਗਿਆ! ਕੀ ਤੁਸੀਂ ਠੀਕ ਹੋ? 15 ਸਕਿੰਟ'
};

let crashDetectionEnabled = true;
let motionAttached = false;
let lastCrashTrigger = 0;

function setupCrashDetection() {
  if (typeof window === 'undefined') return;
  if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
    document.addEventListener('pointerdown', () => {
      if (!motionAttached) {
        DeviceMotionEvent.requestPermission().then((st) => {
          if (st === 'granted') attachMotionListener();
        }).catch(() => {});
      }
    }, { once: true });
  } else if (typeof window.DeviceMotionEvent !== 'undefined') {
    attachMotionListener();
  }
}

function attachMotionListener() {
  if (motionAttached) return;
  motionAttached = true;
  let shockDetected = false;
  let shockTime = 0;

  window.addEventListener('devicemotion', (e) => {
    if (!crashDetectionEnabled || !$('sos-over')?.hidden || !$('call-over')?.hidden) return;
    const acc = e.accelerationIncludingGravity || e.acceleration;
    if (!acc) return;
    const x = acc.x || 0;
    const y = acc.y || 0;
    const z = acc.z || 0;
    const g = Math.sqrt(x * x + y * y + z * z);

    // Severe impact / fall threshold: > 28 m/s² (~3G impact force)
    if (g > 28) {
      shockDetected = true;
      shockTime = Date.now();
    } else if (shockDetected && (Date.now() - shockTime > 600) && (Date.now() - shockTime < 3500)) {
      // Stopped moving (rider / motorcycle is down on road)
      if (g < 14) {
        shockDetected = false;
        if (Date.now() - lastCrashTrigger > 30000) {
          lastCrashTrigger = Date.now();
          startSosCountdown({ reason: 'crash' });
        }
      }
    } else if (shockDetected && Date.now() - shockTime >= 3500) {
      shockDetected = false;
    }
  }, { passive: true });
}
setupCrashDetection();

let sosHold = null;
let sosTick = null;
let sosRecognition = null;
let sosCancelled = false;

const sosBtn = $('hm-sos');
sosBtn?.addEventListener('click', (e) => {
  e.preventDefault();
  startSosCountdown();
});
sosBtn?.addEventListener('pointerdown', (e) => {
  sosBtn.classList.add('holding');
  if (navigator.vibrate) navigator.vibrate(60);
  sosHold = setTimeout(() => {
    sosBtn.classList.remove('holding');
    startSosCountdown();
  }, 1000);
});
['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => sosBtn?.addEventListener(ev, () => {
  clearTimeout(sosHold);
  sosBtn.classList.remove('holding');
}));
sosBtn?.addEventListener('contextmenu', (e) => e.preventDefault());

function stopSosWithCancel(cfg, lang) {
  sosCancelled = true;
  clearInterval(sosTick);
  stopSiren();
  if (sosRecognition) { try { sosRecognition.abort(); } catch { } sosRecognition = null; }
  $('sos-over').hidden = true;
  $('call-over').hidden = true;
  toast(cfg.stopped);
  talk(cfg.stopped, lang);
}

let callTimerInterval = null;
let callSeconds = 0;

let sirenInterval = null;
let sirenCtx = null;
let sirenOsc = null;
let sirenGain = null;
let sirenTimeout = null;

function stopSiren() {
  if (sirenTimeout) {
    clearTimeout(sirenTimeout);
    sirenTimeout = null;
  }
  if (sirenInterval) {
    clearInterval(sirenInterval);
    sirenInterval = null;
  }
  if (sirenGain && sirenCtx) {
    try { sirenGain.gain.setValueAtTime(0, sirenCtx.currentTime); } catch { }
  }
  if (sirenOsc) {
    try {
      sirenOsc.stop();
      sirenOsc.disconnect();
    } catch { }
    sirenOsc = null;
  }
  if (sirenCtx) {
    try { sirenCtx.close(); } catch { }
    sirenCtx = null;
  }
  sirenGain = null;
  try { window.speechSynthesis?.cancel(); } catch { }
}

function startSiren() {
  stopSiren();
  try {
    sirenCtx = new (window.AudioContext || window.webkitAudioContext)();
    sirenOsc = sirenCtx.createOscillator();
    sirenGain = sirenCtx.createGain();
    sirenOsc.type = 'sawtooth';
    sirenGain.gain.setValueAtTime(0.10, sirenCtx.currentTime);
    sirenOsc.connect(sirenGain);
    sirenGain.connect(sirenCtx.destination);
    sirenOsc.start();

    let high = false;
    sirenInterval = setInterval(() => {
      if (!sirenCtx || !sirenOsc) return;
      high = !high;
      try {
        sirenOsc.frequency.setValueAtTime(high ? 960 : 640, sirenCtx.currentTime);
      } catch { }
    }, 280);

    // Auto-silence after 10 seconds so it never plays endlessly
    sirenTimeout = setTimeout(() => {
      stopSiren();
    }, 10000);
  } catch { }
}

function playRingtone() {
  startSiren();
}

// Stop siren immediately if user switches apps or cuts call
document.addEventListener('visibilitychange', () => { if (document.hidden) stopSiren(); });
window.addEventListener('pagehide', () => { stopSiren(); });
window.addEventListener('blur', () => { stopSiren(); });

const SERVER_CALL_VOICE = {
  'ml-IN': (name) => `ശ്രദ്ധിക്കുക! വെയ്ലോച്ചെ റൈഡർ ${name}-ൽ നിന്ന് അടിയന്തര കോൾ. അപകടം റിപ്പോർട്ട് ചെയ്തിരിക്കുന്നു. ലൈവ് ലൊക്കേഷൻ എസ്.എം.എസ് വഴി അയച്ചിട്ടുണ്ട്. ദയവായി ഉടൻ സഹായിക്കുക.`,
  'en-IN': (name) => `Emergency alert! Automated voice call from Veloce rider ${name}. Accident reported. Live GPS location transmitted via SMS. Please assist immediately.`,
  'hi-IN': (name) => `आपातकालीन सूचना! वेलोचे राइडर ${name} की ओर से स्वचालित कॉल। दुर्घटना की सूचना मिली है। लाइव लोकेशन एसएमएस द्वारा भेज दी गई है।`,
  'ta-IN': (name) => `அவசர எச்சரிக்கை! வெலோச்சே ரைடர் ${name}-இடமிருந்து அவசர அழைப்பு. விபத்து பதிவாகியுள்ளது. இருப்பிடம் குறுஞ்செய்தியாக அனுப்பப்பட்டுள்ளது.`,
  'te-IN': (name) => `అత్యవసర హెచ్చరిక! వెలోచే రైడర్ ${name} నుండి అత్యవసర కాల్. ప్రమాదం జరిగింది. లొకేషన్ ఎస్.ఎం.ఎస్ ద్వారా పంపబడింది.`,
  'kn-IN': (name) => `ತುರ್ತು ಎಚ್ಚರಿಕೆ! ವೆಲೋಚೆ ಸವಾರ ${name} ರಿಂದ ತುರ್ತು ಕರೆ. ಅಪಘಾತ ವರದಿಯಾಗಿದೆ. ಸ್ಥಳವನ್ನು ಸಂದೇಶದ ಮೂಲಕ ಕಳುಹಿಸಲಾಗಿದೆ.`,
  'bn-IN': (name) => `জরুরি সতর্কতা! ভেলোচে রাইডার ${name}-এর জরুরি কল। দুর্ঘটনার খবর পাওয়া গেছে। লাইভ লোকেশন এসএমএসে পাঠানো হয়েছে।`,
  'mr-IN': (name) => `तातडीची सूचना! वेलोचे रायडर ${name} कडून आपत्कालीन कॉल. अपघाताची नोंद झाली आहे. लोकेशन एसएमएस द्वारे पाठवले आहे.`,
  'gu-IN': (name) => `ઇમરજન્સી ચેતવણી! વેલોચે રાઇડર ${name} તરફથી કૉલ. અકસ્માત નોંધાયો છે. લાઇવ લોકેશન મોકલાઈ ગયું છે.`,
  'pa-IN': (name) => `ਐਮਰਜੈਂਸੀ ਅਲਰਟ! ਵੈਲੋਚੇ ਰਾਈਡਰ ${name} ਤੋਂ ਕਾਲ। ਹਾਦਸੇ ਦੀ ਸੂਚਨਾ ਮਿਲੀ ਹੈ। ਲਾਈਵ ਲੋਕੇਸ਼ਨ ਭੇਜੀ ਗਈ ਹੈ।`,
};

async function triggerEmergencyCall(cfg, lang) {
  sosCancelled = true;
  clearInterval(sosTick);
  if (sosRecognition) { try { sosRecognition.abort(); } catch { } sosRecognition = null; }
  $('sos-over').hidden = true;
  const T = (i, v = {}) => String((SOS2[lang] || SOS2['en-IN'])[i]).replace(/\{(\w)\}/g, (_, k) => v[k] ?? '');

  const s = await getSettings().catch(() => ({}));
  const contacts = (s.contacts || []).filter((c) => c && c.phone);
  if (!contacts.length && s.contactPhone) contacts.push({ name: s.contactName || '', phone: s.contactPhone });
  const first = contacts[0] || null;
  const riderName = s.name || 'a Veloce rider';

  $('call-badge-text').textContent = T(0);
  $('call-contact-name').textContent = first ? (first.name || first.phone) : T(10);
  $('call-contact-phone').textContent = first ? first.phone : '';
  $('call-status').textContent = T(1);
  $('call-timer').hidden = true;
  $('call-sms-card').hidden = true;
  const dial = $('call-dial'); const sms = $('call-sms-send'); const wa = $('call-wa-send');
  dial.hidden = !first; sms.hidden = !first; wa.hidden = !first;
  if (first) { dial.href = `tel:${first.phone}`; dial.textContent = `📞 ${T(7, { n: first.name || first.phone })}`; }
  sms.textContent = `📩 ${T(6)}`;
  wa.textContent = `🟢 ${T(12)}`;
  $('call-112').textContent = `🚑 ${T(8)}`;
  $('call-end').textContent = T(9);
  $('call-over').hidden = false;
  if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
  startSiren(); // her siren: 10 s, stops on any button, cancel, close or leaving the app
  // Immediate auto-dial on mobile without artificial delay
  // (phones only: a laptop has no dialer, and opening tel: there would replace the page)
  if (first && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)) {
    try { window.location.href = `tel:${first.phone}`; } catch {}
  }

  // Location, then the server SMS (only if the server really sends it), else the phone's SMS app
  const c = await here();
  const where = c ? `https://maps.google.com/?q=${c.latitude.toFixed(5)},${c.longitude.toFixed(5)}` : '';
  $('call-status').textContent = c ? T(2) : T(3);
  const msg = `SOS from ${riderName}. I need help.${where ? ` My location: ${where}` : ''}${s.vehicleNo ? ` Vehicle: ${s.vehicleNo}` : ''}`;
  if (first) {
    sms.href = `sms:${contacts.map((x) => x.phone).join(',')}?&body=${encodeURIComponent(msg)}`;
    wa.href = `https://wa.me/${first.phone.replace(/\D/g, '')}?text=${encodeURIComponent(msg)}`;
  }
  const mapEl = $('call-sms-map');
  mapEl.hidden = !where; if (where) { mapEl.href = where; mapEl.textContent = '📍 Google Maps'; }

  let sent = false;
  if (first && getToken()) { try { sent = !!(await serverSos({ lat: c?.latitude ?? null, lng: c?.longitude ?? null })).sent; } catch { sent = false; } }
  $('call-sms-card').hidden = !first;
  $('call-sms-badge').textContent = sent ? T(4) : T(5);
  $('call-sms-badge').classList.toggle('ok', sent);
  $('call-sms-msg').textContent = msg;
  if (!first) { talk(T(10), lang); return; }
  talk(sent ? `${sosSent()}. ${T(11, { n: first.name || '' })}` : T(11, { n: first.name || '' }), lang);
}

$('call-end')?.addEventListener('click', () => {
  $('call-over').hidden = true;
  try { window.speechSynthesis?.cancel(); } catch { }
});

['call-real-dial', 'call-dial', 'call-112', 'call-end'].forEach((id) => $(id)?.addEventListener('click', () => { stopSiren(); }));
$('call-wa-send')?.addEventListener('click', () => { stopSiren(); });
$('call-sms-send')?.addEventListener('click', () => { stopSiren(); });

$('sos-cancel')?.addEventListener('click', () => {
  const lang = pf.lang || hm.s.lang || 'en-IN';
  const cfg = SOS_I18N[lang] || SOS_I18N['en-IN'];
  stopSosWithCancel(cfg, lang);
});

$('sos-call-now')?.addEventListener('click', () => {
  const lang = pf.lang || hm.s.lang || 'en-IN';
  const cfg = SOS_I18N[lang] || SOS_I18N['en-IN'];
  triggerEmergencyCall(cfg, lang);
});

// Interactive Safety Countdown: "Are you okay?" in native language
function startSosCountdown(opts = {}) {
  const reason = opts?.reason || 'manual';
  if (!$('sos-over').hidden) return; // already counting down (tap + hold could both fire)
  sosCancelled = false;
  if (homeRec) { try { homeRec.abort(); } catch { /* ignore */ } homeRec = null; } // the SOS screen owns the mic
  const lang = pf.lang || hm.s.lang || 'en-IN';
  const cfg = SOS_I18N[lang] || SOS_I18N['en-IN'];
  let n = 15;

  $('sos-n').textContent = n;
  const prompt = reason === 'crash' ? (CRASH_Q[lang] || CRASH_Q['en-IN']) : cfg.q;
  $('sos-q').textContent = prompt;
  $('sos-sub').textContent = cfg.sub;
  $('sos-cancel').textContent = cfg.btnOk;
  $('sos-call-now').textContent = cfg.btnCall;
  $('sos-over').hidden = false;

  // Ask aloud first; start listening only after the question ends, so the app never hears itself say "okay"
  talk(prompt, lang).finally(() => { if (!sosCancelled && !$('sos-over').hidden) startSosListening(cfg, lang); });
  startSosTimer(cfg, lang, n);
}

function startSosListening(cfg, lang) {

  // Start voice recognition to listen for positive/negative words
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SR) {
    try {
      if (sosRecognition) { try { sosRecognition.abort(); } catch { } }
      sosRecognition = new SR();
      sosRecognition.lang = lang;
      sosRecognition.continuous = true;
      sosRecognition.interimResults = true;
      sosRecognition.onresult = (e) => {
        if (sosCancelled) return;
        const text = String(e.results[e.results.length - 1]?.[0]?.transcript || '').toLowerCase();
        // "not okay" / "theek nahi" must never cancel: it means help
        if (NOT_OK.test(text)) { triggerEmergencyCall(cfg, lang); return; }
        // If positive: cancel SOS immediately!
        if (cfg.posRegex.test(text)) {
          stopSosWithCancel(cfg, lang);
          return;
        }
        // If negative / accident words: call immediately!
        if (cfg.negRegex.test(text)) {
          triggerEmergencyCall(cfg, lang);
          return;
        }
      };
      // Chrome stops listening after a few silent seconds: keep listening until SOS is cancelled or escalates
      const me = sosRecognition;
      sosRecognition.onend = () => {
        if (sosRecognition !== me || sosCancelled || $('sos-over').hidden) return;
        const again = () => {
          if (sosRecognition !== me || sosCancelled || $('sos-over').hidden) return;
          if (speakingNow > 0) { setTimeout(again, 400); return; } // never listen to our own voice
          startSosListening(cfg, lang);
        };
        setTimeout(again, 300);
      };
      sosRecognition.start();
    } catch { /* mic unavailable */ }
  }

}

function startSosTimer(cfg, lang, n) {
  clearInterval(sosTick);
  sosTick = setInterval(() => {
    if (sosCancelled) { clearInterval(sosTick); return; }
    n -= 1;
    $('sos-n').textContent = n;
    if (navigator.vibrate) navigator.vibrate(120);
    if (n <= 0) {
      clearInterval(sosTick);
      triggerEmergencyCall(cfg, lang);
    }
  }, 1000);
}

function here() {
  return new Promise((res) => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition((p) => res(p.coords), () => res(null), { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 });
  });
}

async function sendSos() {
  const lang = pf.lang || hm.s.lang || 'en-IN';
  const cfg = SOS_I18N[lang] || SOS_I18N['en-IN'];
  await triggerEmergencyCall(cfg, lang);
}

// ---------- 3. Income receipt ----------
const pad2 = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
async function entriesSince(days) {
  try { return await getRange(days); } catch { return []; }
}
async function refreshWeek() {
  const rows = await entriesSince(7);
  const earned = rows.filter((e) => e.type === 'earning').reduce((a, e) => a + e.amount, 0);
  $('hm-week').textContent = inr(earned);
}
let rcDays = 7; let rcText = '';
let lastScreenBeforeReceipt = 'home';
async function openReceipt(fromScreen = 'home') {
  lastScreenBeforeReceipt = fromScreen;
  $('rc-title').textContent = hT(17);
  $('rc-back').textContent = hT(30);
  $('rc-share').textContent = hT(29);
  show('receipt');
  await renderReceipt();
}
async function renderReceipt() {
  const s = hm.s;
  const rows = await entriesSince(rcDays);
  const byDay = new Map();
  for (const e of rows) {
    const d = byDay.get(e.day) || { e: 0, s: 0, trips: 0 };
    if (e.type === 'earning') { d.e += e.amount; if (e.category === 'order' || e.category === 'ride') d.trips += 1; } else d.s += e.amount;
    byDay.set(e.day, d);
  }
  const days = [...byDay.keys()].sort();
  const tot = days.reduce((a, k) => { const d = byDay.get(k); a.e += d.e; a.s += d.s; a.t += d.trips; return a; }, { e: 0, s: 0, t: 0 });
  const fmtDay = (k) => new Date(k + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  const from = new Date(Date.now() - (rcDays - 1) * 864e5).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const to = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const paper = $('rc-paper');
  paper.innerHTML = `<h3>Income statement</h3>
    <p class="rc-meta"></p>
    <table><thead><tr><th>Date</th><th>Trips</th><th>Earned</th><th>Spent</th><th>Net</th></tr></thead><tbody></tbody>
    <tfoot><tr><td>Total</td><td>${tot.t}</td><td>${inr(tot.e)}</td><td>${inr(tot.s)}</td><td>${inr(tot.e - tot.s)}</td></tr></tfoot></table>
    <p class="rc-note">Self-recorded by the rider in the Veloce app. Average per active day: ${inr(days.length ? (tot.e - tot.s) / days.length : 0)}.</p>`;
  const meta = paper.querySelector('.rc-meta');
  meta.textContent = '';
  [`Name: ${s.name || '-'}`, `Phone: ${s.phone || '-'}`, `Vehicle: ${s.vehicleNo || '-'}`, `Period: ${from} to ${to} (${rcDays} days)`]
    .forEach((line, i) => { if (i) meta.append(document.createElement('br')); meta.append(line); });
  const tb = paper.querySelector('tbody');
  for (const k of days) {
    const d = byDay.get(k); const tr = document.createElement('tr');
    [fmtDay(k), d.trips, inr(d.e), inr(d.s), inr(d.e - d.s)].forEach((v) => { const td = document.createElement('td'); td.textContent = v; tr.append(td); });
    tb.append(tr);
  }
  if (!days.length) { const tr = document.createElement('tr'); const td = document.createElement('td'); td.colSpan = 5; td.textContent = '-'; tr.append(td); tb.append(tr); }
  delete $('rc-paper').dataset.link;
  rcText = `Veloce income statement\n${s.name || ''} ${s.phone || ''}\n${from} to ${to}\nEarned ${inr(tot.e)}, spent ${inr(tot.s)}, net ${inr(tot.e - tot.s)} over ${tot.t} trips.`;
}
document.querySelectorAll('.rc-tab').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.rc-tab').forEach((x) => x.classList.toggle('on', x === b));
  rcDays = +b.dataset.days; renderReceipt();
}));
$('hm-rcpt').addEventListener('click', () => openEarnings());
$('rc-back').addEventListener('click', () => {
  if (lastScreenBeforeReceipt === 'income') show('income');
  else startHome();
});
$('rc-share').addEventListener('click', async () => {
  let text = rcText;
  const link = getToken() ? await makeReceipt(rcDays) : null;
  if (link?.url) {
    text += `\nVerify: ${link.url}`;
    const p = $('rc-paper').querySelector('.rc-note');
    if (p && !p.dataset.link) { p.dataset.link = '1'; p.append(document.createElement('br'), `Verify online: ${link.url}`); }
  }
  if (navigator.share) { try { await navigator.share({ title: 'Veloce income statement', text }); return; } catch (e) { if (e?.name === 'AbortError') return; } }
  window.print(); // fallback: print or "Save as PDF"
});

// ---------- 4. Vehicle & insurance ----------
function renderVehicle() {
  const s = hm.s;
  $('hm-plate').textContent = s.vehicleNo || '—';
  const el = $('hm-ins');
  el.className = 'hm-ts';
  const exp = s.insurance?.expiry;
  if (!exp) { el.textContent = hT(23); return; }
  const days = Math.ceil((new Date(exp + 'T23:59') - new Date()) / 864e5);
  if (days < 0) { el.textContent = hT(22); el.classList.add('bad'); }
  else { el.textContent = hT(21, { d: days }); if (days <= 30) el.classList.add('warn'); }
}
$('hm-veh').addEventListener('click', async () => { sfFromHome = true; await startSafety(); setSafetyPage(2); });

// Tap "Hi, Ravi" on home to edit language, name and age
$('hm-hi').addEventListener('click', () => startProfile({ ...hm.s, fromHome: true }));

// =================== Voice reliability helpers ===================
// WhatsApp / Instagram / Facebook / Gmail open links in a built-in browser that can't listen.
const IN_APP = /; wv\)|FBAN|FBAV|Instagram|Line\/|WhatsApp|GSA\//i.test(navigator.userAgent);
const CAN_LISTEN = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
if (IN_APP || !CAN_LISTEN) {
  const bar = document.createElement('div');
  bar.className = 'inapp-bar';
  bar.setAttribute('role', 'alert');
  bar.textContent = 'For voice, open this link in Chrome (⋮ → Open in Chrome) · आवाज़ के लिए यह लिंक Chrome में खोलें';
  const x = document.createElement('button'); x.type = 'button'; x.textContent = '×'; x.setAttribute('aria-label', 'Close');
  x.addEventListener('click', () => bar.remove());
  bar.append(x); $('app').append(bar);
}

// Hidden voice check: tap the Veloce logo 5 times quickly.
let logoTaps = 0; let logoTimer = null;
document.addEventListener('click', (e) => {
  if (!e.target.closest('#brand-pos, .sf-mark')) return;
  logoTaps += 1; clearTimeout(logoTimer); logoTimer = setTimeout(() => { logoTaps = 0; }, 2000);
  if (logoTaps >= 5) { logoTaps = 0; openVoiceCheck(); }
});

async function openVoiceCheck() {
  document.getElementById('vc')?.remove();
  const box = document.createElement('div');
  box.id = 'vc'; box.className = 'vc';
  box.innerHTML = '<div class="vc-card"><h3>Voice check</h3><dl id="vc-list"></dl>' +
    '<div class="vc-btns"><button type="button" data-t="speak">Test speaking</button><button type="button" data-t="listen">Test listening</button>' +
    '<button type="button" data-t="online">Test online voice</button></div><p id="vc-out" aria-live="polite"></p>' +
    '<button type="button" class="vc-close">Close</button></div>';
  $('app').append(box);
  const out = box.querySelector('#vc-out');
  const lang = pf.lang || 'en-IN';
  const rows = async () => {
    const voices = await voicesReady();
    const mine = voices.filter((v) => String(v.lang).toLowerCase().replace('_', '-').startsWith(lang.slice(0, 2).toLowerCase()));
    let mic = 'unknown';
    try { mic = (await navigator.permissions.query({ name: 'microphone' })).state; } catch { /* not supported */ }
    const data = [
      ['Language', `${LANGS[lang] || lang} (${lang})`],
      ['Browser', IN_APP ? 'In-app browser ✗ (open in Chrome)' : (/Chrome\//.test(navigator.userAgent) ? 'Chrome ✓' : 'Other')],
      ['Can listen', CAN_LISTEN ? 'Yes ✓' : 'No ✗'],
      ['Microphone', mic === 'granted' ? 'Allowed ✓' : mic === 'denied' ? 'Blocked ✗ (🔒 → Permissions → Microphone)' : mic],
      ['Phone voices', `${voices.length} total, ${mine.length} for this language${mine.length ? ' ✓' : ' (will use online voice)'}`],
      ['Sarvam server voice', (await hasSarvam()) ? 'On ✓' : 'Off'],
      ['Online', navigator.onLine ? 'Yes ✓' : 'No ✗'],
      ['Voice unlocked', voiceInfo.unlocked ? 'Yes ✓' : 'No (tap anywhere)'],
      ['Last voice used', voiceInfo.engine],
      ['Last problem', voiceInfo.lastError || 'none'],
    ];
    const dl = box.querySelector('#vc-list'); dl.innerHTML = '';
    for (const [k, v] of data) { const dt = document.createElement('dt'); dt.textContent = k; const dd = document.createElement('dd'); dd.textContent = v; dl.append(dt, dd); }
  };
  await rows();
  const SAMPLE = { 'en-IN': 'Hello, Veloce voice is working', 'hi-IN': 'नमस्ते, वेलोचे की आवाज़ काम कर रही है', 'ml-IN': 'നമസ്കാരം, ശബ്ദം പ്രവർത്തിക്കുന്നു', 'ta-IN': 'வணக்கம், குரல் வேலை செய்கிறது', 'te-IN': 'నమస్తే, వాయిస్ పనిచేస్తోంది', 'kn-IN': 'ನಮಸ್ಕಾರ, ಧ್ವನಿ ಕೆಲಸ ಮಾಡುತ್ತಿದೆ', 'bn-IN': 'নমস্কার, ভয়েস কাজ করছে', 'mr-IN': 'नमस्कार, आवाज काम करत आहे', 'gu-IN': 'નમસ્તે, અવાજ કામ કરે છે', 'pa-IN': 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ, ਆਵਾਜ਼ ਕੰਮ ਕਰ ਰਹੀ ਹੈ' };
  box.addEventListener('click', async (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.classList.contains('vc-close')) { box.remove(); return; }
    out.textContent = '…';
    voiceInfo.lastError = '';
    if (t.dataset.t === 'speak') { await talk(SAMPLE[lang] || SAMPLE['en-IN'], lang); out.textContent = `Spoke with: ${voiceInfo.engine}${voiceInfo.lastError ? ' · ' + voiceInfo.lastError : ''}. Did you hear it?`; }
    if (t.dataset.t === 'online') { await onlineSay(SAMPLE[lang] || SAMPLE['en-IN'], lang); out.textContent = voiceInfo.lastError || 'Online voice played. Did you hear it?'; }
    if (t.dataset.t === 'listen') {
      out.textContent = 'Speak now…';
      try { out.textContent = `Heard: “${await listen({ lang })}” ✓`; } catch (err) { out.textContent = `Listening failed: ${err?.code || err?.message || err}`; }
    }
    rows();
  });
}

// SOS sent by the server
const SOS_SENT = {
  'en-IN': 'Your family has been alerted', 'hi-IN': 'आपके परिवार को सूचना भेज दी गई', 'mr-IN': 'तुमच्या कुटुंबाला सूचना पाठवली',
  'bn-IN': 'আপনার পরিবারকে জানানো হয়েছে', 'ta-IN': 'உங்கள் குடும்பத்திற்கு தகவல் அனுப்பப்பட்டது', 'te-IN': 'మీ కుటుంబానికి సమాచారం పంపబడింది',
  'kn-IN': 'ನಿಮ್ಮ ಕುಟುಂಬಕ್ಕೆ ಮಾಹಿತಿ ಕಳುಹಿಸಲಾಗಿದೆ', 'ml-IN': 'നിങ്ങളുടെ കുടുംബത്തെ അറിയിച്ചു', 'gu-IN': 'તમારા પરિવારને જાણ કરવામાં આવી', 'pa-IN': 'ਤੁਹਾਡੇ ਪਰਿਵਾਰ ਨੂੰ ਸੂਚਨਾ ਭੇਜ ਦਿੱਤੀ ਗਈ',
};
const sosSent = () => SOS_SENT[pf.lang] || SOS_SENT['en-IN'];
// When a sync brings entries from the server (e.g. first login on a new phone), refresh the home numbers.
setInterval(() => { if (getToken() && document.getElementById('home')?.classList.contains('active')) { refreshToday(); refreshWeek(); } }, 30000);

// =================== Main window: voice orb + "Hello, <name> · Welcome" ===================
const HELLO = { // [hello, welcome]
  'en-IN': ['Hello', 'Welcome'], 'hi-IN': ['नमस्ते', 'आपका स्वागत है'], 'mr-IN': ['नमस्कार', 'तुमचे स्वागत आहे'],
  'bn-IN': ['নমস্কার', 'আপনাকে স্বাগতম'], 'ta-IN': ['வணக்கம்', 'உங்களை வரவேற்கிறோம்'], 'te-IN': ['నమస్తే', 'మీకు స్వాగతం'],
  'kn-IN': ['ನಮಸ್ಕಾರ', 'ನಿಮಗೆ ಸ್ವಾಗತ'], 'ml-IN': ['നമസ്കാരം', 'സ്വാഗതം'], 'gu-IN': ['નમસ્તે', 'તમારું સ્વાગત છે'],
  'pa-IN': ['ਸਤ ਸ੍ਰੀ ਅਕਾਲ', 'ਜੀ ਆਇਆਂ ਨੂੰ'],
};
function renderHero() {
  const [hello, welcome] = HELLO[pf.lang] || HELLO['en-IN'];
  const name = hm.s.name || '';
  $('hm-hello').textContent = name ? `${hello}, ${name}` : hello;
  $('hm-welcome').textContent = welcome;
  $('hm-state').textContent = '';
  // Keep the "Earned or spent?" question and the heard words visible above the toolbar
  const dock = $('hm-dock');
  if (!dock.dataset.moved) { dock.dataset.moved = '1'; dock.append($('hm-heard'), $('hm-ask')); }
  // Say it once each time the rider arrives on the main window from login / setup
  renderMenu();
  if (!hm.greeted) {
    hm.greeted = true;
    setTimeout(async () => {
      await talk(`${hello} ${name}. ${welcome}. ${wT(0)}`, pf.lang);
      if ($('home').classList.contains('active') && !hm.mode) orbListen('menu', { quiet: true });
    }, 350);
  }
}
// Tap the orb = the same voice logging as before (earnings, "aaj kitna", "help" for SOS)
// Tap the orb: stops Veloce if it is speaking, then listens
$('hm-orb').addEventListener('click', () => {
  if (!$('home').classList.contains('active')) show('home'); // answers appear on home
  if (speakingNow > 0) interruptSpeech();
  homeVoiceActive = true; // background mic resumes after this listen ends (starting it now would fight the orb mic)
  orbListen('menu');
});
// Tap the greeting to edit language, name and age
$('hm-hello').addEventListener('click', () => startProfile({ ...hm.s, fromHome: true }));
// Mirror the mic state onto the orb
new MutationObserver(() => {
  const on = $('hm-mic').classList.contains('listening');
  $('hm-orb').classList.toggle('listening', on);
  $('hm-state').textContent = on ? hT(7) : '';
}).observe($('hm-mic'), { attributes: true, attributeFilter: ['class'] });

// =================== Home menu: "What would you like to do today?" ===================
// [0 question, 1 ride, 2 earnings, 3 deliveries, 4 where going, 5 going to {d}, 6 open map, 7 ride done,
//  8 how much earned, 9 no pending, 10 {n} pending next {d}, 11 add delivery, 12 where is delivery,
//  13 added {d}, 14 done, 15 close, 16 this week, 17 didn't get it]
const W = {
  'en-IN': ['What would you like to do today?', 'Start a ride', 'Check earnings', 'Pending deliveries', 'Where are you going?', 'Going to {d}', 'Open map', 'Ride done', 'How much did you earn?', 'No pending deliveries', 'You have {n} pending deliveries. Next is {d}', 'Add delivery', 'Where is the delivery?', 'Added {d}', 'Done', 'Close', 'This week', 'Sorry, I didn’t get that. Tap an option or speak again'],
  'hi-IN': ['आज आप क्या करना चाहते हैं?', 'राइड शुरू करें', 'कमाई देखें', 'बाकी डिलीवरी', 'आप कहाँ जा रहे हैं?', '{d} जा रहे हैं', 'मैप खोलें', 'राइड पूरी', 'आपने कितना कमाया?', 'कोई डिलीवरी बाकी नहीं', 'आपकी {n} डिलीवरी बाकी हैं। अगली है {d}', 'डिलीवरी जोड़ें', 'डिलीवरी कहाँ है?', '{d} जोड़ दिया', 'हो गया', 'बंद करें', 'इस हफ्ते', 'माफ़ कीजिए, समझ नहीं आया। कोई विकल्प दबाएँ या फिर से बोलें'],
  'mr-IN': ['आज तुम्हाला काय करायचे आहे?', 'राइड सुरू करा', 'कमाई पाहा', 'बाकी डिलिव्हरी', 'तुम्ही कुठे जात आहात?', '{d} ला जात आहे', 'नकाशा उघडा', 'राइड पूर्ण', 'तुम्ही किती कमावले?', 'कोणतीही डिलिव्हरी बाकी नाही', 'तुमच्या {n} डिलिव्हरी बाकी आहेत. पुढची {d}', 'डिलिव्हरी जोडा', 'डिलिव्हरी कुठे आहे?', '{d} जोडले', 'झाले', 'बंद करा', 'या आठवड्यात', 'माफ करा, समजले नाही. एखादा पर्याय दाबा किंवा पुन्हा बोला'],
  'bn-IN': ['আজ আপনি কী করতে চান?', 'রাইড শুরু করুন', 'আয় দেখুন', 'বাকি ডেলিভারি', 'আপনি কোথায় যাচ্ছেন?', '{d} যাচ্ছেন', 'ম্যাপ খুলুন', 'রাইড শেষ', 'আপনি কত আয় করলেন?', 'কোনো ডেলিভারি বাকি নেই', 'আপনার {n}টি ডেলিভারি বাকি। পরেরটি {d}', 'ডেলিভারি যোগ করুন', 'ডেলিভারি কোথায়?', '{d} যোগ হয়েছে', 'হয়ে গেছে', 'বন্ধ করুন', 'এই সপ্তাহে', 'দুঃখিত, বুঝতে পারিনি। একটি বিকল্প টিপুন বা আবার বলুন'],
  'ta-IN': ['இன்று நீங்கள் என்ன செய்ய விரும்புகிறீர்கள்?', 'சவாரி தொடங்கு', 'வருமானம் பார்', 'நிலுவை டெலிவரிகள்', 'நீங்கள் எங்கே போகிறீர்கள்?', '{d} நோக்கி', 'வரைபடம் திற', 'சவாரி முடிந்தது', 'நீங்கள் எவ்வளவு சம்பாதித்தீர்கள்?', 'நிலுவை டெலிவரி இல்லை', 'உங்களுக்கு {n} டெலிவரிகள் நிலுவையில் உள்ளன. அடுத்தது {d}', 'டெலிவரி சேர்', 'டெலிவரி எங்கே?', '{d} சேர்க்கப்பட்டது', 'முடிந்தது', 'மூடு', 'இந்த வாரம்', 'மன்னிக்கவும், புரியவில்லை. ஒரு விருப்பத்தை அழுத்துங்கள் அல்லது மீண்டும் பேசுங்கள்'],
  'te-IN': ['ఈరోజు మీరు ఏమి చేయాలనుకుంటున్నారు?', 'రైడ్ ప్రారంభించండి', 'సంపాదన చూడండి', 'పెండింగ్ డెలివరీలు', 'మీరు ఎక్కడికి వెళ్తున్నారు?', '{d} కి వెళ్తున్నారు', 'మ్యాప్ తెరవండి', 'రైడ్ పూర్తయింది', 'మీరు ఎంత సంపాదించారు?', 'పెండింగ్ డెలివరీలు లేవు', 'మీకు {n} డెలివరీలు పెండింగ్‌లో ఉన్నాయి. తర్వాతది {d}', 'డెలివరీ జోడించండి', 'డెలివరీ ఎక్కడ?', '{d} జోడించబడింది', 'పూర్తయింది', 'మూసివేయండి', 'ఈ వారం', 'క్షమించండి, అర్థం కాలేదు. ఒక ఎంపికను నొక్కండి లేదా మళ్ళీ చెప్పండి'],
  'kn-IN': ['ಇಂದು ನೀವು ಏನು ಮಾಡಲು ಬಯಸುತ್ತೀರಿ?', 'ರೈಡ್ ಪ್ರಾರಂಭಿಸಿ', 'ಗಳಿಕೆ ನೋಡಿ', 'ಬಾಕಿ ಡೆಲಿವರಿಗಳು', 'ನೀವು ಎಲ್ಲಿಗೆ ಹೋಗುತ್ತಿದ್ದೀರಿ?', '{d} ಗೆ ಹೋಗುತ್ತಿದ್ದೀರಿ', 'ನಕ್ಷೆ ತೆರೆಯಿರಿ', 'ರೈಡ್ ಮುಗಿಯಿತು', 'ನೀವು ಎಷ್ಟು ಗಳಿಸಿದಿರಿ?', 'ಬಾಕಿ ಡೆಲಿವರಿಗಳಿಲ್ಲ', 'ನಿಮಗೆ {n} ಡೆಲಿವರಿಗಳು ಬಾಕಿ ಇವೆ. ಮುಂದಿನದು {d}', 'ಡೆಲಿವರಿ ಸೇರಿಸಿ', 'ಡೆಲಿವರಿ ಎಲ್ಲಿ?', '{d} ಸೇರಿಸಲಾಗಿದೆ', 'ಮುಗಿಯಿತು', 'ಮುಚ್ಚಿ', 'ಈ ವಾರ', 'ಕ್ಷಮಿಸಿ, ಅರ್ಥವಾಗಲಿಲ್ಲ. ಒಂದು ಆಯ್ಕೆ ಒತ್ತಿ ಅಥವಾ ಮತ್ತೆ ಹೇಳಿ'],
  'ml-IN': ['ഇന്ന് നിങ്ങൾക്ക് എന്താണ് ചെയ്യേണ്ടത്?', 'റൈഡ് തുടങ്ങുക', 'വരുമാനം കാണുക', 'ബാക്കി ഡെലിവറികൾ', 'നിങ്ങൾ എവിടേക്കാണ് പോകുന്നത്?', '{d} ലേക്ക് പോകുന്നു', 'മാപ്പ് തുറക്കുക', 'റൈഡ് കഴിഞ്ഞു', 'നിങ്ങൾ എത്ര സമ്പാദിച്ചു?', 'ബാക്കി ഡെലിവറികളില്ല', 'നിങ്ങൾക്ക് {n} ഡെലിവറികൾ ബാക്കിയുണ്ട്. അടുത്തത് {d}', 'ഡെലിവറി ചേർക്കുക', 'ഡെലിവറി എവിടെയാണ്?', '{d} ചേർത്തു', 'കഴിഞ്ഞു', 'അടയ്ക്കുക', 'ഈ ആഴ്ച', 'ക്ഷമിക്കണം, മനസ്സിലായില്ല. ഒരു ഓപ്ഷൻ അമർത്തൂ അല്ലെങ്കിൽ വീണ്ടും പറയൂ'],
  'gu-IN': ['આજે તમે શું કરવા માંગો છો?', 'રાઇડ શરૂ કરો', 'કમાણી જુઓ', 'બાકી ડિલિવરી', 'તમે ક્યાં જાઓ છો?', '{d} જઈ રહ્યા છો', 'નકશો ખોલો', 'રાઇડ પૂરી', 'તમે કેટલું કમાયા?', 'કોઈ ડિલિવરી બાકી નથી', 'તમારી {n} ડિલિવરી બાકી છે. આગળની {d}', 'ડિલિવરી ઉમેરો', 'ડિલિવરી ક્યાં છે?', '{d} ઉમેર્યું', 'થઈ ગયું', 'બંધ કરો', 'આ અઠવાડિયે', 'માફ કરશો, સમજાયું નહીં. કોઈ વિકલ્પ દબાવો અથવા ફરી બોલો'],
  'pa-IN': ['ਅੱਜ ਤੁਸੀਂ ਕੀ ਕਰਨਾ ਚਾਹੁੰਦੇ ਹੋ?', 'ਰਾਈਡ ਸ਼ੁਰੂ ਕਰੋ', 'ਕਮਾਈ ਦੇਖੋ', 'ਬਾਕੀ ਡਿਲੀਵਰੀਆਂ', 'ਤੁਸੀਂ ਕਿੱਥੇ ਜਾ ਰਹੇ ਹੋ?', '{d} ਜਾ ਰਹੇ ਹੋ', 'ਨਕਸ਼ਾ ਖੋਲ੍ਹੋ', 'ਰਾਈਡ ਪੂਰੀ', 'ਤੁਸੀਂ ਕਿੰਨਾ ਕਮਾਇਆ?', 'ਕੋਈ ਡਿਲੀਵਰੀ ਬਾਕੀ ਨਹੀਂ', 'ਤੁਹਾਡੀਆਂ {n} ਡਿਲੀਵਰੀਆਂ ਬਾਕੀ ਹਨ। ਅਗਲੀ {d}', 'ਡਿਲੀਵਰੀ ਜੋੜੋ', 'ਡਿਲੀਵਰੀ ਕਿੱਥੇ ਹੈ?', '{d} ਜੋੜ ਦਿੱਤੀ', 'ਹੋ ਗਿਆ', 'ਬੰਦ ਕਰੋ', 'ਇਸ ਹਫ਼ਤੇ', 'ਮਾਫ਼ ਕਰਨਾ, ਸਮਝ ਨਹੀਂ ਆਇਆ। ਕੋਈ ਵਿਕਲਪ ਦਬਾਓ ਜਾਂ ਦੁਬਾਰਾ ਬੋਲੋ'],
};
const wT = (i, vars = {}) => String((W[pf.lang] || W['en-IN'])[i]).replace(/\{(\w)\}/g, (_, k) => vars[k] ?? '');

// Spoken words that pick an option, in all 10 languages (plus common English/Hinglish)
const OPT_WORDS = {
  ride: /ride|trip|drive|navigat|savari|sawari|chalo|shuru|सवारी|राइड|ट्रिप|चलो|शुरू|सुरू|चला|রাইড|যাত্রা|চলো|சவாரி|பயணம்|ரைடு|ரைட்|போகலாம்|రైడ్|ప్రయాణం|వెళ్దాం|ರೈಡ್|ಪ್ರಯಾಣ|ಹೋಗೋಣ|റൈഡ്|യാത്ര|പോകാം|ട്രിപ്പ്|રાઇડ|સવારી|ચાલો|ਰਾਈਡ|ਸਵਾਰੀ|ਚੱਲੋ/i,
  earn: /earn|income|money|how much|kamai|kitna|hisaab|hisab|कमाई|कितना|हिसाब|पैसे|किती|हिशोब|আয়|কত|হিসাব|টাকা|வருமானம்|சம்பா|எவ்வளவு|கணக்கு|సంపాదన|ఎంత|లెక్క|డబ్బు|ಗಳಿಕೆ|ಎಷ್ಟು|ಲೆಕ್ಕ|ಹಣ|വരുമാനം|എത്ര|കണക്ക്|പൈസ|കാശ്|કમાણી|કેટલું|હિસાબ|પૈસા|ਕਮਾਈ|ਕਿੰਨਾ|ਹਿਸਾਬ|ਪੈਸੇ|statistic|stats|revenue|profit|आमदनी|आंकड़े|आँकड़े|उत्पन्न|मिळकत|উপার্জন|রোজগার|வருமான|ஆதாயம்|ఆదాయ|సంపాదన|ಆದಾಯ|ವರಮಾನ|ಸಂಪಾದನೆ|വരുമാന|സമ്പാദ്യ|ആദായ|സ്ഥിതിവിവര|ലാഭ|આવક|કમાઈ|ਆਮਦਨ|ਆਮਦਨੀ/i,
  del: /deliver|order|pending|parcel|डिलीवरी|डिलिव्हरी|ऑर्डर|बाकी|पार्सल|ডেলিভারি|অর্ডার|বাকি|டெலிவரி|ஆர்டர்|நிலுவை|డెలివరీ|ఆర్డర్|పెండింగ్|ಡೆಲಿವರಿ|ಆರ್ಡರ್|ಬಾಕಿ|ഡെലിവറി|ഓർഡർ|ബാക്കി|ડિલિવરી|ઓર્ડર|બાકી|ਡਿਲੀਵਰੀ|ਆਰਡਰ|ਬਾਕੀ/i,
  settings: /setting|settings|profile|dark mode|light mode|theme|सेट|सेटिंग|सेटिंग्स|प्रोफाइल|സെറ്റി|സെറ്റിംഗ്|അമൈപ്പുകൾ|సెట్టి/i,
};

// Number of pending deliveries, on the Deliveries button
function showLeft() { const n = getDeliveries().length; $('hd-left').hidden = !n; $('hd-left').textContent = n; }
function renderMenu() {
  document.querySelectorAll('#hm-opts [data-w]').forEach((el) => { el.textContent = wT(+el.dataset.w); });
  document.querySelectorAll('#hm-opts [data-p], #toolbar [data-p]').forEach((el) => { el.textContent = pastT(pf.lang, +el.dataset.p); });
  document.querySelector('#hm-opts [data-cp]').textContent = chaiPointLabel(pf.lang);
  showLeft();
  $('hm-q').textContent = wT(0);
  if (hm.s.ride?.to) showRide(hm.s.ride.to, false); // a ride still in progress (e.g. back from Maps)
}

const mapsUrl = (place) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place)}&travelmode=driving`;
function panel(build) {
  const p = $('hm-panel');
  p.innerHTML = ''; p.hidden = false; p.scrollTop = 0;
  $('hm-route-card').hidden = true; // one thing at a time above the toolbar
  build(p);
  const x = document.createElement('button'); x.type = 'button'; x.className = 'hm-px'; x.textContent = wT(15);
  x.addEventListener('click', closePanel);
  p.append(x);
}
function closePanel() { $('hm-panel').hidden = true; $('hm-panel').innerHTML = ''; hm.mode = null; }
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const btn = (cls, text, on) => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', on); return b; };

// ---------- listening on the main window ----------
let orbSeq = 0;
async function orbListen(mode = 'menu', { quiet = false } = {}) {
  // A passive "menu" listen never interrupts; a deliberate one (destination, amount, drop...) takes over the mic
  if (hm.busy && mode === 'menu') return;
  const my = ++orbSeq;
  hm.busy = true; hm.mode = mode;
  if (homeRec) {
    try { homeRec.abort(); } catch { /* ignore */ } homeRec = null;
    await new Promise((r) => setTimeout(r, 350)); // phones need the old mic released before a new one starts
    if (my !== orbSeq) return;
  }
  $('hm-orb').classList.add('listening'); $('hm-state').textContent = hT(7);
  $('hm-route-mic')?.classList.toggle('listening', mode === 'dest');
  if (mode === 'dest' && $('hm-route-sub')) $('hm-route-sub').textContent = hT(33);
  try {
    const heard = toAsciiDigits(await listen({ lang: pf.lang })).trim();
    $('hm-heard').textContent = `“${heard}”`;
    if (mode === 'dest') return startRide(heard);
    if (mode === 'drop') return addDelivery(heard);
    if (mode === 'order') return runOrderCheck(heard, { askAgain: true });
    if (mode === 'stop') { if (await stopHeard(delCtx(), heard)) return; return routeHeard(heard); }
    if (mode === 'amount') return amountHeard(heard);
    if (mode === 'near') {
      const near = nearbyIntent(heard, { rideTo: hm.s.ride?.to });
      if (near && !(near.type === 'place' && PLACE_CUE.test(heard))) return askNearby(near);
      if (await askSarvam(heard)) return;
      if (near) return askNearby(near);
      $('hm-heard').textContent = wT(17); talk(wT(17), pf.lang); return;
    }
    return routeHeard(heard);
  } catch (err) {
    if (err?.code === 'aborted' || my !== orbSeq) return;
    if (quiet && err?.code === 'no-speech') { $('hm-heard').textContent = ''; return; }
    const m = { permission: 2, 'no-mic': 2, offline: 3, 'no-speech': 4, unsupported: 5 }[err?.code];
    $('hm-heard').textContent = pfMsg(m ?? 0);
  } finally {
    if (my === orbSeq) {
      $('hm-orb').classList.remove('listening'); $('hm-state').textContent = '';
      $('hm-route-mic')?.classList.remove('listening');
      hm.busy = false;
      if (hm.mode === 'menu') hm.mode = null;
      if (homeVoiceActive) setTimeout(runHomeVoice, 400);
    }
  }
}

// Menu answer -> option; anything else keeps the old voice logging (amounts, "help", "aaj kitna")
async function routeHeard(heard, { quiet = false } = {}) {
  const hasNumber = /\d/.test(heard);
  const intent = parseIntent(heard);
  if (intent === 'sos' || SOS_ANY_LANG.test(heard)) { startSosCountdown(); return; } // "bachao", "രക്ഷിക്കൂ"… in every language
  // A screenshot route is running: "call", "navigate", "done", "next" act on the current stop
  // "45 rupees, 6 km, pickup 1.5" -> is this order worth it?
  if (looksLikeOrder(heard)) return runOrderCheck(heard);
  const stop0 = getDeliveries()[0];
  if (stop0 && (stop0.phone || stop0.address) && (await stopHeard(delCtx(), heard))) return;
  const near = nearbyIntent(heard, { rideTo: hm.s.ride?.to });
  // "petrol pump when I reach Kozhikode" / "hotel within 50 km": Sarvam first (the simple rules only search around the rider)
  const placeCue = near?.type === 'place' && PLACE_CUE.test(heard);
  if (near && !placeCue && !(hasNumber && near.type === 'place')) return askNearby(near);
  if (!hasNumber) {
    if (OPT_WORDS.settings?.test(heard)) {
      if (/dark|डार्क|ഡാർക്ക്/i.test(heard)) { setTheme('dark'); talk('Dark mode', pf.lang); return; }
      if (/light|लाइट|ലൈറ്റ്/i.test(heard)) { setTheme('light'); talk('Light mode', pf.lang); return; }
      return openSettingsMenu();
    }
    if ((PAST_WORDS.test(heard) && (OPT_WORDS.del.test(heard) || OPT_WORDS.ride.test(heard))) || /history|इतिहास/i.test(heard)) return openPast();
    if (OPT_WORDS.del.test(heard)) return openDeliveries();
    if (OPT_WORDS.ride.test(heard)) return askDestination();
    if (OPT_WORDS.earn.test(heard) || intent === 'summary') return openEarnings();
  }
  // Just a place name ("Thrithala", "go to Kochi") starts a ride. Never a question, a sentence or background noise.
  const cleanPlace = extractPlace(heard);
  if (!quiet && cleanPlace && cleanPlace.length >= 3 && !hasNumber && !QUESTION.test(heard)
      && heard.split(/\s+/).length <= 4) {
    stopDashboardVoice();
    startRide(cleanPlace);
    return;
  }
  // A question ("nearest hotel within 50 km", "is helmet compulsory?") is not an amount to log
  let asked = false;
  if (placeCue || QUESTION.test(heard)) {
    asked = true;
    if (await askSarvam(heard)) return;
    if (near) return askNearby(near);
  }
  const entry = parseEntry(heard);
  if (entry) { await saveEntry(entry, heard); return; }
  if (quiet) { // always-on listening: noise is not a command, but a real sentence gets a visible hint
    if (heard.split(/\s+/).length >= 2 && $('hm-heard')) $('hm-heard').textContent = `“${heard}” · ${wT(17)}`;
    return;
  }
  const num = heard.replace(/[,\s](?=\d{3}\b)/g, '').match(/\d+(\.\d+)?/);
  if (num) { askWhich(+num[0]); return; }
  if (!asked && (await askSarvam(heard))) return;
  $('hm-heard').textContent = wT(17);
  talk(wT(17), pf.lang);
}

// Anything the rules don't understand -> Sarvam via the server (see ask.js). false = no backend/key: caller replies.
async function askSarvam(text) {
  return answerAsk(text, {
    lang: pf.lang, talk, panel, el, rideTo: hm.s.ride?.to,
    onThinking: (on) => {
      $('hm-orb').classList.toggle('thinking', on);
      $('hm-state').textContent = on ? aTthinking() : '';
    },
  });
}
const aTthinking = () => ({ 'hi-IN': 'सोच रहे हैं…', 'mr-IN': 'विचार करत आहे…', 'bn-IN': 'ভাবছি…', 'ta-IN': 'யோசிக்கிறேன்…', 'te-IN': 'ఆలోచిస్తున్నాను…', 'kn-IN': 'ಯೋಚಿಸುತ್ತಿದ್ದೇನೆ…', 'ml-IN': 'ആലോചിക്കുന്നു…', 'gu-IN': 'વિચારી રહ્યા છીએ…', 'pa-IN': 'ਸੋਚ ਰਹੇ ਹਾਂ…' }[pf.lang] || 'Thinking…');

document.querySelectorAll('#hm-opts [data-opt], #toolbar [data-opt]').forEach((b) => b.addEventListener('click', () => {
  const o = b.dataset.opt;
  if (speakingNow > 0) interruptSpeech(); // a new menu stops the last menu's voice
  if (o === 'past') { openPast(); return; }
  if (!$('home').classList.contains('active')) backHome(); // toolbar used on the past deliveries page
  if (o === 'home') { closePanel(); $('hm-route-card').hidden = true; $('hm-ask').hidden = true; $('hm-heard').textContent = ''; }
  if (o === 'ride') askDestination();
  if (o === 'earn') openEarnings();
  if (o === 'del') openDeliveries();
  if (o === 'near') openNearbyMenu();
  if (o === 'chai') openChaiPoint({ lang: pf.lang, name: hm.s?.name || 'Rider', rideTo: hm.s?.ride?.to || '', talk, show, toast, stopSpeech: interruptSpeech, onClose: () => startHome() });
  if (o === 'settings') openSettingsMenu();
}));

// The strip with the heard words clears itself, so it does not sit on the rider picture
let heardTimer;
new MutationObserver(() => {
  clearTimeout(heardTimer);
  if ($('hm-heard').textContent) heardTimer = setTimeout(() => { $('hm-heard').textContent = ''; }, 8000);
}).observe($('hm-heard'), { childList: true, characterData: true, subtree: true });
$('hm-sostop').addEventListener('click', () => startSosCountdown());

// ---------- Past deliveries (date, place, money earned) ----------
function backHome() { show('home'); setTimeout(runHomeVoice, 300); }
$('pd-back').addEventListener('click', backHome);
async function openPast() {
  closePanel(); $('hm-route-card').hidden = true;
  $('pd-title').textContent = pastT(pf.lang, 7);
  show('past');
  if (homeRec) { try { homeRec.abort(); } catch { /* ignore */ } homeRec = null; } // home listening pauses here, backHome() resumes it
  $('hm-orb').classList.remove('listening'); $('hm-state').textContent = '';
  $('pd-body').scrollTop = 0;
  const { n, money } = await renderPast($('pd-body'), { lang: pf.lang });
  talk(n ? pastT(pf.lang, 18, { n, a: sayAmt(money) }) : pastT(pf.lang, 14), pf.lang);
}

const SETTINGS_I18N = {
  'en-IN': { title: 'Settings', theme: 'Appearance', light: '☀️ Light', dark: '🌙 Dark', profile: 'Rider Profile', name: 'Name', age: 'Age', lang: 'Language', phone: 'Phone', veh: 'Vehicle & Insurance', vehNo: 'Vehicle No', insCo: 'Insurance', policy: 'Policy No', expiry: 'Expiry', contacts: 'Emergency Contacts', c1: 'Contact 1', c2: 'Contact 2', edit: 'Edit', close: 'Close', notSet: 'Not set' },
  'hi-IN': { title: 'सेटिंग्स', theme: 'दिखावट', light: '☀️ लाइट', dark: '🌙 डार्क', profile: 'राइडर प्रोफ़ाइल', name: 'नाम', age: 'उम्र', lang: 'भाषा', phone: 'फ़ोन', veh: 'गाड़ी और बीमा', vehNo: 'गाड़ी नंबर', insCo: 'बीमा कंपनी', policy: 'पॉलिसी नंबर', expiry: 'समाप्ति तिथि', contacts: 'इमरजेंसी संपर्क', c1: 'संपर्क 1', c2: 'संपर्क 2', edit: 'बदलें', close: 'बंद करें', notSet: 'दर्ज नहीं' },
  'ml-IN': { title: 'ക്രമീകരണങ്ങൾ', theme: 'തീം', light: '☀️ ലൈറ്റ്', dark: '🌙 ഡാർക്ക്', profile: 'റൈഡർ പ്രൊഫൈൽ', name: 'പേര്', age: 'പ്രായം', lang: 'ഭാഷ', phone: 'ഫോൺ', veh: 'വാഹനവും ഇൻഷുറൻസും', vehNo: 'വാഹന നമ്പർ', insCo: 'ഇൻഷുറൻസ്', policy: 'പോളിസി നമ്പർ', expiry: 'കാലാവധി', contacts: 'അടിയന്തര കോൺടാക്റ്റുകൾ', c1: 'കോൺടാക്റ്റ് 1', c2: 'കോൺടാക്റ്റ് 2', edit: 'മാറ്റുക', close: 'അടയ്ക്കുക', notSet: 'നൽകിയിട്ടില്ല' },
  'ta-IN': { title: 'அமைப்புகள்', theme: 'தோற்றம்', light: '☀️ வெளிச்சம்', dark: '🌙 இருள்', profile: 'சுயவிவரம்', name: 'பெயர்', age: 'வயது', lang: 'மொழி', phone: 'தொலைபேசி', veh: 'வாகனம் & காப்பீடு', vehNo: 'வாகன எண்', insCo: 'காப்பீடு', policy: 'பாலிசி எண்', expiry: 'காலாவதி', contacts: 'அவசர தொடர்புகள்', c1: 'தொடர்பு 1', c2: 'தொடர்பு 2', edit: 'மாற்று', close: 'மூடு', notSet: 'இல்லை' },
  'te-IN': { title: 'సెట్టింగ్‌లు', theme: 'రూపురేఖలు', light: '☀️ లైట్', dark: '🌙 డార్క్', profile: 'రైడర్ ప్రొఫైల్', name: 'పేరు', age: 'వయస్సు', lang: 'భాష', phone: 'ఫోన్', veh: 'వాహనం & బీమా', vehNo: 'వాహన సంఖ్య', insCo: 'బీమా సంస్థ', policy: 'పాలసీ సంఖ్య', expiry: 'గడువు', contacts: 'అత్యవసర పరిచయాలు', c1: 'పరిచయం 1', c2: 'పరిచయం 2', edit: 'సవరించు', close: 'మూసివేయి', notSet: 'నమోదు కాలేదు' },
  'kn-IN': { title: 'ಸೆಟ್ಟಿಂಗ್‌ಗಳು', theme: 'ಗೋಚರತೆ', light: '☀️ ಲೈಟ್', dark: '🌙 ಡಾರ್ಕ್', profile: 'ರೈಡರ್ ಪ್ರೊಫೈಲ್', name: 'ಹೆಸರು', age: 'ವಯಸ್ಸು', lang: 'ಭಾಷೆ', phone: 'ಫೋನ್', veh: 'ವಾಹನ & ವಿಮೆ', vehNo: 'ವಾಹನ ಸಂಖ್ಯೆ', insCo: 'ವಿಮಾ ಕಂಪನಿ', policy: 'ಪಾಲಿಸಿ ಸಂಖ್ಯೆ', expiry: 'ಅವಧಿ', contacts: 'ತುರ್ತು ಸಂಪರ್ಕಗಳು', c1: 'ಸಂಪರ್ಕ 1', c2: 'ಸಂಪರ್ಕ 2', edit: 'ಬದಲಿಸಿ', close: 'ಮುಚ್ಚಿ', notSet: 'ದಾಖಲಾಗಿಲ್ಲ' },
  'mr-IN': { title: 'सेटिंग्ज', theme: 'दिसणे', light: '☀️ लाइट', dark: '🌙 डार्क', profile: 'रायडर प्रोफाइल', name: 'नाव', age: 'वय', lang: 'भाषा', phone: 'फोन', veh: 'वाहन आणि विमा', vehNo: 'गाडी क्रमांक', insCo: 'विमा कंपनी', policy: 'पॉलिसी क्रमांक', expiry: 'मुदत संपणे', contacts: 'आपत्कालीन संपर्क', c1: 'संपर्क 1', c2: 'संपर्क 2', edit: 'बदला', close: 'बंद करा', notSet: 'नोंद नाही' },
  'bn-IN': { title: 'সেটিংস', theme: 'চেহারা', light: '☀️ লাইট', dark: '🌙 ডার্ক', profile: 'রাইডার প্রোফাইল', name: 'নাম', age: 'বয়স', lang: 'ভাষা', phone: 'ফোন', veh: 'যানবাহন ও বিমা', vehNo: 'গাড়ি নম্বর', insCo: 'বিমা কোম্পানি', policy: 'পলিসি নম্বর', expiry: 'মেয়াদ', contacts: 'জরুরি যোগাযোগ', c1: 'যোগাযোগ ১', c2: 'যোগাযোগ ২', edit: 'পরিবর্তন', close: 'বন্ধ করুন', notSet: 'দেওয়া নেই' },
  'gu-IN': { title: 'સેટિંગ્સ', theme: 'દેખાવ', light: '☀️ લાઇટ', dark: '🌙 ડાર્ક', profile: 'રાઇડર પ્રોફાઇલ', name: 'નામ', age: 'ઉંમર', lang: 'ભાષા', phone: 'ફોન', veh: 'વાહન અને વીમો', vehNo: 'વાહન નંબર', insCo: 'વીમા કંપની', policy: 'પોલિસી નંબર', expiry: 'સમાપ્તિ', contacts: 'ઇમરજન્સી સંપર્કો', c1: 'સંપર્ક 1', c2: 'સંપર્ક 2', edit: 'બદલો', close: 'બંધ કરો', notSet: 'સેવ નથી' },
  'pa-IN': { title: 'ਸੈਟਿੰਗਾਂ', theme: 'ਦਿੱਖ', light: '☀️ ਲਾਈਟ', dark: '🌙 ਡਾਰਕ', profile: 'ਰਾਈਡਰ ਪ੍ਰੋਫਾਈਲ', name: 'ਨਾਮ', age: 'ਉਮਰ', lang: 'ਭਾਸ਼ਾ', phone: 'ਫ਼ੋਨ', veh: 'ਵਾਹਨ ਅਤੇ ਬੀਮਾ', vehNo: 'ਗੱਡੀ ਨੰਬਰ', insCo: 'ਬੀਮਾ ਕੰਪਨੀ', policy: 'ਪਾਲਿਸੀ ਨੰਬਰ', expiry: 'ਮਿਆਦ', contacts: 'ਐਮਰਜੈਂਸੀ ਸੰਪਰਕ', c1: 'ਸੰਪਰਕ 1', c2: 'ਸੰਪਰਕ 2', edit: 'ਬਦਲੋ', close: 'ਬੰਦ ਕਰੋ', notSet: 'ਦਰਜ ਨਹੀਂ' }
};
const sT = (k) => (SETTINGS_I18N[pf.lang] || SETTINGS_I18N['en-IN'])[k] || SETTINGS_I18N['en-IN'][k] || k;

async function openSettingsMenu() {
  closePanel();
  let s = hm.s || {};
  try { s = { ...s, ...(await getSettings()) }; hm.s = s; } catch {}
  panel((p) => {
    p.append(el('h3', 'hm-ph', `⚙️ ${sT('title')}`));
    const wrap = el('div', 'st-panel');

    // 1. Theme Card
    const themeCard = el('div', 'st-card');
    themeCard.append(el('div', 'st-title', `🎨 ${sT('theme')}`));
    const themeOpts = el('div', 'st-theme-opts');
    const isDark = document.body.classList.contains('dark-mode');
    const btnLight = el('button', `st-theme-btn ${!isDark ? 'active' : ''}`, sT('light'));
    const btnDark = el('button', `st-theme-btn ${isDark ? 'active' : ''}`, sT('dark'));
    btnLight.onclick = () => { setTheme('light'); btnLight.classList.add('active'); btnDark.classList.remove('active'); };
    btnDark.onclick = () => { setTheme('dark'); btnDark.classList.add('active'); btnLight.classList.remove('active'); };
    themeOpts.append(btnLight, btnDark);
    themeCard.append(themeOpts);
    wrap.append(themeCard);

    // 2. Profile Card
    const pfCard = el('div', 'st-card');
    pfCard.append(el('div', 'st-title', `👤 ${sT('profile')}`));
    const r1 = el('div', 'st-row'); r1.innerHTML = `<span>${sT('name')}:</span> <b>${s.name || sT('notSet')}</b>`;
    const r2 = el('div', 'st-row'); r2.innerHTML = `<span>${sT('age')}:</span> <b>${s.age ? s.age + ' ' + (UI[pf.lang]?.[8] || 'years') : sT('notSet')}</b>`;
    const r3 = el('div', 'st-row'); r3.innerHTML = `<span>${sT('lang')}:</span> <b>${LANGS[s.lang || pf.lang] || s.lang || 'English'}</b>`;
    const r4 = el('div', 'st-row'); r4.innerHTML = `<span>${sT('phone')}:</span> <b>${s.phone ? '+91 ' + String(s.phone).replace(/^\+91\s*/, '') : sT('notSet')}</b>`;
    const editPf = el('button', 'st-edit-btn', `✏️ ${sT('edit')} ${sT('profile')}`);
    editPf.onclick = () => { closePanel(); startProfile({ ...s, fromHome: true }); };
    pfCard.append(r1, r2, r3, r4, editPf);
    wrap.append(pfCard);

    // 3. Vehicle & Insurance Card
    const vehCard = el('div', 'st-card');
    vehCard.append(el('div', 'st-title', `🛵 ${sT('veh')}`));
    const vr1 = el('div', 'st-row'); vr1.innerHTML = `<span>${sT('vehNo')}:</span> <b>${s.vehicleNo || sT('notSet')}</b>`;
    const vr2 = el('div', 'st-row'); vr2.innerHTML = `<span>${sT('insCo')}:</span> <b>${s.insurance?.company || sT('notSet')}</b>`;
    const vr3 = el('div', 'st-row'); vr3.innerHTML = `<span>${sT('policy')}:</span> <b>${s.insurance?.policy || sT('notSet')}</b>`;
    const vr4 = el('div', 'st-row'); vr4.innerHTML = `<span>${sT('expiry')}:</span> <b>${s.insurance?.expiry || sT('notSet')}</b>`;
    const editVeh = el('button', 'st-edit-btn', `✏️ ${sT('edit')} ${sT('veh')}`);
    editVeh.onclick = async () => { closePanel(); sfFromHome = true; await startSafety(); setSafetyPage(2); };
    vehCard.append(vr1, vr2, vr3, vr4, editVeh);
    wrap.append(vehCard);

    // 4. Emergency Contacts Card
    const c1 = s.contacts?.[0] || { name: s.contactName, phone: s.contactPhone };
    const c2 = s.contacts?.[1];
    const ctCard = el('div', 'st-card');
    ctCard.append(el('div', 'st-title', `🆘 ${sT('contacts')}`));
    const cr1 = el('div', 'st-row'); cr1.innerHTML = `<span>${sT('c1')}:</span> <b>${c1?.name ? c1.name + ' (' + c1.phone + ')' : (c1?.phone || sT('notSet'))}</b>`;
    const cr2 = el('div', 'st-row'); cr2.innerHTML = `<span>${sT('c2')}:</span> <b>${c2?.name ? c2.name + ' (' + c2.phone + ')' : (c2?.phone || sT('notSet'))}</b>`;
    const editCt = el('button', 'st-edit-btn', `✏️ ${sT('edit')} ${sT('contacts')}`);
    editCt.onclick = async () => { closePanel(); sfFromHome = true; await startSafety(); setSafetyPage(1); };
    ctCard.append(cr1, cr2, editCt);
    wrap.append(ctCard);

    // 5. Bike costs for the order check
    const costCard = el('div', 'st-card');
    costCard.append(el('div', 'st-title', `🧮 ${pT(pf.lang, 20)}`));
    const cur = riderCosts();
    [['petrol', 14, '1'], ['mileage', 15, '1'], ['wear', 16, '0.1'], ['target', 17, '0.5']].forEach(([key, li, step]) => {
      const lab = el('label', 'st-cost');
      const inp = el('input');
      inp.type = 'number'; inp.inputMode = 'decimal'; inp.min = '0'; inp.step = step; inp.value = String(cur[key]);
      inp.addEventListener('change', async () => {
        const v = parseFloat(inp.value);
        if (!(v >= 0)) { inp.value = String(riderCosts()[key]); return; }
        hm.s.costs = { ...(hm.s.costs || {}), [key]: v };
        try { await saveSettings({ costs: hm.s.costs }); toast(pT(pf.lang, 21)); } catch { /* ignore */ }
      });
      lab.append(el('span', '', pT(pf.lang, li)), inp);
      costCard.append(lab);
    });
    wrap.append(costCard);

    // 6. Automatic Crash & Fall Detection Card
    const crashCard = el('div', 'st-card');
    crashCard.append(el('div', 'st-title', '🚨 Automatic Crash & Fall Detection'));
    const crInfo = el('div', 'st-row');
    crInfo.innerHTML = `<span>Accelerometer Sensor:</span> <b>${crashDetectionEnabled ? 'Active (Sensor ON)' : 'OFF'}</b>`;
    const crActions = el('div', 'st-theme-opts');
    const toggleCrashBtn = el('button', `st-theme-btn ${crashDetectionEnabled ? 'active' : ''}`, crashDetectionEnabled ? '🛡️ Enabled' : 'Disabled');
    toggleCrashBtn.onclick = () => {
      crashDetectionEnabled = !crashDetectionEnabled;
      toggleCrashBtn.textContent = crashDetectionEnabled ? '🛡️ Enabled' : 'Disabled';
      toggleCrashBtn.classList.toggle('active', crashDetectionEnabled);
      crInfo.querySelector('b').textContent = crashDetectionEnabled ? 'Active (Sensor ON)' : 'OFF';
      toast(crashDetectionEnabled ? 'Crash detection enabled' : 'Crash detection disabled');
    };
    const testCrashBtn = el('button', 'st-theme-btn', '⚡ Test Crash Alert');
    testCrashBtn.onclick = () => {
      closePanel();
      startSosCountdown({ reason: 'crash' });
    };
    crActions.append(toggleCrashBtn, testCrashBtn);
    crashCard.append(crInfo, crActions);
    wrap.append(crashCard);

    p.append(wrap);
  });
}

// ---------- 1. Start a ride ----------
async function askDestination() {
  if (hm.s.ride?.to) { startRideMode(hm.s.ride.to); return; }
  closePanel();
  const card = $('hm-route-card');
  if (card) {
    if (card.parentElement !== $('hm-dock')) {
      $('hm-dock').insertBefore(card, $('hm-panel'));
      const x = btn('hm-px', wT(15), () => { card.hidden = true; }); x.id = 'hm-route-x'; card.append(x);
    }
    $('hm-route-x').textContent = wT(15);
    card.hidden = false;
  }
  const sub = $('hm-route-sub');
  if (sub) sub.textContent = hT(32);
  await talk(hT(31), pf.lang);
  orbListen('dest');
}
async function startRide(raw) {
  const place = extractPlace(String(raw || ''));
  if (!place) return;
  hm.s.ride = { to: place, startedAt: new Date().toISOString() };
  try { await saveSettings({ ride: hm.s.ride }); } catch { /* storage unavailable */ }
  // Open Ride Mode immediately without any network lag or dead element exceptions!
  startRideMode(place);
}
function showRide(place, speakIt) {
  panel((p) => {
    p.append(el('h3', 'hm-ph', wT(5, { d: place })));
    const row = el('div', 'hm-prow');
    const go = el('a', 'hm-pbtn blue', wT(6)); go.href = mapsUrl(place); go.target = '_blank'; go.rel = 'noopener';
    row.append(go, btn('hm-pbtn green', wT(7), () => finishJob('ride')));
    p.append(row);
    p.append(btn('hm-pbtn dark', `🎙 ${rideTitle(pf.lang)}`, () => startRideMode(place)));
  });
  if (speakIt) talk(wT(5, { d: place }), pf.lang);
}

// After a ride or delivery: "How much did you earn?" -> saved as a trip
async function finishJob(kind, deliveryId) {
  hm.job = { kind, deliveryId, place: kind === 'ride' ? hm.s.ride?.to : getDeliveries().find((d) => d.id === deliveryId)?.place };
  if (kind === 'ride') { hm.s.ride = null; $('hm-route-card').hidden = true; try { await saveSettings({ ride: null }); } catch { /* ignore */ } }
  panel((p) => {
    p.append(el('h3', 'hm-ph', wT(8)));
    const row = el('div', 'hm-addrow');
    const inp = el('input'); inp.type = 'text'; inp.inputMode = 'numeric'; inp.placeholder = '₹'; inp.id = 'hm-job-amt';
    row.append(inp, btn('hm-plus', wT(14), () => amountHeard(inp.value)));
    p.append(row);
  });
  await talk(wT(8), pf.lang);
  orbListen('amount');
}
async function amountHeard(text) {
  const num = toAsciiDigits(String(text)).replace(/[,\s](?=\d{3}\b)/g, '').match(/\d+(\.\d+)?/);
  if (!num) { $('hm-heard').textContent = hT(10); talk(hT(10), pf.lang); return; }
  const job = hm.job || { kind: 'ride' };
  const stop = getDeliveries().find((d) => d.id === job.deliveryId);
  const routeStop = job.kind === 'delivery' && !!(stop && (stop.phone || stop.address));
  if (job.kind === 'delivery' && job.deliveryId) await removeDelivery(job.deliveryId);
  hm.job = null;
  closePanel();
  await saveEntry({ type: 'earning', amount: +num[0], platform: null, category: job.kind === 'delivery' ? 'order' : 'ride', place: job.place }, $('hm-heard').textContent);
  // Screenshot route: straight on to the next stop (or "all done")
  if (routeStop) { openDeliveries(false); await announceNext(delCtx()); }
}

// ---------- 2. Check earnings (Income Statistics) ----------
async function openEarnings() {
  await refreshToday();
  const t = hm.today || { earnings: 0, expenses: 0, net: 0, trips: 0 };
  closePanel();
  show('income');
  openIncomeStatsView({
    lang: pf.lang,
    onBack: () => { show('home'); setTimeout(runHomeVoice, 300); }, // hands-free listening resumes on home
    onCheckProfit: () => askOrder(),
    onViewReceipt: () => openReceipt('income'),
    onToggleTheme: (dark) => setTheme(dark ? 'dark' : 'light'),
  });
  talk(hT(25, { e: sayAmt(t.earnings), s: sayAmt(t.expenses), n: sayAmt(t.net) }), pf.lang);
}

// ---------- Order check: real profit after petrol + bike wear, pickup distance included ----------
const riderCosts = () => ({ ...DEFAULT_COSTS, ...(hm.s.costs || {}) });
async function runOrderCheck(text, { askAgain = false, quietPanel = false } = {}) {
  const o = parseOrderSpeech(toAsciiDigits(String(text || '')));
  if (!o) {
    $('hm-heard').textContent = pT(pf.lang, 18);
    await talk(pT(pf.lang, 18), pf.lang);
    if (askAgain) orbListen('order');
    return false;
  }
  const r = checkOrder(o, riderCosts());
  if (!quietPanel) showCheck(r, pf.lang, { panel, el });
  await talk(sayCheck(r, pf.lang, sayAmt), pf.lang);
  return r;
}
async function askOrder() {
  if (!$('home').classList.contains('active')) show('home'); // the result card lives on home (e.g. asked from Income Statistics)
  closePanel();
  $('hm-heard').textContent = pT(pf.lang, 1);
  await talk(pT(pf.lang, 1), pf.lang);
  orbListen('order');
}

// ---------- 3. Pending deliveries (added by the rider; Swiggy/Zomato don't share orders) ----------
const getDeliveries = () => (Array.isArray(hm.s.deliveries) ? hm.s.deliveries : []);
async function setDeliveries(list) { hm.s.deliveries = list; showLeft(); try { await saveSettings({ deliveries: list }); } catch { /* ignore */ } }
async function removeDelivery(id) { await setDeliveries(getDeliveries().filter((d) => d.id !== id)); }
function openDeliveries(speakIt = true) {
  // Screenshots of orders -> read, sorted by distance, run by voice (see deliveries.js)
  const list = renderDeliveries(delCtx(), { speak: speakIt, title: wT(3) });
  if (speakIt && list.length) talk(wT(10, { n: list.length, d: list[0].name || list[0].place }), pf.lang);
}
function delCtx() {
  return {
    lang: pf.lang, talk, panel, el, btn, toast, title: wT(3), addLabel: wT(11),
    get: getDeliveries, set: setDeliveries,
    onDone: (id) => finishJob('delivery', id),
    onAddByVoice: askDelivery,
    onStartRoute: (d) => startDeliveryRide(d),
    listenStop: () => orbListen('stop'),
    open: (url, newTab) => { const a = document.createElement('a'); a.href = url; if (newTab) { a.target = '_blank'; a.rel = 'noopener'; } a.click(); },
  };
}
async function askDelivery() {
  panel((p) => { p.append(el('h3', 'hm-ph', wT(11)), el('p', 'hm-pq', wT(12))); });
  await talk(wT(12), pf.lang);
  orbListen('drop');
}
async function addDelivery(place) {
  if (!place) return;
  await setDeliveries([...getDeliveries(), { id: Date.now().toString(36), place, ts: new Date().toISOString() }]);
  openDeliveries(false);
  talk(wT(13, { d: place }), pf.lang);
}

// =================== Nearby help (voice answers, see nearby.js) ===================
function askNearby(intent) {
  return answerNearby(intent, { lang: pf.lang, talk, panel, el });
}
async function openNearbyMenu() {
  panel((p) => {
    p.append(el('h3', 'hm-ph', nT(pf.lang, 0)), el('p', 'hm-pq', nT(pf.lang, 1)));
    const chips = el('div', 'nb-chips');
    KINDS.forEach((k) => chips.append(btn('nb-chip', kindName(pf.lang, k), () => askNearby({ type: 'place', kind: k }))));
    p.append(chips);
  });
  await talk(nT(pf.lang, 1), pf.lang);
  if (!$('hm-panel').hidden) orbListen('near');
}

// =================== Ride mode (always listening during a ride, see ridemode.js) ===================
// Delivery route: ride mode (with turn-by-turn) straight to this stop; ending the ride = delivered -> amount -> next stop
async function startDeliveryRide(d) {
  const place = d.place || d.address;
  if (!place) return;
  hm.s.ride = { to: place, startedAt: new Date().toISOString(), deliveryId: d.id };
  try { await saveSettings({ ride: hm.s.ride }); } catch { /* storage unavailable */ }
  startRideMode(place, {
    onEnd: async () => {
      hm.s.ride = null;
      try { await saveSettings({ ride: null }); } catch { /* ignore */ }
      finishJob('delivery', d.id);
      startDashboardVoice();
    },
  });
}
function startRideMode(place, { onEnd } = {}) {
  stopDashboardVoice();
  openRideMode({
    lang: pf.lang, place, talk, el, btn, appRoot: $('app'), interrupt: interruptSpeech, interruptSpeech,
    onEnd: onEnd || (() => { finishJob('ride'); startDashboardVoice(); }),
    onSos: () => startSosCountdown(),
    onCancelSos: () => $('sos-cancel').click(),
    sosActive: () => !$('sos-over').hidden,
    emergencyOpen: () => !$('call-over').hidden,
    onSummaryWords: (t) => !/\d/.test(t) && (OPT_WORDS.earn.test(t) || parseIntent(t) === 'summary'),
    onSummary: async () => {
      await refreshToday();
      const t = hm.today || { earnings: 0, expenses: 0, net: 0 };
      talk(hT(25, { e: sayAmt(t.earnings), s: sayAmt(t.expenses), n: sayAmt(t.net) }), pf.lang);
    },
    onOrderText: async (t) => {
      if (!looksLikeOrder(toAsciiDigits(t))) return false;
      const r = checkOrder(parseOrderSpeech(toAsciiDigits(t)), riderCosts());
      await talk(sayCheck(r, pf.lang, sayAmt), pf.lang);
      return true;
    },
    onEntryText: async (t) => {
      const entry = parseEntry(toAsciiDigits(t));
      if (!entry) return false;
      await saveEntry(entry, t);
      return true;
    },
  });
}

// =================== Real weather on her route card (Open-Meteo, free, no key) ===================
// Her phrase packs are kept; the condition and temperature now come from a real forecast.
async function realWeather(place) {
  let here = null;
  try { here = await getPosition(); } catch { /* search without GPS */ }
  const to = await geocode(place, here);
  if (!to) return null;
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 7000);
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${to.lat.toFixed(4)}&longitude=${to.lon.toFixed(4)}&current=temperature_2m,weather_code,is_day&timezone=auto`, { signal: ctl.signal });
    const j = await r.json();
    const c = j.current || {};
    if (c.temperature_2m == null) return null;
    return { temp: Math.round(c.temperature_2m), code: c.weather_code, day: c.is_day !== 0 };
  } finally { clearTimeout(t); }
}
function weatherWords(w, lang) {
  const pack = ROUTE_CONDITIONS[lang] || ROUTE_CONDITIONS['en-IN'];
  const c = w.code;
  if ([51, 53, 61, 80].includes(c)) return pack.monsoon[0];                       // light rain / drizzle
  if ((c >= 55 && c <= 67) || c === 81 || c === 82 || c >= 95) return pack.monsoon[2]; // rain / storm
  if (c === 3 || c === 45 || c === 48) return pack.monsoon[1];                     // overcast / fog
  if (c === 1 || c === 2) return w.day ? pack.day[1] : pack.night[1];              // partly cloudy
  return w.day ? pack.day[0] : pack.night[0];                                     // clear
}
// =================== Speedometer daily target & live pace gauge ===================
const GOAL_ARC_LEN = 433.54;
const GOAL_DEFAULT = 800;

function getDailyGoal() {
  const g = Number(hm.s?.dailyGoal);
  return Number.isFinite(g) && g >= 100 && g <= 50000 ? Math.round(g) : GOAL_DEFAULT;
}

function calcPacePerHr(entries = []) {
  const earns = entries.filter((e) => e && e.type === 'earning' && e.ts).sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  if (earns.length < 2) return 0;
  const spanHrs = (Date.now() - Date.parse(earns[0].ts)) / 3600e3;
  if (spanHrs < 0.25) return 0; // wait 15 min so pace isn't wildly inflated
  const total = earns.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  return Math.round(total / spanHrs);
}

function updateGoalGauge(today = hm.today || { earnings: 0, entries: [] }) {
  const goal = getDailyGoal();
  const earned = Math.max(0, Number(today.earnings) || 0);
  const ratio = Math.min(1, earned / goal);
  const pct = Math.round((earned / goal) * 100);
  const arc = $('hd-arc');
  if (arc) {
    arc.style.strokeDasharray = String(GOAL_ARC_LEN);
    arc.style.strokeDashoffset = String(GOAL_ARC_LEN * (1 - ratio));
    arc.setAttribute('stroke', earned >= goal ? '#4CC38A' : '#F2B84B');
  }
  const btn = $('hd-goal');
  if (btn) {
    const pace = calcPacePerHr(today.entries);
    btn.classList.toggle('hit', earned >= goal);
    if (earned >= goal) {
      btn.textContent = `✅ ${inr(goal)} hit!${pace ? ` · ₹${pace}/hr` : ''}`;
    } else {
      btn.textContent = `🎯 ${inr(goal)} · ${pct}%${pace ? ` · ₹${pace}/hr` : ''}`;
    }
  }
}

function openGoalEditor() {
  const cur = getDailyGoal();
  panel((p) => {
    p.append(el('h3', 'hm-ph', 'Daily earning target'));
    const inp = el('input', 'hm-dest-input');
    inp.type = 'number'; inp.inputMode = 'numeric'; inp.min = '100'; inp.max = '50000'; inp.value = String(cur);
    inp.placeholder = 'e.g. 800';
    p.append(inp);
    const presets = el('div', 'goal-presets');
    [500, 800, 1000, 1500, 2000].forEach((amt) => {
      const b = el('button', amt === cur ? 'on' : '', inr(amt));
      b.type = 'button';
      b.addEventListener('click', () => { inp.value = String(amt); presets.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); });
      presets.append(b);
    });
    p.append(presets);
    const saveBtn = el('button', 'btn-main', 'Save target');
    saveBtn.type = 'button';
    saveBtn.style.marginTop = '10px';
    saveBtn.addEventListener('click', async () => {
      const val = Math.round(Number(inp.value));
      if (!Number.isFinite(val) || val < 100 || val > 50000) { toast('Enter a goal from ₹100 to ₹50,000'); return; }
      hm.s.dailyGoal = val;
      try { await saveSettings({ dailyGoal: val }); } catch { /* ignore */ }
      updateGoalGauge();
      closePanel();
      toast(`Daily target set to ${inr(val)} ✓`);
    });
    const cancel = el('button', 'btn-ghost', 'Cancel');
    cancel.type = 'button';
    cancel.addEventListener('click', closePanel);
    p.append(saveBtn, cancel);
  });
}

// =================== Rain & weather riding safety alerts (Open-Meteo) ===================
const WX_ALERT_KEY = 'veloce.lastWxAlert';
const WX_ALERT_TTL_MS = 45 * 60e3;
const WX_TIPS = {
  storm: {
    ico: '⛈️',
    'en-IN': 'Thunderstorm alert — take shelter and avoid riding under trees.',
    'hi-IN': 'तूफ़ान की चेतावनी — सुरक्षित जगह रुकें, पेड़ों के नीचे न खड़े हों।',
    'mr-IN': 'वादळाची चेतावणी — सुरक्षित ठिकाणी थांबा, झाडाखाली उभे राहू नका.',
    'bn-IN': 'ঝড়বৃষ্টির সতর্কতা — নিরাপদ আশ্রয়ে দাঁড়ান, গাছের নিচে নয়।',
    'ta-IN': 'இடி மின்னல் எச்சரிக்கை — பாதுகாப்பான இடத்தில் நில்லுங்கள்.',
    'te-IN': 'ఉరుములతో కూడిన వర్షం — సురక్షిత స్థలంలో ఆగండి.',
    'kn-IN': 'ಗುಡುಗು ಸಹಿತ ಮಳೆ — ಸುರಕ್ಷಿತ ಸ್ಥಳದಲ್ಲಿ ನಿಲ್ಲಿ.',
    'ml-IN': 'ഇടിമിന്നൽ മുന്നറിയിപ്പ് — സുരക്ഷിത സ്ഥലത്ത് നിൽക്കൂ.',
    'gu-IN': 'વાવાઝોડાની ચેતવણી — સુરક્ષિત જગ્યાએ ઊભા રહો.',
    'pa-IN': 'ਤੂਫ਼ਾਨ ਦੀ ਚੇਤਾਵਨੀ — ਸੁਰੱਖਿਅਤ ਥਾਂ ਰੁਕੋ।',
  },
  heavy_rain: {
    ico: '🌧️',
    'en-IN': 'Heavy rain — slow down, roads are slippery.',
    'hi-IN': 'तेज़ बारिश — धीरे चलाएँ, सड़क फिसलन भरी है।',
    'mr-IN': 'मुसळधार पाऊस — हळू चालवा, रस्ता निसरडा आहे.',
    'bn-IN': 'ভারী বৃষ্টি — ধীরে চালান, রাস্তা পিচ্ছিল।',
    'ta-IN': 'கனமழை — மெதுவாக ஓட்டுங்கள், சாலை வழுக்கும்.',
    'te-IN': 'భారీ వర్షం — నెమ్మదిగా నడపండి, రోడ్డు జారుతుంది.',
    'kn-IN': 'ಭಾರಿ ಮಳೆ — ನಿಧಾನವಾಗಿ ಚಲಿಸಿ, ರಸ್ತೆ ಜಾರುತ್ತಿದೆ.',
    'ml-IN': 'കനത്ത മഴ — പതുക്കെ ഓടിക്കൂ, റോഡ് വഴുക്കും.',
    'gu-IN': 'ભારે વરસાદ — ધીમે ચલાવો, રસ્તો લપસણો છે.',
    'pa-IN': 'ਤੇਜ਼ ਮੀਂਹ — ਹੌਲੀ ਚਲਾਓ, ਸੜਕ ਤਿਲਕਣ ਵਾਲੀ ਹੈ।',
  },
  rain: {
    ico: '🌦️',
    'en-IN': 'Rain detected — keep raincoat handy and brake early.',
    'hi-IN': 'बारिश हो रही है — रेनकोट रखें और धीरे ब्रेक लगाएँ।',
    'mr-IN': 'पाऊस सुरू आहे — रेनकोट ठेवा आणि हळू ब्रेक लावा.',
    'bn-IN': 'বৃষ্টি হচ্ছে — রেইনকোট রাখুন ও সাবধানে ব্রেক করুন।',
    'ta-IN': 'மழை பெய்கிறது — ரெயின்கோட் வைத்துக்கொண்டு மெதுவாக பிரேக் போடுங்கள்.',
    'te-IN': 'వర్షం పడుతోంది — రెయిన్‌కోట్ ఉంచుకోండి, నెమ్మదిగా బ్రేక్ వేయండి.',
    'kn-IN': 'ಮಳೆಯಾಗುತ್ತಿದೆ — ರೈನ್‌ಕೋಟ್ ಇಡಿ, ನಿಧಾನವಾಗಿ ಬ್ರೇಕ್ ಹಾಕಿ.',
    'ml-IN': 'മഴ പെയ്യുന്നുണ്ട് — റെയിൻകോട്ട് കരുതൂ, പതുക്കെ ബ്രേക്ക് ഇടൂ.',
    'gu-IN': 'વરસાદ છે — રેઇનકોટ રાખો અને ધીમે બ્રેક મારો.',
    'pa-IN': 'ਮੀਂਹ ਪੈ ਰਿਹਾ ਹੈ — ਰੇਨਕੋਟ ਰੱਖੋ ਅਤੇ ਹੌਲੀ ਬ੍ਰੇਕ ਲਾਓ।',
  },
  rain_soon: {
    ico: '☔',
    'en-IN': 'Rain likely in the next hour — stay prepared.',
    'hi-IN': 'अगले 1 घंटे में बारिश की संभावना है — तैयार रहें।',
    'mr-IN': 'पुढच्या तासात पावसाची शक्यता आहे — तयार रहा.',
    'bn-IN': 'আগামী ১ ঘণ্টায় বৃষ্টির সম্ভাবনা — প্রস্তুত থাকুন।',
    'ta-IN': 'அடுத்த ஒரு மணி நேரத்தில் மழை வர வாய்ப்பு — தயாராக இருங்கள்.',
    'te-IN': 'వచ్చే గంటలో వర్షం రావచ్చు — సిద్ధంగా ఉండండి.',
    'kn-IN': 'ಮುಂದಿನ 1 ಗಂಟೆಯಲ್ಲಿ ಮಳೆ ಸಾಧ್ಯತೆ — ಸಿದ್ಧರಾಗಿ.',
    'ml-IN': 'അടുത്ത മണിക്കൂറിൽ മഴയ്ക്ക് സാധ്യത — തയ്യാറായിരിക്കൂ.',
    'gu-IN': 'આગલા કલાકમાં વરસાદની શક્યતા છે — તૈયાર રહો.',
    'pa-IN': 'ਅਗਲੇ ਘੰਟੇ ਮੀਂਹ ਦੀ ਸੰਭਾਵਨਾ ਹੈ — ਤਿਆਰ ਰਹੋ।',
  },
  fog: {
    ico: '🌫️',
    'en-IN': 'Fog / low visibility — turn on headlight and keep distance.',
    'hi-IN': 'कोहरा है — हेडलाइट जलाएँ और दूरी बनाए रखें।',
    'mr-IN': 'धुके आहे — हेडलाईट लावा आणि अंतर ठेवा.',
    'bn-IN': 'কুয়াশা আছে — হেডলাইট জ্বালান ও দূরত্ব রাখুন।',
    'ta-IN': 'பனிமூட்டம் — முகப்பு விளக்கை எரியவிட்டு தூரம் பராமரிக்கவும்.',
    'te-IN': 'పొగమంచు — హెడ్‌లైట్ వేయండి, దూరం పాటించండి.',
    'kn-IN': 'ಮಂಜು ಇದೆ — ಹೆಡ್‌ಲೈಟ್ ಹಾಕಿ, ಅಂತರ ಕಾಯ್ದುಕೊಳ್ಳಿ.',
    'ml-IN': 'മൂടൽമഞ്ഞ് — ഹെഡ്‌ലൈറ്റ് ഇടൂ, അകലം പാലിക്കൂ.',
    'gu-IN': 'ધુમ્મસ છે — હેડલાઇટ ચાલુ રાખો અને અંતર રાખો.',
    'pa-IN': 'ਧੁੰਦ ਹੈ — ਹੈੱਡਲਾਈਟ ਜਗਾਓ ਤੇ ਦੂਰੀ ਰੱਖੋ।',
  },
  wind: {
    ico: '💨',
    'en-IN': 'Strong winds — grip handlebar firmly on open roads.',
    'hi-IN': 'तेज़ हवाएँ — खुले रास्तों पर हैंडल मज़बूती से पकड़ें।',
    'mr-IN': 'जोरदार वारा — मोकळ्या रस्त्यावर हँडल घट्ट पकडा.',
    'bn-IN': 'দমকা হাওয়া — খোলা রাস্তায় হ্যান্ডেল শক্ত করে ধরুন।',
    'ta-IN': 'பலத்த காற்று — திறந்த சாலைகளில் கைப்பிடியை உறுதியாகப் பிடிக்கவும்.',
    'te-IN': 'బలమైన గాలులు — హ్యాండిల్‌ను గట్టిగా పట్టుకోండి.',
    'kn-IN': 'ಬಲವಾದ ಗಾಳಿ — ಹ್ಯಾಂಡಲ್ ಗಟ್ಟಿಯಾಗಿ ಹಿಡಿಯಿರಿ.',
    'ml-IN': 'ശക്തമായ കാറ്റ് — ഹാൻഡിൽ ഉറപ്പിച്ച് പിടിക്കൂ.',
    'gu-IN': 'જોરદાર પવન — હેન્ડલ મજબૂતીથી પકડો.',
    'pa-IN': 'ਤੇਜ਼ ਹਵਾ — ਹੈਂਡਲ ਮਜ਼ਬੂਤੀ ਨਾਲ ਫੜੋ।',
  },
};

let wxDismissedKey = null;
let homeEnteredAt = 0;

function detectWeatherHazard(data) {
  if (!data) return null;
  const c = Number(data.code) || 0;
  const precip = Number(data.precip) || 0;
  const wind = Number(data.wind) || 0;
  const rainChance = Number(data.rainChance) || 0;
  if (c >= 95) return { key: 'storm', storm: true };
  if ([55, 63, 65, 66, 67, 81, 82].includes(c) || precip >= 1.5) return { key: 'heavy_rain', storm: false };
  if ([51, 53, 61, 80].includes(c) || precip > 0) return { key: 'rain', storm: false };
  if (rainChance >= 60) return { key: 'rain_soon', storm: false };
  if (c === 45 || c === 48) return { key: 'fog', storm: false };
  if (wind >= 35) return { key: 'wind', storm: false };
  return null;
}

function applyWeatherAlert(data) {
  const banner = $('hm-wx-alert');
  const chip = $('hm-live');
  if (!banner) return;
  const hz = detectWeatherHazard(data);
  if (chip) chip.classList.toggle('warn', Boolean(hz));
  if (!hz) { banner.hidden = true; wxDismissedKey = null; return; }
  const pack = WX_TIPS[hz.key];
  const lang = pf.lang || hm.s?.lang || 'en-IN';
  const msg = pack[lang] || pack['en-IN'];
  if ($('hm-wx-ico')) $('hm-wx-ico').textContent = pack.ico;
  if ($('hm-wx-txt')) $('hm-wx-txt').textContent = msg;
  banner.classList.toggle('storm', hz.storm);
  banner.dataset.key = hz.key;
  banner.hidden = wxDismissedKey === hz.key;

  // Speak hazard once every 45 min per hazard type — only when nothing else is speaking (never interrupt greeting)
  try {
    const last = JSON.parse(localStorage.getItem(WX_ALERT_KEY) || 'null');
    if (speakingNow === 0 && hm.greeted && Date.now() - homeEnteredAt > 6000) {
      if (!last || last.key !== hz.key || Date.now() - (last.at || 0) > WX_ALERT_TTL_MS) {
        localStorage.setItem(WX_ALERT_KEY, JSON.stringify({ key: hz.key, at: Date.now() }));
        if ($('home')?.classList.contains('active')) talk(msg, lang);
      }
    }
  } catch { /* private mode */ }
}

// =================== Live location, temperature & clock chip (GPS + Open-Meteo + Photon, no API key) ===================
const LIVE_CACHE_KEY = 'veloce.liveStatus';
const LIVE_TTL_MS = 10 * 60e3;
let liveTimer = null;
let liveClockTimer = null;
let liveInFlight = false;

function weatherIcon(code, day = true) {
  if ([51, 53, 55, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return '🌧️';
  if (code >= 95) return '⛈️';
  if (code === 45 || code === 48) return '🌫️';
  if (code === 3) return '☁️';
  if (code === 1 || code === 2) return day ? '⛅' : '☁️';
  return day ? '☀️' : '🌙';
}

function updateLiveClock() {
  const elTime = $('hm-live-time');
  if (!elTime) return;
  try {
    elTime.textContent = new Intl.DateTimeFormat('en-IN', {
      hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata',
    }).format(new Date());
  } catch {
    const d = new Date();
    elTime.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
}

function paintLiveChip(data, isLive = true) {
  const chip = $('hm-live');
  const locEl = $('hm-live-loc');
  const tempEl = $('hm-live-temp');
  if (!chip || !locEl || !tempEl) return;
  chip.classList.toggle('off', !isLive);
  if (data?.loc) locEl.textContent = data.loc;
  if (data?.temp != null) {
    tempEl.textContent = `${weatherIcon(data.code, data.day)}${Math.round(data.temp)}°C`;
  }
  applyWeatherAlert(data);
}

async function fetchJsonFast(url, ms = 6000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function refreshLiveStatus({ force = false } = {}) {
  updateLiveClock();
  const chip = $('hm-live');
  if (!chip || liveInFlight) return;

  let cached = null;
  try { cached = JSON.parse(localStorage.getItem(LIVE_CACHE_KEY) || 'null'); } catch { cached = null; }
  if (cached) paintLiveChip(cached, navigator.onLine !== false);
  if (!force && cached && Date.now() - (cached.at || 0) < LIVE_TTL_MS) return;
  if (navigator.onLine === false) { chip.classList.add('off'); return; }

  liveInFlight = true;
  try {
    let here = null;
    try { here = await getPosition(); } catch { here = null; }
    if (!here) {
      if (!cached && $('hm-live-loc')) $('hm-live-loc').textContent = 'No GPS';
      chip.classList.add('off');
      return;
    }

    const lat = here.lat.toFixed(4);
    const lon = here.lon.toFixed(4);
    const [wRes, pRes] = await Promise.allSettled([
      fetchJsonFast(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,is_day,precipitation,wind_speed_10m&hourly=precipitation_probability&forecast_hours=2&timezone=auto`, 6000),
      fetchJsonFast(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lon}&lang=en`, 6000),
    ]);

    const w = wRes.status === 'fulfilled' ? wRes.value?.current : null;
    const probs = wRes.status === 'fulfilled' ? (wRes.value?.hourly?.precipitation_probability || []) : [];
    const rainChance = probs.length ? Math.max(...probs.map((n) => Number(n) || 0)) : (cached?.rainChance ?? 0);
    const props = pRes.status === 'fulfilled' ? pRes.value?.features?.[0]?.properties : null;
    const loc = props?.city || props?.town || props?.suburb || props?.district || props?.county || props?.name || `${here.lat.toFixed(2)}, ${here.lon.toFixed(2)}`;
    const next = {
      loc,
      temp: w?.temperature_2m != null ? Math.round(w.temperature_2m) : (cached?.temp ?? null),
      code: w?.weather_code ?? cached?.code ?? 0,
      day: w?.is_day != null ? w.is_day !== 0 : (cached?.day ?? true),
      precip: w?.precipitation != null ? Number(w.precipitation) : (cached?.precip ?? 0),
      wind: w?.wind_speed_10m != null ? Number(w.wind_speed_10m) : (cached?.wind ?? 0),
      rainChance,
      at: Date.now(),
    };
    paintLiveChip(next, true);
    try { localStorage.setItem(LIVE_CACHE_KEY, JSON.stringify(next)); } catch { /* private mode */ }
  } finally {
    liveInFlight = false;
  }
}

function initLiveStatus() {
  const chip = $('hm-live');
  if (chip && !chip.dataset.wired) {
    chip.dataset.wired = '1';
    chip.addEventListener('click', () => refreshLiveStatus({ force: true }));
  }
  const goalBtn = $('hd-goal');
  if (goalBtn && !goalBtn.dataset.wired) {
    goalBtn.dataset.wired = '1';
    goalBtn.addEventListener('click', openGoalEditor);
  }
  const wxBanner = $('hm-wx-alert');
  if (wxBanner && !wxBanner.dataset.wired) {
    wxBanner.dataset.wired = '1';
    wxBanner.addEventListener('click', (e) => {
      if (e.target.closest('#hm-wx-x')) {
        wxDismissedKey = wxBanner.dataset.key || null;
        wxBanner.hidden = true;
        return;
      }
      openNearbyMenu();
    });
  }
  refreshLiveStatus();
  if (!liveClockTimer) liveClockTimer = setInterval(updateLiveClock, 15e3);
  if (!liveTimer) liveTimer = setInterval(() => refreshLiveStatus(), LIVE_TTL_MS);
}

async function showRouteWeather(place) {
  try {
    const res = $('hm-route-res');
    if (res) res.hidden = false;
    const name = $('hm-route-name');
    if (name) name.textContent = place;
    const w = await realWeather(place);
    if (w) {
      const words = weatherWords(w, pf.lang || 'en-IN');
      const sub = $('hm-route-sub');
      if (sub) sub.textContent = `${weatherIcon(w.code, w.day)} ${w.temp}°C · ${words.desc}`;
    }
  } catch {}
}

// "Not okay" in 10 languages: always means help, never cancel
const NOT_OK = /not (ok|okay|fine|well)|i'?m not|nahi theek|theek nahi|thik nahi|ठीक नहीं|ठीक नही|ठीक नाही|ঠিক নেই|ভালো নেই|சரியில்லை|நலமில்லை|బాగాలేదు|బాగా లేను|ಸರಿಯಿಲ್ಲ|ಚೆನ್ನಾಗಿಲ್ಲ|സുഖമില്ല|കുഴപ്പമുണ്ട്|ശരിയല്ല|ઠીક નથી|ਠੀਕ ਨਹੀਂ/i;
// Emergency screen texts: [0 title, 1 locating, 2 location found, 3 no location, 4 SMS sent, 5 SMS not sent,
//  6 send SMS, 7 call {n}, 8 call 112, 9 close, 10 no contact, 11 spoken: tap call {n} or send SMS]
const SOS2 = {
  'en-IN': ['Emergency', 'Getting your location…', 'Location found', 'Location not found', 'SMS sent to your family ✓', 'SMS not sent automatically. Tap Send SMS', 'Send SMS', 'Call {n}', 'Call 112', 'Close', 'No emergency contact saved. Call 112 or add a contact', 'Tap Call to phone {n}, or send the SMS', 'Send on WhatsApp'],
  'hi-IN': ['आपातकाल', 'आपकी लोकेशन ढूँढ रहे हैं…', 'लोकेशन मिल गई', 'लोकेशन नहीं मिली', 'परिवार को SMS भेज दिया गया ✓', 'SMS अपने आप नहीं गया। SMS भेजें दबाएँ', 'SMS भेजें', '{n} को कॉल करें', '112 पर कॉल करें', 'बंद करें', 'कोई इमरजेंसी कॉन्टैक्ट नहीं है। 112 पर कॉल करें या कॉन्टैक्ट जोड़ें', '{n} को फ़ोन करने के लिए कॉल दबाएँ, या SMS भेजें', 'WhatsApp पर भेजें'],
  'mr-IN': ['आणीबाणी', 'तुमचे लोकेशन शोधत आहे…', 'लोकेशन सापडले', 'लोकेशन सापडले नाही', 'कुटुंबाला SMS पाठवला ✓', 'SMS आपोआप गेला नाही. SMS पाठवा दाबा', 'SMS पाठवा', '{n} ला कॉल करा', '112 ला कॉल करा', 'बंद करा', 'आपत्कालीन संपर्क नाही. 112 ला कॉल करा किंवा संपर्क जोडा', '{n} ला फोन करण्यासाठी कॉल दाबा, किंवा SMS पाठवा', 'WhatsApp वर पाठवा'],
  'bn-IN': ['জরুরি অবস্থা', 'আপনার লোকেশন খোঁজা হচ্ছে…', 'লোকেশন পাওয়া গেছে', 'লোকেশন পাওয়া যায়নি', 'পরিবারকে SMS পাঠানো হয়েছে ✓', 'SMS নিজে থেকে যায়নি। SMS পাঠান টিপুন', 'SMS পাঠান', '{n}-কে কল করুন', '112-এ কল করুন', 'বন্ধ করুন', 'কোনো জরুরি যোগাযোগ নেই। 112-এ কল করুন বা যোগাযোগ যোগ করুন', '{n}-কে ফোন করতে কল টিপুন, অথবা SMS পাঠান', 'WhatsApp-এ পাঠান'],
  'ta-IN': ['அவசரநிலை', 'உங்கள் இருப்பிடத்தைக் கண்டறிகிறோம்…', 'இருப்பிடம் கிடைத்தது', 'இருப்பிடம் கிடைக்கவில்லை', 'குடும்பத்திற்கு SMS அனுப்பப்பட்டது ✓', 'SMS தானாக அனுப்பப்படவில்லை. SMS அனுப்பு அழுத்துங்கள்', 'SMS அனுப்பு', '{n}-ஐ அழை', '112-ஐ அழை', 'மூடு', 'அவசர தொடர்பு இல்லை. 112-ஐ அழையுங்கள் அல்லது தொடர்பைச் சேர்க்கவும்', '{n}-ஐ அழைக்க அழை அழுத்துங்கள், அல்லது SMS அனுப்புங்கள்', 'WhatsApp-இல் அனுப்பு'],
  'te-IN': ['అత్యవసరం', 'మీ లొకేషన్ కనుగొంటున్నాం…', 'లొకేషన్ దొరికింది', 'లొకేషన్ దొరకలేదు', 'కుటుంబానికి SMS పంపబడింది ✓', 'SMS ఆటోమేటిక్‌గా వెళ్లలేదు. SMS పంపండి నొక్కండి', 'SMS పంపండి', '{n} కి కాల్ చేయండి', '112 కి కాల్ చేయండి', 'మూసివేయండి', 'అత్యవసర కాంటాక్ట్ లేదు. 112 కి కాల్ చేయండి లేదా కాంటాక్ట్ జోడించండి', '{n} కి ఫోన్ చేయడానికి కాల్ నొక్కండి, లేదా SMS పంపండి', 'WhatsAppలో పంపండి'],
  'kn-IN': ['ತುರ್ತು', 'ನಿಮ್ಮ ಸ್ಥಳ ಹುಡುಕುತ್ತಿದ್ದೇವೆ…', 'ಸ್ಥಳ ಸಿಕ್ಕಿತು', 'ಸ್ಥಳ ಸಿಗಲಿಲ್ಲ', 'ಕುಟುಂಬಕ್ಕೆ SMS ಕಳುಹಿಸಲಾಗಿದೆ ✓', 'SMS ಸ್ವಯಂಚಾಲಿತವಾಗಿ ಹೋಗಲಿಲ್ಲ. SMS ಕಳುಹಿಸಿ ಒತ್ತಿ', 'SMS ಕಳುಹಿಸಿ', '{n} ಗೆ ಕರೆ ಮಾಡಿ', '112 ಗೆ ಕರೆ ಮಾಡಿ', 'ಮುಚ್ಚಿ', 'ತುರ್ತು ಸಂಪರ್ಕವಿಲ್ಲ. 112 ಗೆ ಕರೆ ಮಾಡಿ ಅಥವಾ ಸಂಪರ್ಕ ಸೇರಿಸಿ', '{n} ಗೆ ಫೋನ್ ಮಾಡಲು ಕರೆ ಒತ್ತಿ, ಅಥವಾ SMS ಕಳುಹಿಸಿ', 'WhatsApp ನಲ್ಲಿ ಕಳುಹಿಸಿ'],
  'ml-IN': ['അടിയന്തരം', 'നിങ്ങളുടെ ലൊക്കേഷൻ കണ്ടെത്തുന്നു…', 'ലൊക്കേഷൻ കിട്ടി', 'ലൊക്കേഷൻ കിട്ടിയില്ല', 'കുടുംബത്തിന് SMS അയച്ചു ✓', 'SMS തനിയെ പോയില്ല. SMS അയയ്ക്കുക അമർത്തൂ', 'SMS അയയ്ക്കുക', '{n}-നെ വിളിക്കുക', '112-ൽ വിളിക്കുക', 'അടയ്ക്കുക', 'അടിയന്തര കോൺടാക്റ്റ് ഇല്ല. 112-ൽ വിളിക്കൂ അല്ലെങ്കിൽ കോൺടാക്റ്റ് ചേർക്കൂ', '{n}-നെ ഫോൺ ചെയ്യാൻ വിളിക്കുക അമർത്തൂ, അല്ലെങ്കിൽ SMS അയയ്ക്കൂ', 'WhatsApp-ൽ അയയ്ക്കുക'],
  'gu-IN': ['કટોકટી', 'તમારું લોકેશન શોધી રહ્યા છીએ…', 'લોકેશન મળ્યું', 'લોકેશન મળ્યું નહીં', 'પરિવારને SMS મોકલાયો ✓', 'SMS આપમેળે ગયો નહીં. SMS મોકલો દબાવો', 'SMS મોકલો', '{n} ને કૉલ કરો', '112 પર કૉલ કરો', 'બંધ કરો', 'કોઈ ઇમરજન્સી સંપર્ક નથી. 112 પર કૉલ કરો અથવા સંપર્ક ઉમેરો', '{n} ને ફોન કરવા કૉલ દબાવો, અથવા SMS મોકલો', 'WhatsApp પર મોકલો'],
  'pa-IN': ['ਐਮਰਜੈਂਸੀ', 'ਤੁਹਾਡੀ ਲੋਕੇਸ਼ਨ ਲੱਭ ਰਹੇ ਹਾਂ…', 'ਲੋਕੇਸ਼ਨ ਮਿਲ ਗਈ', 'ਲੋਕੇਸ਼ਨ ਨਹੀਂ ਮਿਲੀ', 'ਪਰਿਵਾਰ ਨੂੰ SMS ਭੇਜ ਦਿੱਤਾ ✓', 'SMS ਆਪਣੇ ਆਪ ਨਹੀਂ ਗਿਆ। SMS ਭੇਜੋ ਦਬਾਓ', 'SMS ਭੇਜੋ', '{n} ਨੂੰ ਕਾਲ ਕਰੋ', '112 ਤੇ ਕਾਲ ਕਰੋ', 'ਬੰਦ ਕਰੋ', 'ਕੋਈ ਐਮਰਜੈਂਸੀ ਸੰਪਰਕ ਨਹੀਂ। 112 ਤੇ ਕਾਲ ਕਰੋ ਜਾਂ ਸੰਪਰਕ ਜੋੜੋ', '{n} ਨੂੰ ਫ਼ੋਨ ਕਰਨ ਲਈ ਕਾਲ ਦਬਾਓ, ਜਾਂ SMS ਭੇਜੋ', 'WhatsApp ਤੇ ਭੇਜੋ'],
};
