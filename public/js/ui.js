// Veloce UI: screens and wiring. Logic lives in parser.js, storage.js and voice.js.
import { listen, speak } from './voice.js';
import { parseIntent, parseEntry } from './parser.js';
import { addEntry, getToday, getSettings, saveSettings } from './storage.js';

const $ = (id) => document.getElementById(id);
const state = { settings: {}, lang: 'hi-IN', pending: null, busy: false, sosTimer: null };

const hi = () => state.lang.startsWith('hi');
const say = (hiText, enText) => (hi() ? hiText : enText);
const rupees = (n) => {
  const v = Number(n || 0);
  return (v < 0 ? '−₹' : '₹') + Math.abs(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
};

const CATEGORY = {
  fuel: ['पेट्रोल', 'fuel'], food: ['खाना', 'food'], phone: ['रिचार्ज', 'phone recharge'],
  repair: ['रिपेयर', 'repair'], parking: ['पार्किंग', 'parking'], toll: ['टोल', 'toll'],
  rent: ['किराया', 'rent'], other: ['खर्च', 'expense'],
  order: ['ऑर्डर', 'order'], ride: ['राइड', 'ride'], tip: ['टिप', 'tip'], incentive: ['इंसेंटिव', 'incentive'],
};
const catName = (c) => (CATEGORY[c] || [c, c])[hi() ? 0 : 1];

// ---------- screens ----------
function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
}

let toastTimer;
function toast(msg, ms = 4000) {
  const t = $('toast');
  t.innerHTML = '';
  if (msg instanceof Node) t.append(msg); else t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}

function setStatus(text) { $('status').textContent = text; }

async function talk(text) {
  setStatus(text);
  try { await speak(text, { lang: state.lang }); } catch { /* text is already on screen */ }
}

// ---------- start ----------
async function boot() {
  try { state.settings = await getSettings(); } catch { state.settings = {}; }
  if (state.settings.lang) state.lang = state.settings.lang;
  applyLangToggle();
  setTimeout(() => {
    if (state.settings.name && state.settings.contactPhone) { show('home'); refresh(); }
    else { fillSetup(); show('setup'); }
  }, 3400);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
}

// ---------- setup ----------
function fillSetup() {
  const s = state.settings;
  $('name').value = s.name || '';
  $('ec-name').value = s.contactName || '';
  $('ec-phone').value = s.contactPhone || '';
  document.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('on', b.dataset.lang === state.lang));
  const plats = new Set(s.platforms || []);
  document.querySelectorAll('#platforms .chip').forEach((c) => c.classList.toggle('on', plats.has(c.dataset.p)));
}

document.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => {
  state.lang = b.dataset.lang;
  document.querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('on', x === b));
}));
document.querySelectorAll('#platforms .chip').forEach((c) => c.addEventListener('click', () => c.classList.toggle('on')));

$('perm-btn').addEventListener('click', async () => {
  const notes = [];
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
    notes.push('Mic ✓');
  } catch { notes.push('Mic ✗'); }
  const pos = await getPosition(8000);
  notes.push(pos ? 'Location ✓' : 'Location ✗');
  $('perm-note').textContent = notes.join(' · ');
});

$('setup-save').addEventListener('click', async () => {
  const name = $('name').value.trim();
  const contactName = $('ec-name').value.trim();
  const contactPhone = $('ec-phone').value.replace(/[^\d+]/g, '');
  if (!name) return toast('नाम लिखें · Please enter your name');
  if (contactPhone.replace(/\D/g, '').length < 10) return toast('सही फ़ोन नंबर लिखें · Enter a valid 10-digit phone');
  const platforms = [...document.querySelectorAll('#platforms .chip.on')].map((c) => c.dataset.p);
  state.settings = await saveSettings({ name, contactName, contactPhone, platforms, lang: state.lang });
  applyLangToggle();
  show('home');
  refresh();
  talk(say(`नमस्ते ${name}! माइक दबाकर अपनी कमाई बोलिए।`, `Hi ${name}! Tap the mic and say your earnings.`));
});

// ---------- home ----------
function applyLangToggle() {
  $('lang-toggle').textContent = hi() ? 'हिं' : 'EN';
  document.documentElement.lang = hi() ? 'hi' : 'en';
}

$('lang-toggle').addEventListener('click', async () => {
  state.lang = hi() ? 'en-IN' : 'hi-IN';
  applyLangToggle();
  state.settings = await saveSettings({ lang: state.lang });
  toast(hi() ? 'भाषा: हिंदी' : 'Language: English', 1800);
});

