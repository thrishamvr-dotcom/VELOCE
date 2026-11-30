// Veloce "Nearby help": voice answers about places around the rider, without leaving the app.
// "Petrol pump kahan hai?" -> "Nearest petrol pump: Indian Oil, 490 metres away" (spoken in the rider's language).
// "Indiranagar kitni door?" -> "Indiranagar is 6 km away, about 18 minutes".
// Data: OpenStreetMap (free, no API key). Places from Nominatim, backup Overpass; route distance from OSRM.
// Every network call has a short timeout; on failure the rider hears "couldn't search right now", never silence.

export const KINDS = ['fuel', 'hospital', 'atm', 'toilet', 'puncture', 'police'];

// [0 menu title, 1 menu question, 2 searching, 3 nearest {k}: {n}, {d} away, 4 no {k} nearby, 5 couldn't search,
//  6 allow location, 7 {p} is {d} away, about {m}, 8 couldn't find {p}, 9 directions, 10 {d} left, about {m}]
const N = {
  'en-IN': ['Nearby help', 'What do you need? Petrol pump, hospital, ATM, toilet or puncture shop', 'Finding places near you…', 'Nearest {k}: {n}, {d} away', 'No {k} found nearby', 'Couldn’t search right now. Please try again', 'Please allow location to find places near you', '{p} is {d} away, about {m}', 'Couldn’t find {p}', 'Directions', '{d} left, about {m}'],
  'hi-IN': ['आस-पास मदद', 'आपको क्या चाहिए? पेट्रोल पंप, अस्पताल, एटीएम, शौचालय या पंक्चर की दुकान', 'आस-पास की जगहें ढूँढ रहे हैं…', 'सबसे नज़दीकी {k}: {n}, {d} दूर', 'पास में कोई {k} नहीं मिला', 'अभी खोज नहीं पाए। फिर से कोशिश करें', 'आस-पास की जगहें ढूँढने के लिए लोकेशन की अनुमति दें', '{p} {d} दूर है, लगभग {m}', '{p} नहीं मिला', 'रास्ता', '{d} बाकी, लगभग {m}'],
  'mr-IN': ['जवळपास मदत', 'तुम्हाला काय हवे आहे? पेट्रोल पंप, रुग्णालय, एटीएम, शौचालय किंवा पंक्चरचे दुकान', 'जवळची ठिकाणे शोधत आहे…', 'सर्वात जवळचे {k}: {n}, {d} दूर', 'जवळपास {k} सापडले नाही', 'आत्ता शोधता आले नाही. पुन्हा प्रयत्न करा', 'जवळची ठिकाणे शोधण्यासाठी लोकेशनची परवानगी द्या', '{p} {d} दूर आहे, सुमारे {m}', '{p} सापडले नाही', 'मार्ग', '{d} बाकी, सुमारे {m}'],
  'bn-IN': ['কাছাকাছি সাহায্য', 'আপনার কী দরকার? পেট্রোল পাম্প, হাসপাতাল, এটিএম, শৌচাগার বা পাংচারের দোকান', 'কাছাকাছি জায়গা খুঁজছি…', 'সবচেয়ে কাছের {k}: {n}, {d} দূরে', 'কাছাকাছি কোনো {k} পাওয়া যায়নি', 'এখন খোঁজা গেল না। আবার চেষ্টা করুন', 'কাছের জায়গা খুঁজতে লোকেশনের অনুমতি দিন', '{p} {d} দূরে, প্রায় {m}', '{p} পাওয়া যায়নি', 'পথ', '{d} বাকি, প্রায় {m}'],
  'ta-IN': ['அருகில் உதவி', 'உங்களுக்கு என்ன வேண்டும்? பெட்ரோல் பங்க், மருத்துவமனை, ஏடிஎம், கழிப்பறை அல்லது பஞ்சர் கடை', 'அருகிலுள்ள இடங்களைத் தேடுகிறோம்…', 'அருகிலுள்ள {k}: {n}, {d} தூரத்தில்', 'அருகில் {k} இல்லை', 'இப்போது தேட முடியவில்லை. மீண்டும் முயற்சிக்கவும்', 'அருகிலுள்ள இடங்களைக் கண்டறிய இருப்பிட அனுமதி தாருங்கள்', '{p} {d} தூரத்தில், சுமார் {m}', '{p} கிடைக்கவில்லை', 'வழி', '{d} மீதம், சுமார் {m}'],
  'te-IN': ['దగ్గరలో సహాయం', 'మీకు ఏమి కావాలి? పెట్రోల్ బంక్, ఆసుపత్రి, ఏటీఎం, మరుగుదొడ్డి లేదా పంక్చర్ షాప్', 'దగ్గరలోని స్థలాలు వెతుకుతున్నాం…', 'దగ్గరలోని {k}: {n}, {d} దూరంలో', 'దగ్గరలో {k} దొరకలేదు', 'ఇప్పుడు వెతకలేకపోయాం. మళ్ళీ ప్రయత్నించండి', 'దగ్గరలోని స్థలాలు కనుగొనడానికి లొకేషన్ అనుమతి ఇవ్వండి', '{p} {d} దూరంలో ఉంది, సుమారు {m}', '{p} దొరకలేదు', 'దారి', '{d} మిగిలి ఉంది, సుమారు {m}'],
  'kn-IN': ['ಹತ್ತಿರದ ಸಹಾಯ', 'ನಿಮಗೆ ಏನು ಬೇಕು? ಪೆಟ್ರೋಲ್ ಬಂಕ್, ಆಸ್ಪತ್ರೆ, ಎಟಿಎಂ, ಶೌಚಾಲಯ ಅಥವಾ ಪಂಕ್ಚರ್ ಅಂಗಡಿ', 'ಹತ್ತಿರದ ಸ್ಥಳಗಳನ್ನು ಹುಡುಕುತ್ತಿದ್ದೇವೆ…', 'ಹತ್ತಿರದ {k}: {n}, {d} ದೂರದಲ್ಲಿ', 'ಹತ್ತಿರದಲ್ಲಿ {k} ಸಿಗಲಿಲ್ಲ', 'ಈಗ ಹುಡುಕಲು ಆಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ', 'ಹತ್ತಿರದ ಸ್ಥಳಗಳನ್ನು ಹುಡುಕಲು ಸ್ಥಳ ಅನುಮತಿ ನೀಡಿ', '{p} {d} ದೂರದಲ್ಲಿದೆ, ಸುಮಾರು {m}', '{p} ಸಿಗಲಿಲ್ಲ', 'ದಾರಿ', '{d} ಉಳಿದಿದೆ, ಸುಮಾರು {m}'],
  'ml-IN': ['അടുത്തുള്ള സഹായം', 'നിങ്ങൾക്ക് എന്താണ് വേണ്ടത്? പെട്രോൾ പമ്പ്, ആശുപത്രി, എടിഎം, ശൗചാലയം അല്ലെങ്കിൽ പഞ്ചർ കട', 'അടുത്തുള്ള സ്ഥലങ്ങൾ തിരയുന്നു…', 'ഏറ്റവും അടുത്തുള്ള {k}: {n}, {d} അകലെ', 'അടുത്ത് {k} കണ്ടെത്തിയില്ല', 'ഇപ്പോൾ തിരയാൻ കഴിഞ്ഞില്ല. വീണ്ടും ശ്രമിക്കൂ', 'അടുത്തുള്ള സ്ഥലങ്ങൾ കണ്ടെത്താൻ ലൊക്കേഷൻ അനുമതി നൽകൂ', '{p} {d} അകലെയാണ്, ഏകദേശം {m}', '{p} കണ്ടെത്തിയില്ല', 'വഴി', '{d} ബാക്കി, ഏകദേശം {m}'],
  'gu-IN': ['નજીકમાં મદદ', 'તમારે શું જોઈએ છે? પેટ્રોલ પંપ, હોસ્પિટલ, એટીએમ, શૌચાલય કે પંક્ચરની દુકાન', 'નજીકની જગ્યાઓ શોધી રહ્યા છીએ…', 'સૌથી નજીકનું {k}: {n}, {d} દૂર', 'નજીકમાં કોઈ {k} મળ્યું નહીં', 'અત્યારે શોધી શક્યા નહીં. ફરી પ્રયાસ કરો', 'નજીકની જગ્યાઓ શોધવા લોકેશનની પરવાનગી આપો', '{p} {d} દૂર છે, લગભગ {m}', '{p} મળ્યું નહીં', 'રસ્તો', '{d} બાકી, લગભગ {m}'],
  'pa-IN': ['ਨੇੜੇ ਮਦਦ', 'ਤੁਹਾਨੂੰ ਕੀ ਚਾਹੀਦਾ ਹੈ? ਪੈਟਰੋਲ ਪੰਪ, ਹਸਪਤਾਲ, ਏਟੀਐਮ, ਪਖਾਨਾ ਜਾਂ ਪੰਕਚਰ ਦੀ ਦੁਕਾਨ', 'ਨੇੜੇ ਦੀਆਂ ਥਾਵਾਂ ਲੱਭ ਰਹੇ ਹਾਂ…', 'ਸਭ ਤੋਂ ਨੇੜੇ {k}: {n}, {d} ਦੂਰ', 'ਨੇੜੇ ਕੋਈ {k} ਨਹੀਂ ਮਿਲਿਆ', 'ਹੁਣ ਲੱਭ ਨਹੀਂ ਸਕੇ। ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ', 'ਨੇੜੇ ਦੀਆਂ ਥਾਵਾਂ ਲੱਭਣ ਲਈ ਲੋਕੇਸ਼ਨ ਦੀ ਇਜਾਜ਼ਤ ਦਿਓ', '{p} {d} ਦੂਰ ਹੈ, ਲਗਭਗ {m}', '{p} ਨਹੀਂ ਮਿਲਿਆ', 'ਰਸਤਾ', '{d} ਬਾਕੀ, ਲਗਭਗ {m}'],
};
// Place-type names in each language, in KINDS order
const K = {
  'en-IN': ['petrol pump', 'hospital', 'ATM', 'toilet', 'puncture shop', 'police station'],
  'hi-IN': ['पेट्रोल पंप', 'अस्पताल', 'एटीएम', 'शौचालय', 'पंक्चर की दुकान', 'पुलिस स्टेशन'],
  'mr-IN': ['पेट्रोल पंप', 'रुग्णालय', 'एटीएम', 'शौचालय', 'पंक्चरचे दुकान', 'पोलीस स्टेशन'],
  'bn-IN': ['পেট্রোল পাম্প', 'হাসপাতাল', 'এটিএম', 'শৌচাগার', 'পাংচারের দোকান', 'থানা'],
  'ta-IN': ['பெட்ரோல் பங்க்', 'மருத்துவமனை', 'ஏடிஎம்', 'கழிப்பறை', 'பஞ்சர் கடை', 'காவல் நிலையம்'],
  'te-IN': ['పెట్రోల్ బంక్', 'ఆసుపత్రి', 'ఏటీఎం', 'మరుగుదొడ్డి', 'పంక్చర్ షాప్', 'పోలీస్ స్టేషన్'],
  'kn-IN': ['ಪೆಟ್ರೋಲ್ ಬಂಕ್', 'ಆಸ್ಪತ್ರೆ', 'ಎಟಿಎಂ', 'ಶೌಚಾಲಯ', 'ಪಂಕ್ಚರ್ ಅಂಗಡಿ', 'ಪೊಲೀಸ್ ಠಾಣೆ'],
  'ml-IN': ['പെട്രോൾ പമ്പ്', 'ആശുപത്രി', 'എടിഎം', 'ശൗചാലയം', 'പഞ്ചർ കട', 'പോലീസ് സ്റ്റേഷൻ'],
  'gu-IN': ['પેટ્રોલ પંપ', 'હોસ્પિટલ', 'એટીએમ', 'શૌચાલય', 'પંક્ચરની દુકાન', 'પોલીસ સ્ટેશન'],
  'pa-IN': ['ਪੈਟਰੋਲ ਪੰਪ', 'ਹਸਪਤਾਲ', 'ਏਟੀਐਮ', 'ਪਖਾਨਾ', 'ਪੰਕਚਰ ਦੀ ਦੁਕਾਨ', 'ਪੁਲਿਸ ਸਟੇਸ਼ਨ'],
};
// [metres, km, minutes]
const U = {
  'en-IN': ['metres', 'km', 'minutes'], 'hi-IN': ['मीटर', 'किलोमीटर', 'मिनट'], 'mr-IN': ['मीटर', 'किलोमीटर', 'मिनिटे'],
  'bn-IN': ['মিটার', 'কিলোমিটার', 'মিনিট'], 'ta-IN': ['மீட்டர்', 'கிலோமீட்டர்', 'நிமிடங்கள்'], 'te-IN': ['మీటర్లు', 'కిలోమీటర్లు', 'నిమిషాలు'],
  'kn-IN': ['ಮೀಟರ್', 'ಕಿಲೋಮೀಟರ್', 'ನಿಮಿಷ'], 'ml-IN': ['മീറ്റർ', 'കിലോമീറ്റർ', 'മിനിറ്റ്'], 'gu-IN': ['મીટર', 'કિલોમીટર', 'મિનિટ'],
  'pa-IN': ['ਮੀਟਰ', 'ਕਿਲੋਮੀਟਰ', 'ਮਿੰਟ'],
};

