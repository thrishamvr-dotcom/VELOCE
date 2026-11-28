// Veloce rule-based parser for rider voice commands.
// Understands Hindi + English, in roman script or Devanagari, with digits or number words.
// Pure functions, no DOM: runs in the browser and in Node tests.
//
//   parseIntent(text) -> 'log' | 'summary' | 'sos' | 'nearby' | 'yes' | 'no' | 'unknown'
//   parseEntry(text)  -> { type: 'earning'|'expense', amount, platform, category } | null

// ---------- text normalisation ----------

// Remove nukta and unify chandrabindu/anusvara so spelling variants of Devanagari match.
const stripMarks = (s) => s.replace(/़/g, '').replace(/ँ/g, 'ं');

// Fuzzy key for roman words: STT spells Hindi inconsistently (pachaas/pachas, sawa/sava).
function key(word) {
  return word
    .replace(/w/g, 'v')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/(.)\1+/g, '$1');
}

const keySet = (words) => new Set(words.map(key));

// Devanagari words that STT commonly returns, mapped to their roman form.
const DEVA_WORDS = {
  'रुपये': 'rupaye', 'रुपए': 'rupaye', 'रुपया': 'rupaye', 'रूपये': 'rupaye', 'रूपए': 'rupaye', 'रु': 'rs',
  'सौ': 'sau', 'हजार': 'hazaar', 'हज़ार': 'hazaar', 'लाख': 'lakh',
  'डेढ़': 'dedh', 'ढाई': 'dhai', 'सवा': 'sava', 'साढ़े': 'saadhe', 'पौने': 'paune',
  'छः': '6', 'छ': '6', 'चवालीस': '44',
  'स्विगी': 'swiggy', 'ज़ोमैटो': 'zomato', 'जोमाटो': 'zomato', 'ज़ोमाटो': 'zomato',
  'रैपिडो': 'rapido', 'रेपिडो': 'rapido', 'ब्लिंकिट': 'blinkit', 'उबर': 'uber', 'ओला': 'ola', 'ज़ेप्टो': 'zepto',
  'पेट्रोल': 'petrol', 'डीजल': 'diesel', 'डीज़ल': 'diesel', 'सीएनजी': 'cng',
  'लंच': 'lunch', 'खाना': 'khana', 'चाय': 'chai', 'नाश्ता': 'nashta', 'पानी': 'paani', 'डिनर': 'dinner',
  'रिचार्ज': 'recharge', 'पंचर': 'puncture', 'रिपेयर': 'repair', 'सर्विस': 'service', 'मैकेनिक': 'mechanic',
  'पार्किंग': 'parking', 'टोल': 'toll', 'किराया': 'kiraya', 'खर्चा': 'kharcha', 'खर्च': 'kharch',
  'ऑर्डर': 'order', 'आर्डर': 'order', 'डिलीवरी': 'delivery', 'ट्रिप': 'trip', 'राइड': 'ride', 'सवारी': 'sawari',
  'टिप': 'tip', 'इंसेंटिव': 'incentive', 'बोनस': 'bonus',
  'कमाया': 'kamaya', 'कमाई': 'kamai', 'कमाए': 'kamaye', 'मिला': 'mila', 'मिले': 'mile',
  'हाँ': 'haan', 'हां': 'haan', 'हा': 'haa', 'जी': 'ji', 'ठीक': 'theek', 'सही': 'sahi', 'ओके': 'ok', 'यस': 'yes', 'सेव': 'save',
  'नहीं': 'nahi', 'नही': 'nahi', 'ना': 'na', 'मत': 'mat', 'गलत': 'galat', 'ग़लत': 'galat', 'नो': 'no', 'कैंसल': 'cancel',
  'बचाओ': 'bachao', 'मदद': 'madad', 'हेल्प': 'help', 'एक्सीडेंट': 'accident',
  'आज': 'aaj', 'कितना': 'kitna', 'कितनी': 'kitni', 'कितने': 'kitne', 'हिसाब': 'hisaab', 'टोटल': 'total',
  'पंप': 'pump', 'अस्पताल': 'aspatal', 'हॉस्पिटल': 'hospital', 'पास': 'paas', 'कहाँ': 'kahan', 'कहां': 'kahan',
  'नजदीक': 'nazdeek', 'नज़दीक': 'nazdeek', 'दुकान': 'dukaan', 'गैराज': 'garage',
};

