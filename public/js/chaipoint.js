// Veloce "Chai Point" — Dream Combo:
//   1) Animated Cutting Chai Glass live shift-mood hero (steam + filling liquid + ripple)
//   2) Pocket "Rider Radio" ("Listen to City" ON AIR mode — reads recent notes aloud hands-free)
//   3) Tapri "Sticky Notes" unified stream (ZERO tabs! Auto-sorted color-coded road alerts, tips & feelings)
//   4) One bottom voice bar with smart auto-tagging + optional Anonymous toggle
//
// Works online against /api/community (Postgres/SQLite on Render) and gracefully offline via localStorage.

import { getPosition, haversine, sayDist } from './nearby.js';
import { listen } from './voice.js';

const LOCAL_KEY = 'veloce_chaipoint_local_v1';
const REACTED_KEY = 'veloce_chaipoint_reacted_v1';

// All 10 Indian languages supported by Veloce
const I18N = {
  'en-IN': {
    title: 'Chai Point',
    sub: 'Road alerts, tips & shift vibes',
    moodQ: "How's your shift going?",
    good: 'Good', busy: 'Busy', tough: 'Tough', tired: 'Tired',
    radioIdle: 'Listen to City Radio',
    radioPlay: 'Stop Radio',
    onAir: 'ON AIR',
    offAir: 'TAPRI RADIO',
    alert: 'Road Alert',
    tip: 'Chai Tip',
    feeling: 'Feeling',
    anon: 'Anonymous',
    anonAuthor: 'Anonymous Rider',
    placeholder: 'Speak a road alert, tip, or how you feel…',
    send: 'Pour',
    safe: 'Stay safe',
    same: 'Same',
    help: 'Helpful',
    riders: '{n} riders checked in',
    alerts: '{n} road alerts',
    sample: 'Sample',
    back: 'Back',
    listening: 'Listening… speak your note',
    empty: 'Be the first to pour a note today',
    moodNote: {
      good: 'Good vibes on the road right now',
      busy: 'Streets are buzzing — stay sharp',
      tough: 'Tough shift out there — go gentle',
      tired: 'Many riders feel tired — drink water & rest',
    },
    moodSaved: 'Poured into the glass',
    posted: 'Shared at Chai Point',
    justNow: 'just now',
    noSpeak: 'Could not hear — try typing below',
  },
  'hi-IN': {
    title: 'चाय पॉइंट',
    sub: 'रास्ते के अलर्ट, टिप्स और दिल की बात',
    moodQ: 'आज की शिफ्ट कैसी चल रही है?',
    good: 'बढ़िया', busy: 'व्यस्त', tough: 'मुश्किल', tired: 'थकान',
    radioIdle: 'सिटी रेडियो सुनें',
    radioPlay: 'रेडियो रोकें',
    onAir: 'लाइव',
    offAir: 'टपरी रेडियो',
    alert: 'रोड अलर्ट',
    tip: 'चाय टिप',
    feeling: 'दिल की बात',
    anon: 'गुमनाम',
    anonAuthor: 'एक राइडर',
    placeholder: 'रास्ते का अलर्ट, टिप या अपनी बात बोलें…',
    send: 'शेयर',
    safe: 'ध्यान रखें',
    same: 'मेरे जैसा',
    help: 'मददगार',
    riders: '{n} राइडर जुड़े हैं',
    alerts: '{n} रोड अलर्ट',
    sample: 'उदाहरण',
    back: 'पीछे',
    listening: 'सुन रहे हैं… अपनी बात बोलिए',
    empty: 'आज पहला नोट शेयर करें',
    moodNote: {
      good: 'आज सड़क पर माहौल अच्छा है',
      busy: 'ऑर्डर तेज़ हैं — सुरक्षित चलाएँ',
      tough: 'मुश्किल शिफ्ट है — अपना ध्यान रखें',
      tired: 'कई राइडर थके हैं — पानी पिएँ, आराम करें',
    },
    moodSaved: 'गिलास में जुड़ गया',
    posted: 'चाय पॉइंट पर शेयर हुआ',
    justNow: 'अभी-अभी',
    noSpeak: 'आवाज़ साफ़ नहीं थी — नीचे लिखें',
  },
  'mr-IN': {
    title: 'चहा पॉइंट',
    sub: 'रस्त्याचे अलर्ट, टिप्स आणि मनातील गोष्ट',
    moodQ: 'आजची शिफ्ट कशी सुरू आहे?',
    good: 'छान', busy: 'व्यस्त', tough: 'कठीण', tired: 'थकलो',
    radioIdle: 'सिटी रेडिओ ऐका',
    radioPlay: 'रेडिओ थांबवा',
    onAir: 'लाइव्ह',
    offAir: 'टपरी रेडिओ',
    alert: 'रोड अलर्ट',
    tip: 'चहा टिप',
    feeling: 'मनातील गोष्ट',
    anon: 'निनावी',
    anonAuthor: 'एक रायडर',
    placeholder: 'अलर्ट, टिप किंवा तुमची गोष्ट बोला…',
    send: 'शेअर',
    safe: 'काळजी घ्या',
    same: 'अगदी बरोबर',
    help: 'उपयुक्त',
    riders: '{n} रायडर्स जोडले',
    alerts: '{n} रोड अलर्ट',
    sample: 'नमुना',
    back: 'मागे',
    listening: 'ऐकत आहे… बोला',
    empty: 'आजची पहिली नोंद करा',
    moodNote: {
      good: 'रस्त्यावर वातावरण छान आहे',
      busy: 'काम जोरात आहे — काळजी घ्या',
      tough: 'कठीण शिफ्ट आहे — सांभाळून चला',
      tired: 'अनेक रायडर थकले आहेत — पाणी प्या',
    },
    moodSaved: 'गिलासात मिसळले',
    posted: 'चहा पॉइंटवर शेअर झाले',
    justNow: 'आत्ताच',
    noSpeak: 'ऐकू आले नाही — खाली लिहा',
  },
  'bn-IN': {
    title: 'চায়ের আড্ডা',
    sub: 'রাস্তার সতর্কতা, টিপস ও মনের কথা',
    moodQ: 'আজকের শিফট কেমন যাচ্ছে?',
    good: 'ভালো', busy: 'ব্যস্ত', tough: 'কঠিন', tired: 'ক্লান্ত',
    radioIdle: 'সিটি রেডিও শুনুন',
    radioPlay: 'রেডিও থামান',
    onAir: 'লাইভ',
    offAir: 'টপরি রেডিও',
    alert: 'রাস্তার সতর্কতা',
    tip: 'টিপ',
    feeling: 'অনুভূতি',
    anon: 'বেনামী',
    anonAuthor: 'একজন রাইডার',
    placeholder: 'রাস্তার খবর, টিপ বা মনের কথা বলুন…',
    send: 'পোস্ট',
    safe: 'সাবধানে থাকুন',
    same: 'একই অবস্থা',
    help: 'উপকারী',
    riders: '{n} রাইডার যুক্ত',
    alerts: '{n} সতর্কতা',
    sample: 'নমুনা',
    back: 'পিছনে',
    listening: 'শুনছি… বলুন',
    empty: 'আজ প্রথম নোটটি শেয়ার করুন',
    moodNote: {
      good: 'রাস্তায় আজ ভালো পরিবেশ',
      busy: 'ব্যস্ত সময় — সাবধানে চালান',
      tough: 'কঠিন শিফট — নিজের খেয়াল রাখুন',
      tired: 'অনেকেই ক্লান্ত — জল খান, বিশ্রাম নিন',
    },
    moodSaved: 'কাপে যোগ হয়েছে',
    posted: 'শেয়ার হয়েছে',
    justNow: 'এইমাত্র',
    noSpeak: 'শোনা যায়নি — নিচে লিখুন',
  },
  'ta-IN': {
    title: 'சாய் பாயிண்ட்',
    sub: 'சாலை எச்சரிக்கை, டிப்ஸ் & மனப் பகிர்வு',
    moodQ: 'இன்றைய ஷிப்ட் எப்படி போகிறது?',
    good: 'நல்லது', busy: 'பிஸி', tough: 'கடினம்', tired: 'சோர்வு',
    radioIdle: 'சிட்டி ரேடியோ கேளுங்கள்',
    radioPlay: 'ரேடியோ நிறுத்து',
    onAir: 'நேரலை',
    offAir: 'டீக்கடை ரேடியோ',
    alert: 'சாலை எச்சரிக்கை',
    tip: 'டிப்',
    feeling: 'மன உணர்வு',
    anon: 'ரகசியம்',
    anonAuthor: 'ஒரு ரைடர்',
    placeholder: 'எச்சரிக்கை, டிப் அல்லது உங்கள் உணர்வைச் சொல்லுங்கள்…',
    send: 'பகிர்',
    safe: 'கவனம்',
    same: 'எனக்கும்',
    help: 'உதவியாக இருந்தது',
    riders: '{n} ரைடர்கள் இணைந்துள்ளனர்',
    alerts: '{n} எச்சரிக்கைகள்',
    sample: 'மாதிரி',
    back: 'பின்செல்',
    listening: 'கேட்கிறேன்… பேசுங்கள்',
    empty: 'இன்று முதல் குறிப்பைப் பகிருங்கள்',
    moodNote: {
      good: 'சாலையில் நல்ல சூழல்',
      busy: 'ஆர்டர்கள் அதிகம் — கவனம்',
      tough: 'கடினமான ஷிப்ட் — பாதுகாப்பாகச் செல்லுங்கள்',
      tired: 'பலர் சோர்வாக உள்ளனர் — தண்ணீர் குடியுங்கள்',
    },
    moodSaved: 'கிளாஸில் சேர்ந்தது',
    posted: 'பகிரப்பட்டது',
    justNow: 'இப்போது',
    noSpeak: 'கேட்கவில்லை — கீழே எழுதுங்கள்',
  },
  'te-IN': {
    title: 'చాయ్ పాయింట్',
    sub: 'రోడ్ అలర్ట్‌లు, టిప్స్ & మనసు మాట',
    moodQ: 'ఈరోజు షిఫ్ట్ ఎలా ఉంది?',
    good: 'బాగుంది', busy: 'బిజీ', tough: 'కష్టం', tired: 'అలసట',
    radioIdle: 'సిటీ రేడియో వినండి',
    radioPlay: 'రేడియో ఆపండి',
    onAir: 'లైవ్',
    offAir: 'చాయ్ రేడియో',
    alert: 'రోడ్ అలర్ట్',
    tip: 'టిప్',
    feeling: 'భావన',
    anon: 'పేరు లేకుండా',
    anonAuthor: 'ఓ రైడర్',
    placeholder: 'అలర్ట్, టిప్ లేదా మీ భావన చెప్పండి…',
    send: 'పంచుకో',
    safe: 'జాగ్రత్త',
    same: 'నాకూ అదే',
    help: 'ఉపయోగకరం',
    riders: '{n} రైడర్లు ఉన్నారు',
    alerts: '{n} అలర్ట్‌లు',
    sample: 'నమూనా',
    back: 'వెనుకకు',
    listening: 'వింటున్నాను… చెప్పండి',
    empty: 'ఈరోజు మొదటి నోట్ పంచుకోండి',
    moodNote: {
      good: 'రోడ్డుపై మంచి మూడ్ ఉంది',
      busy: 'ఆర్డర్లు జోరుగా ఉన్నాయి — జాగ్రత్త',
      tough: 'కష్టమైన షిఫ్ట్ — జాగ్రత్తగా నడపండి',
      tired: 'చాలా మంది అలసిపోయారు — నీళ్ళు తాగండి',
    },
    moodSaved: 'గ్లాసులో కలిసింది',
    posted: 'చాయ్ పాయింట్‌లో షేర్ అయింది',
    justNow: 'ఇప్పుడే',
    noSpeak: 'వినపడలేదు — కింద టైప్ చేయండి',
  },
  'kn-IN': {
    title: 'ಚಾಯ್ ಪಾಯಿಂಟ್',
    sub: 'ರಸ್ತೆ ಎಚ್ಚರಿಕೆ, ಸಲಹೆ & ಮನದ ಮಾತು',
    moodQ: 'ಇಂದಿನ ಶಿಫ್ಟ್ ಹೇಗೆ ಸಾಗುತ್ತಿದೆ?',
    good: 'ಚೆನ್ನಾಗಿದೆ', busy: 'ಬ್ಯುಸಿ', tough: 'ಕಷ್ಟ', tired: 'ಸುಸ್ತು',
    radioIdle: 'ಸಿಟಿ ರೇಡಿಯೋ ಕೇಳಿ',
    radioPlay: 'ರೇಡಿಯೋ ನಿಲ್ಲಿಸಿ',
    onAir: 'ಲೈವ್',
    offAir: 'ಟೀ ಅಂಗಡಿ ರೇಡಿಯೋ',
    alert: 'ರಸ್ತೆ ಎಚ್ಚರಿಕೆ',
    tip: 'ಸಲಹೆ',
    feeling: 'ಮನದ ಮಾತು',
    anon: 'ಅನಾಮಧೇಯ',
    anonAuthor: 'ಒಬ್ಬ ರೈಡರ್',
    placeholder: 'ಎಚ್ಚರಿಕೆ, ಸಲಹೆ ಅಥವಾ ನಿಮ್ಮ ಭಾವನೆ ಹೇಳಿ…',
    send: 'ಹಂಚಿ',
    safe: 'ಜಾಗ್ರತೆ',
    same: 'ನನಗೂ ಹಾಗೆ',
    help: 'ಸಹಾಯಕ',
    riders: '{n} ರೈಡರ್‌ಗಳು ಇದ್ದಾರೆ',
    alerts: '{n} ಎಚ್ಚರಿಕೆಗಳು',
    sample: 'ಮಾದರಿ',
    back: 'ಹಿಂದೆ',
    listening: 'ಕೇಳುತ್ತಿದ್ದೇನೆ… ಮಾತನಾಡಿ',
    empty: 'ಇಂದು ಮೊದಲ ನೋಟ್ ಹಂಚಿಕೊಳ್ಳಿ',
    moodNote: {
      good: 'ರಸ್ತೆಯಲ್ಲಿ ಒಳ್ಳೆಯ ವಾತಾವರಣ',
      busy: 'ಆರ್ಡರ್‌ಗಳು ಜೋರಾಗಿವೆ — ಜಾಗ್ರತೆ',
      tough: 'ಕಷ್ಟದ ಶಿಫ್ಟ್ — ಸುರಕ್ಷಿತವಾಗಿರಿ',
      tired: 'ಹಲವರು ಸುಸ್ತಾಗಿದ್ದಾರೆ — ನೀರು ಕುಡಿಯಿರಿ',
    },
    moodSaved: 'ಗ್ಲಾಸ್‌ಗೆ ಸೇರಿತು',
    posted: 'ಹಂಚಿಕೊಳ್ಳಲಾಗಿದೆ',
    justNow: 'ಈಗಷ್ಟೇ',
    noSpeak: 'ಕೇಳಿಸಲಿಲ್ಲ — ಕೆಳಗೆ ಟೈಪ್ ಮಾಡಿ',
  },
  'ml-IN': {
    title: 'ചായ് പോയിന്റ്',
    sub: 'റോഡ് അലേർട്ട്, ടിപ്‌സ് & മനസ്സിലെ കാര്യങ്ങൾ',
    moodQ: 'ഇന്നത്തെ ഷിഫ്റ്റ് എങ്ങനെയുണ്ട്?',
    good: 'നല്ലത്', busy: 'തിരക്ക്', tough: 'കഠിനം', tired: 'ക്ഷീണം',
    radioIdle: 'സിറ്റി റേഡിയോ കേൾക്കൂ',
    radioPlay: 'റേഡിയോ നിർത്തൂ',
    onAir: 'ലൈവ്',
    offAir: 'ചായക്കട റേഡിയോ',
    alert: 'റോഡ് അലേർട്ട്',
    tip: 'ടിപ്പ്',
    feeling: 'വികാരം',
    anon: 'പേരില്ലാതെ',
    anonAuthor: 'ഒരു റൈഡർ',
    placeholder: 'അലേർട്ട്, ടിപ്പ് അല്ലെങ്കിൽ മനസ്സിലുള്ളത് പറയൂ…',
    send: 'പങ്കിടൂ',
    safe: 'സൂക്ഷിക്കൂ',
    same: 'അതേ പോലെ',
    help: 'സഹായകരം',
    riders: '{n} റൈഡർമാർ ഉണ്ട്',
    alerts: '{n} അലേർട്ടുകൾ',
    sample: 'മാതൃക',
    back: 'പിന്നോട്ട്',
    listening: 'കേൾക്കുന്നു… സംസാരിക്കൂ',
    empty: 'ഇന്ന് ആദ്യ കുറിപ്പ് പങ്കിടൂ',
    moodNote: {
      good: 'റോഡിൽ നല്ല അന്തരീക്ഷം',
      busy: 'തിരക്കാണ് — ശ്രദ്ധിച്ചു ഓടിക്കൂ',
      tough: 'കഠിനമായ ഷിഫ്റ്റ് — സുരക്ഷിതരായിരിക്കൂ',
      tired: 'പലർക്കും ക്ഷീണമാണ് — വെള്ളം കുടിക്കൂ',
    },
    moodSaved: 'ഗ്ലാസിൽ ചേർത്തു',
    posted: 'ചായ് പോയിന്റിൽ പങ്കിട്ടു',
    justNow: 'ഇപ്പോൾ',
    noSpeak: 'കേട്ടില്ല — താഴെ ടൈപ്പ് ചെയ്യൂ',
  },
  'gu-IN': {
    title: 'ચાય પોઇન્ટ',
    sub: 'રસ્તાના એલર્ટ, ટિપ્સ અને મનની વાત',
    moodQ: 'આજની શિફ્ટ કેવી ચાલી રહી છે?',
    good: 'સરસ', busy: 'વ્યસ્ત', tough: 'અઘરું', tired: 'થાક',
    radioIdle: 'સિટી રેડિયો સાંભળો',
    radioPlay: 'રેડિયો બંધ કરો',
    onAir: 'લાઇવ',
    offAir: 'ટપરી રેડિયો',
    alert: 'રોડ એલર્ટ',
    tip: 'ટિપ',
    feeling: 'મનની વાત',
    anon: 'અનામી',
    anonAuthor: 'એક રાઇડર',
    placeholder: 'એલર્ટ, ટિપ કે તમારી વાત બોલો…',
    send: 'શેર',
    safe: 'ધ્યાન રાખજો',
    same: 'એવું જ',
    help: 'મદદરૂપ',
    riders: '{n} રાઇડર જોડાયા',
    alerts: '{n} એલર્ટ',
    sample: 'નમૂનો',
    back: 'પાછળ',
    listening: 'સાંભળું છું… બોલો',
    empty: 'આજે પહેલી નોટ શેર કરો',
    moodNote: {
      good: 'રસ્તા પર સારો માહોલ છે',
      busy: 'ઓર્ડર તેજ છે — સાચવીને ચલાવો',
      tough: 'મુશ્કેલ શિફ્ટ — ધ્યાન રાખજો',
      tired: 'ઘણા રાઇડર થાક્યા છે — પાણી પીઓ',
    },
    moodSaved: 'ગ્લાસમાં ઉમેરાયું',
    posted: 'શેર થયું',
    justNow: 'હમણાં જ',
    noSpeak: 'સંભળાયું નહીં — નીચે લખો',
  },
  'pa-IN': {
    title: 'ਚਾਹ ਪੁਆਇੰਟ',
    sub: 'ਸੜਕ ਦੇ ਅਲਰਟ, ਟਿਪਸ ਤੇ ਦਿਲ ਦੀ ਗੱਲ',
    moodQ: 'ਅੱਜ ਦੀ ਸ਼ਿਫਟ ਕਿਵੇਂ ਚੱਲ ਰਹੀ ਹੈ?',
    good: 'ਵਧੀਆ', busy: 'ਵਿਅਸਤ', tough: 'ਔਖਾ', tired: 'ਥਕਾਵਟ',
    radioIdle: 'ਸਿਟੀ ਰੇਡੀਓ ਸੁਣੋ',
    radioPlay: 'ਰੇਡੀਓ ਰੋਕੋ',
    onAir: 'ਲਾਈਵ',
    offAir: 'ਟੱਪਰੀ ਰੇਡੀਓ',
    alert: 'ਰੋਡ ਅਲਰਟ',
    tip: 'ਟਿਪ',
    feeling: 'ਦਿਲ ਦੀ ਗੱਲ',
    anon: 'ਗੁਮਨਾਮ',
    anonAuthor: 'ਇੱਕ ਰਾਈਡਰ',
    placeholder: 'ਅਲਰਟ, ਟਿਪ ਜਾਂ ਆਪਣੀ ਗੱਲ ਬੋਲੋ…',
    send: 'ਸਾਂਝਾ ਕਰੋ',
    safe: 'ਧਿਆਨ ਰੱਖੋ',
    same: 'ਮੇਰੇ ਵਾਂਗ',
    help: 'ਮਦਦਗਾਰ',
    riders: '{n} ਰਾਈਡਰ ਜੁੜੇ',
    alerts: '{n} ਅਲਰਟ',
    sample: 'ਨਮੂਨਾ',
    back: 'ਪਿੱਛੇ',
    listening: 'ਸੁਣ ਰਹੇ ਹਾਂ… ਬੋਲੋ',
    empty: 'ਅੱਜ ਪਹਿਲਾ ਨੋਟ ਸਾਂਝਾ ਕਰੋ',
    moodNote: {
      good: 'ਸੜਕ ਉੱਤੇ ਵਧੀਆ ਮਾਹੌਲ ਹੈ',
      busy: 'ਆਰਡਰ ਤੇਜ਼ ਹਨ — ਸੰਭਲ ਕੇ ਚਲਾਓ',
      tough: 'ਔਖੀ ਸ਼ਿਫਟ — ਆਪਣਾ ਧਿਆਨ ਰੱਖੋ',
      tired: 'ਕਈ ਰਾਈਡਰ ਥੱਕੇ ਹਨ — ਪਾਣੀ ਪੀਓ',
    },
    moodSaved: 'ਗਲਾਸ ਵਿੱਚ ਜੁੜ ਗਿਆ',
    posted: 'ਸਾਂਝਾ ਹੋ ਗਿਆ',
    justNow: 'ਹੁਣੇ-ਹੁਣੇ',
    noSpeak: 'ਸੁਣਾਈ ਨਹੀਂ ਦਿੱਤਾ — ਹੇਠਾਂ ਲਿਖੋ',
  },
};

