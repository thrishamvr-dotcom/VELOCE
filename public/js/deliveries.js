// Veloce "Pending deliveries" from screenshots.
// The rider adds screenshots of their orders (any app, any number). The phone reads each one (Tesseract OCR,
// on the device, nothing uploaded), picks out name / phone / address / pincode, finds each address on the map
// (OpenStreetMap) and sorts the stops into a route: nearest first, then nearest from there.
// Voice runs the route: "Next: Anjali, Edappally, 3 km. Say call, navigate or done."
// Customer details stay on this phone only and are removed when the delivery is done.

import { getPosition, haversine, nominatimSearch } from './nearby.js';

// 15 from you, 16 from previous stop, 17 route, 18 you
// [0 add screenshots, 1 reading {i}/{n}, 2 finding on map, 3 sorted + first, 4 next stop, 5 couldn't read,
//  6 call, 7 navigate, 8 all done, 9 start route, 10 not on map, 11 sort again, 12 hint, 13 remove, 14 no gps]
const D = {
  'en-IN': ['Add order screenshots', 'Reading screenshot {i} of {n}…', 'Finding the addresses on the map…', '{n} orders sorted, nearest first. First: {c}, {p}, {d} away', 'Next: {c}, {p}, {d} away. Say call, navigate or done', 'Couldn’t read this screenshot', 'Call', 'Navigate', 'All deliveries done. Great work!', 'Start route', 'Address not found on the map', 'Sort again', 'Add screenshots of your orders. I will sort them by distance', 'Remove', 'Allow location to sort from where you are', 'from you', 'from previous stop', 'Route', 'You'],
  'hi-IN': ['ऑर्डर के स्क्रीनशॉट जोड़ें', 'स्क्रीनशॉट {i} / {n} पढ़ रहे हैं…', 'मैप पर पते ढूँढ रहे हैं…', '{n} ऑर्डर दूरी के हिसाब से लगा दिए। पहला: {c}, {p}, {d} दूर', 'अगला: {c}, {p}, {d} दूर। कॉल, रास्ता या हो गया बोलिए', 'यह स्क्रीनशॉट पढ़ नहीं पाए', 'कॉल', 'रास्ता', 'सारी डिलीवरी हो गईं। बहुत बढ़िया!', 'रूट शुरू करें', 'मैप पर पता नहीं मिला', 'फिर से लगाएँ', 'अपने ऑर्डर के स्क्रीनशॉट जोड़ें। मैं इन्हें दूरी के हिसाब से लगा दूँगा', 'हटाएँ', 'जहाँ आप हैं वहाँ से लगाने के लिए लोकेशन की अनुमति दें', 'आपसे', 'पिछले स्टॉप से', 'रूट', 'आप'],
  'mr-IN': ['ऑर्डरचे स्क्रीनशॉट जोडा', 'स्क्रीनशॉट {i} / {n} वाचत आहे…', 'नकाशावर पत्ते शोधत आहे…', '{n} ऑर्डर अंतरानुसार लावल्या. पहिली: {c}, {p}, {d} दूर', 'पुढची: {c}, {p}, {d} दूर. कॉल, मार्ग किंवा झाले म्हणा', 'हा स्क्रीनशॉट वाचता आला नाही', 'कॉल', 'मार्ग', 'सर्व डिलिव्हरी पूर्ण. छान काम!', 'मार्ग सुरू करा', 'नकाशावर पत्ता सापडला नाही', 'पुन्हा लावा', 'तुमच्या ऑर्डरचे स्क्रीनशॉट जोडा. मी त्यांना अंतरानुसार लावेन', 'काढा', 'तुम्ही जिथे आहात तिथून लावण्यासाठी लोकेशनची परवानगी द्या', 'तुमच्यापासून', 'मागील स्टॉपपासून', 'मार्ग', 'तुम्ही'],
  'bn-IN': ['অর্ডারের স্ক্রিনশট যোগ করুন', 'স্ক্রিনশট {i} / {n} পড়ছি…', 'ম্যাপে ঠিকানা খুঁজছি…', '{n}টি অর্ডার দূরত্ব অনুযায়ী সাজানো হয়েছে। প্রথম: {c}, {p}, {d} দূরে', 'পরের: {c}, {p}, {d} দূরে। কল, পথ বা হয়ে গেছে বলুন', 'এই স্ক্রিনশট পড়া গেল না', 'কল', 'পথ', 'সব ডেলিভারি শেষ। দারুণ কাজ!', 'রুট শুরু করুন', 'ম্যাপে ঠিকানা পাওয়া যায়নি', 'আবার সাজান', 'আপনার অর্ডারের স্ক্রিনশট যোগ করুন। আমি দূরত্ব অনুযায়ী সাজিয়ে দেব', 'সরান', 'আপনি যেখানে আছেন সেখান থেকে সাজাতে লোকেশনের অনুমতি দিন', 'আপনার থেকে', 'আগের স্টপ থেকে', 'রুট', 'আপনি'],
  'ta-IN': ['ஆர்டர் ஸ்கிரீன்ஷாட்களைச் சேர்', 'ஸ்கிரீன்ஷாட் {i} / {n} படிக்கிறேன்…', 'வரைபடத்தில் முகவரிகளைத் தேடுகிறேன்…', '{n} ஆர்டர்கள் தூரப்படி வரிசைப்படுத்தப்பட்டன. முதல்: {c}, {p}, {d} தூரத்தில்', 'அடுத்து: {c}, {p}, {d} தூரத்தில். அழை, வழி அல்லது முடிந்தது என்று சொல்லுங்கள்', 'இந்த ஸ்கிரீன்ஷாட்டைப் படிக்க முடியவில்லை', 'அழை', 'வழி', 'எல்லா டெலிவரியும் முடிந்தது. அருமை!', 'பயணத்தைத் தொடங்கு', 'வரைபடத்தில் முகவரி கிடைக்கவில்லை', 'மீண்டும் வரிசைப்படுத்து', 'உங்கள் ஆர்டர் ஸ்கிரீன்ஷாட்களைச் சேருங்கள். தூரப்படி வரிசைப்படுத்துகிறேன்', 'நீக்கு', 'நீங்கள் இருக்கும் இடத்திலிருந்து வரிசைப்படுத்த இருப்பிட அனுமதி தாருங்கள்', 'உங்களிடமிருந்து', 'முந்தைய நிறுத்தத்திலிருந்து', 'பயணப் பாதை', 'நீங்கள்'],
  'te-IN': ['ఆర్డర్ స్క్రీన్‌షాట్‌లు జోడించండి', 'స్క్రీన్‌షాట్ {i} / {n} చదువుతున్నాను…', 'మ్యాప్‌లో చిరునామాలు వెతుకుతున్నాను…', '{n} ఆర్డర్లు దూరం ప్రకారం అమర్చాను. మొదటిది: {c}, {p}, {d} దూరంలో', 'తర్వాత: {c}, {p}, {d} దూరంలో. కాల్, దారి లేదా అయిపోయింది అనండి', 'ఈ స్క్రీన్‌షాట్ చదవలేకపోయాను', 'కాల్', 'దారి', 'అన్ని డెలివరీలు పూర్తయ్యాయి. చాలా బాగుంది!', 'రూట్ ప్రారంభించండి', 'మ్యాప్‌లో చిరునామా దొరకలేదు', 'మళ్ళీ అమర్చండి', 'మీ ఆర్డర్ల స్క్రీన్‌షాట్‌లు జోడించండి. నేను దూరం ప్రకారం అమర్చుతాను', 'తీసివేయండి', 'మీరు ఉన్న చోటు నుండి అమర్చడానికి లొకేషన్ అనుమతి ఇవ్వండి', 'మీ నుండి', 'మునుపటి స్టాప్ నుండి', 'రూట్', 'మీరు'],
  'kn-IN': ['ಆರ್ಡರ್ ಸ್ಕ್ರೀನ್‌ಶಾಟ್ ಸೇರಿಸಿ', 'ಸ್ಕ್ರೀನ್‌ಶಾಟ್ {i} / {n} ಓದುತ್ತಿದ್ದೇನೆ…', 'ನಕ್ಷೆಯಲ್ಲಿ ವಿಳಾಸಗಳನ್ನು ಹುಡುಕುತ್ತಿದ್ದೇನೆ…', '{n} ಆರ್ಡರ್‌ಗಳನ್ನು ದೂರದ ಪ್ರಕಾರ ಜೋಡಿಸಲಾಗಿದೆ. ಮೊದಲನೆಯದು: {c}, {p}, {d} ದೂರ', 'ಮುಂದಿನದು: {c}, {p}, {d} ದೂರ. ಕಾಲ್, ದಾರಿ ಅಥವಾ ಆಯಿತು ಎನ್ನಿ', 'ಈ ಸ್ಕ್ರೀನ್‌ಶಾಟ್ ಓದಲಾಗಲಿಲ್ಲ', 'ಕಾಲ್', 'ದಾರಿ', 'ಎಲ್ಲಾ ಡೆಲಿವರಿಗಳು ಮುಗಿದವು. ಅದ್ಭುತ ಕೆಲಸ!', 'ಮಾರ್ಗ ಪ್ರಾರಂಭಿಸಿ', 'ನಕ್ಷೆಯಲ್ಲಿ ವಿಳಾಸ ಸಿಗಲಿಲ್ಲ', 'ಮತ್ತೆ ಜೋಡಿಸಿ', 'ನಿಮ್ಮ ಆರ್ಡರ್‌ಗಳ ಸ್ಕ್ರೀನ್‌ಶಾಟ್ ಸೇರಿಸಿ. ನಾನು ದೂರದ ಪ್ರಕಾರ ಜೋಡಿಸುತ್ತೇನೆ', 'ತೆಗೆದುಹಾಕಿ', 'ನೀವು ಇರುವಲ್ಲಿಂದ ಜೋಡಿಸಲು ಸ್ಥಳ ಅನುಮತಿ ನೀಡಿ', 'ನಿಮ್ಮಿಂದ', 'ಹಿಂದಿನ ಸ್ಟಾಪ್‌ನಿಂದ', 'ಮಾರ್ಗ', 'ನೀವು'],
  'ml-IN': ['ഓർഡർ സ്ക്രീൻഷോട്ടുകൾ ചേർക്കുക', 'സ്ക്രീൻഷോട്ട് {i} / {n} വായിക്കുന്നു…', 'മാപ്പിൽ വിലാസങ്ങൾ തിരയുന്നു…', '{n} ഓർഡറുകൾ ദൂരം അനുസരിച്ച് ക്രമീകരിച്ചു. ആദ്യം: {c}, {p}, {d} അകലെ', 'അടുത്തത്: {c}, {p}, {d} അകലെ. വിളിക്കുക, വഴി, അല്ലെങ്കിൽ കഴിഞ്ഞു എന്ന് പറയൂ', 'ഈ സ്ക്രീൻഷോട്ട് വായിക്കാനായില്ല', 'വിളിക്കുക', 'വഴി', 'എല്ലാ ഡെലിവറിയും കഴിഞ്ഞു. നല്ല ജോലി!', 'റൂട്ട് തുടങ്ങുക', 'മാപ്പിൽ വിലാസം കണ്ടെത്തിയില്ല', 'വീണ്ടും ക്രമീകരിക്കുക', 'നിങ്ങളുടെ ഓർഡറുകളുടെ സ്ക്രീൻഷോട്ടുകൾ ചേർക്കൂ. ഞാൻ ദൂരം അനുസരിച്ച് ക്രമീകരിക്കാം', 'നീക്കം ചെയ്യുക', 'നിങ്ങൾ ഉള്ള സ്ഥലത്തുനിന്ന് ക്രമീകരിക്കാൻ ലൊക്കേഷൻ അനുമതി നൽകൂ', 'നിങ്ങളിൽ നിന്ന്', 'മുൻ സ്റ്റോപ്പിൽ നിന്ന്', 'റൂട്ട്', 'നിങ്ങൾ'],
  'gu-IN': ['ઓર્ડરના સ્ક્રીનશોટ ઉમેરો', 'સ્ક્રીનશોટ {i} / {n} વાંચી રહ્યા છીએ…', 'નકશા પર સરનામાં શોધી રહ્યા છીએ…', '{n} ઓર્ડર અંતર પ્રમાણે ગોઠવ્યા. પહેલો: {c}, {p}, {d} દૂર', 'આગળ: {c}, {p}, {d} દૂર. કૉલ, રસ્તો કે થઈ ગયું બોલો', 'આ સ્ક્રીનશોટ વાંચી શક્યા નહીં', 'કૉલ', 'રસ્તો', 'બધી ડિલિવરી પૂરી. સરસ કામ!', 'રૂટ શરૂ કરો', 'નકશા પર સરનામું મળ્યું નહીં', 'ફરી ગોઠવો', 'તમારા ઓર્ડરના સ્ક્રીનશોટ ઉમેરો. હું અંતર પ્રમાણે ગોઠવીશ', 'દૂર કરો', 'તમે જ્યાં છો ત્યાંથી ગોઠવવા લોકેશનની પરવાનગી આપો', 'તમારાથી', 'પાછલા સ્ટોપથી', 'રૂટ', 'તમે'],
  'pa-IN': ['ਆਰਡਰ ਦੇ ਸਕ੍ਰੀਨਸ਼ਾਟ ਜੋੜੋ', 'ਸਕ੍ਰੀਨਸ਼ਾਟ {i} / {n} ਪੜ੍ਹ ਰਹੇ ਹਾਂ…', 'ਨਕਸ਼ੇ ਤੇ ਪਤੇ ਲੱਭ ਰਹੇ ਹਾਂ…', '{n} ਆਰਡਰ ਦੂਰੀ ਮੁਤਾਬਕ ਲਗਾ ਦਿੱਤੇ। ਪਹਿਲਾ: {c}, {p}, {d} ਦੂਰ', 'ਅਗਲਾ: {c}, {p}, {d} ਦੂਰ। ਕਾਲ, ਰਸਤਾ ਜਾਂ ਹੋ ਗਿਆ ਬੋਲੋ', 'ਇਹ ਸਕ੍ਰੀਨਸ਼ਾਟ ਪੜ੍ਹ ਨਹੀਂ ਸਕੇ', 'ਕਾਲ', 'ਰਸਤਾ', 'ਸਾਰੀਆਂ ਡਿਲੀਵਰੀਆਂ ਪੂਰੀਆਂ। ਸ਼ਾਬਾਸ਼!', 'ਰੂਟ ਸ਼ੁਰੂ ਕਰੋ', 'ਨਕਸ਼ੇ ਤੇ ਪਤਾ ਨਹੀਂ ਮਿਲਿਆ', 'ਮੁੜ ਲਗਾਓ', 'ਆਪਣੇ ਆਰਡਰਾਂ ਦੇ ਸਕ੍ਰੀਨਸ਼ਾਟ ਜੋੜੋ। ਮੈਂ ਦੂਰੀ ਮੁਤਾਬਕ ਲਗਾ ਦਿਆਂਗਾ', 'ਹਟਾਓ', 'ਜਿੱਥੇ ਤੁਸੀਂ ਹੋ ਉੱਥੋਂ ਲਗਾਉਣ ਲਈ ਲੋਕੇਸ਼ਨ ਦੀ ਇਜਾਜ਼ਤ ਦਿਓ', 'ਤੁਹਾਡੇ ਤੋਂ', 'ਪਿਛਲੇ ਸਟਾਪ ਤੋਂ', 'ਰੂਟ', 'ਤੁਸੀਂ'],
};
// [metres, km] for speaking/showing distances
const U = {
  'en-IN': ['metres', 'km'], 'hi-IN': ['मीटर', 'किलोमीटर'], 'mr-IN': ['मीटर', 'किलोमीटर'], 'bn-IN': ['মিটার', 'কিলোমিটার'],
  'ta-IN': ['மீட்டர்', 'கிலோமீட்டர்'], 'te-IN': ['మీటర్లు', 'కిలోమీటర్లు'], 'kn-IN': ['ಮೀಟರ್', 'ಕಿಲೋಮೀಟರ್'],
  'ml-IN': ['മീറ്റർ', 'കിലോമീറ്റർ'], 'gu-IN': ['મીટર', 'કિલોમીટર'], 'pa-IN': ['ਮੀਟਰ', 'ਕਿਲੋਮੀਟਰ'],
};
const fill = (s, v) => String(s).replace(/\{(\w)\}/g, (_, k) => v[k] ?? '');
export const dT = (lang, i, v = {}) => fill((D[lang] || D['en-IN'])[i], v);
const speakKm = (lang, m) => {
  const [mt, km] = U[lang] || U['en-IN'];
  if (m < 1000) return `${Math.max(50, Math.round(m / 50) * 50)} ${mt}`;
  return `${Math.round(m / 1000)} ${km}`; // no decimals: the speech cleaner drops the dot
};
const showKm = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

