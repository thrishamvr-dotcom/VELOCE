// Veloce "Ask anything": questions the simple rules don't understand go to the server's /api/ask (Sarvam).
// Sarvam says WHAT the rider wants ("hotel within 50 km", "petrol pump near Kozhikode", "is a helmet compulsory?");
// the app itself looks places up on OpenStreetMap, so names and distances are always real, never invented.
// No server (GitHub Pages), no key, offline, limit reached: the rider hears a polite line, nothing breaks.

import { KINDS, kindName, nT, getPosition, geocode, findPlaces, haversine, sayDist, speakDist, mapsLink } from './nearby.js';

// [0 one moment, 1 can't answer now, 2 {k} near {p}: {n}, {d} from you, 3 {k} near {p}: {n}, 4 no {k} near {p}, 5 thinking]
const A = {
  'en-IN': ['One moment…', 'Sorry, I can’t answer that right now. You can ask for petrol pumps, hospitals, ATMs or your earnings', '{k} near {p}: {n}, {d} from you', '{k} near {p}: {n}', 'No {k} found near {p}', 'Thinking…'],
  'hi-IN': ['एक पल…', 'माफ़ कीजिए, अभी इसका जवाब नहीं दे सकते। आप पेट्रोल पंप, अस्पताल, एटीएम या अपनी कमाई पूछ सकते हैं', '{p} के पास {k}: {n}, आपसे {d} दूर', '{p} के पास {k}: {n}', '{p} के पास कोई {k} नहीं मिला', 'सोच रहे हैं…'],
  'mr-IN': ['एक क्षण…', 'माफ करा, आत्ता याचे उत्तर देता येत नाही. तुम्ही पेट्रोल पंप, रुग्णालय, एटीएम किंवा तुमची कमाई विचारू शकता', '{p} जवळ {k}: {n}, तुमच्यापासून {d} दूर', '{p} जवळ {k}: {n}', '{p} जवळ {k} सापडले नाही', 'विचार करत आहे…'],
  'bn-IN': ['এক মুহূর্ত…', 'দুঃখিত, এখন এর উত্তর দিতে পারছি না। আপনি পেট্রোল পাম্প, হাসপাতাল, এটিএম বা আপনার আয় জিজ্ঞেস করতে পারেন', '{p}-এর কাছে {k}: {n}, আপনার থেকে {d} দূরে', '{p}-এর কাছে {k}: {n}', '{p}-এর কাছে কোনো {k} পাওয়া যায়নি', 'ভাবছি…'],
  'ta-IN': ['ஒரு நிமிடம்…', 'மன்னிக்கவும், இப்போது இதற்குப் பதில் சொல்ல முடியவில்லை. பெட்ரோல் பங்க், மருத்துவமனை, ஏடிஎம் அல்லது உங்கள் வருமானம் பற்றிக் கேட்கலாம்', '{p} அருகில் {k}: {n}, உங்களிடமிருந்து {d} தூரத்தில்', '{p} அருகில் {k}: {n}', '{p} அருகில் {k} இல்லை', 'யோசிக்கிறேன்…'],
  'te-IN': ['ఒక్క క్షణం…', 'క్షమించండి, ఇప్పుడు దీనికి జవాబు ఇవ్వలేను. పెట్రోల్ బంక్, ఆసుపత్రి, ఏటీఎం లేదా మీ సంపాదన గురించి అడగవచ్చు', '{p} దగ్గర {k}: {n}, మీ నుండి {d} దూరంలో', '{p} దగ్గర {k}: {n}', '{p} దగ్గర {k} దొరకలేదు', 'ఆలోచిస్తున్నాను…'],
  'kn-IN': ['ಒಂದು ಕ್ಷಣ…', 'ಕ್ಷಮಿಸಿ, ಈಗ ಇದಕ್ಕೆ ಉತ್ತರ ನೀಡಲಾಗುತ್ತಿಲ್ಲ. ಪೆಟ್ರೋಲ್ ಬಂಕ್, ಆಸ್ಪತ್ರೆ, ಎಟಿಎಂ ಅಥವಾ ನಿಮ್ಮ ಗಳಿಕೆಯ ಬಗ್ಗೆ ಕೇಳಬಹುದು', '{p} ಹತ್ತಿರ {k}: {n}, ನಿಮ್ಮಿಂದ {d} ದೂರ', '{p} ಹತ್ತಿರ {k}: {n}', '{p} ಹತ್ತಿರ {k} ಸಿಗಲಿಲ್ಲ', 'ಯೋಚಿಸುತ್ತಿದ್ದೇನೆ…'],
  'ml-IN': ['ഒരു നിമിഷം…', 'ക്ഷമിക്കണം, ഇപ്പോൾ ഇതിന് മറുപടി നൽകാനാവില്ല. പെട്രോൾ പമ്പ്, ആശുപത്രി, എടിഎം അല്ലെങ്കിൽ നിങ്ങളുടെ വരുമാനം ചോദിക്കാം', '{p}-ന് അടുത്ത് {k}: {n}, നിങ്ങളിൽ നിന്ന് {d} അകലെ', '{p}-ന് അടുത്ത് {k}: {n}', '{p}-ന് അടുത്ത് {k} കണ്ടെത്തിയില്ല', 'ആലോചിക്കുന്നു…'],
  'gu-IN': ['એક ક્ષણ…', 'માફ કરશો, અત્યારે આનો જવાબ આપી શકતા નથી. તમે પેટ્રોલ પંપ, હોસ્પિટલ, એટીએમ કે તમારી કમાણી પૂછી શકો છો', '{p} નજીક {k}: {n}, તમારાથી {d} દૂર', '{p} નજીક {k}: {n}', '{p} નજીક કોઈ {k} મળ્યું નહીં', 'વિચારી રહ્યા છીએ…'],
  'pa-IN': ['ਇੱਕ ਪਲ…', 'ਮਾਫ਼ ਕਰਨਾ, ਹੁਣ ਇਸਦਾ ਜਵਾਬ ਨਹੀਂ ਦੇ ਸਕਦੇ। ਤੁਸੀਂ ਪੈਟਰੋਲ ਪੰਪ, ਹਸਪਤਾਲ, ਏਟੀਐਮ ਜਾਂ ਆਪਣੀ ਕਮਾਈ ਪੁੱਛ ਸਕਦੇ ਹੋ', '{p} ਨੇੜੇ {k}: {n}, ਤੁਹਾਡੇ ਤੋਂ {d} ਦੂਰ', '{p} ਨੇੜੇ {k}: {n}', '{p} ਨੇੜੇ ਕੋਈ {k} ਨਹੀਂ ਮਿਲਿਆ', 'ਸੋਚ ਰਹੇ ਹਾਂ…'],
};
// Extra place types Sarvam can ask for, in this order (last = any other place)
const MORE = ['hotel', 'food', 'tea', 'pharmacy', 'parking', 'ev_charging', 'mechanic', 'other'];
const K2 = {
  'en-IN': ['hotel', 'restaurant', 'tea shop', 'medical shop', 'parking', 'EV charging station', 'mechanic', 'place'],
  'hi-IN': ['होटल', 'खाने की जगह', 'चाय की दुकान', 'मेडिकल स्टोर', 'पार्किंग', 'ईवी चार्जिंग स्टेशन', 'मैकेनिक', 'जगह'],
  'mr-IN': ['हॉटेल', 'जेवणाचे ठिकाण', 'चहाची टपरी', 'मेडिकल दुकान', 'पार्किंग', 'ईव्ही चार्जिंग स्टेशन', 'मेकॅनिक', 'ठिकाण'],
  'bn-IN': ['হোটেল', 'খাবারের দোকান', 'চায়ের দোকান', 'ওষুধের দোকান', 'পার্কিং', 'ইভি চার্জিং স্টেশন', 'মেকানিক', 'জায়গা'],
  'ta-IN': ['ஹோட்டல்', 'உணவகம்', 'டீ கடை', 'மருந்துக் கடை', 'பார்க்கிங்', 'இவி சார்ஜிங் நிலையம்', 'மெக்கானிக்', 'இடம்'],
  'te-IN': ['హోటల్', 'భోజనశాల', 'టీ కొట్టు', 'మందుల షాపు', 'పార్కింగ్', 'ఈవీ ఛార్జింగ్ స్టేషన్', 'మెకానిక్', 'స్థలం'],
  'kn-IN': ['ಹೋಟೆಲ್', 'ಊಟದ ಹೋಟೆಲ್', 'ಟೀ ಅಂಗಡಿ', 'ಔಷಧಿ ಅಂಗಡಿ', 'ಪಾರ್ಕಿಂಗ್', 'ಇವಿ ಚಾರ್ಜಿಂಗ್ ಸ್ಟೇಷನ್', 'ಮೆಕ್ಯಾನಿಕ್', 'ಸ್ಥಳ'],
  'ml-IN': ['ഹോട്ടൽ', 'ഭക്ഷണശാല', 'ചായക്കട', 'മെഡിക്കൽ ഷോപ്പ്', 'പാർക്കിംഗ്', 'ഇവി ചാർജിംഗ് സ്റ്റേഷൻ', 'മെക്കാനിക്', 'സ്ഥലം'],
  'gu-IN': ['હોટેલ', 'જમવાની જગ્યા', 'ચાની કીટલી', 'મેડિકલ સ્ટોર', 'પાર્કિંગ', 'ઇવી ચાર્જિંગ સ્ટેશન', 'મિકેનિક', 'જગ્યા'],
  'pa-IN': ['ਹੋਟਲ', 'ਖਾਣੇ ਦੀ ਥਾਂ', 'ਚਾਹ ਦੀ ਦੁਕਾਨ', 'ਦਵਾਈਆਂ ਦੀ ਦੁਕਾਨ', 'ਪਾਰਕਿੰਗ', 'ਈਵੀ ਚਾਰਜਿੰਗ ਸਟੇਸ਼ਨ', 'ਮਕੈਨਿਕ', 'ਥਾਂ'],
};