// Devanagari number words 1..99 in order. दो stays 'do' so the "do" ambiguity rule applies.
const DEVA_NUMBERS = (
  'एक दो तीन चार पांच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस ' +
  'इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस ' +
  'छत्तीस सैंतीस अड़तीस उनतालीस चालीस इकतालीस बयालीस तैंतालीस चौवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस ' +
  'उनचास पचास इक्यावन बावन तिरेपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ इकसठ बासठ तिरेसठ चौंसठ पैंसठ ' +
  'छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्यासी ' +
  'अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे ' +
  'पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे'
).split(' ');

const DEVA = {};
DEVA_NUMBERS.forEach((w, i) => { DEVA[stripMarks(w)] = i === 1 ? 'do' : String(i + 1); });
for (const [w, r] of Object.entries(DEVA_WORDS)) DEVA[stripMarks(w)] = r;

function tokenize(text) {
  let s = stripMarks(String(text ?? '')).toLowerCase();
  s = s.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));
  s = s.replace(/₹/g, ' rs ');
  s = s.replace(/(\d),(?=\d)/g, '$1'); // 1,200 and 1,00,000
  s = s.replace(/[।॥]/g, ' '); // danda
  s = s.replace(/(\d)([a-zऀ-ॿ])/g, '$1 $2').replace(/([a-zऀ-ॿ])(\d)/g, '$1 $2');
  s = s.replace(/[^a-z0-9.ऀ-ॿ]+/g, ' ');
  s = s.replace(/\.(?!\d)|(?<!\d)\./g, ' ');
  s = s.replace(/\bblink it\b/g, 'blinkit');
  return s
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => DEVA[t] ?? t)
    .map((t) => (/^\d/.test(t) ? t : key(t)));
}

// ---------- numbers ----------

const HINDI = `1 ek|3 teen tin|4 char chaar|5 paanch panch|6 chhe chhah chah che chheh|7 saat|8 aath|9 nau
|10 das dus|11 gyarah gyara gyaarah|12 barah baarah bara|13 terah tera|14 chaudah chauda|15 pandrah pandra pandhrah
|16 solah sola|17 satrah satra sattrah|18 atharah athara attharah|19 unnis unees unnees|20 bees bis
|21 ikkis ikkees ekkis|22 baais bais baees|23 teis teyis tais|24 chaubis chaubees chobis
|25 pachchis pachis pachees pachchees pacchis|26 chhabbis chabbis chhabees|27 sattais sattaees satais
|28 atthais athais atthaees athaees|29 untis untees unatis|30 tees tis|31 iktis iktees ikattis
|32 battis batees battees|33 taintis tetis taitees tentis|34 chautis chautees chontis chauntis
|35 paintis pentis paitees paintees|36 chhattis chattis chhatees|37 saintis sentis saitees
|38 adtis artis adtees artees|39 untalis untaalis unchalis untaalees|40 chalis chaalis chalees chaalees
|41 iktalis iktaalis iktaalees|42 bayalis byalis bayaalees beyalis|43 taintalis tetalis taitaalees
|44 chauvalis chawalis chavaalees chauwalis chavalis|45 paintalis pentalis paintaalis paintaalees
|46 chhiyalis chiyalis chhiyaalees|47 saintalis sentalis saintaalees|48 adtalis artalis adtaalees
|49 unchas unchaas|50 pachas pachaas|51 ikyavan ikyawan|52 bavan baavan bawan|53 tirpan tirepan
|54 chauvan chauwan|55 pachpan pachpaan|56 chhappan chappan|57 sattavan sattawan|58 atthavan athavan athawan
|59 unsath unsaath|60 saath sath|61 iksath iksaath|62 basath baasath|63 tirsath tiresath|64 chausath chaunsath
|65 painsath pensath|66 chhiyasath chiyasath|67 sadsath sarsath|68 adsath arsath|69 unhattar|70 sattar
|71 ikhattar|72 bahattar|73 tihattar|74 chauhattar|75 pachhattar pachattar|76 chhihattar chihattar
|77 sathattar satattar|78 athhattar athattar|79 unasi unaasi unyasi|80 assi asi|81 ikyasi|82 bayasi
|83 tirasi|84 chaurasi|85 pachasi|86 chhiyasi|87 sattasi|88 athasi atthasi|89 navasi nawasi|90 nabbe nabe
|91 ikyanve ikyaanve|92 baanve banve|93 tiranve|94 chauranve|95 pachanve pachaanve|96 chhiyanve
|97 sattanve|98 atthanve athanve|99 ninyanve ninanve`;