// What the rider may say at a stop
export const STOP_WORDS = {
  call: /\bcall\b|\bphone\b|\bring\b|कॉल|फोन|फ़ोन|কল|ফোন|அழை|கால்|போன்|కాల్|ఫోన్|ಕಾಲ್|ಫೋನ್|വിളി|കോൾ|ഫോൺ|કૉલ|કોલ|ફોન|ਕਾਲ|ਫ਼ੋਨ|ਫੋਨ/i,
  nav: /navigat|\broute\b|direction|\bmap\b|\bway\b|रास्ता|मैप|नकाशा|मार्ग|পথ|ম্যাপ|வழி|மேப்|దారి|మ్యాప్|ದಾರಿ|ಮ್ಯಾಪ್|വഴി|മാപ്പ്|રસ્તો|નકશો|ਰਸਤਾ|ਨਕਸ਼ਾ/i,
  done: /\bdone\b|delivered|finish|ho gaya|ho gayi|हो गया|हो गई|डिलीवर|झाले|झाली|হয়ে গেছে|ডেলিভার|முடிந்தது|டெலிவர்|అయిపోయింది|డెలివర్|ಆಯಿತು|ಡೆಲಿವರ್|കഴിഞ്ഞു|ഡെലിവർ|થઈ ગયું|ડિલિવર|ਹੋ ਗਿਆ|ਡਿਲੀਵਰ/i,
  next: /\bnext\b|\bskip\b|\bagla\b|अगला|अगली|पुढ|পরের|அடுத்த|తర్వాత|ಮುಂದಿನ|അടുത്തത്|આગળ|ਅਗਲਾ/i,
};

