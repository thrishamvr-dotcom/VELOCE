// Veloce app (new UI). Built screen by screen.
// Backend modules from Claude Code: ./voice.js, ./parser.js, ./storage.js
import { getSettings, saveSettings } from './storage.js';
import { listen, speak } from './voice.js';

const $ = (id) => document.getElementById(id);

function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
}

function toast(msg, ms = 2600) {
  const t = document.createElement('div');
  t.className = 'toast2';
  t.setAttribute('role', 'status');
  t.textContent = msg;
  $('app').append(t);
  setTimeout(() => t.remove(), ms);
}

// ---------- STEP 1 -> 2: logo lifts, panel slides up ----------
$('start').addEventListener('click', () => {
  $('opening').classList.add('stage2');
  $('panel').setAttribute('aria-hidden', 'false');
  startCarousel();
  setTimeout(() => $('phone').focus({ preventScroll: true }), 850);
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
const otp = { phone: '', localCode: null, resendTimer: null };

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
    if (r) { ok = !!r.data.ok; if (r.data.error) err = r.data.error; }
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
  try { await saveSettings({ phone: '+91' + otp.phone, verified: true, loginAt: new Date().toISOString() }); } catch { /* storage unavailable */ }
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

// After login: next screen (built in the next step)
async function goNext() {
  let settings = {};
  try { settings = await getSettings(); } catch { /* ignore */ }
  if (settings.name && document.getElementById('home')) show('home');
  else startProfile(settings);
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});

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
// Questions: Hindi and English written out; other languages fall back to English for now.
const Q = {
  lang: { 'en-IN': ['Which language do you speak?', 'Say it, or tap one below'] },
  name: { 'en-IN': ["What's your name?", 'Say your name'], 'hi-IN': ['आपका नाम क्या है?', 'अपना नाम बोलिए'] },
  age: { 'en-IN': ['How old are you?', 'Say your age'], 'hi-IN': ['आपकी उम्र कितनी है?', 'अपनी उम्र बोलिए'] },
};
const STEPS = ['lang', 'name', 'age'];
const pf = { step: 0, lang: 'en-IN', name: '', age: '', busy: false };

const qText = (key) => (Q[key][pf.lang] || Q[key]['en-IN']);
const isHi = () => pf.lang === 'hi-IN';

function startProfile(settings = {}) {
  pf.lang = settings.lang || pf.lang;
  pf.name = settings.name || '';
  pf.age = settings.age ? String(settings.age) : '';
  pf.step = 0;
  show('profile');
  renderStep(true);
}

function renderStep(askAloud) {
  const key = STEPS[pf.step];
  document.querySelectorAll('.pf-steps .st').forEach((el, i) => el.classList.toggle('on', i <= pf.step));
  $('pf-count').textContent = `${pf.step + 1} / ${STEPS.length}`;
  const [q, hint] = qText(key);
  $('pf-q').textContent = q;
  $('pf-hint').textContent = hint;
  $('pf-err').textContent = '';
  $('pf-langs').hidden = key !== 'lang';
  $('pf-answer').hidden = key === 'lang';
  $('pf-back').style.visibility = pf.step === 0 ? 'hidden' : 'visible';
  $('pf-next').textContent = pf.step === STEPS.length - 1 ? (isHi() ? 'सेव करें' : 'Save') : (isHi() ? 'आगे' : 'Next');
  document.querySelectorAll('.lang').forEach((b) => b.classList.toggle('on', b.dataset.lang === pf.lang));
  const input = $('pf-input');
  if (key === 'name') {
    input.value = pf.name; input.type = 'text'; input.inputMode = 'text'; input.autocomplete = 'given-name';
    input.placeholder = isHi() ? 'या यहाँ लिखें' : 'Or type here'; $('pf-label').textContent = q;
  }
  if (key === 'age') {
    input.value = pf.age; input.type = 'text'; input.inputMode = 'numeric'; input.autocomplete = 'off';
    input.placeholder = isHi() ? 'जैसे 28' : 'e.g. 28'; $('pf-label').textContent = q;
  }
  setStatus(isHi() ? 'माइक दबाकर बोलिए' : 'Tap the mic and speak');
  if (askAloud) ask(q);
}

function setStatus(t) { $('pf-status').textContent = t; }

// Speak the question, then listen once for the answer.
async function ask(question) {
  try { await speak(question, { lang: speakLang() }); } catch { /* question is on screen */ }
  listenForAnswer();
}
// Voices for Hindi and English are reliable; for other languages read questions in English.
const speakLang = () => (pf.lang === 'hi-IN' ? 'hi-IN' : 'en-IN');
// For the language question we listen in Hindi (handles "Hindi", "English", "Tamil"... spoken in Indian accents).
const listenLang = () => (STEPS[pf.step] === 'lang' ? 'hi-IN' : pf.lang);

async function listenForAnswer() {
  if (pf.busy) return;
  pf.busy = true;
  const orb = $('pf-mic');
  orb.classList.add('listening');
  setStatus(isHi() ? 'सुन रहे हैं…' : 'Listening…');
  try {
    const heard = await listen({ lang: listenLang() });
    orb.classList.remove('listening');
    handleAnswer(heard);
  } catch (err) {
    orb.classList.remove('listening');
    if (err?.code !== 'aborted') {
      setStatus(isHi() ? 'माइक दबाकर फिर बोलिए, या टाइप करें' : 'Tap the mic to try again, or type');
      if (err?.message && err.code !== 'no-speech') $('pf-err').textContent = err.message;
    }
  } finally {
    orb.classList.remove('listening');
    pf.busy = false;
  }
}

$('pf-mic').addEventListener('click', () => listenForAnswer());

function handleAnswer(text) {
  const key = STEPS[pf.step];
  setStatus(`“${text}”`);
  if (key === 'lang') {
    const hit = LANG_WORDS.find(([, re]) => re.test(text));
    if (!hit) { $('pf-err').textContent = 'Didn’t catch the language. Tap one below.'; return; }
    chooseLang(hit[0], true);
    return;
  }
  if (key === 'name') {
    const name = cleanName(text);
    if (!name) { $('pf-err').textContent = isHi() ? 'नाम समझ नहीं आया, फिर बोलिए' : 'Didn’t catch your name, try again'; return; }
    fill(name);
    confirmAndNext(isHi() ? `${name}, ठीक है।` : `${name}, got it.`);
    return;
  }
  if (key === 'age') {
    const age = extractAge(text);
    if (!age) { $('pf-err').textContent = isHi() ? 'उम्र समझ नहीं आई, नंबर बोलिए' : 'Say your age as a number'; return; }
    fill(String(age));
    confirmAndNext(isHi() ? `${age} साल।` : `${age} years.`);
  }
}

function fill(v) {
  const input = $('pf-input');
  input.value = v;
  input.classList.remove('filled'); void input.offsetWidth; input.classList.add('filled');
}

async function confirmAndNext(line) {
  try { await speak(line, { lang: speakLang() }); } catch { /* ignore */ }
  next();
}

function chooseLang(code, spoken) {
  pf.lang = code;
  document.querySelectorAll('.lang').forEach((b) => b.classList.toggle('on', b.dataset.lang === code));
  if (spoken) confirmAndNext(code === 'hi-IN' ? 'हिंदी चुनी गई।' : `${LANGS[code]} selected.`);
}
document.querySelectorAll('.lang').forEach((b) => b.addEventListener('click', () => { chooseLang(b.dataset.lang, false); }));

// "mera naam Ravi hai" / "my name is Ravi" -> "Ravi"
function cleanName(t) {
  let s = String(t).trim()
    .replace(/^(my name is|my name's|i am|i'm|this is|name is|it's|its)\s+/i, '')
    .replace(/^(mera|meraa)\s+(naam|nam)\s+/i, '').replace(/\s+(hai|he|h)$/i, '')
    .replace(/^मेरा\s+नाम\s+/, '').replace(/\s+है$/, '').replace(/^मैं\s+/, '').replace(/\s+हूँ$|\s+हूं$/, '')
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
  const key = STEPS[pf.step];
  if (key === 'name') {
    pf.name = cleanName($('pf-input').value) || '';
    if (!pf.name) { $('pf-err').textContent = isHi() ? 'अपना नाम बोलिए या लिखिए' : 'Please say or type your name'; return; }
  }
  if (key === 'age') {
    const a = extractAge($('pf-input').value);
    if (!a) { $('pf-err').textContent = isHi() ? 'सही उम्र बोलिए या लिखिए (15–80)' : 'Please say or type your age (15–80)'; return; }
    pf.age = String(a);
    return finishProfile();
  }
  pf.step += 1;
  renderStep(true);
}

$('pf-next').addEventListener('click', () => next());
$('pf-back').addEventListener('click', () => { if (pf.step > 0) { pf.step -= 1; renderStep(false); } });
$('pf-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); next(); } });

async function finishProfile() {
  try { await saveSettings({ lang: pf.lang, name: pf.name, age: Number(pf.age) }); } catch { /* storage unavailable */ }
  $('done-title').textContent = isHi() ? `सब तैयार है, ${pf.name}!` : `You're all set, ${pf.name}!`;
  const card = $('done-card');
  card.innerHTML = '';
  [['Name', pf.name], ['Age', pf.age], ['Language', LANGS[pf.lang]]].forEach(([k, v]) => {
    const row = document.createElement('div');
    row.innerHTML = '<span></span><b></b>';
    row.children[0].textContent = k; row.children[1].textContent = v;
    card.append(row);
  });
  show('profile-done');
  try { await speak(isHi() ? `सब तैयार है, ${pf.name}!` : `You're all set, ${pf.name}!`, { lang: speakLang() }); } catch { /* ignore */ }
}
$('done-edit').addEventListener('click', () => { pf.step = 0; show('profile'); renderStep(false); });