const ENGLISH = `1 one|2 two|3 three|4 four|5 five|6 six|7 seven|8 eight|9 nine|10 ten|11 eleven|12 twelve
|13 thirteen|14 fourteen|15 fifteen|16 sixteen|17 seventeen|18 eighteen|19 nineteen|20 twenty|30 thirty
|40 forty fourty|50 fifty|60 sixty|70 seventy|80 eighty|90 ninety`;

const NUM_WORDS = new Map(); // key -> value
for (const table of [HINDI, ENGLISH]) {
  for (const row of table.split('|')) {
    const [n, ...words] = row.trim().split(/\s+/);
    for (const w of words) NUM_WORDS.set(key(w), Number(n));
  }
}
for (const w of ['dedh', 'derh', 'dhed']) NUM_WORDS.set(key(w), 1.5);
for (const w of ['dhai', 'dhaai', 'adhai', 'dhaee']) NUM_WORDS.set(key(w), 2.5);

const MULTIPLIERS = new Map([
  ...['sau', 'hundred'].map((w) => [key(w), 100]),
  ...['hazaar', 'hazar', 'hajar', 'hajaar', 'hazzar', 'thousand'].map((w) => [key(w), 1000]),
  ...['lakh', 'lakhs', 'lac', 'lacs'].map((w) => [key(w), 100000]),
  ['k', 1000],
]);

const FRACTIONS = new Map([
  ...['sava', 'savaa', 'sawa'].map((w) => [key(w), 0.25]),
  ...['saadhe', 'sadhe', 'saade', 'sade', 'sarhe'].map((w) => [key(w), 0.5]),
  ...['paune', 'pone', 'paone'].map((w) => [key(w), -0.25]),
]);

const CURRENCY = keySet(['rs', 'rupaye', 'rupay', 'rupaya', 'rupees', 'rupee', 'rupiya', 'rupaiya',
  'rupaiye', 'rupye', 'rupe', 'rupiye', 'inr', 'rupaiyaa']);

function classify(tokens, i) {
  const t = tokens[i];
  if (/^\d+(\.\d+)?$/.test(t)) return { kind: 'num', value: parseFloat(t), word: false };
  if (t === 'do') {
    // "do" is 2 only next to a multiplier, a currency word, or after sava/saadhe/paune.
    // Otherwise it is English "do" or Hindi "give" (save kar do).
    const next = tokens[i + 1];
    const prev = tokens[i - 1];
    const nextMult = MULTIPLIERS.has(next) && next !== 'k';
    if (nextMult || CURRENCY.has(next) || FRACTIONS.has(prev)) return { kind: 'num', value: 2, word: true };
    return null;
  }
  if (NUM_WORDS.has(t)) return { kind: 'num', value: NUM_WORDS.get(t), word: true };
  if (MULTIPLIERS.has(t)) return { kind: 'mult', value: MULTIPLIERS.get(t), needsNum: t === 'k' };
  if (FRACTIONS.has(t)) return { kind: 'frac', value: FRACTIONS.get(t) };
  return null;
}

const round2 = (v) => Math.round(v * 100) / 100;

