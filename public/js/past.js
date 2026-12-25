// Past deliveries: every finished delivery or ride with its date, time and the money earned.
// Reads the entries already saved on this phone, so it works offline and needs nothing new from the server.
import { getRange } from './storage.js';

// [home, nearby, speak, past (toolbar), settings, earnings, deliveries, page title, 7 days, 30 days, all,
//  today, yesterday, {n} trips, nothing yet, ride, delivery, show more, spoken "{n} trips, {a}", today {n} trips]
const P = {
  'en-IN': ['Home', 'Nearby', 'Speak', 'Past', 'Settings', 'Earnings', 'Deliveries', 'Past deliveries', '7 days', '30 days', 'All', 'Today', 'Yesterday', '{n} trips', 'No finished deliveries here yet', 'Ride', 'Delivery', 'Show more', 'In the last 7 days you finished {n} trips and earned {a}', 'today · {n} trips'],
  'hi-IN': ['होम', 'आसपास', 'बोलिए', 'पिछली', 'सेटिंग', 'कमाई', 'डिलीवरी', 'पिछली डिलीवरी', '7 दिन', '30 दिन', 'सभी', 'आज', 'कल', '{n} ट्रिप', 'अभी कोई पूरी डिलीवरी नहीं है', 'राइड', 'डिलीवरी', 'और देखें', 'पिछले 7 दिनों में आपने {n} ट्रिप पूरी कीं और {a} कमाए', 'आज · {n} ट्रिप'],
  'mr-IN': ['होम', 'जवळपास', 'बोला', 'मागील', 'सेटिंग', 'कमाई', 'डिलिव्हरी', 'मागील डिलिव्हरी', '7 दिवस', '30 दिवस', 'सर्व', 'आज', 'काल', '{n} ट्रिप', 'अजून पूर्ण झालेली डिलिव्हरी नाही', 'राइड', 'डिलिव्हरी', 'आणखी पाहा', 'मागील 7 दिवसांत तुम्ही {n} ट्रिप पूर्ण केल्या आणि {a} कमावले', 'आज · {n} ट्रिप'],
  'bn-IN': ['হোম', 'কাছাকাছি', 'বলুন', 'আগের', 'সেটিংস', 'আয়', 'ডেলিভারি', 'আগের ডেলিভারি', '7 দিন', '30 দিন', 'সব', 'আজ', 'গতকাল', '{n}টি ট্রিপ', 'এখনও কোনো ডেলিভারি শেষ হয়নি', 'রাইড', 'ডেলিভারি', 'আরও দেখুন', 'গত 7 দিনে আপনি {n}টি ট্রিপ শেষ করে {a} আয় করেছেন', 'আজ · {n}টি ট্রিপ'],
  'ta-IN': ['முகப்பு', 'அருகில்', 'பேசு', 'முந்தைய', 'அமைப்பு', 'வருமானம்', 'டெலிவரி', 'முந்தைய டெலிவரிகள்', '7 நாட்கள்', '30 நாட்கள்', 'அனைத்தும்', 'இன்று', 'நேற்று', '{n} பயணங்கள்', 'முடிந்த டெலிவரிகள் இன்னும் இல்லை', 'சவாரி', 'டெலிவரி', 'மேலும் பார்', 'கடந்த 7 நாட்களில் {n} பயணங்களை முடித்து {a} சம்பாதித்தீர்கள்', 'இன்று · {n} பயணங்கள்'],
  'te-IN': ['హోమ్', 'దగ్గర్లో', 'మాట్లాడు', 'గత', 'సెట్టింగ్', 'సంపాదన', 'డెలివరీలు', 'గత డెలివరీలు', '7 రోజులు', '30 రోజులు', 'అన్నీ', 'ఈరోజు', 'నిన్న', '{n} ట్రిప్పులు', 'పూర్తయిన డెలివరీలు ఇంకా లేవు', 'రైడ్', 'డెలివరీ', 'మరిన్ని చూడండి', 'గత 7 రోజుల్లో మీరు {n} ట్రిప్పులు పూర్తి చేసి {a} సంపాదించారు', 'ఈరోజు · {n} ట్రిప్పులు'],
  'kn-IN': ['ಹೋಮ್', 'ಹತ್ತಿರ', 'ಮಾತನಾಡಿ', 'ಹಿಂದಿನ', 'ಸೆಟ್ಟಿಂಗ್', 'ಗಳಿಕೆ', 'ಡೆಲಿವರಿ', 'ಹಿಂದಿನ ಡೆಲಿವರಿಗಳು', '7 ದಿನ', '30 ದಿನ', 'ಎಲ್ಲಾ', 'ಇಂದು', 'ನಿನ್ನೆ', '{n} ಟ್ರಿಪ್‌ಗಳು', 'ಮುಗಿದ ಡೆಲಿವರಿಗಳು ಇನ್ನೂ ಇಲ್ಲ', 'ರೈಡ್', 'ಡೆಲಿವರಿ', 'ಇನ್ನಷ್ಟು ನೋಡಿ', 'ಕಳೆದ 7 ದಿನಗಳಲ್ಲಿ ನೀವು {n} ಟ್ರಿಪ್ ಮುಗಿಸಿ {a} ಗಳಿಸಿದ್ದೀರಿ', 'ಇಂದು · {n} ಟ್ರಿಪ್‌ಗಳು'],
  'ml-IN': ['ഹോം', 'അടുത്ത്', 'പറയൂ', 'പഴയവ', 'സെറ്റിംഗ്', 'വരുമാനം', 'ഡെലിവറി', 'കഴിഞ്ഞ ഡെലിവറികൾ', '7 ദിവസം', '30 ദിവസം', 'എല്ലാം', 'ഇന്ന്', 'ഇന്നലെ', '{n} ട്രിപ്പുകൾ', 'പൂർത്തിയായ ഡെലിവറികൾ ഇതുവരെ ഇല്ല', 'റൈഡ്', 'ഡെലിവറി', 'കൂടുതൽ കാണുക', 'കഴിഞ്ഞ 7 ദിവസത്തിൽ നിങ്ങൾ {n} ട്രിപ്പുകൾ പൂർത്തിയാക്കി {a} സമ്പാദിച്ചു', 'ഇന്ന് · {n} ട്രിപ്പുകൾ'],
  'gu-IN': ['હોમ', 'નજીકમાં', 'બોલો', 'પાછલી', 'સેટિંગ', 'કમાણી', 'ડિલિવરી', 'પાછલી ડિલિવરી', '7 દિવસ', '30 દિવસ', 'બધી', 'આજે', 'ગઈકાલે', '{n} ટ્રિપ', 'હજુ કોઈ પૂરી થયેલી ડિલિવરી નથી', 'રાઇડ', 'ડિલિવરી', 'વધુ જુઓ', 'છેલ્લા 7 દિવસમાં તમે {n} ટ્રિપ પૂરી કરી અને {a} કમાયા', 'આજે · {n} ટ્રિપ'],
  'pa-IN': ['ਹੋਮ', 'ਨੇੜੇ', 'ਬੋਲੋ', 'ਪਿਛਲੀਆਂ', 'ਸੈਟਿੰਗ', 'ਕਮਾਈ', 'ਡਿਲੀਵਰੀ', 'ਪਿਛਲੀਆਂ ਡਿਲੀਵਰੀਆਂ', '7 ਦਿਨ', '30 ਦਿਨ', 'ਸਾਰੀਆਂ', 'ਅੱਜ', 'ਕੱਲ੍ਹ', '{n} ਟ੍ਰਿਪ', 'ਹਾਲੇ ਕੋਈ ਪੂਰੀ ਹੋਈ ਡਿਲੀਵਰੀ ਨਹੀਂ', 'ਰਾਈਡ', 'ਡਿਲੀਵਰੀ', 'ਹੋਰ ਵੇਖੋ', 'ਪਿਛਲੇ 7 ਦਿਨਾਂ ਵਿੱਚ ਤੁਸੀਂ {n} ਟ੍ਰਿਪ ਪੂਰੇ ਕੀਤੇ ਅਤੇ {a} ਕਮਾਏ', 'ਅੱਜ · {n} ਟ੍ਰਿਪ'],
};
// Month names are kept here because some phones have no date words for Punjabi and others (they print "M12").
const M = {
  'en-IN': 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec', 'hi-IN': 'जन फ़र मार्च अप्रैल मई जून जुल अग सित अक्टू नव दिस',
  'mr-IN': 'जाने फेब्रु मार्च एप्रि मे जून जुलै ऑग सप्टें ऑक्टो नोव्हें डिसें', 'bn-IN': 'জানু ফেব মার্চ এপ্রিল মে জুন জুলাই আগস্ট সেপ্টে অক্টো নভে ডিসে',
  'ta-IN': 'ஜன பிப் மார் ஏப் மே ஜூன் ஜூலை ஆக செப் அக் நவ டிச', 'te-IN': 'జన ఫిబ్ర మార్చి ఏప్రి మే జూన్ జులై ఆగ సెప్టెం అక్టో నవం డిసెం',
  'kn-IN': 'ಜನ ಫೆಬ್ರ ಮಾರ್ಚ್ ಏಪ್ರಿ ಮೇ ಜೂನ್ ಜುಲೈ ಆಗ ಸೆಪ್ಟೆಂ ಅಕ್ಟೋ ನವೆಂ ಡಿಸೆಂ', 'ml-IN': 'ജനു ഫെബ്രു മാർ ഏപ്രി മേയ് ജൂൺ ജൂലൈ ഓഗ സെപ്റ്റം ഒക്ടോ നവം ഡിസം',
  'gu-IN': 'જાન્યુ ફેબ્રુ માર્ચ એપ્રિલ મે જૂન જુલાઈ ઑગસ્ટ સપ્ટે ઑક્ટો નવે ડિસે', 'pa-IN': 'ਜਨ ਫ਼ਰ ਮਾਰਚ ਅਪ੍ਰੈ ਮਈ ਜੂਨ ਜੁਲਾ ਅਗ ਸਤੰ ਅਕਤੂ ਨਵੰ ਦਸੰ',
};
export const dayMonth = (lang, d) => `${d.getDate()} ${(M[lang] || M['en-IN']).split(' ')[d.getMonth()]}`;
export const PAST_LANGS = Object.keys(P);
export const pastT = (lang, i, v = {}) => (P[lang] || P['en-IN'])[i].replace(/\{(\w)\}/g, (_, k) => v[k] ?? '');

