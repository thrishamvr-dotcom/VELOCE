// Veloce Income Statistics: beautiful graphical breakdown of rider earnings.
// Daily, Weekly, and Monthly bar charts matching Veloce's Navy + Silver + Amber design.
import { getRange } from './storage.js';

export const INCOME_STATS_I18N = {
  'en-IN': {
    title: 'Income Statistics',
    daily: 'Daily',
    weekly: 'Weekly',
    monthly: 'Monthly',
    totalRevenue: 'Total Revenue',
    ordersCompleted: 'Order Completed',
    onlineIncome: 'Online Income',
    fuelExpenses: 'Fuel & Expenses',
    netProfit: 'Net Profit',
    checkProfit: '🧮 Check Order Profit',
    viewStatement: '📄 View Verified Statement',
    back: 'Back',
    today: 'Today',
    thisWeek: 'This Week',
    thisMonth: 'This Month',
    platforms: 'Platform Breakdown',
    noIncome: 'No income logged for this period',
    direct: 'Direct / Cash',
  },
  'hi-IN': {
    title: 'कमाई के आंकड़े',
    daily: 'दैनिक',
    weekly: 'साप्ताहिक',
    monthly: 'मासिक',
    totalRevenue: 'कुल कमाई',
    ordersCompleted: 'ऑर्डर पूरे किए',
    onlineIncome: 'ऑनलाइन कमाई',
    fuelExpenses: 'पेट्रोल और खर्च',
    netProfit: 'शुद्ध मुनाफा',
    checkProfit: '🧮 ऑर्डर मुनाफा जांचें',
    viewStatement: '📄 रसीद और विवरण देखें',
    back: 'पीछे',
    today: 'आज',
    thisWeek: 'इस हफ्ते',
    thisMonth: 'इस महीने',
    platforms: 'प्लेटफ़ॉर्म विवरण',
    noIncome: 'इस अवधि में कोई कमाई दर्ज नहीं',
    direct: 'सीधा / नकद',
  },
  'mr-IN': {
    title: 'कमाईची आकडेवारी',
    daily: 'दैनिक',
    weekly: 'साप्ताहिक',
    monthly: 'मासिक',
    totalRevenue: 'एकूण महसूल',
    ordersCompleted: 'ऑर्डर्स पूर्ण',
    onlineIncome: 'ऑनलाइन कमाई',
    fuelExpenses: 'इंधन आणि खर्च',
    netProfit: 'निव्वळ नफा',
    checkProfit: '🧮 ऑर्डर नफा तपासा',
    viewStatement: '📄 पावती आणि तपशील पहा',
    back: 'मागे',
    today: 'आज',
    thisWeek: 'या आठवड्यात',
    thisMonth: 'या महिन्यात',
    platforms: 'प्लॅटफॉर्म तपशील',
    noIncome: 'या कालावधीत कोणतीही कमाई नाही',
    direct: 'थेट / रोख',
  },
  'bn-IN': {
    title: 'আয়ের পরিসংখ্যান',
    daily: 'দৈনিক',
    weekly: 'সাপ্তাহিক',
    monthly: 'মাসিক',
    totalRevenue: 'মোট আয়',
    ordersCompleted: 'সম্পূর্ণ অর্ডার',
    onlineIncome: 'অনলাইন আয়',
    fuelExpenses: 'পেট্রোল ও খরচ',
    netProfit: 'নিট লাভ',
    checkProfit: '🧮 অর্ডার লাভ যাচাই',
    viewStatement: '📄 আয়ের রসিদ দেখুন',
    back: 'পিছনে',
    today: 'আজ',
    thisWeek: 'এই সপ্তাহে',
    thisMonth: 'এই মাসে',
    platforms: 'প্ল্যাটফর্ম বিভাজন',
    noIncome: 'এই সময়ে কোনো আয় নথিভুক্ত নেই',
    direct: 'সরাসরি / নগদ',
  },
  'ta-IN': {
    title: 'வருமான புள்ளிவிவரங்கள்',
    daily: 'தினசரி',
    weekly: 'வாராந்திர',
    monthly: 'மாதாந்திர',
    totalRevenue: 'மொத்த வருவாய்',
    ordersCompleted: 'நிறைவுசெய்த ஆர்டர்கள்',
    onlineIncome: 'ஆன்லைன் வருமானம்',
    fuelExpenses: 'எரிபொருள் & செலவுகள்',
    netProfit: 'நிகர லாபம்',
    checkProfit: '🧮 ஆர்டர் லாபம் சரிபார்',
    viewStatement: '📄 ரசீதைப் பார்',
    back: 'பின்செல்',
    today: 'இன்று',
    thisWeek: 'இந்த வாரம்',
    thisMonth: 'இந்த மாதம்',
    platforms: 'தளம் வாரியாக',
    noIncome: 'இந்த காலத்தில் வருமானம் இல்லை',
    direct: 'நேரடி / ரொக்கம்',
  },
  'te-IN': {
    title: 'ఆదాయ గణాంకాలు',
    daily: 'రోజువారీ',
    weekly: 'వారపు',
    monthly: 'నెలవారీ',
    totalRevenue: 'మొత్తం ఆదాయం',
    ordersCompleted: 'పూర్తయిన ఆర్డర్లు',
    onlineIncome: 'ఆన్‌లైన్ ఆదాయం',
    fuelExpenses: 'పెట్రోల్ & ఖర్చులు',
    netProfit: 'నికర లాభం',
    checkProfit: '🧮 ఆర్డర్ లాభం తనిఖీ',
    viewStatement: '📄 రసీదు చూడండి',
    back: 'వెనుకకు',
    today: 'ఈరోజు',
    thisWeek: 'ఈ వారం',
    thisMonth: 'ఈ నెల',
    platforms: 'ప్లాట్‌ఫారమ్‌లు',
    noIncome: 'ఈ సమయంలో ఆదాయం నమోదు కాలేదు',
    direct: 'ప్రత్యక్ష / నగదు',
  },
  'kn-IN': {
    title: 'ಆದಾಯ ಅಂಕಿಅಂಶಗಳು',
    daily: 'ದೈನಂದಿನ',
    weekly: 'ವಾರದ',
    monthly: 'ಮಾಸಿಕ',
    totalRevenue: 'ಒಟ್ಟು ಆದಾಯ',
    ordersCompleted: 'ಪೂರ್ಣಗೊಂಡ ಆರ್ಡರ್‌ಗಳು',
    onlineIncome: 'ಆನ್‌ಲೈನ್ ಆದಾಯ',
    fuelExpenses: 'ಇಂಧನ ಮತ್ತು ವೆಚ್ಚಗಳು',
    netProfit: 'ನಿವ್ವಳ ಲಾಭ',
    checkProfit: '🧮 ಆರ್ಡರ್ ಲಾಭ ಪರಿಶೀಲಿಸಿ',
    viewStatement: '📄 ರಸೀದಿ ನೋಡಿ',
    back: 'ಹಿಂದೆ',
    today: 'ಇಂದು',
    thisWeek: 'ಈ ವಾರ',
    thisMonth: 'ಈ ತಿಂಗಳು',
    platforms: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್‌ಗಳು',
    noIncome: 'ಈ ಅವಧಿಯಲ್ಲಿ ಯಾವುದೇ ಆದಾಯವಿಲ್ಲ',
    direct: 'ನೇರ / ನಗದು',
  },
  'ml-IN': {
    title: 'വരുമാന സ്ഥിതിവിവരക്കണക്കുകൾ',
    daily: 'ദിവസേന',
    weekly: 'പ്രതിവാരം',
    monthly: 'പ്രതിമാസം',
    totalRevenue: 'ആകെ വരുമാനം',
    ordersCompleted: 'പൂർത്തിയായ ഓർഡറുകൾ',
    onlineIncome: 'ഓൺലൈൻ വരുമാനം',
    fuelExpenses: 'ഇന്ധനവും ചെലവുകളും',
    netProfit: 'അറ്റാദായം',
    checkProfit: '🧮 ലാഭം പരിശോധിക്കുക',
    viewStatement: '📄 രസീത് കാണുക',
    back: 'പിന്നോട്ട്',
    today: 'ഇന്ന്',
    thisWeek: 'ഈ ആഴ്ച',
    thisMonth: 'ഈ മാസം',
    platforms: 'പ്ലാറ്റ്‌ഫോമുകൾ',
    noIncome: 'ഈ കാലയളവിൽ വരുമാനം രേഖപ്പെടുത്തിയിട്ടില്ല',
    direct: 'നേരിട്ട് / പണം',
  },
  'gu-IN': {
    title: 'આવકના આંકડા',
    daily: 'દૈનિક',
    weekly: 'સાપ્તાહિક',
    monthly: 'માસિક',
    totalRevenue: 'કુલ આવક',
    ordersCompleted: 'પૂર્ણ ઓર્ડર',
    onlineIncome: 'ઓનલાઇન આવક',
    fuelExpenses: 'પેટ્રોલ અને ખર્ચ',
    netProfit: 'ચોખ્ખો નફો',
    checkProfit: '🧮 ઓર્ડર નફો ચકાસો',
    viewStatement: '📄 રસીદ જુઓ',
    back: 'પાછળ',
    today: 'આજે',
    thisWeek: 'આ અઠવાડિયે',
    thisMonth: 'આ મહિને',
    platforms: 'પ્લેટફોર્મ વિગત',
    noIncome: 'આ સમયગાળામાં કોઈ આવક નોંધાઈ નથી',
    direct: 'સીધું / રોકડ',
  },
  'pa-IN': {
    title: 'ਕਮਾਈ ਦੇ ਅੰਕੜੇ',
    daily: 'ਰੋਜ਼ਾਨਾ',
    weekly: 'ਹਫ਼ਤਾਵਾਰੀ',
    monthly: 'ਮਹੀਨਾਵਾਰ',
    totalRevenue: 'ਕੁੱਲ ਕਮਾਈ',
    ordersCompleted: 'ਪੂਰੇ ਕੀਤੇ ਆਰਡਰ',
    onlineIncome: 'ਆਨਲਾਈਨ ਕਮਾਈ',
    fuelExpenses: 'ਤੇਲ ਅਤੇ ਖਰਚੇ',
    netProfit: 'ਸ਼ੁੱਧ ਮੁਨਾਫ਼ਾ',
    checkProfit: '🧮 ਮੁਨਾਫ਼ਾ ਜਾਂਚੋ',
    viewStatement: '📄 ਰਸੀਦ ਦੇਖੋ',
    back: 'ਪਿੱਛੇ',
    today: 'ਅੱਜ',
    thisWeek: 'ਇਸ ਹਫ਼ਤੇ',
    thisMonth: 'ਇਸ ਮਹੀਨੇ',
    platforms: 'ਪਲੇਟਫਾਰਮ ਵੇਰਵਾ',
    noIncome: 'ਇਸ ਸਮੇਂ ਕੋਈ ਕਮਾਈ ਦਰਜ ਨਹੀਂ ਹੋਈ',
    direct: 'ਸਿੱਧਾ / ਨਕਦ',
  },
};