const MOODS = [
  { id: 'good', emoji: '☀️', color: '#22C55E' },
  { id: 'busy', emoji: '🔥', color: '#F59E0B' },
  { id: 'tough', emoji: '🌧️', color: '#38BDF8' },
  { id: 'tired', emoji: '😮‍💨', color: '#A78BFA' },
];

// Keyword auto-classifier (English + Hinglish + major Indic scripts)
const ALERT_RE = /waterlog|water\s*log|flood|puddle|paani|pani\s*bhara|pothole|gadda|traffic|jam\b|block|closed|accident|police\s*check|nakabandi|checking|slippery|rain\s*water|slow\s*rest|waiting\s*\d+|wait\s*time|delay|late\s*order|gate\s*closed|जलभराव|पानी|गड्ढा|जाम|ट्रैफिक|बंद|हादसा|வெள்ளம்|தண்ணீர்|குழி|போக்குவரத்து|నీరు|గుంట|ట్రాఫిక్|ನೀರು|ಗುಂಡಿ|ಟ್ರಾಫಿಕ್|വെള്ളം|കുഴി|ഗതാഗതം|জল|গর্ত|জ্যাম/i;
const FEELING_RE = /tired|exhaust|thak|stress|sad|lonely|alone|happy|grateful|thank|proud|smile|kind|offered|scared|nervous|hard\s*day|long\s*shift|rough|feel|hurt|burnout|bless|peace|rude|yell|shout|miss\s*home|family|थक|खुश|अकेला|तनाव|धन्यवाद|डर|घर|மனம்|சோர்வு|மகிழ்ச்சி|అలసట|సంతోషం|ಸುಸ್ತು|ಖುಷಿ|ക്ഷീണം|സന്തോഷം|ক্লান্ত|খুশি/i;