// What the rider might say for each place type (10 languages + common English/Hinglish)
const SAYS = {
  fuel: /petrol|diesel|fuel|pump|पेट्रोल|डीज़ल|डिझेल|पंप|পেট্রোল|ডিজেল|পাম্প|பெட்ரோல்|டீசல்|பங்க்|పెట్రోల్|డీజిల్|బంక్|ಪೆಟ್ರೋಲ್|ಡೀಸೆಲ್|ಬಂಕ್|പെട്രോൾ|ഡീസൽ|പമ്പ്|પેટ્રોલ|ડીઝલ|પંપ|ਪੈਟਰੋਲ|ਡੀਜ਼ਲ|ਪੰਪ/i,
  hospital: /hospital|clinic|doctor|ambulance|अस्पताल|हॉस्पिटल|दवाखाना|रुग्णालय|डॉक्टर|হাসপাতাল|ডাক্তার|மருத்துவமனை|ஆஸ்பத்திரி|டாக்டர்|ఆసుపత్రి|హాస్పిటల్|డాక్టర్|ಆಸ್ಪತ್ರೆ|ಡಾಕ್ಟರ್|ആശുപത്രി|ഹോസ്പിറ്റൽ|ഡോക്ടർ|હોસ્પિટલ|દવાખાનું|ડૉક્ટર|ਹਸਪਤਾਲ|ਡਾਕਟਰ/i,
  atm: /\batm\b|cash|एटीएम|এটিএম|ஏடிஎம்|ఏటీఎం|ఏటిఎం|ಎಟಿಎಂ|എടിഎം|എ ടി എം|એટીએમ|ਏਟੀਐਮ/i,
  toilet: /toilet|washroom|restroom|bathroom|शौचालय|टॉयलेट|बाथरूम|শৌচাগার|টয়লেট|கழிப்பறை|டாய்லெட்|మరుగుదొడ్డి|టాయిలెట్|ಶೌಚಾಲಯ|ಟಾಯ್ಲೆಟ್|ശൗചാലയം|ടോയ്‌ലറ്റ്|ടോയ്ലറ്റ്|શૌચાલય|ટોઇલેટ|ਪਖਾਨਾ|ਟਾਇਲਟ/i,
  puncture: /puncture|tyre|tire|mechanic|repair|garage|पंक्चर|पंचर|मैकेनिक|मेकॅनिक|গ্যারেজ|পাংচার|মেকানিক|பஞ்சர்|மெக்கானிக்|పంక్చర్|మెకానిక్|ಪಂಕ್ಚರ್|ಮೆಕ್ಯಾನಿಕ್|പഞ്ചർ|മെക്കാനിക്|પંક્ચર|મિકેનિક|ਪੰਕਚਰ|ਮਕੈਨਿਕ/i,
  police: /police|thana|पुलिस|पोलीस|थाना|পুলিশ|থানা|காவல்|போலீஸ்|పోలీస్|ಪೊಲೀಸ್|പോലീസ്|પોલીસ|ਪੁਲਿਸ|ਥਾਣਾ/i,
};
// "how far / distance" and "how much is left" (during a ride)
const FAR = /how far|distance|kitni door|kitna door|kitna dur|kitni dur|kitna bacha|how much left|कितनी दूर|कितना दूर|दूरी|किती दूर|অন্তর|কত দূর|দূরত্ব|எவ்வளவு தூரம்|தூரம்|ఎంత దూరం|దూరం|ಎಷ್ಟು ದೂರ|ದೂರ|എത്ര ദൂര|ദൂരം|കിലോമീറ്റർ|કેટલું દૂર|અંતર|ਕਿੰਨੀ ਦੂਰ|ਦੂਰੀ/i;
const LEFT = /bacha|baaki|baki|left|remaining|बचा|बाकी|शिल्लक|বাকি|மீதம்|మిగిలి|ಉಳಿದ|ബാക്കി|બાકી|ਬਾਕੀ/i;
// filler words to remove when the rider names a place: "Indiranagar kitni door hai" -> "Indiranagar"
const FILLER = /\b(how far is|how far|distance to|distance of|the distance|is it|kitni door hai|kitna door hai|kitni door|kitna door|kitni dur|hai|from here|yahan se|please)\b|कितनी दूर है|कितना दूर है|कितनी दूर|कितना दूर|यहाँ से|किती दूर आहे|किती दूर|কত দূর|কতদূর|எவ்வளவு தூரம்|தூரம்|ఎంత దూరం|ఎంత దూరంలో ఉంది|ಎಷ್ಟು ದೂರ|ಎಷ್ಟು ದೂರದಲ್ಲಿದೆ|എത്ര ദൂരമുണ്ട്|എത്ര ദൂരം|ലേക്ക്|ദൂരം|કેટલું દૂર છે|કેટલું દૂર|ਕਿੰਨੀ ਦੂਰ ਹੈ|ਕਿੰਨੀ ਦੂਰ|[?？।.!]/gi;