// "past deliveries", "पिछली डिलीवरी", "കഴിഞ്ഞ ഡെലിവറി"… (the caller also checks for a delivery or ride word)
export const PAST_WORDS = /\bpast\b|\bprevious\b|\bcompleted\b|\bfinished\b|\bold\b|पिछल|पुरान|मागील|जुन्या|আগের|পুরনো|முந்தைய|பழைய|గత |పాత |ಹಿಂದಿನ|ಹಳೆಯ|കഴിഞ്ഞ|പഴയ|પાછલ|જૂની|ਪਿਛਲ|ਪੁਰਾਣ/i;

// Saved entries -> finished trips only, newest day first, newest trip first inside each day.
export function groupTrips(entries) {
  const days = new Map();
  for (const e of entries) {
    if (e.deleted || e.type !== 'earning' || (e.category !== 'order' && e.category !== 'ride')) continue;
    if (!days.has(e.day)) days.set(e.day, { day: e.day, total: 0, trips: [] });
    const d = days.get(e.day);
    d.total += e.amount; d.trips.push(e);
  }
  const out = [...days.values()].sort((a, b) => b.day.localeCompare(a.day));
  out.forEach((d) => d.trips.sort((a, b) => b.ts.localeCompare(a.ts)));
  return out;
}
export const tripTotals = (days) => days.reduce((t, d) => ({ n: t.n + d.trips.length, money: t.money + d.total }), { n: 0, money: 0 });