export function classifyChaiNote(text) {
  const t = String(text || '').trim();
  if (!t) return 'tip';
  if (ALERT_RE.test(t)) return 'alert';
  if (FEELING_RE.test(t)) return 'feeling';
  return 'tip';
}

const t = (lang, key, vars = {}) => {
  const pack = I18N[lang] || I18N['en-IN'];
  const raw = pack[key] ?? I18N['en-IN'][key] ?? key;
  return typeof raw === 'string' ? raw.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '') : raw;
};

const apiUrl = (p) => new URL(`./api/${p}`, document.baseURI).href;

function timeAgo(iso, lang) {
  const ms = Date.now() - Date.parse(iso || '');
  if (!Number.isFinite(ms) || ms < 60e3) return t(lang, 'justNow');
  const m = Math.round(ms / 60e3);
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.round(h / 24)}d`;
}

function el(tag, cls, txt) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (txt != null) n.textContent = txt;
  return n;
}

// Shown ONLY when there are no real posts yet so first-time riders & demos feel alive
function sampleNotes() {
  const now = Date.now();
  return [
    {
      id: 'sample-alert',
      kind: 'alert',
      author: 'Arjun',
      area: 'Main Junction',
      text: 'Waterlogging near the flyover underpass — left lane is clearer, go slow.',
      lang: 'en-IN',
      createdAt: new Date(now - 14 * 60e3).toISOString(),
      react: { safe: 6, same: 2, help: 9 },
      sample: true,
    },
    {
      id: 'sample-feeling',
      kind: 'feeling',
      author: 'Anonymous Rider',
      area: '',
      text: 'Long evening in the rain. A security uncle offered hot chai and a dry spot to wait — really needed that today.',
      lang: 'en-IN',
      createdAt: new Date(now - 42 * 60e3).toISOString(),
      react: { safe: 8, same: 11, help: 4 },
      sample: true,
    },
    {
      id: 'sample-tip',
      kind: 'tip',
      author: 'Meera',
      area: 'Market Road',
      text: 'Steady dinner orders around Market Road right now, and clean drinking water outside the fuel pump.',
      lang: 'en-IN',
      createdAt: new Date(now - 68 * 60e3).toISOString(),
      react: { safe: 2, same: 3, help: 7 },
      sample: true,
    },
  ];
}

function loadLocal() {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null');
    if (raw && Array.isArray(raw.posts)) return raw;
  } catch {}
  return { posts: [], moods: { good: 0, busy: 0, tough: 0, tired: 0 } };
}
function saveLocal(data) {
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify({ posts: data.posts.slice(0, 40), moods: data.moods })); } catch {}
}
function loadReacted() {
  try { return new Set(JSON.parse(localStorage.getItem(REACTED_KEY) || '[]')); } catch { return new Set(); }
}
function saveReacted(set) {
  try { localStorage.setItem(REACTED_KEY, JSON.stringify([...set].slice(-200))); } catch {}
}

// ---------- Module state ----------
let cp = {
  open: false,
  posts: [],
  moods: { good: 0, busy: 0, tough: 0, tired: 0 },
  myMood: null,
  anon: false,
  kindOverride: null,
  radioPlaying: false,
  radioStop: false,
  activeCardId: null,
  here: null,
  ctx: null,
};

function stopRadio() {
  cp.radioStop = true;
  cp.radioPlaying = false;
  cp.activeCardId = null;
  try { cp.ctx?.stopSpeech?.(); } catch {}
  const btn = document.getElementById('cp-radio-btn');
  const dot = document.getElementById('cp-radio-dot');
  const lbl = document.getElementById('cp-radio-state');
  const lang = cp.ctx?.lang || 'en-IN';
  if (btn) { btn.classList.remove('playing'); btn.textContent = `📻 ${t(lang, 'radioIdle')}`; }
  if (dot) dot.classList.remove('live');
  if (lbl) lbl.textContent = t(lang, 'offAir');
  document.querySelectorAll('.cp-note.speaking').forEach((n) => n.classList.remove('speaking'));
}

function dominantMood(moods) {
  let best = null;
  let max = 0;
  for (const m of MOODS) {
    const v = moods?.[m.id] || 0;
    if (v > max) { max = v; best = m.id; }
  }
  return best;
}

function sortedPosts() {
  const real = cp.posts.filter((p) => p.kind !== 'mood');
  const source = real.length ? real : sampleNotes();
  // Alerts gently float above tips/feelings so urgent road safety is seen first (no tabs needed!)
  return [...source].sort((a, b) => {
    const pa = a.kind === 'alert' ? 0 : 1;
    const pb = b.kind === 'alert' ? 0 : 1;
    if (pa !== pb) return pa - pb;
    return (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0);
  });
}

function buildChaiGlassSvg(moods) {
  const total = (moods.good || 0) + (moods.busy || 0) + (moods.tough || 0) + (moods.tired || 0);
  const fillPct = total === 0 ? 0.42 : Math.min(0.86, 0.36 + Math.min(total, 15) * 0.032);
  const topY = Math.round(92 - fillPct * 68);
  const dom = dominantMood(moods);
  const topCol = {
    good: '#F4B95F',
    busy: '#E97D32',
    tough: '#6AA7CF',
    tired: '#B98C6A',
  }[dom] || '#E09A4F';
  const botCol = {
    good: '#C26C21',
    busy: '#9D3B12',
    tough: '#2F5F87',
    tired: '#6D452A',
  }[dom] || '#8B4A1B';

  return `
    <svg class="cp-glass-svg" viewBox="0 0 88 104" aria-hidden="true">
      <defs>
        <clipPath id="cp-cup-clip">
          <polygon points="16,18 72,18 63,92 25,92" />
        </clipPath>
        <linearGradient id="cp-tea-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${topCol}" />
          <stop offset="100%" stop-color="${botCol}" />
        </linearGradient>
      </defs>
      <g class="cp-steam">
        <path d="M33 14 C30 9, 36 6, 33 2" />
        <path d="M44 13 C41 8, 47 5, 44 1" />
        <path d="M55 14 C52 9, 58 6, 55 2" />
      </g>
      <polygon points="14,16 74,16 64,95 24,95" fill="rgba(255,255,255,0.22)" stroke="rgba(255,255,255,0.72)" stroke-width="2.5" stroke-linejoin="round"/>
      <g clip-path="url(#cp-cup-clip)">
        <rect class="cp-tea-fill" x="14" y="${topY}" width="60" height="90" fill="url(#cp-tea-grad)" />
        <ellipse class="cp-tea-foam" cx="44" cy="${topY}" rx="28" ry="4" fill="rgba(255,244,224,0.68)" />
        <line x1="30" y1="22" x2="34" y2="88" stroke="rgba(255,255,255,0.24)" stroke-width="3" stroke-linecap="round"/>
        <line x1="44" y1="22" x2="44" y2="88" stroke="rgba(255,255,255,0.12)" stroke-width="2"/>
      </g>
      <polygon points="16,18 72,18 63,92 25,92" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="1"/>
      <ellipse cx="44" cy="96" rx="22" ry="3.5" fill="rgba(15,23,42,0.16)" />
    </svg>`;
}

function updateHero() {
  const lang = cp.ctx?.lang || 'en-IN';
  const glass = document.getElementById('cp-glass-wrap');
  if (glass) glass.innerHTML = buildChaiGlassSvg(cp.moods);

  const posts = sortedPosts();
  const realAlerts = cp.posts.filter((p) => p.kind === 'alert').length;
  const moodTotal = (cp.moods.good || 0) + (cp.moods.busy || 0) + (cp.moods.tough || 0) + (cp.moods.tired || 0);
  const activeCount = Math.max(moodTotal, new Set(cp.posts.map((p) => p.author)).size);

  const meta = document.getElementById('cp-pulse-meta');
  if (meta) {
    const parts = [];
    if (activeCount > 0) parts.push(t(lang, 'riders', { n: activeCount }));
    if (realAlerts > 0) parts.push(t(lang, 'alerts', { n: realAlerts }));
    else if (!cp.posts.length) parts.push(`${posts.length} ${t(lang, 'sample').toLowerCase()}`);
    meta.textContent = parts.join(' · ') || t(lang, 'sub');
  }

  const dom = dominantMood(cp.moods);
  const moodLine = document.getElementById('cp-mood-line');
  if (moodLine) {
    const pack = t(lang, 'moodNote');
    moodLine.textContent = dom ? (pack[dom] || t(lang, 'moodQ')) : t(lang, 'moodQ');
  }

  document.querySelectorAll('.cp-mood-chip').forEach((chip) => {
    const id = chip.dataset.mood;
    chip.classList.toggle('on', cp.myMood === id);
    const cnt = cp.moods[id] || 0;
    const span = chip.querySelector('.cp-mc-cnt');
    if (span) span.textContent = cnt > 0 ? String(cnt) : '';
  });
}

function updateAutoTag() {
  const input = document.getElementById('cp-input');
  const pill = document.getElementById('cp-kind-pill');
  if (!pill) return;
  const lang = cp.ctx?.lang || 'en-IN';
  const kind = cp.kindOverride || classifyChaiNote(input?.value || '');
  pill.dataset.kind = kind;
  const icon = kind === 'alert' ? '💧' : kind === 'feeling' ? '💛' : '⚡';
  pill.textContent = `${icon} ${t(lang, kind)}`;
}

function renderNotes() {
  const feed = document.getElementById('cp-feed');
  if (!feed) return;
  const lang = cp.ctx?.lang || 'en-IN';
  const reacted = loadReacted();
  const list = sortedPosts();
  feed.replaceChildren();

  if (!list.length) {
    feed.append(el('div', 'cp-empty', t(lang, 'empty')));
    return;
  }

  list.forEach((p, idx) => {
    const card = el('article', `cp-note kind-${p.kind} ${idx % 2 === 0 ? 'tilt-l' : 'tilt-r'}`);
    card.dataset.id = p.id;
    if (cp.activeCardId === p.id) card.classList.add('speaking');

    // Pin dot (Tapri sticky-note detail)
    card.append(el('span', 'cp-pin'));

    const head = el('div', 'cp-note-head');
    const badgeIcon = p.kind === 'alert' ? '💧' : p.kind === 'feeling' ? '💛' : '⚡';
    head.append(el('span', `cp-badge ${p.kind}`, `${badgeIcon} ${t(lang, p.kind)}`));
    if (p.sample) head.append(el('span', 'cp-sample', t(lang, 'sample')));

    const rightMeta = el('div', 'cp-note-meta');
    if (cp.here && p.lat != null && p.lng != null) {
      const d = haversine(cp.here, { lat: p.lat, lon: p.lng });
      if (Number.isFinite(d) && d < 50000) rightMeta.append(el('span', 'cp-dist', sayDist(lang, d)));
    }
    rightMeta.append(el('span', 'cp-time', timeAgo(p.createdAt, lang)));
    head.append(rightMeta);
    card.append(head);

    card.append(el('p', 'cp-note-text', p.text));

    const who = el('div', 'cp-note-who');
    const anonIcon = p.author === 'Anonymous Rider' ? '🔒 ' : '☕ ';
    who.append(el('span', '', `${anonIcon}${p.author || 'Rider'}${p.area ? ` · ${p.area}` : ''}`));
    const playBtn = el('button', 'cp-listen', '🔊');
    playBtn.type = 'button';
    playBtn.setAttribute('aria-label', 'Listen');
    playBtn.onclick = async () => {
      stopRadio();
      card.classList.add('speaking');
      try { await cp.ctx?.talk?.(p.text, p.lang || lang); } finally { card.classList.remove('speaking'); }
    };
    who.append(playBtn);
    card.append(who);

    const reacts = el('div', 'cp-reacts');
    const defs = [
      ['safe', `🙏 ${t(lang, 'safe')}`],
      ['same', `☕ ${t(lang, 'same')}`],
      ['help', `👍 ${t(lang, 'help')}`],
    ];
    for (const [key, label] of defs) {
      const rKey = `${p.id}:${key}`;
      const b = el('button', `cp-react ${reacted.has(rKey) ? 'on' : ''}`);
      b.type = 'button';
      b.append(el('span', '', label));
      const cnt = p.react?.[key] || 0;
      if (cnt > 0) b.append(el('b', '', String(cnt)));
      b.onclick = () => sendReaction(p, key);
      reacts.append(b);
    }
    card.append(reacts);
    feed.append(card);
  });
}

async function sendReaction(post, reaction) {
  const reacted = loadReacted();
  const rKey = `${post.id}:${reaction}`;
  if (reacted.has(rKey)) return;
  reacted.add(rKey);
  saveReacted(reacted);
  post.react = post.react || { safe: 0, same: 0, help: 0 };
  post.react[reaction] = (post.react[reaction] || 0) + 1;
  renderNotes();
  if (post.sample) return;
  saveLocal({ posts: cp.posts, moods: cp.moods });
  try {
    const r = await fetch(apiUrl(`community/${encodeURIComponent(post.id)}/react`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reaction }),
    });
    if (r.ok) {
      const j = await r.json();
      if (j?.post) {
        const i = cp.posts.findIndex((x) => x.id === post.id);
        if (i >= 0) cp.posts[i] = j.post;
      }
    }
  } catch { /* kept optimistically offline */ }
}

async function fetchCommunity() {
  try {
    const q = cp.here ? `?lat=${cp.here.lat.toFixed(3)}&lng=${cp.here.lon.toFixed(3)}` : '';
    const r = await fetch(apiUrl(`community${q}`), { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    if (!j?.ok) return;
    cp.posts = Array.isArray(j.posts) ? j.posts : [];
    if (j.moods) cp.moods = j.moods;
    saveLocal({ posts: cp.posts, moods: cp.moods });
    updateHero();
    renderNotes();
  } catch { /* offline: keep cached copy */ }
}

async function submitMood(moodId) {
  if (cp.myMood === moodId) return; // one tap, one vote
  const lang = cp.ctx?.lang || 'en-IN';
  cp.myMood = moodId;
  cp.moods[moodId] = (cp.moods[moodId] || 0) + 1;
  updateHero();
  const wrap = document.getElementById('cp-glass-wrap');
  if (wrap) { wrap.classList.remove('ripple'); void wrap.offsetWidth; wrap.classList.add('ripple'); }
  cp.ctx?.toast?.(`☕ ${t(lang, 'moodSaved')}`);
  saveLocal({ posts: cp.posts, moods: cp.moods });
  try {
    const r = await fetch(apiUrl('community'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'mood',
        mood: moodId,
        author: cp.ctx?.name || 'Rider',
        lang,
        lat: cp.here?.lat ?? null,
        lng: cp.here?.lon ?? null,
      }),
    });
    if (r.ok) {
      const j = await r.json();
      if (j?.moods) { cp.moods = j.moods; updateHero(); saveLocal({ posts: cp.posts, moods: cp.moods }); }
    }
  } catch { /* kept offline */ }
}

async function submitNote(rawText) {
  const text = String(rawText || '').trim();
  const lang = cp.ctx?.lang || 'en-IN';
  if (!text) return;
  const kind = cp.kindOverride || classifyChaiNote(text);
  const optimistic = {
    id: `local-${Date.now()}`,
    kind,
    mood: cp.myMood,
    author: cp.anon ? t(lang, 'anonAuthor') : ((cp.ctx?.name || 'Rider').split(' ')[0] || 'Rider'),
    area: '',
    text: text.slice(0, 280),
    lang,
    lat: cp.here && !cp.anon ? Math.round(cp.here.lat * 1000) / 1000 : null,
    lng: cp.here && !cp.anon ? Math.round(cp.here.lon * 1000) / 1000 : null,
    createdAt: new Date().toISOString(),
    react: { safe: 0, same: 0, help: 0 },
  };
  cp.posts.unshift(optimistic);
  cp.kindOverride = null;
  const input = document.getElementById('cp-input');
  if (input) input.value = '';
  updateAutoTag();
  updateHero();
  renderNotes();
  saveLocal({ posts: cp.posts, moods: cp.moods });
  cp.ctx?.toast?.(`☕ ${t(lang, 'posted')}`);

  try {
    const r = await fetch(apiUrl('community'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind,
        mood: cp.myMood,
        text: optimistic.text,
        author: cp.ctx?.name || 'Rider',
        anon: cp.anon,
        lang,
        lat: cp.anon ? null : cp.here?.lat ?? null, // anonymous notes never send a location
        lng: cp.anon ? null : cp.here?.lon ?? null,
      }),
    });
    if (r.ok) {
      const j = await r.json();
      if (j?.post) {
        const idx = cp.posts.findIndex((p) => p.id === optimistic.id);
        if (idx >= 0) cp.posts[idx] = j.post;
        if (j.moods) cp.moods = j.moods;
        saveLocal({ posts: cp.posts, moods: cp.moods });
        updateHero();
        renderNotes();
      }
    }
  } catch { /* stays visible locally */ }
}

async function toggleRadio() {
  if (cp.radioPlaying) { stopRadio(); return; }
  const lang = cp.ctx?.lang || 'en-IN';
  const items = sortedPosts().slice(0, 5);
  if (!items.length) return;
  cp.radioPlaying = true;
  cp.radioStop = false;
  const btn = document.getElementById('cp-radio-btn');
  const dot = document.getElementById('cp-radio-dot');
  const lbl = document.getElementById('cp-radio-state');
  if (btn) { btn.classList.add('playing'); btn.textContent = `⏹ ${t(lang, 'radioPlay')}`; }
  if (dot) dot.classList.add('live');
  if (lbl) lbl.textContent = t(lang, 'onAir');

  for (const p of items) {
    if (cp.radioStop || !cp.open) break;
    cp.activeCardId = p.id;
    renderNotes();
    const cardEl = document.querySelector(`.cp-note[data-id="${p.id}"]`);
    cardEl?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    const intro = p.kind === 'alert' ? `${t(lang, 'alert')}. ` : p.kind === 'feeling' ? '' : `${t(lang, 'tip')}. `;
    try { await cp.ctx?.talk?.(`${intro}${p.text}`, p.lang || lang); } catch {}
    if (cp.radioStop || !cp.open) break;
    await new Promise((r) => setTimeout(r, 380));
  }
  stopRadio();
}

function buildScreen(ctx) {
  const lang = ctx.lang || 'en-IN';
  let screen = document.getElementById('chaipoint');
  if (!screen) {
    screen = el('section', 'screen cp-screen');
    screen.id = 'chaipoint';
    screen.setAttribute('aria-label', t(lang, 'title'));
    document.getElementById('app').append(screen);
  }
  screen.replaceChildren();

  // Header
  const header = el('header', 'cp-top');
  const backBtn = el('button', 'cp-back', `‹ ${t(lang, 'back')}`);
  backBtn.type = 'button';
  backBtn.onclick = () => closeChaiPoint();
  const titleWrap = el('div', 'cp-title-wrap');
  titleWrap.append(el('h1', 'cp-title', `☕ ${t(lang, 'title')}`));
  titleWrap.append(el('p', 'cp-sub', t(lang, 'sub')));
  const spacer = el('span', 'cp-spacer');
  header.append(backBtn, titleWrap, spacer);
  screen.append(header);

  // Scrollable body (Hero + Radio + Unified Sticky Notes stream — NO tabs!)
  const body = el('div', 'cp-body');

  // 1. Animated Cutting Chai Glass mood hero
  const hero = el('div', 'cp-hero');
  const heroTop = el('div', 'cp-hero-top');
  const glassWrap = el('div', 'cp-glass-wrap');
  glassWrap.id = 'cp-glass-wrap';
  glassWrap.innerHTML = buildChaiGlassSvg(cp.moods);
  const heroCopy = el('div', 'cp-hero-copy');
  heroCopy.append(el('div', 'cp-pulse-meta', t(lang, 'sub')));
  heroCopy.lastChild.id = 'cp-pulse-meta';
  heroCopy.append(el('h2', 'cp-mood-line', t(lang, 'moodQ')));
  heroCopy.lastChild.id = 'cp-mood-line';
  heroTop.append(glassWrap, heroCopy);
  hero.append(heroTop);

  const moodRow = el('div', 'cp-moods');
  for (const m of MOODS) {
    const chip = el('button', 'cp-mood-chip');
    chip.type = 'button';
    chip.dataset.mood = m.id;
    chip.append(el('span', 'cp-mc-emo', m.emoji));
    chip.append(el('span', 'cp-mc-lbl', t(lang, m.id)));
    chip.append(el('span', 'cp-mc-cnt', ''));
    chip.onclick = () => submitMood(m.id);
    moodRow.append(chip);
  }
  hero.append(moodRow);
  body.append(hero);

  // 2. Pocket "Rider Radio" bar
  const radio = el('div', 'cp-radio');
  const radioTag = el('div', 'cp-radio-tag');
  const dot = el('span', 'cp-radio-dot');
  dot.id = 'cp-radio-dot';
  const rState = el('span', 'cp-radio-state', t(lang, 'offAir'));
  rState.id = 'cp-radio-state';
  radioTag.append(dot, rState);
  const radioBtn = el('button', 'cp-radio-btn', `📻 ${t(lang, 'radioIdle')}`);
  radioBtn.type = 'button';
  radioBtn.id = 'cp-radio-btn';
  radioBtn.onclick = toggleRadio;
  radio.append(radioTag, radioBtn);
  body.append(radio);

  // 3. Tapri Sticky Notes stream
  const feed = el('div', 'cp-feed');
  feed.id = 'cp-feed';
  body.append(feed);
  screen.append(body);

  // 4. One bottom voice bar ("Pour a note")
  const composer = el('form', 'cp-composer');
  composer.noValidate = true;

  const metaRow = el('div', 'cp-comp-meta');
  const kindPill = el('button', 'cp-kind-pill');
  kindPill.type = 'button';
  kindPill.id = 'cp-kind-pill';
  kindPill.onclick = () => {
    const order = ['alert', 'tip', 'feeling'];
    const cur = cp.kindOverride || classifyChaiNote(document.getElementById('cp-input')?.value || '');
    cp.kindOverride = order[(order.indexOf(cur) + 1) % order.length];
    updateAutoTag();
  };
  const anonBtn = el('button', `cp-anon-btn ${cp.anon ? 'on' : ''}`, `🔒 ${t(lang, 'anon')}`);
  anonBtn.type = 'button';
  anonBtn.onclick = () => { cp.anon = !cp.anon; anonBtn.classList.toggle('on', cp.anon); };
  metaRow.append(kindPill, anonBtn);

  const bar = el('div', 'cp-bar');
  const micBtn = el('button', 'cp-mic', '🎙️');
  micBtn.type = 'button';
  micBtn.setAttribute('aria-label', 'Speak');
  const input = el('input', 'cp-input');
  input.id = 'cp-input';
  input.type = 'text';
  input.maxLength = 280;
  input.autocomplete = 'off';
  input.placeholder = t(lang, 'placeholder');
  input.addEventListener('input', updateAutoTag);

  const sendBtn = el('button', 'cp-send', t(lang, 'send'));
  sendBtn.type = 'submit';

  micBtn.onclick = async () => {
    stopRadio();
    cp.ctx?.stopSpeech?.();
    micBtn.classList.add('listening');
    input.placeholder = t(lang, 'listening');
    try {
      const heard = await listen({ lang });
      if (heard && heard.trim()) {
        input.value = heard.trim();
        updateAutoTag();
        await submitNote(heard.trim());
      } else {
        cp.ctx?.toast?.(t(lang, 'noSpeak'));
      }
    } catch {
      cp.ctx?.toast?.(t(lang, 'noSpeak'));
    } finally {
      micBtn.classList.remove('listening');
      input.placeholder = t(lang, 'placeholder');
    }
  };

  composer.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!input.value.trim()) return;
    await submitNote(input.value);
  });

  bar.append(micBtn, input, sendBtn);
  composer.append(metaRow, bar);
  screen.append(composer);

  updateAutoTag();
  updateHero();
  renderNotes();
}

export function closeChaiPoint() {
  cp.open = false;
  stopRadio();
  cp.ctx?.onClose?.();
}

export async function openChaiPoint(ctx) {
  cp.ctx = ctx;
  cp.open = true;
  const cached = loadLocal();
  cp.posts = cached.posts || [];
  cp.moods = cached.moods || { good: 0, busy: 0, tough: 0, tired: 0 };
  buildScreen(ctx);
  ctx.show?.('chaipoint');

  // Grab GPS quickly without blocking render
  getPosition().then((pos) => {
    if (pos) { cp.here = pos; renderNotes(); }
  }).catch(() => {});
  // Refresh from live Render backend
  fetchCommunity();
}

export function chaiPointLabel(lang) {
  return t(lang, 'title');
}