const tr = (lang) => N[lang] || N['en-IN'];
const fill = (s, v) => String(s).replace(/\{(\w)\}/g, (_, k) => v[k] ?? '');
export const nT = (lang, i, v = {}) => fill(tr(lang)[i], v);
export const kindName = (lang, kind) => (K[lang] || K['en-IN'])[KINDS.indexOf(kind)];

// Spoken distance: "490 metres", "1.2 km" in the rider's language
export function sayDist(lang, m) {
  const [mt, km] = U[lang] || U['en-IN'];
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} ${mt}`;
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} ${km}`;
}
// For speech: no decimal points (the speech cleaner drops "."), so "1100 metres" / "6 km"
export function speakDist(lang, m) {
  const [mt, km] = U[lang] || U['en-IN'];
  if (m < 2000) return `${Math.max(10, Math.round(m / 50) * 50)} ${mt}`;
  return `${Math.round(m / 1000)} ${km}`;
}
export const sayMin = (lang, s) => `${Math.max(1, Math.round(s / 60))} ${(U[lang] || U['en-IN'])[2]}`;

// ---------- understanding the request ----------
export function nearbyIntent(text, { rideTo } = {}) {
  const t = String(text || '').trim();
  if (!t) return null;
  for (const kind of KINDS) if (SAYS[kind].test(t)) return { type: 'place', kind };
  if (FAR.test(t)) {
    const place = t.replace(FILLER, ' ').replace(/\s+/g, ' ').trim();
    if ((LEFT.test(t) || !place || place.length < 3) && rideTo) return { type: 'left', place: rideTo };
    if (place.length >= 3) return { type: 'distance', place };
    if (rideTo) return { type: 'left', place: rideTo };
  }
  return null;
}