async function refresh() {
  const name = state.settings.name || '';
  $('hello-name').textContent = name ? `नमस्ते, ${name}` : 'नमस्ते';
  let d;
  try { d = await getToday(); } catch { d = { trips: 0, earnings: 0, expenses: 0, net: 0, entries: [] }; }
  $('t-net').textContent = rupees(d.net);
  $('t-earn').textContent = rupees(d.earnings);
  $('t-spend').textContent = rupees(d.expenses);
  $('t-trips').textContent = d.trips;
  $('count').textContent = d.entries.length ? `${d.entries.length}` : '';
  const ul = $('recent');
  ul.innerHTML = '';
  if (!d.entries.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'अभी कोई एंट्री नहीं · No entries yet';
    ul.append(li);
  }
  [...d.entries].reverse().slice(0, 8).forEach((e) => ul.append(entryRow(e)));
  return d;
}

function entryRow(e) {
  const li = document.createElement('li');
  const time = new Date(e.ts).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  const desc = e.type === 'earning' ? `${e.platform || ''} ${catName(e.category)}`.trim() : catName(e.category);
  li.innerHTML = '<span class="t"></span><span class="d"></span><span class="a"></span>';
  li.querySelector('.t').textContent = time;
  li.querySelector('.d').textContent = desc;
  const a = li.querySelector('.a');
  a.textContent = (e.type === 'earning' ? '+' : '−') + rupees(e.amount);
  a.style.color = e.type === 'earning' ? 'var(--up)' : 'var(--down)';
  return li;
}

// Mic: one utterance, then act on it
$('mic').addEventListener('click', async () => {
  if (state.busy) return;
  state.busy = true;
  const orb = $('mic');
  orb.classList.add('listening');
  setStatus(say('सुन रहे हैं… बोलिए', 'Listening… speak now'));
  $('heard').textContent = '';
  try {
    const text = await listen({ lang: state.lang });
    orb.classList.remove('listening');
    await handleText(text);
  } catch (err) {
    orb.classList.remove('listening');
    if (err?.code !== 'aborted') {
      setStatus(say('बोलने के लिए दबाएँ', 'Tap and speak'));
      toast(err?.message || 'Voice error, type instead');
      if (['offline', 'unsupported', 'permission', 'no-mic'].includes(err?.code)) $('type-input').focus();
    }
  } finally {
    orb.classList.remove('listening');
    state.busy = false;
  }
});

$('type-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const text = $('type-input').value.trim();
  if (!text) return;
  $('type-input').value = '';
  handleText(text);
});

document.querySelectorAll('.chip.ex').forEach((c) => c.addEventListener('click', () => handleText(c.dataset.say)));

async function handleText(text) {
  $('heard').textContent = `“${text}”`;
  const intent = parseIntent(text);
  if (intent === 'sos') return startSOS();
  if (intent === 'log') return openConfirm(parseEntry(text), text);
  if (intent === 'summary') return speakSummary();
  if (intent === 'nearby') return openNearby(text);
  await talk(say(
    'समझ नहीं आया। ऐसे बोलिए: स्विगी ऑर्डर 45 रुपये, या पेट्रोल 200।',
    "Sorry, I didn't get that. Try: Swiggy order 45 rupees, or petrol 200."
  ));
}

// ---------- confirm & save ----------
function readBack(e) {
  if (e.type === 'earning') {
    const from = e.platform ? say(`${e.platform} से `, `from ${e.platform} `) : '';
    return say(`${from}${e.amount} रुपये की कमाई। सेव करूँ?`, `${e.amount} rupees earned ${from}. Save?`.replace('  ', ' '));
  }
  return say(`${catName(e.category)} पर ${e.amount} रुपये खर्च। सेव करूँ?`, `${e.amount} rupees spent on ${catName(e.category)}. Save?`);
}

async function openConfirm(entry, text) {
  if (!entry) return;
  state.pending = { ...entry, text };
  const isEarn = entry.type === 'earning';
  $('c-badge').textContent = isEarn ? 'कमाई · Earning' : 'खर्च · Expense';
  $('c-badge').classList.toggle('expense', !isEarn);
  $('c-amount').textContent = (isEarn ? '+' : '−') + rupees(entry.amount);
  $('c-desc').textContent = isEarn
    ? `${entry.platform || ''} · ${catName(entry.category)}`.replace(/^ · /, '')
    : catName(entry.category);
  $('c-hint').classList.remove('on');
  $('sheet').hidden = false;

  await talk(readBack(entry));
  if (!state.pending || $('sheet').hidden || !navigator.onLine) return;
  // Hands-free answer: "haan" / "nahi"
  try {
    $('c-hint').classList.add('on');
    const answer = await listen({ lang: state.lang });
    $('c-hint').classList.remove('on');
    if (!state.pending) return;
    const a = parseIntent(answer);
    if (a === 'yes') return confirmSave();
    if (a === 'no') return cancelConfirm();
    const corrected = parseEntry(answer);
    if (corrected) return openConfirm(corrected, answer); // rider re-said the entry
  } catch { $('c-hint').classList.remove('on'); }
}