// Returns [{ value, start, end }] for every number phrase, with token positions.
function findNumbers(tokens) {
  const out = [];
  let total = 0;
  let cur = 0;
  let has = false;
  let frac = 0;
  let start = -1;
  let lastPlain = false;
  let lastTens = false;
  let lastMult = Infinity;

  const reset = () => {
    total = 0; cur = 0; has = false; frac = 0; start = -1;
    lastPlain = false; lastTens = false; lastMult = Infinity;
  };
  const flush = (end) => {
    if (has) out.push({ value: round2(total + cur + (frac && cur ? frac : 0)), start, end });
    reset();
  };
  const begin = (i) => { if (!has && !frac) start = i; };

  for (let i = 0; i < tokens.length; i++) {
    const c = classify(tokens, i);

    if (!c) {
      // "two hundred and fifty"
      if (tokens[i] === 'and' && has && classify(tokens, i + 1)?.kind === 'num') continue;
      flush(i - 1);
      continue;
    }

    if (c.kind === 'frac') {
      if (has) flush(i - 1);
      frac = c.value;
      start = i;
      continue;
    }

    if (c.kind === 'num') {
      const v = c.value;
      if (has) {
        if (lastTens && c.word && v < 10) { // "forty five"
          cur += v;
          lastTens = false;
          continue;
        }
        if (lastPlain || v >= lastMult) flush(i - 1);
      }
      begin(i);
      cur += v;
      has = true;
      lastPlain = true;
      lastTens = c.word && v >= 20 && v < 100 && v % 10 === 0;
      continue;
    }

    // multiplier
    if (c.needsNum && !lastPlain) { flush(i - 1); continue; } // bare "k"
    begin(i);
    const base = (cur || 1) + frac;
    frac = 0;
    if (c.value === 100) cur = base * 100;
    else { total += base * c.value; cur = 0; }
    has = true;
    lastPlain = false;
    lastTens = false;
    lastMult = c.value;
  }
  flush(tokens.length - 1);
  return out;
}

// The number said next to "rupaye"/"rs"/"₹" wins; otherwise the largest number.
function pickAmount(tokens) {
  const nums = findNumbers(tokens).filter((n) => n.value > 0);
  if (!nums.length) return null;
  const withCurrency = nums.find((n) => CURRENCY.has(tokens[n.end + 1]) || CURRENCY.has(tokens[n.start - 1]));
  if (withCurrency) return withCurrency.value;
  return Math.max(...nums.map((n) => n.value));
}

// ---------- vocabulary ----------

const PLATFORMS = new Map();
const PLATFORM_ALIASES = {
  Swiggy: ['swiggy', 'swigy', 'swiggi', 'sviggy', 'swigi', 'instamart'],
  Zomato: ['zomato', 'zomatto', 'jomato', 'zomatu', 'zometo', 'zomoto'],
  Rapido: ['rapido', 'repido', 'rapidoo', 'rapeedo'],
  Blinkit: ['blinkit', 'blinket', 'blinkitt', 'blinkut'],
  Uber: ['uber', 'ubar'],
  Ola: ['ola'],
  Zepto: ['zepto', 'jepto'],
  Dunzo: ['dunzo'],
  Porter: ['porter'],
};
for (const [name, aliases] of Object.entries(PLATFORM_ALIASES)) {
  for (const a of aliases) PLATFORMS.set(key(a), name);
}
const RIDE_PLATFORMS = new Set(['Rapido', 'Uber', 'Ola']);

const EXPENSES = new Map();
const EXPENSE_WORDS = {
  fuel: ['petrol', 'diesel', 'cng', 'fuel', 'tel'],
  food: ['lunch', 'dinner', 'khana', 'nashta', 'breakfast', 'chai', 'tea', 'coffee', 'paani', 'water',
    'food', 'snacks', 'snack', 'khaana'],
  phone: ['recharge', 'data', 'mobile'],
  repair: ['repair', 'puncture', 'service', 'servicing', 'mechanic', 'tyre', 'tire'],
  parking: ['parking'],
  toll: ['toll'],
  rent: ['kiraya', 'rent', 'emi'],
  other: ['kharcha', 'kharch', 'spent', 'expense', 'diya', 'diye', 'paid', 'challan', 'fine'],
};
for (const [cat, words] of Object.entries(EXPENSE_WORDS)) {
  for (const w of words) EXPENSES.set(key(w), cat);
}

// Earning cue -> category (null = generic earning word).
const EARNINGS = new Map();
const EARNING_WORDS = {
  order: ['order', 'orders', 'delivery', 'deliveries', 'parcel'],
  ride: ['trip', 'trips', 'ride', 'rides', 'sawari', 'savari'],
  tip: ['tip', 'tips'],
  incentive: ['incentive', 'incentives', 'bonus'],
  '': ['kamaya', 'kamaye', 'kamai', 'mila', 'mile', 'earned', 'earning', 'earnings', 'payout', 'income', 'got'],
};
for (const [cat, words] of Object.entries(EARNING_WORDS)) {
  for (const w of words) EARNINGS.set(key(w), cat || null);
}