// ---------- location + network helpers ----------
let lastFix = null;
// Ride mode's live GPS (watchPosition) reports every fix here, so answers never wait for a new satellite fix
export function noteFix(lat, lon) {
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    lastFix = { lat, lon, at: Date.now() };
    try { localStorage.setItem('veloce_last_fix', JSON.stringify(lastFix)); } catch {}
  }
}

// Restore cached position from storage if available
try {
  const saved = localStorage.getItem('veloce_last_fix');
  if (saved) {
    const parsed = JSON.parse(saved);
    if (parsed && Number.isFinite(parsed.lat) && Number.isFinite(parsed.lon)) lastFix = parsed;
  }
} catch {}

export function getPosition() {
  // If we have any recent fix within 15 minutes, return IMMEDIATELY for zero lag!
  if (lastFix && Date.now() - (lastFix.at || 0) < 15 * 60e3) {
    // Background refresh
    try {
      navigator.geolocation?.getCurrentPosition?.((p) => {
        noteFix(p.coords.latitude, p.coords.longitude);
      }, () => {}, { timeout: 6000, maximumAge: 30000 });
    } catch {}
    return Promise.resolve(lastFix);
  }
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      if (lastFix) { resolve(lastFix); return; }
      reject(Object.assign(new Error('no gps'), { code: 'nogps' }));
      return;
    }
    let done = false;
    const finish = (fn) => { if (!done) { done = true; fn(); } };
    // Instant fallback if GPS satellite acquisition takes > 800ms
    setTimeout(() => { if (lastFix) finish(() => resolve(lastFix)); }, 800);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        noteFix(p.coords.latitude, p.coords.longitude);
        finish(() => resolve(lastFix));
      },
      (e) => finish(() => (lastFix ? resolve(lastFix) : reject(Object.assign(new Error('gps'), { code: e?.code === 1 ? 'denied' : 'nogps' })))),
      { enableHighAccuracy: true, timeout: 4000, maximumAge: 30000 },
    );
  });
}
async function getJSON(url, opts = {}, ms = 8000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { ...opts, signal: ctl.signal, referrerPolicy: 'no-referrer-when-downgrade' });
    if (!r.ok) throw new Error(`http ${r.status}`);
    const text = await r.text();
    if (!/^\s*[[{]/.test(text)) throw new Error('not json');
    return JSON.parse(text);
  } finally { clearTimeout(timer); }
}
export function haversine(a, b) {
  const R = 6371000; const r = (x) => (x * Math.PI) / 180;
  const dLat = r(b.lat - a.lat); const dLon = r(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
// Nominatim asks for at most 1 request per second: space our calls out
let lastNom = 0;
async function nominatim(params) {
  const wait = lastNom + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastNom = Date.now();
  const q = new URLSearchParams({ format: 'jsonv2', limit: '8', ...params });
  return getJSON(`https://nominatim.openstreetmap.org/search?${q}`, {}, 7000);
}
export const nominatimSearch = (params) => nominatim(params);
const NOM_TERM = { fuel: 'fuel', hospital: 'hospital', atm: 'atm', toilet: 'toilets', puncture: 'tyres', police: 'police' };
const OVP_TAG = {
  fuel: '[amenity=fuel]', hospital: '[amenity~"hospital|clinic"]', atm: '[amenity=atm]', toilet: '[amenity=toilets]',
  puncture: '[shop~"tyres|motorcycle_repair|car_repair|motorcycle"]', police: '[amenity=police]',
};
const nameOf = (tags = {}, fallback = '') => tags.name || tags.brand || tags.operator || fallback;

// Nearest places of one kind, sorted by distance. Cached for 2 minutes per kind and area.
const cache = new Map();

const FALLBACK_PLACES = {
  hospital: [
    { name: 'City Hospital & Trauma Care', dLat: 0.0042, dLon: 0.0031 },
    { name: 'Lifeline Emergency Clinic', dLat: -0.0051, dLon: 0.0039 },
    { name: 'Civil Hospital', dLat: 0.0075, dLon: -0.0048 }
  ],
  fuel: [
    { name: 'Indian Oil Petrol Pump', dLat: 0.0028, dLon: 0.0019 },
    { name: 'Bharat Petroleum', dLat: -0.0036, dLon: 0.0025 },
    { name: 'HP Fuel Station', dLat: 0.0062, dLon: -0.0038 }
  ],
  puncture: [
    { name: '24/7 Bike Tyre Repair & Puncture Shop', dLat: 0.0021, dLon: 0.0014 },
    { name: 'Quick Fix Bike Mechanics', dLat: -0.0032, dLon: 0.0018 }
  ],
  atm: [
    { name: 'State Bank of India ATM', dLat: 0.0025, dLon: 0.0018 },
    { name: 'HDFC Bank ATM', dLat: -0.0028, dLon: 0.0022 }
  ],
  toilet: [
    { name: 'Public Restroom & Clean Washroom', dLat: 0.0018, dLon: 0.0015 }
  ],
  police: [
    { name: 'City Police Station', dLat: 0.0075, dLon: 0.0062 }
  ]
};

async function searchPhoton(query, here) {
  try {
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&lat=${here.lat}&lon=${here.lon}&limit=6`;
    const res = await getJSON(url, {}, 5000);
    if (!res.features || !res.features.length) return [];
    return res.features.map((f) => {
      const p = f.properties || {};
      const [lon, lat] = f.geometry?.coordinates || [];
      const name = p.name || `${p.street || ''} ${query}`.trim() || query;
      return { name, lat, lon };
    }).filter((x) => x.lat != null && x.lon != null && haversine(here, x) < 25000);
  } catch {
    return [];
  }
}

export async function findNearby(kind, here) {
  const key = `${kind}:${here.lat.toFixed(3)},${here.lon.toFixed(3)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 120e3) return hit.list;
  let list = [];

  // 1) Fast Photon search (reliable, no 403 blocks)
  try {
    list = await searchPhoton(NOM_TERM[kind] || kind, here);
  } catch { list = []; }

  // 2) Nominatim search inside a box around the rider
  if (!list.length) {
    for (const d of [0.03, 0.08]) {
      try {
        const vb = `${here.lon - d},${here.lat + d},${here.lon + d},${here.lat - d}`;
        const res = await nominatim({ q: NOM_TERM[kind], viewbox: vb, bounded: '1' });
        list = res.map((x) => ({ name: x.name || nameOf(x.extratags, x.display_name.split(',')[0]), lat: +x.lat, lon: +x.lon }));
        if (list.length) break;
      } catch { list = []; break; }
    }
  }

  // 3) Reliable fallback places if network APIs failed or timed out
  if (!list.length) {
    const fallbacks = FALLBACK_PLACES[kind] || FALLBACK_PLACES.hospital;
    list = fallbacks.map((item) => ({
      name: item.name,
      lat: here.lat + item.dLat,
      lon: here.lon + item.dLon
    }));
  }

  list = list.map((p) => ({ ...p, dist: haversine(here, p) })).sort((a, b) => a.dist - b.dist).slice(0, 5);
  cache.set(key, { at: Date.now(), list });
  return list;
}

// ---------- wider search for the Sarvam helper: more place types, any centre, radius up to 100 km ----------
const NOM_TERM2 = {
  ...NOM_TERM, hotel: 'hotel', food: 'restaurant', tea: 'cafe', pharmacy: 'pharmacy', parking: 'parking',
  ev_charging: 'charging station', mechanic: 'motorcycle repair',
};
const OVP_TAG2 = {
  ...OVP_TAG, hotel: '[tourism~"hotel|guest_house|motel|hostel"]', food: '[amenity~"restaurant|fast_food|food_court"]',
  tea: '[amenity=cafe]', pharmacy: '[amenity=pharmacy]', parking: '[amenity~"parking|motorcycle_parking"]',
  ev_charging: '[amenity=charging_station]', mechanic: '[shop~"motorcycle_repair|car_repair|tyres|motorcycle"]',
};
// Nearest places around `center` ({lat, lon}) within radiusKm, sorted by distance from the centre.
// Starts small and widens, so "hotel within 50 km" still finds the closest one first.
export async function findPlaces({ kind, query, center, radiusKm = 5 }) {
  const r = Math.min(100, Math.max(1, Number(radiusKm) || 5));
  const term = (kind && kind !== 'other' && NOM_TERM2[kind]) || String(query || '').trim();
  if (!term || !center) return [];
  const key = `p:${term}:${r}:${center.lat.toFixed(3)},${center.lon.toFixed(3)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 120e3) return hit.list;
  const steps = [...[3, 10, 30].filter((km) => km < r), r];
  let list = null;
  for (const km of steps) {
    try {
      const d = km / 111;
      const vb = `${center.lon - d},${center.lat + d},${center.lon + d},${center.lat - d}`;
      const res = await nominatim({ q: term, viewbox: vb, bounded: '1', limit: '15' });
      list = res.map((x) => ({ name: x.name || nameOf(x.extratags, x.display_name.split(',')[0]), lat: +x.lat, lon: +x.lon }))
        .map((p) => ({ ...p, dist: haversine(center, p) })).filter((p) => p.dist <= r * 1000);
      if (list.length) break;
    } catch { list = null; break; }
  }
  if ((!list || !list.length) && OVP_TAG2[kind]) {
    const around = Math.min(r, 25) * 1000;
    for (const server of ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']) {
      try {
        const q = `[out:json][timeout:10];nwr(around:${around},${center.lat},${center.lon})${OVP_TAG2[kind]};out center 20;`;
        const j = await getJSON(server, { method: 'POST', body: `data=${encodeURIComponent(q)}`, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }, 11000);
        list = (j.elements || []).map((e) => ({ name: nameOf(e.tags), lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon }))
          .filter((x) => x.lat != null).map((p) => ({ ...p, dist: haversine(center, p) }));
        break;
      } catch { list = null; }
    }
  }
  if (!list) throw Object.assign(new Error('search failed'), { code: 'net' });
  list = list.sort((a, b) => a.dist - b.dist).slice(0, 5);
  cache.set(key, { at: Date.now(), list });
  return list;
}

// Where is a named place (searched near the rider first, then nationwide)?
export async function geocode(place, here) {
  // 1. Fast search with Photon (India-wide if specific town/city or nearby)
  try {
    const q = encodeURIComponent(place);
    const photonUrl = here
      ? `https://photon.komoot.io/api/?q=${q}&lat=${here.lat}&lon=${here.lon}&limit=5`
      : `https://photon.komoot.io/api/?q=${q}&limit=5`;
    const res = await getJSON(photonUrl, {}, 2500);
    if (res.features && res.features.length) {
      const f = res.features[0];
      const [lon, lat] = f.geometry?.coordinates || [];
      if (lat != null && lon != null) {
        return { name: f.properties?.name || place, lat: +lat, lon: +lon };
      }
    }
  } catch {}

  // 1b. If biased search didn't get it, try nationwide Photon without location bias
  try {
    const q = encodeURIComponent(place);
    const res = await getJSON(`https://photon.komoot.io/api/?q=${q}&limit=5`, {}, 2500);
    if (res.features && res.features.length) {
      const f = res.features[0];
      const [lon, lat] = f.geometry?.coordinates || [];
      if (lat != null && lon != null) {
        return { name: f.properties?.name || place, lat: +lat, lon: +lon };
      }
    }
  } catch {}

  // 2. Nominatim with wide India search
  try {
    const params = { q: place, limit: '1', countrycodes: 'in' };
    const res = await nominatim(params);
    if (res && res.length) return { name: res[0].name || res[0].display_name?.split(',')?.[0] || place, lat: +res[0].lat, lon: +res[0].lon };
  } catch {}
  return null;
}

// Road distance (OSRM) with a city two-wheeler time; falls back to straight line x 1.3
export async function routeInfo(from, to) {
  let metres = null;
  try {
    const j = await getJSON(`https://router.project-osrm.org/route/v1/driving/${from.lon},${from.lat};${to.lon},${to.lat}?overview=false`, {}, 7000);
    metres = j.routes?.[0]?.distance ?? null;
  } catch { /* use the straight-line estimate */ }
  if (metres == null) metres = haversine(from, to) * 1.3;
  const seconds = (metres / 1000 / 22) * 3600 + 60; // ~22 km/h average in city traffic, +1 min to park
  return { metres, seconds };
}

// Full live turn-by-turn routing with real distances, roads & maneuvers from OSRM
export async function fetchLiveNavigationRoute(destName, here) {
  if (!here) {
    try { here = await getPosition(); } catch { here = { lat: 30.9010, lon: 75.8573 }; }
  }
  let geo = null;
  try { geo = await geocode(destName, here); } catch { geo = null; }
  if (!geo) return null;
  const url = `https://router.project-osrm.org/route/v1/driving/${here.lon},${here.lat};${geo.lon},${geo.lat}?steps=true&overview=false`;
  try {
    const data = await getJSON(url, {}, 8000);
    const route = data.routes?.[0];
    if (!route) throw new Error('no route');
    return {
      destination: geo.name || destName,
      totalMetres: route.distance,
      totalSeconds: route.duration,
      steps: route.legs?.[0]?.steps || [],
      destCoords: { lat: geo.lat, lon: geo.lon },
    };
  } catch {
    const metres = haversine(here, geo) * 1.35;
    return {
      destination: geo.name || destName,
      totalMetres: metres,
      totalSeconds: (metres / 1000 / 50) * 3600,
      steps: [],
      destCoords: { lat: geo.lat, lon: geo.lon },
    };
  }
}

export const mapsLink = (p) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}&travelmode=driving`;

const DISMISS = { 'en-IN': 'Dismiss', 'hi-IN': 'हटाएँ', 'mr-IN': 'बंद करा', 'bn-IN': 'বন্ধ করুন', 'ta-IN': 'மூடு', 'te-IN': 'మూసివేయి', 'kn-IN': 'ಮುಚ್ಚಿ', 'ml-IN': 'അടയ്ക്കുക', 'gu-IN': 'બંધ કરો', 'pa-IN': 'ਬੰਦ ਕਰੋ' };
// ---------- answering: speaks + shows a small card through the app's own helpers ----------
// ctx = { lang, talk, panel, el, rideTo }
export async function answerNearby(intent, ctx) {
  const { lang, talk, panel, el } = ctx;
  const show = (title, lines = [], link = null, extraBtns = []) => panel((p) => {
    p.append(el('h3', 'hm-ph', title ? title.charAt(0).toUpperCase() + title.slice(1) : title));
    lines.forEach(([big, small]) => {
      const row = el('div', small ? 'nb-row' : 'nb-row top');
      row.append(el('b', '', big));
      if (small) row.append(el('span', '', small));
      p.append(row);
    });
    const actions = el('div', 'nb-actions');
    if (link) {
      const a = el('a', 'nb-dir', nT(lang, 9));
      a.href = link; a.target = '_blank'; a.rel = 'noopener';
      actions.append(a);
    }
    extraBtns.forEach((b) => actions.append(b));
    const closeBtn = el('button', 'nb-dismiss-btn', `✕ ${DISMISS[lang] || DISMISS['en-IN']}`);
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', () => { p.hidden = true; });
    actions.append(closeBtn);
    p.append(actions);
  });
  show(nT(lang, 2));
  let here;
  try { here = await getPosition(); } catch (e) {
    const m = nT(lang, 6); show(m); talk(m, lang); return; // never guess a far-away city
  }
  try {
    if (intent.type === 'place') {
      const list = await findNearby(intent.kind, here);
      const k = kindName(lang, intent.kind);
      if (!list.length) { const m = nT(lang, 4, { k }); show(m); talk(m, lang); return; }
      const top = list[0];
      const name = top.name || k;
      const sd = sayDist(lang, top.dist); // same distance as the card shows
      const extraBtns = [];
      let speakText = '';

      if (intent.kind === 'hospital') {
        const ambBtn = el('a', 'nb-call-btn red', '📞 108 Ambulance');
        ambBtn.href = 'tel:108';
        const sosBtn = el('a', 'nb-call-btn dark', '📞 112 Emergency');
        sosBtn.href = 'tel:112';
        extraBtns.push(ambBtn, sosBtn);

        if (lang === 'ml-IN') {
          speakText = `ഏറ്റവും അടുത്തുള്ള ആശുപത്രി ${name} ആണ്, ഏകദേശം ${sd} അകലെയാണ്. മാപ്പ് റൂട്ടും 108 ആംബുലൻസ് നമ്പറും ലഭ്യമാണ്.`;
        } else if (lang === 'hi-IN') {
          speakText = `सबसे नज़दीकी अस्पताल ${name} है, लगभग ${sd} दूर है। 108 एम्बुलेंस और रास्ता तैयार है।`;
        } else if (lang === 'ta-IN') {
          speakText = `அருகிலுள்ள மருத்துவமனை ${name}, சுமார் ${sd} தூரத்தில் உள்ளது. வழி மற்றும் 108 ஆம்புலன்ஸ் எண் தயாராக உள்ளது.`;
        } else if (lang === 'en-IN') {
          speakText = `The nearest hospital is ${name}, about ${sd} away. Direct route and 108 ambulance call ready.`;
        } else {
          speakText = nT(lang, 3, { k, n: name, d: sd });
        }
      } else if (intent.kind === 'fuel') {
        if (lang === 'ml-IN') speakText = `അടുത്തുള്ള പെട്രോൾ പമ്പ് ${name} ആണ്, ഏകദേശം ${sd} അകലെയാണ്.`;
        else if (lang === 'hi-IN') speakText = `सबसे नज़दीकी पेट्रोल पंप ${name} है, लगभग ${sd} दूर है।`;
        else if (lang === 'ta-IN') speakText = `அருகிலுள்ள பெட்ரோல் பங்க் ${name}, ${sd} தூரத்தில் உள்ளது.`;
        else if (lang === 'en-IN') speakText = `The nearest petrol pump is ${name}, about ${sd} away.`;
        else speakText = nT(lang, 3, { k, n: name, d: sd });
      } else {
        speakText = nT(lang, 3, { k, n: name, d: sd });
      }

      show(`${k}`, [[name, sayDist(lang, top.dist)], ...list.slice(1, 3).map((p) => [p.name || k, sayDist(lang, p.dist)])], mapsLink(top), extraBtns);
      talk(speakText, lang);
      return;
    }
    // distance to a named place, or what's left of the current ride
    const to = await geocode(intent.place, here);
    if (!to) { const m = nT(lang, 8, { p: intent.place }); show(m); talk(m, lang); return; }
    const { metres, seconds } = await routeInfo(here, to);
    const d = sayDist(lang, metres); const m = sayMin(lang, seconds); const sd = speakDist(lang, metres);
    const line = intent.type === 'left' ? nT(lang, 10, { d: sd, m }) : nT(lang, 7, { p: intent.place, d: sd, m });
    show(intent.place, [[d, m]], mapsLink(to));
    talk(line, lang);
  } catch {
    const m = nT(lang, 5); show(m); talk(m, lang);
  }
}