const fill = (s, v) => String(s).replace(/\{(\w)\}/g, (_, k) => v[k] ?? '');
export const aT = (lang, i, v = {}) => fill((A[lang] || A['en-IN'])[i], v);
export function kindLabel(lang, kind) {
  if (KINDS.includes(kind)) return kindName(lang, kind);
  const i = MORE.indexOf(kind);
  return (K2[lang] || K2['en-IN'])[i >= 0 ? i : MORE.length - 1];
}

// Sounds like a question or a request (10 languages + English/Hinglish). Ride mode only asks Sarvam for these,
// so traffic noise and passers-by don't spend credits.
export const QUESTION = /\?|\b(where|what|which|when|how|why|who|is there|are there|any|nearest|near|within|find|show|tell|search|kahan|kaha|kidhar|kya|kaun|kab|kaise|kyun|kitna|kitni|batao|bata|dhundo|paas|milega)\b|km\b|कहाँ|कहां|किधर|क्या|कौन|कब|कैसे|क्यों|कितना|कितनी|बताओ|बताइए|ढूंढो|पास|मिलेगा|कुठे|काय|कसे|कधी|जवळ|কোথায়|কী|কি |কেমন|কখন|কাছে|এখানে|எங்கே|என்ன|எப்படி|எப்போது|ஏன்|அருகில்|அருகே|ఎక్కడ|ఏమిటి|ఏంటి|ఎలా|ఎప్పుడు|ఎందుకు|దగ్గర|ಎಲ್ಲಿ|ಏನು|ಹೇಗೆ|ಯಾವಾಗ|ಯಾಕೆ|ಹತ್ತಿರ|എവിടെ|എന്ത്|എങ്ങനെ|എപ്പോൾ|എന്തുകൊണ്ട്|അടുത്ത്|അടുത്തുള്ള|ഉണ്ടോ|പറയൂ|ક્યાં|શું|કેવી|ક્યારે|કેમ|નજીક|ਕਿੱਥੇ|ਕੀ|ਕਿਵੇਂ|ਕਦੋਂ|ਕਿਉਂ|ਨੇੜੇ|किलोमीटर|কিলোমিটার|கிலோமீட்டர்|కిలోమీటర్|ಕಿಲೋಮೀಟರ್|കിലോമീറ്റർ|કિલોમીટર|ਕਿਲੋਮੀਟਰ/i;
// "when I reach X", "within 50 km", "on the way": a place question the simple nearby rules would answer wrongly
// (they always search around the rider), so Sarvam gets it first.
export const PLACE_CUE = /reach|when i get|on the way|within|\d+\s*(km|kilo)|पहुँच|पहुंच|पोहोच|পৌঁছ|சேர்ந்த|சென்றதும்|போனதும்|చేరు|ತಲುಪ|എത്തുമ്പോൾ|എത്തിയാൽ|ലെത്തുമ്പോൾ|પહોંચ|ਪਹੁੰਚ|किलोमीटर|কিলোমিটার|கிலோமீட்டர்|కిలోమీటర్|ಕಿಲೋಮೀಟರ್|കിലോമീറ്റർ|કિલોમીટર|ਕਿਲੋਮੀਟਰ|के अंदर|ഉള്ളിൽ/i;