async function confirmSave() {
  const e = state.pending;
  if (!e) return;
  state.pending = null;
  $('sheet').hidden = true;
  try {
    await addEntry(e);
    const d = await refresh();
    $('today-card').classList.remove('flash'); void $('today-card').offsetWidth; $('today-card').classList.add('flash');
    talk(say(`सेव हो गया। आज हाथ में ${d.net} रुपये।`, `Saved. ${d.net} rupees in hand today.`));
  } catch (err) {
    toast(err?.message || 'Could not save');
  }
}

function cancelConfirm() {
  state.pending = null;
  $('sheet').hidden = true;
  talk(say('ठीक है, सेव नहीं किया। फिर से बोलिए।', 'Okay, not saved. Say it again.'));
}

$('c-yes').addEventListener('click', confirmSave);
$('c-no').addEventListener('click', cancelConfirm);
$('sheet').addEventListener('click', (ev) => { if (ev.target === $('sheet')) cancelConfirm(); });

// ---------- summary ----------
async function speakSummary() {
  const d = await refresh();
  $('today-card').classList.remove('flash'); void $('today-card').offsetWidth; $('today-card').classList.add('flash');
  if (!d.entries.length) return talk(say('आज अभी तक कोई एंट्री नहीं है।', 'No entries yet today.'));
  await talk(say(
    `आज ${d.trips} ट्रिप, ${d.earnings} रुपये कमाई, ${d.expenses} रुपये खर्च। हाथ में ${d.net} रुपये।`,
    `Today: ${d.trips} trips, earned ${d.earnings} rupees, spent ${d.expenses}. ${d.net} rupees in hand.`
  ));
}

// ---------- GPS ----------
function getPosition(timeout = 10000) {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout, maximumAge: 60000 }
    );
  });
}

// ---------- nearby ----------
const PLACE_RULES = [
  [/petrol|पेट्रोल|pump|पंप|cng|diesel|डीज़ल|डीजल/i, 'petrol pump', 'पेट्रोल पंप'],
  [/hospital|aspat|अस्पताल|doctor|डॉक्टर|clinic|medical|मेडिकल/i, 'hospital', 'अस्पताल'],
  [/puncture|पंक्चर|mechanic|मैकेनिक|garage|गैराज|repair/i, 'puncture repair shop', 'पंक्चर की दुकान'],
  [/atm|एटीएम/i, 'ATM', 'एटीएम'],
];

async function openNearby(text) {
  const rule = PLACE_RULES.find(([re]) => re.test(text)) || [null, 'petrol pump', 'पेट्रोल पंप'];
  const [, enPlace, hiPlace] = rule;
  setStatus(say(`पास का ${hiPlace} ढूँढ रहे हैं…`, `Finding the nearest ${enPlace}…`));
  const pos = await getPosition(8000);
  const q = encodeURIComponent(enPlace);
  const url = pos
    ? `https://www.google.com/maps/search/${q}/@${pos.lat},${pos.lng},15z`
    : `https://www.google.com/maps/search/${q}+near+me`;
  talk(say(`पास का ${hiPlace} मैप में खोल रहे हैं।`, `Opening the nearest ${enPlace} in Maps.`));
  const win = window.open(url, '_blank', 'noopener');
  if (!win) {
    const a = document.createElement('a');
    a.href = url; a.target = '_blank'; a.rel = 'noopener';
    a.textContent = say(`मैप खोलें: ${hiPlace}`, `Open Maps: ${enPlace}`);
    toast(a, 8000);
  }
}

// ---------- SOS ----------
$('sos-btn').addEventListener('click', startSOS);

function startSOS() {
  clearInterval(state.sosTimer);
  if (!state.settings.contactPhone) {
    toast('पहले इमरजेंसी नंबर डालें · Add an emergency contact first');
    fillSetup(); show('setup');
    return;
  }
  let n = 10;
  $('sos-count').textContent = n;
  $('sos-cancel').hidden = false;
  $('sos-actions').hidden = true;
  $('sos-ring').hidden = false;
  $('sos-msg').innerHTML = `10 सेकंड में लोकेशन भेजी जाएगी<br><span>Sending your location to ${escapeHtml(state.settings.contactName || state.settings.contactPhone)} in 10 seconds</span>`;
  show('sos');
  talk(say('SOS। दस सेकंड में आपकी लोकेशन भेजी जाएगी। रोकने के लिए रद्द दबाएँ।', 'SOS. Sending your location in 10 seconds. Tap cancel to stop.'));
  if (navigator.vibrate) navigator.vibrate([300, 200, 300]);
  state.sosTimer = setInterval(() => {
    n -= 1;
    $('sos-count').textContent = Math.max(n, 0);
    if (navigator.vibrate) navigator.vibrate(120);
    if (n <= 0) { clearInterval(state.sosTimer); fireSOS(); }
  }, 1000);
}