const pad = (n) => String(n).padStart(2, '0');
const localDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function fmtCurrency(amount) {
  const n = Number(amount) || 0;
  return '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function getStatsT(lang = 'en-IN') {
  return INCOME_STATS_I18N[lang] || INCOME_STATS_I18N['en-IN'];
}

// Compute buckets for Daily (last 7 days), Weekly (last 5 weeks), Monthly (last 5 months)
export function computeBuckets(timeframe, entries, now = new Date()) {
  const liveEntries = (entries || []).filter((e) => !e.deleted);
  const buckets = [];

  if (timeframe === 'daily') {
    // Last 7 calendar days
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = localDay(d);
      const isToday = i === 0;
      buckets.push({
        key,
        topLabel: String(d.getFullYear()),
        bottomLabel: d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
        displayDate: isToday ? `Today, ${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }),
        filter: (e) => e.day === key,
      });
    }
  } else if (timeframe === 'weekly') {
    // Last 5 weeks (each 7 days)
    for (let i = 4; i >= 0; i--) {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (i * 7 + 6));
      const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (i * 7));
      const startKey = localDay(start);
      const endKey = localDay(end);
      const isCurWeek = i === 0;
      buckets.push({
        key: `w-${i}`,
        topLabel: String(start.getFullYear()),
        bottomLabel: `${start.getDate()} ${start.toLocaleDateString('en-IN', { month: 'short' })}`,
        displayDate: isCurWeek ? `This Week (${start.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} – ${end.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })})` : `${start.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} – ${end.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`,
        filter: (e) => e.day >= startKey && e.day <= endKey,
      });
    }
  } else {
    // Monthly: Last 5 months (like 2026 Mar, Apr, May, Jun, Jul)
    for (let i = 4; i >= 0; i--) {
      const m = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const monthPrefix = `${m.getFullYear()}-${pad(m.getMonth() + 1)}`;
      buckets.push({
        key: monthPrefix,
        topLabel: String(m.getFullYear()),
        bottomLabel: m.toLocaleDateString('en-IN', { month: 'short' }),
        displayDate: m.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }),
        filter: (e) => (e.day || '').startsWith(monthPrefix),
      });
    }
  }

  // Aggregate metrics for each bucket
  return buckets.map((b) => {
    const matching = liveEntries.filter(b.filter);
    let totalRevenue = 0;
    let fuelExpenses = 0;
    let ordersCompleted = 0;
    const platforms = new Map();

    for (const e of matching) {
      const amt = Number(e.amount) || 0;
      if (e.type === 'earning') {
        totalRevenue += amt;
        if (e.category === 'order' || e.category === 'ride' || !e.category) {
          ordersCompleted += 1;
        }
        const plat = (e.platform || 'direct').toLowerCase();
        platforms.set(plat, (platforms.get(plat) || 0) + amt);
      } else if (e.type === 'expense') {
        fuelExpenses += amt;
      }
    }

    return {
      ...b,
      totalRevenue: Math.round(totalRevenue * 100) / 100,
      fuelExpenses: Math.round(fuelExpenses * 100) / 100,
      netProfit: Math.round((totalRevenue - fuelExpenses) * 100) / 100,
      ordersCompleted,
      platforms,
    };
  });
}

// Controller state
let currentMode = 'monthly'; // 'daily' | 'weekly' | 'monthly'
let selectedIndex = 4; // default to most recent bucket
let cachedEntries = [];
let callbacks = {};

export async function openIncomeStatsView(options = {}) {
  callbacks = options;
  const lang = options.lang || 'en-IN';
  const t = getStatsT(lang);

  // Set localized titles & labels
  const titleEl = document.getElementById('inc-title');
  if (titleEl) titleEl.textContent = t.title;

  const tabDaily = document.getElementById('inc-tab-daily');
  if (tabDaily) tabDaily.textContent = t.daily;
  const tabWeekly = document.getElementById('inc-tab-weekly');
  if (tabWeekly) tabWeekly.textContent = t.weekly;
  const tabMonthly = document.getElementById('inc-tab-monthly');
  if (tabMonthly) tabMonthly.textContent = t.monthly;

  const lblRev = document.getElementById('inc-total-lbl');
  if (lblRev) lblRev.textContent = t.totalRevenue;
  const lblOrders = document.getElementById('inc-lbl-orders');
  if (lblOrders) lblOrders.textContent = t.ordersCompleted;
  const lblOnline = document.getElementById('inc-lbl-online');
  if (lblOnline) lblOnline.textContent = t.onlineIncome;
  const lblFuel = document.getElementById('inc-lbl-fuel');
  if (lblFuel) lblFuel.textContent = t.fuelExpenses;
  const lblNet = document.getElementById('inc-lbl-net');
  if (lblNet) lblNet.textContent = t.netProfit;

  const btnOrder = document.getElementById('inc-btn-order');
  if (btnOrder) btnOrder.textContent = t.checkProfit;
  const btnRcpt = document.getElementById('inc-btn-rcpt');
  if (btnRcpt) btnRcpt.textContent = t.viewStatement;

  // Fetch entries for up to 180 days (6 months)
  try {
    cachedEntries = await getRange(180);
  } catch {
    cachedEntries = [];
  }

  // Ensure default mode is monthly or user preference
  currentMode = options.mode || 'monthly';
  selectedIndex = currentMode === 'daily' ? 6 : 4;

  wireEvents(lang);
  renderView(lang);
}

let curLang = 'en-IN'; // tabs re-render in the language of the latest open (not the first one)
function wireEvents(lang) {
  curLang = lang;
  // Tab switching
  ['daily', 'weekly', 'monthly'].forEach((m) => {
    const el = document.getElementById(`inc-tab-${m}`);
    if (el && !el.dataset.wired) {
      el.dataset.wired = '1';
      el.addEventListener('click', () => {
        currentMode = m;
        selectedIndex = m === 'daily' ? 6 : 4;
        renderView(curLang);
      });
    }
  });

  // Back button
  const backBtn = document.getElementById('inc-back');
  if (backBtn && !backBtn.dataset.wired) {
    backBtn.dataset.wired = '1';
    backBtn.addEventListener('click', () => {
      if (typeof callbacks.onBack === 'function') callbacks.onBack();
    });
  }

  // Check order profit
  const btnOrder = document.getElementById('inc-btn-order');
  if (btnOrder && !btnOrder.dataset.wired) {
    btnOrder.dataset.wired = '1';
    btnOrder.addEventListener('click', () => {
      if (typeof callbacks.onCheckProfit === 'function') callbacks.onCheckProfit();
    });
  }

  // View verified statement
  const btnRcpt = document.getElementById('inc-btn-rcpt');
  if (btnRcpt && !btnRcpt.dataset.wired) {
    btnRcpt.dataset.wired = '1';
    btnRcpt.addEventListener('click', () => {
      if (typeof callbacks.onViewReceipt === 'function') callbacks.onViewReceipt();
    });
  }

  // Theme toggle button
  const themeBtn = document.getElementById('inc-theme-btn');
  if (themeBtn && !themeBtn.dataset.wired) {
    themeBtn.dataset.wired = '1';
    themeBtn.addEventListener('click', () => {
      const isDark = document.body.classList.contains('dark-mode');
      if (typeof callbacks.onToggleTheme === 'function') {
        callbacks.onToggleTheme(!isDark);
      } else {
        document.body.classList.toggle('dark-mode');
        themeBtn.textContent = document.body.classList.contains('dark-mode') ? '☀️' : '🌙';
      }
    });
  }
}

function renderView(lang) {
  const t = getStatsT(lang);

  // 1. Update tab active states
  ['daily', 'weekly', 'monthly'].forEach((m) => {
    const el = document.getElementById(`inc-tab-${m}`);
    if (el) el.classList.toggle('on', m === currentMode);
  });

  // 2. Compute bucket stats
  const buckets = computeBuckets(currentMode, cachedEntries);
  if (selectedIndex < 0 || selectedIndex >= buckets.length) {
    selectedIndex = buckets.length - 1;
  }

  // 3. Render bars
  const barsWrap = document.getElementById('inc-bars');
  if (barsWrap) {
    barsWrap.innerHTML = '';
    const maxVal = Math.max(...buckets.map((b) => b.totalRevenue), 50);

    buckets.forEach((b, idx) => {
      const col = document.createElement('div');
      col.className = `inc-col ${idx === selectedIndex ? 'active' : ''}`;
      col.setAttribute('role', 'button');
      col.setAttribute('aria-label', `${b.bottomLabel}: ${fmtCurrency(b.totalRevenue)}`);

      // Track + capsule bar
      const track = document.createElement('div');
      track.className = 'inc-col-track';

      const bar = document.createElement('div');
      bar.className = 'inc-bar';

      // Height between 14% and 100% so even zero values have an interactive base
      const pct = b.totalRevenue > 0
        ? Math.max(14, Math.round((b.totalRevenue / maxVal) * 100))
        : 14;
      bar.style.height = `${pct}%`;

      track.appendChild(bar);
      col.appendChild(track);

      // Label below bar
      const lbl = document.createElement('div');
      lbl.className = 'inc-col-label';

      const yrSpan = document.createElement('span');
      yrSpan.className = 'yr';
      yrSpan.textContent = b.topLabel;

      const valSpan = document.createElement('span');
      valSpan.textContent = b.bottomLabel;

      lbl.appendChild(yrSpan);
      lbl.appendChild(valSpan);
      col.appendChild(lbl);

      col.addEventListener('click', () => {
        selectedIndex = idx;
        renderActiveBucket(buckets[idx], t);
        // Update bar classes
        barsWrap.querySelectorAll('.inc-col').forEach((c, i) => {
          c.classList.toggle('active', i === selectedIndex);
        });
      });

      barsWrap.appendChild(col);
    });
  }

  // 4. Render details for selected bucket
  renderActiveBucket(buckets[selectedIndex], t);
}

function renderActiveBucket(b, t) {
  if (!b) return;

  // Big Total Revenue
  const totalVal = document.getElementById('inc-total-val');
  if (totalVal) totalVal.textContent = fmtCurrency(b.totalRevenue);

  // Period label badge
  const periodBadge = document.getElementById('inc-period-badge');
  if (periodBadge) periodBadge.textContent = b.displayDate;

  // Orders count
  const ordersVal = document.getElementById('inc-val-orders');
  if (ordersVal) ordersVal.textContent = String(b.ordersCompleted);

  // Online income
  const onlineVal = document.getElementById('inc-val-online');
  if (onlineVal) onlineVal.textContent = fmtCurrency(b.totalRevenue);

  // Fuel & Expenses
  const fuelVal = document.getElementById('inc-val-fuel');
  if (fuelVal) fuelVal.textContent = fmtCurrency(b.fuelExpenses);

  // Net Profit
  const netVal = document.getElementById('inc-val-net');
  if (netVal) {
    netVal.textContent = fmtCurrency(b.netProfit);
    netVal.classList.toggle('inc-spend', b.netProfit < 0);
    netVal.classList.toggle('inc-profit', b.netProfit >= 0);
  }

  // Platforms pill breakdown
  const platWrap = document.getElementById('inc-platforms');
  if (platWrap) {
    platWrap.innerHTML = '';
    if (b.platforms && b.platforms.size > 0) {
      platWrap.hidden = false;
      const sorted = [...b.platforms.entries()].sort((a, b) => b[1] - a[1]);
      for (const [name, amt] of sorted) {
        const pill = document.createElement('span');
        pill.className = 'inc-platform-pill';
        const displayName = name === 'direct' ? (t.direct || 'Direct') : (name.charAt(0).toUpperCase() + name.slice(1));
        pill.innerHTML = `<span>${displayName}</span> <b>${fmtCurrency(amt)}</b>`;
        platWrap.appendChild(pill);
      }
    } else {
      platWrap.hidden = true;
    }
  }
}