const DAYS_PER_PAGE = 10;
const inr = (n) => '₹' + Math.round(n).toLocaleString('en-IN');
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

let seq = 0;
// Draws the page and returns { n, money } for the chosen number of days.
export async function renderPast(root, { lang = 'en-IN', days = 7 } = {}) {
  const my = ++seq;
  const t = (i, v) => pastT(lang, i, v);
  let groups = [];
  try { groups = groupTrips(await getRange(days)); } catch { /* storage unavailable */ }
  const sum = tripTotals(groups);
  if (my !== seq) return sum; // a newer tab tap won
  root.innerHTML = '';

  const tabs = el('div', 'pd-tabs');
  [[7, 8], [30, 9], [3650, 10]].forEach(([n, label]) => {
    const b = el('button', n === days ? 'on' : '', t(label)); b.type = 'button'; b.setAttribute('aria-pressed', String(n === days));
    b.addEventListener('click', () => renderPast(root, { lang, days: n }));
    tabs.append(b);
  });
  const head = el('div', 'pd-sum');
  head.append(el('b', '', inr(sum.money)), el('span', '', t(13, { n: sum.n })));
  root.append(tabs, head);
  if (!groups.length) { root.append(el('p', 'pd-none', t(14))); return sum; }

  const now = new Date();
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const road = el('ol', 'pd-road');
  const more = el('button', 'pd-more', t(17)); more.type = 'button';
  let shown = 0;
  const addDays = () => {
    groups.slice(shown, shown + DAYS_PER_PAGE).forEach((g) => {
      const [y, m, d] = g.day.split('-').map(Number);
      const date = new Date(y, m - 1, d);
      const li = el('li', 'pd-day');
      const h = el('h2', 'pd-date');
      const full = dayMonth(lang, date) + (y !== now.getFullYear() ? ` ${y}` : '');
      const named = g.day === today ? t(11) : g.day === yesterday ? t(12) : '';
      h.append(el('i', '', String(d)), el('span', '', named ? `${named}, ${full}` : full), el('b', '', inr(g.total)));
      const ul = el('ul', 'pd-trips');
      g.trips.forEach((e) => {
        const row = el('li');
        const kind = t(e.category === 'ride' ? 15 : 16);
        const app = e.platform ? e.platform.charAt(0).toUpperCase() + e.platform.slice(1) : '';
        const time = new Date(e.ts).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
        const what = el('div');
        what.append(el('strong', '', e.place || app || kind), el('small', '', [time, e.place ? app || kind : ''].filter(Boolean).join(' · ')));
        row.append(what, el('b', '', inr(e.amount)));
        ul.append(row);
      });
      li.append(h, ul); road.append(li);
    });
    shown += DAYS_PER_PAGE;
    more.hidden = shown >= groups.length;
  };
  more.addEventListener('click', addDays);
  addDays();
  root.append(road, more);
  return sum;
}