async function fireSOS() {
  $('sos-cancel').hidden = true;
  $('sos-ring').hidden = true;
  $('sos-msg').innerHTML = 'लोकेशन ले रहे हैं…<br><span>Getting your location…</span>';
  const pos = await getPosition(10000);
  const name = state.settings.name || 'Rider';
  const where = pos
    ? `Location: https://maps.google.com/?q=${pos.lat},${pos.lng} (${pos.lat}, ${pos.lng})`
    : 'Location not available. Please call me.';
  const body = `VELOCE SOS: ${name} needs help. ${where}`;
  const phone = state.settings.contactPhone;
  const smsHref = `sms:${phone}?&body=${encodeURIComponent(body)}`;
  $('sos-sms').href = smsHref;
  $('sos-call').href = `tel:${phone}`;
  $('sos-actions').hidden = false;
  $('sos-msg').innerHTML = pos
    ? 'SMS तैयार है — भेजें दबाएँ<br><span>Your SOS message with location is ready. Tap Send.</span>'
    : 'लोकेशन नहीं मिली — कॉल करें<br><span>Location unavailable. Call your contact.</span>';
  talk(say('SOS संदेश तैयार है। भेजें दबाएँ, या कॉल करें।', 'SOS message is ready. Tap send, or call.'));
  try { window.location.href = smsHref; } catch { /* buttons remain */ }
}

function endSOS() {
  clearInterval(state.sosTimer);
  show('home');
  refresh();
}
$('sos-cancel').addEventListener('click', () => { endSOS(); talk(say('SOS रद्द किया।', 'SOS cancelled.')); });
$('sos-safe').addEventListener('click', endSOS);

// ---------- receipt ----------
$('receipt-btn').addEventListener('click', openReceipt);
$('receipt-back').addEventListener('click', () => show('home'));

async function openReceipt() {
  const d = await getToday();
  const s = state.settings;
  const today = new Date();
  $('r-name').textContent = s.name || '—';
  $('r-date').textContent = today.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  $('r-plat').textContent = (s.platforms || []).join(', ') || '—';
  $('r-no').textContent = `VL-${today.toISOString().slice(0, 10).replace(/-/g, '')}-${String(d.entries.length).padStart(3, '0')}`;
  const tb = $('r-rows');
  tb.innerHTML = '';
  if (!d.entries.length) {
    tb.innerHTML = '<tr><td colspan="3" style="text-align:center;color:#5B6470">No entries today</td></tr>';
  }
  for (const e of d.entries) {
    const tr = document.createElement('tr');
    const time = new Date(e.ts).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    const desc = e.type === 'earning' ? `${e.platform || 'Earning'} · ${CATEGORY[e.category]?.[1] || e.category}` : `${CATEGORY[e.category]?.[1] || e.category}`;
    tr.innerHTML = '<td></td><td></td><td class="num"></td>';
    tr.children[0].textContent = time;
    tr.children[1].textContent = desc;
    tr.children[2].textContent = (e.type === 'earning' ? '+' : '−') + e.amount;
    tr.children[2].className = 'num ' + (e.type === 'earning' ? 'plus' : 'minus');
    tb.append(tr);
  }
  $('r-earn').textContent = rupees(d.earnings);
  $('r-spend').textContent = rupees(d.expenses);
  $('r-net').textContent = rupees(d.net);
  $('r-trips').textContent = d.trips;
  state.receiptText =
    `Veloce Daily Income Receipt\nRider: ${s.name || '-'}\nDate: ${$('r-date').textContent}\n` +
    `Trips: ${d.trips}\nEarned: ${rupees(d.earnings)}\nSpent: ${rupees(d.expenses)}\nNet: ${rupees(d.net)}\n` +
    `Receipt no. ${$('r-no').textContent}`;
  show('receipt');
}

$('r-print').addEventListener('click', () => window.print());
$('r-share').addEventListener('click', async () => {
  const text = state.receiptText || '';
  try {
    if (navigator.share) await navigator.share({ title: 'Veloce receipt', text });
    else { await navigator.clipboard.writeText(text); toast('कॉपी हो गया · Copied'); }
  } catch { /* user closed share sheet */ }
});

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

boot();