const apiUrl = (p) => new URL(`./api/${p}`, document.baseURI).href;

// POST /api/ask. Always resolves: {ok:true, ...} or {ok:false, reason}. reason "no_server" = no backend (GitHub Pages).
export async function callAsk(q, lang, ctx = {}) {
  if (navigator.onLine === false) return { ok: false, reason: 'offline' };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 11000);
  try {
    const r = await fetch(apiUrl('ask'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
      body: JSON.stringify({ q: String(q).slice(0, 300), lang, ctx }), signal: ctl.signal,
    });
    if (!r.ok) return { ok: false, reason: r.status === 404 || r.status === 405 ? 'no_server' : 'error' };
    const j = await r.json().catch(() => null);
    return j && typeof j === 'object' ? j : { ok: false, reason: 'no_server' };
  } catch (e) {
    return { ok: false, reason: e?.name === 'AbortError' ? 'error' : 'offline' };
  } finally { clearTimeout(timer); }
}

const quickPos = (ms = 4000) => Promise.race([getPosition().catch(() => null), new Promise((r) => setTimeout(() => r(null), ms))]);

// Ask Sarvam and act on the answer (speak it, or look the place up). ctx = { lang, talk, panel, el, rideTo, onThinking(bool) }
// Returns false when there is nothing to ask (no backend / no key / not understood), so the caller keeps its own reply.
export async function answerAsk(text, ctx) {
  const { lang, talk, panel, el, rideTo, onThinking = () => {} } = ctx;
  const show = (title, lines = [], link = null) => panel((p) => {
    p.append(el('h3', 'hm-ph', title));
    lines.forEach(([big, small]) => {
      const row = el('div', small ? 'nb-row' : 'nb-row top');
      row.append(el('b', '', big));
      if (small) row.append(el('span', '', small));
      p.append(row);
    });
    if (link) { const a = el('a', 'nb-dir', nT(lang, 9)); a.href = link; a.target = '_blank'; a.rel = 'noopener'; p.append(a); }
  });
  const say = async (m) => { show(m); await talk(m, lang); };

  onThinking(true);
  let fillerActive = false;
  let res;
  let here = null;
  try {
    // Grab any cached GPS fix fast (<=150ms) and fire /api/ask in parallel instead of waiting 1.5s.
    here = await quickPos(150);
    const actx = {};
    if (here) { actx.lat = +here.lat.toFixed(5); actx.lng = +here.lon.toFixed(5); }
    if (rideTo) actx.dest = rideTo;
    const pending = callAsk(text, lang, actx);
    // Only show/say "One moment…" if the answer isn't back quickly — and never block the real answer on it.
    const quick = await Promise.race([pending, new Promise((r) => setTimeout(() => r(null), 900))]);
    if (!quick) {
      fillerActive = true;
      show(aT(lang, 5));
      Promise.resolve(talk(aT(lang, 0), lang)).catch(() => {}).finally(() => { fillerActive = false; });
    }
    res = await pending;
  } finally { onThinking(false); }
  if (fillerActive) {
    // Real answer arrived: cut straight to it instead of waiting for filler speech to finish.
    try { globalThis.speechSynthesis?.cancel(); } catch { /* ignore */ }
  }

  if (!res.ok) {
    if (['no_server', 'no_key', 'bad_input'].includes(res.reason)) return false;
    await say(aT(lang, 1)); // limit reached, busy, offline, Sarvam error
    return true;
  }
  const reply = String(res.reply || '').trim();
  if (res.type === 'answer') { if (!reply) return false; await say(reply); return true; }
  if (res.type !== 'place') { if (!reply) return false; await say(reply); return true; }

  // A place: the app finds real ones itself
  const k = kindLabel(lang, res.kind);
  try {
    if (!here) here = await quickPos(8000);
    let center = here;
    let label = null;
    if (res.near === 'destination' && rideTo) label = rideTo;
    else if (res.near === 'place' && res.place) label = res.place;
    if (label) {
      center = await geocode(label, here);
      if (!center) { await say(nT(lang, 8, { p: label })); return true; }
    }
    if (!center) { await say(nT(lang, 6)); return true; } // "near me" but no GPS
    show(reply || nT(lang, 2));
    const list = await findPlaces({ kind: res.kind, query: res.query, center, radiusKm: res.radius_km });
    if (!list.length) { await say(label ? aT(lang, 4, { k, p: label }) : nT(lang, 4, { k })); return true; }
    const fromMe = (p) => (here ? haversine(here, p) : p.dist);
    const top = list[0];
    const name = top.name || k;
    show(label ? `${k} · ${label}` : k, list.slice(0, 3).map((p) => [p.name || k, sayDist(lang, fromMe(p))]), mapsLink(top));
    const line = !label
      ? nT(lang, 3, { k, n: name, d: speakDist(lang, top.dist) })
      : here ? aT(lang, 2, { k, p: label, n: name, d: speakDist(lang, fromMe(top)) }) : aT(lang, 3, { k, p: label, n: name });
    await talk(line, lang);
  } catch {
    await say(nT(lang, 5));
  }
  return true;
}