// ---------- reading a screenshot ----------
const TESS = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
let tessLoad = null;
function loadTesseract() {
  if (globalThis.Tesseract) return Promise.resolve(globalThis.Tesseract);
  if (!tessLoad) {
    tessLoad = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = TESS; s.async = true; s.crossOrigin = 'anonymous';
      s.onload = () => resolve(globalThis.Tesseract);
      s.onerror = () => { tessLoad = null; reject(new Error('ocr load')); };
      document.head.append(s);
    });
  }
  return tessLoad;
}
async function makeReader() {
  const T = await loadTesseract();
  return T.createWorker('eng', 1, {
    workerPath: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',
    corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',
    langPath: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int',
  });
}

const LABEL_ONLY = /^(order ?(id|no\.?|number)?|shipment( id)?|awb( no\.?)?|customer( name)?|name|phone( number)?|mobile( number)?|contact( number)?|(delivery |shipping |customer )?address|deliver(y)? to|ship to|payment( mode)?|items?|delivery slot|slot|cod|prepaid)\s*[:\-#]?\s*$/i;
const STOP_LINE = /^(payment|items?|delivery slot|slot|order|shipment|awb|phone|mobile|contact|amount|total)\b/i;
const NOT_NAME = /order|delivery|address|phone|mobile|payment|parcel|sample|item|slot|today|prepaid|cod\b|kerala|india|street|road|nagar|floor|flat|house|near/i;

// Pull name, phone, pincode and address out of OCR text from any delivery app.
export function parseOrder(raw) {
  const lines = String(raw || '').split(/\n+/).map((l) => l.replace(/[|_“”"]/g, ' ').replace(/\s+/g, ' ').trim()).filter((l) => l.length > 1);
  const all = lines.join('\n');
  const pm = all.match(/(?:\+?91[\s-]*)?(?<!\d)([6-9]\d{4})[\s-]?(\d{5})(?!\d)/);
  const phone = pm ? pm[1] + pm[2] : '';
  const pins = [...all.matchAll(/(?<!\d)([1-8]\d{2}\s?\d{3})(?!\d)/g)].map((m) => m[1].replace(/\s/g, ''))
    .filter((p) => !phone.includes(p));
  const pin = pins.pop() || '';

  let name = '';
  for (let i = 0; i < lines.length && !name; i += 1) {
    const m = lines[i].match(/^(customer name|customer|name|deliver(?:y)? to|ship to|recipient)\s*[:\-]?\s*(.*)$/i);
    if (!m) continue;
    const same = m[2].trim();
    if (same && !/\d/.test(same) && !/address/i.test(same)) name = same;
    else if (lines[i + 1] && !/\d/.test(lines[i + 1]) && !LABEL_ONLY.test(lines[i + 1])) name = lines[i + 1];
  }
  if (!name) name = lines.find((l) => /^[A-Za-z][A-Za-z .']{2,40}$/.test(l) && l.split(' ').length <= 4 && !NOT_NAME.test(l) && !LABEL_ONLY.test(l)) || '';
  name = name.replace(/[^A-Za-z .']/g, '').replace(/\s+/g, ' ').trim();

  const addr = [];
  const ai = lines.findIndex((l) => /address|deliver(y)? to|ship to/i.test(l) && !/^(customer name|name)\b/i.test(l));
  if (ai >= 0) {
    const rest = lines[ai].replace(/^.*?(address|deliver(?:y)? to|ship to)\s*[:\-]?\s*/i, '').trim();
    if (rest) addr.push(rest);
    for (let j = ai + 1; j < lines.length && addr.length < 6; j += 1) {
      if (STOP_LINE.test(lines[j]) || LABEL_ONLY.test(lines[j])) break;
      addr.push(lines[j]);
      if (pin && lines[j].replace(/\s/g, '').includes(pin)) break;
    }
  } else if (pin) {
    const pi = lines.findIndex((l) => l.replace(/\s/g, '').includes(pin));
    addr.push(...lines.slice(Math.max(0, pi - 2), pi + 1));
  }
  // Wrapped lines continue the same phrase ("near" / "Lulu Mall"); a line with the pincode is the city line
  let address = '';
  addr.forEach((l, k) => {
    if (!k) { address = l; return; }
    const cityLine = pin && l.replace(/\s/g, '').includes(pin);
    address += /,\s*$/.test(address) || cityLine ? `, ${l}` : ` ${l}`;
  });
  address = address.replace(/\s*,\s*/g, ', ').replace(/(, )+/g, ', ').replace(/\s+/g, ' ').trim();
  return { name, phone, pin, address, place: shortPlace(address, pin) };
}

// "House 12, Princess Street, near Chinese Fishing Nets, Fort Kochi, Kochi, Kerala 682001" -> "Fort Kochi"
const STATES = /kerala|tamil ?nadu|karnataka|andhra|telangana|maharashtra|gujarat|punjab|bengal|delhi|haryana|rajasthan|uttar|madhya|bihar|odisha|goa|assam|jharkhand|india/i;
export function shortPlace(address, pin = '') {
  const parts = String(address).split(',').map((s) => s.trim()).filter(Boolean)
    .filter((s) => !(pin && s.replace(/\s/g, '').includes(pin)) && !/^\d+$/.test(s) && !STATES.test(s));
  if (!parts.length) return pin || '';
  const ok = (s) => s && !/^near\b/i.test(s) && !/\d/.test(s);
  const last = parts[parts.length - 1];
  const prev = parts[parts.length - 2];
  if (parts.length >= 2 && ok(prev)) return prev;
  return ok(last) ? last : parts.find(ok) || last;
}
const cityOf = (address, pin) => {
  const parts = String(address).split(',').map((s) => s.trim()).filter((s) => s && !STATES.test(s) && !(pin && s.replace(/\s/g, '').includes(pin)));
  return parts[parts.length - 1] || '';
};

// ---------- finding an address on the map ----------
async function locate(o, here) {
  const near = (o.address.match(/near\s+([^,]+)/i) || [])[1];
  const city = cityOf(o.address, o.pin);
  const tries = [];
  if (near) tries.push({ q: [near, o.place, city].filter(Boolean).join(', ') });
  if (o.place) tries.push({ q: [o.place, city !== o.place ? city : ''].filter(Boolean).join(', ') });
  if (o.pin) tries.push({ postalcode: o.pin });
  for (const t of tries) {
    try {
      const params = { ...t, limit: '1', countrycodes: 'in' };
      if (here) { const d = 0.6; params.viewbox = `${here.lon - d},${here.lat + d},${here.lon + d},${here.lat - d}`; }
      const res = await nominatimSearch(params);
      if (res?.length) return { lat: +res[0].lat, lon: +res[0].lon };
    } catch { /* try the next way */ }
  }
  return null;
}

// Road distances between all points (one OSRM call); falls back to straight line x 1.3
async function distanceMatrix(points) {
  try {
    const coords = points.map((p) => `${p.lon},${p.lat}`).join(';');
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
    const r = await fetch(`https://router.project-osrm.org/table/v1/driving/${coords}?annotations=distance`, { signal: ctl.signal });
    clearTimeout(t);
    const j = await r.json();
    if (Array.isArray(j.distances) && j.distances.every((row) => row.every((v) => v != null))) return j.distances;
  } catch { /* straight line */ }
  return points.map((a) => points.map((b) => haversine(a, b) * 1.3));
}

// Nearest first, then nearest from there. Stops without a location go last.
export async function sortRoute(list, here) {
  const withLoc = list.filter((d) => d.lat != null);
  const without = list.filter((d) => d.lat == null).map((d) => ({ ...d, leg: null, fromYou: false }));
  if (!withLoc.length) return without;
  const start = here || withLoc[0];
  const pts = [start, ...withLoc];
  const m = await distanceMatrix(pts);
  const left = new Set(withLoc.map((_, i) => i + 1));
  const out = [];
  let cur = 0;
  while (left.size) {
    let best = null;
    for (const i of left) if (best == null || m[cur][i] < m[cur][best]) best = i;
    out.push({ ...withLoc[best - 1], leg: here || out.length ? m[cur][best] : 0, fromYou: Boolean(here) && !out.length });
    left.delete(best); cur = best;
  }
  return [...out, ...without];
}

const quickPos = (ms) => Promise.race([getPosition().catch(() => null), new Promise((r) => setTimeout(() => r(null), ms))]);

// ---------- the panel ----------
// ctx = { lang, talk, panel, el, btn, get(), set(list), onDone(id), onAddByVoice(), listenStop() }
export function renderDeliveries(ctx, { speak = true, title } = {}) {
  const { lang, panel, el, btn } = ctx;
  const list = ctx.get();
  panel((p) => {
    p.append(el('h3', 'hm-ph', title));
    if (!list.length) p.append(el('p', 'hm-pq', dT(lang, 12)));
    if (list.some((d) => d.lat != null)) p.append(routeView(ctx, list));
    const ul = el('ul', 'hm-dlist');
    list.forEach((d, i) => {
      const li = el('li', d.name ? 'dl-stop' : '');
      li.append(el('span', 'hm-dn', String(i + 1)));
      const info = el('div', 'dl-info');
      if (d.name || d.phone) {
        const top = el('div', 'dl-top');
        const km = el('span', 'dl-km');
        if (d.leg != null) km.append(el('b', '', showKm(d.leg)), el('small', '', dT(lang, d.fromYou ? 15 : 16)));
        top.append(el('b', 'dl-name', d.name || d.place), km);
        info.append(top);
        if (d.phone) info.append(el('span', 'dl-phone', d.phone.replace(/(\d{5})(\d{5})/, '$1 $2')));
        info.append(el('span', 'dl-addr', d.address || d.place));
        if (d.lat == null && d.address) info.append(el('span', 'dl-warn', dT(lang, 10)));
      } else info.append(el('span', 'hm-dt', d.place));
      li.append(info);
      const acts = el('div', d.phone ? 'hm-dacts three' : 'hm-dacts');
      if (d.phone) { const c = el('a', 'hm-dbtn dark', `📞 ${dT(lang, 6)}`); c.href = `tel:${d.phone}`; acts.append(c); }
      const go = el('a', 'hm-dbtn blue', dT(lang, 7)); go.href = routeLink(d); go.target = '_blank'; go.rel = 'noopener';
      acts.append(go, btn('hm-dbtn green', '✓', () => ctx.onDone(d.id)));
      li.append(acts);
      const rm = btn('dl-rm', '✕', async () => { await ctx.set(ctx.get().filter((x) => x.id !== d.id)); renderDeliveries(ctx, { speak: false, title }); });
      rm.setAttribute('aria-label', dT(lang, 13));
      li.append(rm);
      ul.append(li);
    });
    p.append(ul);
    // Screenshots: any number, from the gallery or camera
    const pick = el('label', 'hm-pbtn blue dl-pick', `📷 ${dT(lang, 0)}`);
    const inp = el('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true; inp.hidden = true; inp.id = 'dl-files';
    inp.addEventListener('change', () => { const files = [...(inp.files || [])]; inp.value = ''; if (files.length) importScreens(ctx, files, title); });
    pick.append(inp);
    p.append(pick);
    const row = el('div', 'hm-prow');
    row.append(btn('hm-pbtn dark', `+ ${ctx.addLabel}`, ctx.onAddByVoice));
    if (list.some((d) => d.name || d.phone)) row.append(btn('hm-pbtn green', `▶ ${dT(lang, 9)}`, () => (ctx.onStartRoute ? ctx.onStartRoute(ctx.get()[0]) : announceNext(ctx))));
    p.append(row);
  });
  if (speak && !list.length) ctx.talk(dT(lang, 12), lang);
  return list;
}
// Route at a glance: "You → 1 Koottanad 8.2 km → 2 Chalissery 6.0 km …" + a small map with numbered pins
function routeView(ctx, list) {
  const { el, lang } = ctx;
  const box = el('div', 'dl-route');
  const total = list.reduce((a, d) => a + (d.leg || 0), 0);
  box.append(el('div', 'dl-rtitle', `${dT(lang, 17)} · ${list.length} · ${showKm(total)}`));
  const strip = el('ol', 'dl-strip');
  if (list[0]?.fromYou) strip.append(el('li', 'dl-you', `📍 ${dT(lang, 18)}`));
  list.forEach((d, i) => {
    const li = el('li', '');
    li.append(el('span', 'dl-leg', d.leg != null ? `${showKm(d.leg)} ↓` : '↓'), el('span', 'dl-stopn', `${i + 1}  ${d.place || d.name}`));
    strip.append(li);
  });
  box.append(strip);
  const map = el('div', 'dl-map');
  box.append(map);
  drawMap(map, list).catch(() => map.remove());
  return box;
}
let leafletLoad = null;
function loadLeaflet() {
  if (globalThis.L) return Promise.resolve(globalThis.L);
  if (!leafletLoad) {
    leafletLoad = new Promise((resolve, reject) => {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css';
      const js = document.createElement('script'); js.src = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js';
      js.onload = () => resolve(globalThis.L); js.onerror = () => { leafletLoad = null; reject(new Error('map')); };
      document.head.append(css, js);
    });
  }
  return leafletLoad;
}
async function drawMap(box, list) {
  const L = await loadLeaflet();
  const pts = list.filter((d) => d.lat != null);
  if (!pts.length || !box.isConnected) return;
  const map = L.map(box, { zoomControl: false, attributionControl: true, scrollWheelZoom: false });
  L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', { maxZoom: 19, subdomains: 'abcd', attribution: '© OpenStreetMap © CARTO' }).addTo(map); // OSM's own tile server blocks apps (403)
  const here = await quickPos(1500);
  const line = [];
  if (here && list[0]?.fromYou) {
    line.push([here.lat, here.lon]);
    L.marker([here.lat, here.lon], { icon: L.divIcon({ className: 'dl-pin you', html: '📍', iconSize: [26, 26] }) }).addTo(map);
  }
  list.forEach((d, i) => {
    if (d.lat == null) return;
    line.push([d.lat, d.lon]);
    L.marker([d.lat, d.lon], { icon: L.divIcon({ className: 'dl-pin', html: String(i + 1), iconSize: [26, 26] }) }).addTo(map);
  });
  L.polyline(line, { color: '#2F6BD8', weight: 4, dashArray: '6 8' }).addTo(map);
  map.fitBounds(L.latLngBounds(line).pad(0.2));
}

const routeLink = (d) => (d.lat != null
  ? `https://www.google.com/maps/dir/?api=1&destination=${d.lat},${d.lon}&travelmode=two-wheeler`
  : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(d.address || d.place)}&travelmode=two-wheeler`);

function status(ctx, text, title) {
  ctx.panel((p) => { p.append(el2(ctx, 'h3', 'hm-ph', title), el2(ctx, 'p', 'hm-pq dl-status', text)); });
}
const el2 = (ctx, t, c, x) => ctx.el(t, c, x);

let reader = null;
async function importScreens(ctx, files, title) {
  const { lang } = ctx;
  const found = [];
  let failed = 0;
  try {
    for (let i = 0; i < files.length; i += 1) {
      status(ctx, dT(lang, 1, { i: i + 1, n: files.length }), title);
      try {
        if (!reader) reader = await makeReader();
        const { data } = await reader.recognize(files[i]);
        const o = parseOrder(data?.text || '');
        if (o.phone || o.pin || o.address) found.push(o); else failed += 1;
      } catch { failed += 1; }
    }
  } finally {
    if (reader) { reader.terminate().catch(() => {}); reader = null; } // free the memory on phones
  }
  status(ctx, dT(lang, 2), title);
  const here = await quickPos(6000);
  const stamp = Date.now().toString(36);
  const fresh = [];
  for (let i = 0; i < found.length; i += 1) {
    const loc = await locate(found[i], here);
    fresh.push({ id: `${stamp}${i}`, ts: new Date().toISOString(), ...found[i], place: found[i].place || found[i].pin, ...(loc || {}) });
  }
  // Keep earlier deliveries too; skip a screenshot added twice (same phone + pincode, or same address)
  const key = (d) => (d.phone ? `${d.phone}|${d.pin}` : String(d.address || d.place).toLowerCase());
  const seen = new Set(ctx.get().map(key));
  const unique = fresh.filter((d) => { const k = key(d); if (seen.has(k)) return false; seen.add(k); return true; });
  const all = [...ctx.get(), ...unique];
  const sorted = await sortRoute(all, here);
  await ctx.set(sorted);
  renderDeliveries(ctx, { speak: false, title });
  if (failed) ctx.toast?.(`${dT(lang, 5)} (${failed})`);
  const first = sorted[0];
  if (first) {
    await ctx.talk(dT(lang, 3, { n: sorted.length, c: first.name || first.place, p: first.place, d: first.leg != null ? speakKm(lang, first.leg) : '' }), lang);
    ctx.listenStop();
  }
}

// "Next: Anjali, Edappally, 3 km. Say call, navigate or done" -> listens for the answer
export async function announceNext(ctx) {
  const first = ctx.get()[0];
  if (!first) { await ctx.talk(dT(ctx.lang, 8), ctx.lang); return; }
  let leg = first.leg;
  const here = await quickPos(2500);
  if (here && first.lat != null) leg = haversine(here, first) * 1.3;
  await ctx.talk(dT(ctx.lang, 4, { c: first.name || first.place, p: first.place, d: leg != null ? speakKm(ctx.lang, leg) : '' }), ctx.lang);
  ctx.listenStop();
}

// What to do with the rider's answer at a stop. Returns false if it wasn't a stop command.
export async function stopHeard(ctx, text) {
  const list = ctx.get();
  const first = list[0];
  if (!first) return false;
  if (STOP_WORDS.done.test(text)) { ctx.onDone(first.id); return true; }
  if (STOP_WORDS.call.test(text) && first.phone) { ctx.open(`tel:${first.phone}`); return true; }
  if (STOP_WORDS.nav.test(text)) { if (ctx.onStartRoute) ctx.onStartRoute(first); else ctx.open(routeLink(first), true); return true; }
  if (STOP_WORDS.next.test(text) && list.length > 1) {
    await ctx.set([...list.slice(1), first]);
    renderDeliveries(ctx, { speak: false, title: ctx.title });
    announceNext(ctx);
    return true;
  }
  return false;
}