const SOS_WORDS = keySet(['help', 'bachao', 'bachaao', 'bachav', 'sos', 'emergency', 'madad', 'accident']);
const YES_WORDS = keySet(['haan', 'han', 'ha', 'haa', 'haanji', 'hanji', 'ji', 'yes', 'yeah', 'yep', 'yup',
  'ok', 'okay', 'theek', 'thik', 'sahi', 'save', 'correct', 'right', 'done', 'bilkul', 'confirm']);
const NO_WORDS = keySet(['nahi', 'nahin', 'nai', 'na', 'no', 'nope', 'galat', 'wrong', 'cancel', 'mat', 'nako']);

const HOW_MUCH = keySet(['kitna', 'kitni', 'kitne']);
const EARN_SUMMARY = keySet(['kamaya', 'kamai', 'kamaye', 'kamayi', 'earn', 'earning', 'earnings', 'earned', 'income',
  'hisaab', 'hisab']);
const SUMMARY_WORDS = keySet(['hisaab', 'hisab', 'summary', 'total', 'report']);
const TODAY = keySet(['aaj', 'today', 'todays']);

const STRONG_PLACES = keySet(['pump', 'hospital', 'aspatal', 'aspataal', 'garage', 'atm', 'clinic', 'medical',
  'chemist', 'police', 'thana', 'shop', 'dukaan', 'dukan']);
const PLACES = new Set([...STRONG_PLACES, ...keySet(['petrol', 'cng', 'puncture', 'mechanic', 'doctor'])]);
const NEAR_CUES = keySet(['nearest', 'nearby', 'near', 'paas', 'kahan', 'kaha', 'kidhar', 'dhundo', 'dhundho',
  'find', 'where', 'search', 'closest', 'nazdeek', 'najdeek', 'nazdik']);

const anyIn = (tokens, set) => tokens.some((t) => set.has(t));

// ---------- public API ----------

export function parseEntry(text) {
  if (typeof text !== 'string' && typeof text !== 'number') return null;
  const tokens = tokenize(text);
  const amount = pickAmount(tokens);
  if (!amount) return null;

  const platform = tokens.map((t) => PLATFORMS.get(t)).find(Boolean) ?? null;

  const expenseCategory = tokens.map((t) => EXPENSES.get(t)).find(Boolean);
  if (expenseCategory) return { type: 'expense', amount, platform, category: expenseCategory };

  const cues = tokens.filter((t) => EARNINGS.has(t));
  if (!cues.length && !platform) return null; // a bare "200" is ambiguous: let the UI ask again

  const specific = cues.map((t) => EARNINGS.get(t)).find(Boolean);
  const category = specific ?? (RIDE_PLATFORMS.has(platform) ? 'ride' : 'order');
  return { type: 'earning', amount, platform, category };
}

export function parseIntent(text) {
  if (typeof text !== 'string' && typeof text !== 'number') return 'unknown';
  const tokens = tokenize(text);
  if (!tokens.length) return 'unknown';

  if (anyIn(tokens, SOS_WORDS)) return 'sos';
  if (parseEntry(text)) return 'log';

  const today = anyIn(tokens, TODAY);
  if (
    (anyIn(tokens, HOW_MUCH) && anyIn(tokens, EARN_SUMMARY)) ||
    anyIn(tokens, SUMMARY_WORDS) ||
    (today && anyIn(tokens, EARN_SUMMARY)) ||
    (tokens.includes(key('how')) && tokens.includes(key('much')))
  ) return 'summary';

  const hasNumber = findNumbers(tokens).length > 0;
  if (anyIn(tokens, PLACES) && (anyIn(tokens, NEAR_CUES) || (!hasNumber && anyIn(tokens, STRONG_PLACES)))) {
    return 'nearby';
  }

  if (anyIn(tokens, NO_WORDS)) return 'no';
  if (anyIn(tokens, YES_WORDS)) return 'yes';
  return 'unknown';
}
