// Veloce "Chai Point" — Dream Combo (v48):
//   1) Animated Cutting Chai Glass live shift-mood hero + 4-color mood bar (shows how colors mix!)
//   2) Live presence strip: riders online right now, nearby (5 km), and on your route
//   3) Auto-translate EVERY note into YOUR language (e.g. Malayalam) + Original/Translated toggle
//   4) Pocket "Rider Radio" ("Listen to City" ON AIR — reads notes aloud in YOUR language)
//   5) Tapri "Sticky Notes" unified stream (ZERO tabs!) + 1-tap "Cleared ✓" for road alerts
//   6) One bottom voice bar with smart auto-tagging + optional Anonymous toggle

import { getPosition, haversine, sayDist } from './nearby.js';
import { listen } from './voice.js';

const LOCAL_KEY = 'veloce_chaipoint_local_v1';
const REACTED_KEY = 'veloce_chaipoint_reacted_v1';
const TR_CACHE_KEY = 'veloce_chaipoint_tr_v1';
const CID_KEY = 'veloce_chaipoint_cid_v1';

// All 10 Indian languages supported by Veloce
const LANG_NAMES = {
  'en-IN': 'English', 'hi-IN': 'हिंदी', 'mr-IN': 'मराठी', 'bn-IN': 'বাংলা',
  'ta-IN': 'தமிழ்', 'te-IN': 'తెలుగు', 'kn-IN': 'ಕನ್ನಡ', 'ml-IN': 'മലയാളം',
  'gu-IN': 'ગુજરાતી', 'pa-IN': 'ਪੰਜਾਬੀ',
};

const I18N = {
  'en-IN': {
    title: 'Chai Point', sub: 'Road alerts, tips & shift vibes',
    moodQ: "How's your shift going?",
    good: 'Good', busy: 'Busy', tough: 'Tough', tired: 'Tired',
    radioIdle: 'Listen to City Radio', radioPlay: 'Stop Radio',
    onAir: 'ON AIR', offAir: 'TAPRI RADIO',
    alert: 'Road Alert', tip: 'Chai Tip', feeling: 'Feeling',
    anon: 'Anonymous', anonAuthor: 'Anonymous Rider',
    placeholder: 'Speak a road alert, tip, or how you feel…',
    send: 'Pour', safe: 'Stay safe', same: 'Same', help: 'Helpful',
    cleared: 'Cleared ✓', clearedToast: 'Alert marked cleared',
    onlineNow: '{n} online now', nearYou: '{n} near you', onRoute: '{n} on your route',
    sample: 'Sample', back: 'Back',
    listening: 'Listening… speak your note',
    empty: 'Be the first to pour a note today',
    translatedFrom: 'Translated from {l}', showOrig: 'Original', showTrans: 'Translated',
    moodNote: {
      good: 'Good vibes · Golden chai glass',
      busy: 'Streets buzzing · Spicy amber glass',
      tough: 'Tough shift · Cool rain glass',
      tired: 'Many feel tired · Warm milk-tea glass',
    },
    moodHint: 'Tap a mood to pour its color into the glass',
    moodSaved: 'Poured into the glass', posted: 'Shared at Chai Point',
    justNow: 'just now', noSpeak: 'Could not hear — try typing below',
  },
  'hi-IN': {
    title: 'चाय पॉइंट', sub: 'रास्ते के अलर्ट, टिप्स और दिल की बात',
    moodQ: 'आज की शिफ्ट कैसी चल रही है?',
    good: 'बढ़िया', busy: 'व्यस्त', tough: 'मुश्किल', tired: 'थकान',
    radioIdle: 'सिटी रेडियो सुनें', radioPlay: 'रेडियो रोकें',
    onAir: 'लाइव', offAir: 'टपरी रेडियो',
    alert: 'रोड अलर्ट', tip: 'चाय टिप', feeling: 'दिल की बात',
    anon: 'गुमनाम', anonAuthor: 'एक राइडर',
    placeholder: 'रास्ते का अलर्ट, टिप या अपनी बात बोलें…',
    send: 'शेयर', safe: 'ध्यान रखें', same: 'मेरे जैसा', help: 'मददगार',
    cleared: 'साफ़ हुआ ✓', clearedToast: 'अलर्ट हटा दिया गया',
    onlineNow: '{n} अभी ऑनलाइन', nearYou: '{n} पास में', onRoute: '{n} आपके रूट पर',
    sample: 'उदाहरण', back: 'पीछे',
    listening: 'सुन रहे हैं… अपनी बात बोलिए',
    empty: 'आज पहला नोट शेयर करें',
    translatedFrom: '{l} से अनुवादित', showOrig: 'मूल', showTrans: 'अनुवाद',
    moodNote: {
      good: 'बढ़िया माहौल · सुनहरी चाय',
      busy: 'तेज़ ऑर्डर · मसाला नारंगी',
      tough: 'मुश्किल शिफ्ट · नीला बारिश रंग',
      tired: 'ज़्यादातर थके हैं · हल्की दूध चाय',
    },
    moodHint: 'मूड चुनें और गिलास में अपना रंग भरें',
    moodSaved: 'गिलास में जुड़ गया', posted: 'चाय पॉइंट पर शेयर हुआ',
    justNow: 'अभी-अभी', noSpeak: 'आवाज़ साफ़ नहीं थी — नीचे लिखें',
  },
  'ml-IN': {
    title: 'ചായ് പോയിന്റ്', sub: 'റോഡ് അലേർട്ട്, ടിപ്‌സ് & മനസ്സിലെ കാര്യങ്ങൾ',
    moodQ: 'ഇന്നത്തെ ഷിഫ്റ്റ് എങ്ങനെയുണ്ട്?',
    good: 'നല്ലത്', busy: 'തിരക്ക്', tough: 'കഠിനം', tired: 'ക്ഷീണം',
    radioIdle: 'സിറ്റി റേഡിയോ കേൾക്കൂ', radioPlay: 'റേഡിയോ നിർത്തൂ',
    onAir: 'ലൈവ്', offAir: 'ചായക്കട റേഡിയോ',
    alert: 'റോഡ് അലേർട്ട്', tip: 'ടിപ്പ്', feeling: 'വികാരം',
    anon: 'പേരില്ലാതെ', anonAuthor: 'ഒരു റൈഡർ',
    placeholder: 'അലേർട്ട്, ടിപ്പ് അല്ലെങ്കിൽ മനസ്സിലുള്ളത് പറയൂ…',
    send: 'പങ്കിടൂ', safe: 'സൂക്ഷിക്കൂ', same: 'അതേ പോലെ', help: 'സഹായകരം',
    cleared: 'മാറി ✓', clearedToast: 'അലേർട്ട് നീക്കം ചെയ്തു',
    onlineNow: '{n} പേർ ഓൺലൈനിൽ', nearYou: '{n} അടുത്തുണ്ട്', onRoute: '{n} നിങ്ങളുടെ റൂട്ടിൽ',
    sample: 'മാതൃക', back: 'പിന്നോട്ട്',
    listening: 'കേൾക്കുന്നു… സംസാരിക്കൂ',
    empty: 'ഇന്ന് ആദ്യ കുറിപ്പ് പങ്കിടൂ',
    translatedFrom: '{l}-ൽ നിന്ന് വിവർത്തനം', showOrig: 'യഥാർത്ഥം', showTrans: 'വിവർത്തനം',
    moodNote: {
      good: 'നല്ല അന്തരീക്ഷം · സ്വർണ്ണ ചായ',
      busy: 'തിരക്കുള്ള സമയം · കടുപ്പമുള്ള ഓറഞ്ച്',
      tough: 'കഠിനമായ ഷിഫ്റ്റ് · മഴ നീല',
      tired: 'പലർക്കും ക്ഷീണമാണ് · പാൽ ചായ നിറം',
    },
    moodHint: 'മൂഡ് തൊട്ട് ഗ്ലാസിലേക്ക് നിങ്ങളുടെ നിറം ചേർക്കൂ',
    moodSaved: 'ഗ്ലാസിൽ ചേർത്തു', posted: 'ചായ് പോയിന്റിൽ പങ്കിട്ടു',
    justNow: 'ഇപ്പോൾ', noSpeak: 'കേട്ടില്ല — താഴെ ടൈപ്പ് ചെയ്യൂ',
  },
  'ta-IN': {
    title: 'சாய் பாயிண்ட்', sub: 'சாலை எச்சரிக்கை, டிப்ஸ் & மனப் பகிர்வு',
    moodQ: 'இன்றைய ஷிப்ட் எப்படி போகிறது?',
    good: 'நல்லது', busy: 'பிஸி', tough: 'கடினம்', tired: 'சோர்வு',
    radioIdle: 'சிட்டி ரேடியோ கேளுங்கள்', radioPlay: 'ரேடியோ நிறுத்து',
    onAir: 'நேரலை', offAir: 'டீக்கடை ரேடியோ',
    alert: 'சாலை எச்சரிக்கை', tip: 'டிப்', feeling: 'மன உணர்வு',
    anon: 'ரகசியம்', anonAuthor: 'ஒரு ரைடர்',
    placeholder: 'எச்சரிக்கை, டிப் அல்லது உங்கள் உணர்வைச் சொல்லுங்கள்…',
    send: 'பகிர்', safe: 'கவனம்', same: 'எனக்கும்', help: 'உதவியாக இருந்தது',
    cleared: 'சரியானது ✓', clearedToast: 'எச்சரிக்கை நீக்கப்பட்டது',
    onlineNow: '{n} பேர் ஆன்லைனில்', nearYou: '{n} அருகில்', onRoute: '{n} உங்கள் வழியில்',
    sample: 'மாதிரி', back: 'பின்செல்',
    listening: 'கேட்கிறேன்… பேசுங்கள்',
    empty: 'இன்று முதல் குறிப்பைப் பகிருங்கள்',
    translatedFrom: '{l} மொழியாக்கம்', showOrig: 'அசல்', showTrans: 'மொழியாக்கம்',
    moodNote: {
      good: 'நல்ல சூழல் · தங்க தேநீர்',
      busy: 'அதிக ஆர்டர் · ஆரஞ்சு நிறம்',
      tough: 'கடின ஷிப்ட் · மழை நீலம்',
      tired: 'பலர் சோர்வு · பால் தேநீர் நிறம்',
    },
    moodHint: 'உங்கள் மனநிலையைத் தொட்டு கிளாஸின் நிறத்தை மாற்றுங்கள்',
    moodSaved: 'கிளாஸில் சேர்ந்தது', posted: 'பகிரப்பட்டது',
    justNow: 'இப்போது', noSpeak: 'கேட்கவில்லை — கீழே எழுதுங்கள்',
  },
  'te-IN': {
    title: 'చాయ్ పాయింట్', sub: 'రోడ్ అలర్ట్‌లు, టిప్స్ & మనసు మాట',
    moodQ: 'ఈరోజు షిఫ్ట్ ఎలా ఉంది?',
    good: 'బాగుంది', busy: 'బిజీ', tough: 'కష్టం', tired: 'అలసట',
    radioIdle: 'సిటీ రేడియో వినండి', radioPlay: 'రేడియో ఆపండి',
    onAir: 'లైవ్', offAir: 'చాయ్ రేడియో',
    alert: 'రోడ్ అలర్ట్', tip: 'టిప్', feeling: 'భావన',
    anon: 'పేరు లేకుండా', anonAuthor: 'ఓ రైడర్',
    placeholder: 'అలర్ట్, టిప్ లేదా మీ భావన చెప్పండి…',
    send: 'పంచుకో', safe: 'జాగ్రత్త', same: 'నాకూ అదే', help: 'ఉపయోగకరం',
    cleared: 'తొలగిపోయింది ✓', clearedToast: 'అలర్ట్ క్లియర్ అయింది',
    onlineNow: '{n} ఆన్‌లైన్‌లో', nearYou: '{n} దగ్గరలో', onRoute: '{n} మీ రూట్‌లో',
    sample: 'నమూనా', back: 'వెనుకకు',
    listening: 'వింటున్నాను… చెప్పండి',
    empty: 'ఈరోజు మొదటి నోట్ పంచుకోండి',
    translatedFrom: '{l} నుండి అనువాదం', showOrig: 'మూలం', showTrans: 'అనువాదం',
    moodNote: {
      good: 'మంచి మూడ్ · బంగారు టీ',
      busy: 'బిజీగా ఉంది · ఆరెంజ్ టీ',
      tough: 'కష్టమైన షిఫ్ట్ · నీలం రంగు',
      tired: 'చాలా మంది అలసిపోయారు · పాలు టీ',
    },
    moodHint: 'మీ మూడ్ ఎంచుకుని గ్లాస్ రంగు మార్చండి',
    moodSaved: 'గ్లాసులో కలిసింది', posted: 'షేర్ అయింది',
    justNow: 'ఇప్పుడే', noSpeak: 'వినపడలేదు — కింద టైప్ చేయండి',
  },
  'kn-IN': {
    title: 'ಚಾಯ್ ಪಾಯಿಂಟ್', sub: 'ರಸ್ತೆ ಎಚ್ಚರಿಕೆ, ಸಲಹೆ & ಮನದ ಮಾತು',
    moodQ: 'ಇಂದಿನ ಶಿಫ್ಟ್ ಹೇಗೆ ಸಾಗುತ್ತಿದೆ?',
    good: 'ಚೆನ್ನಾಗಿದೆ', busy: 'ಬ್ಯುಸಿ', tough: 'ಕಷ್ಟ', tired: 'ಸುಸ್ತು',
    radioIdle: 'ಸಿಟಿ ರೇಡಿಯೋ ಕೇಳಿ', radioPlay: 'ರೇಡಿಯೋ ನಿಲ್ಲಿಸಿ',
    onAir: 'ಲೈವ್', offAir: 'ಟೀ ಅಂಗಡಿ ರೇಡಿಯೋ',
    alert: 'ರಸ್ತೆ ಎಚ್ಚರಿಕೆ', tip: 'ಸಲಹೆ', feeling: 'ಮನದ ಮಾತು',
    anon: 'ಅನಾಮಧೇಯ', anonAuthor: 'ಒಬ್ಬ ರೈಡರ್',
    placeholder: 'ಎಚ್ಚರಿಕೆ, ಸಲಹೆ ಅಥವಾ ನಿಮ್ಮ ಭಾವನೆ ಹೇಳಿ…',
    send: 'ಹಂಚಿ', safe: 'ಜಾಗ್ರತೆ', same: 'ನನಗೂ ಹಾಗೆ', help: 'ಸಹಾಯಕ',
    cleared: 'ಸರಿಹೋಯಿತು ✓', clearedToast: 'ಎಚ್ಚರಿಕೆ ತೆರವಾಗಿದೆ',
    onlineNow: '{n} ಆನ್‌ಲೈನ್', nearYou: '{n} ಹತ್ತಿರ', onRoute: '{n} ನಿಮ್ಮ ದಾರಿಯಲ್ಲಿ',
    sample: 'ಮಾದರಿ', back: 'ಹಿಂದೆ',
    listening: 'ಕೇಳುತ್ತಿದ್ದೇನೆ… ಮಾತನಾಡಿ',
    empty: 'ಇಂದು ಮೊದಲ ನೋಟ್ ಹಂಚಿಕೊಳ್ಳಿ',
    translatedFrom: '{l} ನಿಂದ ಅನುವಾದ', showOrig: 'ಮೂಲ', showTrans: 'ಅನುವಾದ',
    moodNote: {
      good: 'ಒಳ್ಳೆಯ ಮೂಡ್ · ಚಿನ್ನದ ಚಹಾ',
      busy: 'ಬ್ಯುಸಿ ಸಮಯ · ಕಿತ್ತಳೆ ಬಣ್ಣ',
      tough: 'ಕಷ್ಟದ ಶಿಫ್ಟ್ · ನೀಲಿ ಮಳೆ ಬಣ್ಣ',
      tired: 'ಹಲವರು ಸುಸ್ತು · ಹಾಲು ಚಹಾ ಬಣ್ಣ',
    },
    moodHint: 'ಮೂಡ್ ಆಯ್ಕೆ ಮಾಡಿ ಗ್ಲಾಸ್ ಬಣ್ಣ ಬದಲಾಯಿಸಿ',
    moodSaved: 'ಗ್ಲಾಸ್‌ಗೆ ಸೇರಿತು', posted: 'ಹಂಚಿಕೊಳ್ಳಲಾಗಿದೆ',
    justNow: 'ಈಗಷ್ಟೇ', noSpeak: 'ಕೇಳಿಸಲಿಲ್ಲ — ಕೆಳಗೆ ಟೈಪ್ ಮಾಡಿ',
  },
  'mr-IN': {
    title: 'चहा पॉइंट', sub: 'रस्त्याचे अलर्ट, टिप्स आणि मनातील गोष्ट',
    moodQ: 'आजची शिफ्ट कशी सुरू आहे?',
    good: 'छान', busy: 'व्यस्त', tough: 'कठीण', tired: 'थकलो',
    radioIdle: 'सिटी रेडिओ ऐका', radioPlay: 'रेडिओ थांबवा',
    onAir: 'लाइव्ह', offAir: 'टपरी रेडिओ',
    alert: 'रोड अलर्ट', tip: 'चहा टिप', feeling: 'मनातील गोष्ट',
    anon: 'निनावी', anonAuthor: 'एक रायडर',
    placeholder: 'अलर्ट, टिप किंवा तुमची गोष्ट बोला…',
    send: 'शेअर', safe: 'काळजी घ्या', same: 'अगदी बरोबर', help: 'उपयुक्त',
    cleared: 'मोकळे ✓', clearedToast: 'अलर्ट काढला',
    onlineNow: '{n} आत्ता ऑनलाइन', nearYou: '{n} जवळ', onRoute: '{n} तुमच्या मार्गावर',
    sample: 'नमुना', back: 'मागे',
    listening: 'ऐकत आहे… बोला',
    empty: 'आजची पहिली नोंद करा',
    translatedFrom: '{l} मधून भाषांतर', showOrig: 'मूळ', showTrans: 'भाषांतर',
    moodNote: {
      good: 'छान मूड · सोनेरी चहा',
      busy: 'गर्दीची वेळ · केशरी चहा',
      tough: 'कठीण शिफ्ट · निळा रंग',
      tired: 'अनेक थकले · दुधाचा चहा',
    },
    moodHint: 'मूड निवडा आणि गिलासचा रंग बदला',
    moodSaved: 'गिलासात मिसळले', posted: 'चहा पॉइंटवर शेअर झाले',
    justNow: 'आत्ताच', noSpeak: 'ऐकू आले नाही — खाली लिहा',
  },
  'bn-IN': {
    title: 'চায়ের আড্ডা', sub: 'রাস্তার সতর্কতা, টিপস ও মনের কথা',
    moodQ: 'আজকের শিফট কেমন যাচ্ছে?',
    good: 'ভালো', busy: 'ব্যস্ত', tough: 'কঠিন', tired: 'ক্লান্ত',
    radioIdle: 'সিটি রেডিও শুনুন', radioPlay: 'রেডিও থামান',
    onAir: 'লাইভ', offAir: 'টপরি রেডিও',
    alert: 'রাস্তার সতর্কতা', tip: 'টিপ', feeling: 'অনুভূতি',
    anon: 'বেনামী', anonAuthor: 'একজন রাইডার',
    placeholder: 'রাস্তার খবর, টিপ বা মনের কথা বলুন…',
    send: 'পোস্ট', safe: 'সাবধানে থাকুন', same: 'একই অবস্থা', help: 'উপকারী',
    cleared: 'ঠিক হয়েছে ✓', clearedToast: 'সতর্কতা সরানো হয়েছে',
    onlineNow: '{n} জন অনলাইনে', nearYou: '{n} কাছে', onRoute: '{n} আপনার রুটে',
    sample: 'নমুনা', back: 'পিছনে',
    listening: 'শুনছি… বলুন',
    empty: 'আজ প্রথম নোটটি শেয়ার করুন',
    translatedFrom: '{l} থেকে অনুবাদ', showOrig: 'মূল', showTrans: 'অনুবাদ',
    moodNote: {
      good: 'ভালো মেজাজ · সোনালি চা',
      busy: 'ব্যস্ত সময় · কমলা চা',
      tough: 'কঠিন শিফট · নীল রং',
      tired: 'অনেকেই ক্লান্ত · দুধ চায়ের রং',
    },
    moodHint: 'মুড বেছে কাপের রং বদলান',
    moodSaved: 'কাপে যোগ হয়েছে', posted: 'শেয়ার হয়েছে',
    justNow: 'এইমাত্র', noSpeak: 'শোনা যায়নি — নিচে লিখুন',
  },
  'gu-IN': {
    title: 'ચાય પોઇન્ટ', sub: 'રસ્તાના એલર્ટ, ટિપ્સ અને મનની વાત',
    moodQ: 'આજની શિફ્ટ કેવી ચાલી રહી છે?',
    good: 'સરસ', busy: 'વ્યસ્ત', tough: 'અઘરું', tired: 'થાક',
    radioIdle: 'સિટી રેડિયો સાંભળો', radioPlay: 'રેડિયો બંધ કરો',
    onAir: 'લાઇવ', offAir: 'ટપરી રેડિયો',
    alert: 'રોડ એલર્ટ', tip: 'ટિપ', feeling: 'મનની વાત',
    anon: 'અનામી', anonAuthor: 'એક રાઇડર',
    placeholder: 'એલર્ટ, ટિપ કે તમારી વાત બોલો…',
    send: 'શેર', safe: 'ધ્યાન રાખજો', same: 'એવું જ', help: 'મદદરૂપ',
    cleared: 'સાફ થયું ✓', clearedToast: 'એલર્ટ હટાવ્યું',
    onlineNow: '{n} ઓનલાઇન', nearYou: '{n} નજીક', onRoute: '{n} તમારા રૂટ પર',
    sample: 'નમૂનો', back: 'પાછળ',
    listening: 'સાંભળું છું… બોલો',
    empty: 'આજે પહેલી નોટ શેર કરો',
    translatedFrom: '{l} માંથી અનુવાદ', showOrig: 'મૂળ', showTrans: 'અનુવાદ',
    moodNote: {
      good: 'સરસ મૂડ · સોનેરી ચા',
      busy: 'ભીડભાડ · નારંગી ચા',
      tough: 'અઘરી શિફ્ટ · વાદળી રંગ',
      tired: 'ઘણા થાક્યા · દૂધ ચા રંગ',
    },
    moodHint: 'મૂડ પસંદ કરો અને ગ્લાસનો રંગ બદલો',
    moodSaved: 'ગ્લાસમાં ઉમેરાયું', posted: 'શેર થયું',
    justNow: 'હમણાં જ', noSpeak: 'સંભળાયું નહીં — નીચે લખો',
  },
  'pa-IN': {
    title: 'ਚਾਹ ਪੁਆਇੰਟ', sub: 'ਸੜਕ ਦੇ ਅਲਰਟ, ਟਿਪਸ ਤੇ ਦਿਲ ਦੀ ਗੱਲ',
    moodQ: 'ਅੱਜ ਦੀ ਸ਼ਿਫਟ ਕਿਵੇਂ ਚੱਲ ਰਹੀ ਹੈ?',
    good: 'ਵਧੀਆ', busy: 'ਵਿਅਸਤ', tough: 'ਔਖਾ', tired: 'ਥਕਾਵਟ',
    radioIdle: 'ਸਿਟੀ ਰੇਡੀਓ ਸੁਣੋ', radioPlay: 'ਰੇਡੀਓ ਰੋਕੋ',
    onAir: 'ਲਾਈਵ', offAir: 'ਟੱਪਰੀ ਰੇਡੀਓ',
    alert: 'ਰੋਡ ਅਲਰਟ', tip: 'ਟਿਪ', feeling: 'ਦਿਲ ਦੀ ਗੱਲ',
    anon: 'ਗੁਮਨਾਮ', anonAuthor: 'ਇੱਕ ਰਾਈਡਰ',
    placeholder: 'ਅਲਰਟ, ਟਿਪ ਜਾਂ ਆਪਣੀ ਗੱਲ ਬੋਲੋ…',
    send: 'ਸਾਂਝਾ ਕਰੋ', safe: 'ਧਿਆਨ ਰੱਖੋ', same: 'ਮੇਰੇ ਵਾਂਗ', help: 'ਮਦਦਗਾਰ',
    cleared: 'ਸਾਫ਼ ਹੋਇਆ ✓', clearedToast: 'ਅਲਰਟ ਹਟਾਇਆ ਗਿਆ',
    onlineNow: '{n} ਆਨਲਾਈਨ', nearYou: '{n} ਨੇੜੇ', onRoute: '{n} ਤੁਹਾਡੇ ਰੂਟ ਤੇ',
    sample: 'ਨਮੂਨਾ', back: 'ਪਿੱਛੇ',
    listening: 'ਸੁਣ ਰਹੇ ਹਾਂ… ਬੋਲੋ',
    empty: 'ਅੱਜ ਪਹਿਲਾ ਨੋਟ ਸਾਂਝਾ ਕਰੋ',
    translatedFrom: '{l} ਤੋਂ ਅਨੁਵਾਦ', showOrig: 'ਅਸਲ', showTrans: 'ਅਨੁਵਾਦ',
    moodNote: {
      good: 'ਵਧੀਆ ਮਾਹੌਲ · ਸੁਨਹਿਰੀ ਚਾਹ',
      busy: 'ਵਿਅਸਤ ਸਮਾਂ · ਸੰਤਰੀ ਚਾਹ',
      tough: 'ਔਖੀ ਸ਼ਿਫਟ · ਨੀਲਾ ਰੰਗ',
      tired: 'ਕਈ ਥੱਕੇ · ਦੁੱਧ ਚਾਹ ਰੰਗ',
    },
    moodHint: 'ਮੂਡ ਚੁਣ ਕੇ ਗਲਾਸ ਦਾ ਰੰਗ ਬਦਲੋ',
    moodSaved: 'ਗਲਾਸ ਵਿੱਚ ਜੁੜ ਗਿਆ', posted: 'ਸਾਂਝਾ ਹੋ ਗਿਆ',
    justNow: 'ਹੁਣੇ-ਹੁਣੇ', noSpeak: 'ਸੁਣਾਈ ਨਹੀਂ ਦਿੱਤਾ — ਹੇਠਾਂ ਲਿਖੋ',
  },
};

// Localized sample notes so EVERY language (including Malayalam!) reads naturally even offline
const SAMPLE_TEXT = {
  'en-IN': [
    'Waterlogging near the flyover underpass — left lane is clearer, go slow.',
    'Long evening in the rain. A security uncle offered hot chai and a dry spot to wait — really needed that today.',
    'Steady dinner orders around Market Road right now, and clean drinking water outside the fuel pump.',
  ],
  'ml-IN': [
    'മേൽപ്പാലത്തിന് താഴെ വെള്ളക്കെട്ടുണ്ട് — ഇടതുവശത്തെ വഴി നല്ലതാണ്, പതുക്കെ പോകൂ.',
    'മഴയത്ത് നീണ്ട ഷിഫ്റ്റ് ആയിരുന്നു. സെക്യൂരിറ്റി ചേട്ടൻ ചൂട് ചായയും നിൽക്കാൻ ഇടവും തന്നു — മനസ്സ് സന്തോഷമായി.',
    'മാർക്കറ്റ് റോഡിൽ ഇപ്പോൾ നല്ല ഓർഡറുകൾ ഉണ്ട്, പെട്രോൾ പമ്പിന് പുറത്ത് ശുദ്ധജലവും ലഭ്യമാണ്.',
  ],
  'hi-IN': [
    'फ्लाईओवर के नीचे पानी भरा है — बायाँ लेन साफ़ है, धीरे चलाएँ।',
    'बारिश में लंबी शिफ्ट थी। सुरक्षा अंकल ने गरम चाय और रुकने की सूखी जगह दी — दिल खुश हो गया।',
    'मार्केट रोड के पास अभी अच्छे ऑर्डर मिल रहे हैं, और पेट्रोल पंप के बाहर पीने का साफ़ पानी है।',
  ],
  'ta-IN': [
    'மேம்பாலத்தின் கீழ் தண்ணீர் தேங்கியுள்ளது — இடது பாதை நன்றாக உள்ளது, மெதுவாக செல்லுங்கள்.',
    'மழையில் நீண்ட ஷிப்ட். செக்யூரிட்டி அங்கிள் சூடான டீ கொடுத்தார் — மிகவும் சந்தோஷமாக இருந்தது.',
    'மார்க்கெட் ரோட்டில் இப்போது நல்ல ஆர்டர்கள் கிடைக்கின்றன, பெட்ரோல் பங்கில் குடிநீர் உள்ளது.',
  ],
  'te-IN': [
    'ఫ్లైఓవర్ కింద నీరు నిలిచింది — ఎడమ లేన్ క్లియర్‌గా ఉంది, మెల్లగా వెళ్ళండి.',
    'వర్షంలో సుదీర్ఘ షిఫ్ట్. సెక్యూరిటీ అంకుల్ వేడి చాయ్ ఇచ్చారు — చాలా సంతోషం అనిపించింది.',
    'మార్కెట్ రోడ్ దగ్గర ఇప్పుడు ఆర్డర్లు బాగా వస్తున్నాయి, పెట్రోల్ బంక్ బయట త్రాగునీరు ఉంది.',
  ],
  'kn-IN': [
    'ಫ್ಲೈಓವರ್ ಕೆಳಗೆ ನೀರು ನಿಂತಿದೆ — ಎಡ ಲೇನ್ ಚೆನ್ನಾಗಿದೆ, ನಿಧಾನವಾಗಿ ಹೋಗಿ.',
    'ಮಳೆಯಲ್ಲಿ ದೀರ್ಘ ಶಿಫ್ಟ್. ಸೆಕ್ಯೂರಿಟಿ ಅಂಕಲ್ ಬಿಸಿ ಚಹಾ ಕೊಟ್ಟರು — ತುಂಬಾ ಖುಷಿಯಾಯಿತು.',
    'ಮಾರ್ಕೆಟ್ ರೋಡ್ ಬಳಿ ಈಗ ಒಳ್ಳೆಯ ಆರ್ಡರ್‌ಗಳು ಬರುತ್ತಿವೆ, ಪೆಟ್ರೋಲ್ ಬಂಕ್ ಹೊರಗೆ ಕುಡಿಯುವ ನೀರಿದೆ.',
  ],
  'mr-IN': [
    'उड्डाणपुलाखाली पाणी साचले आहे — डावी लेन मोकळी आहे, सावकाश जा.',
    'पावसात मोठी शिफ्ट होती. सिक्युरिटी काकांनी गरम चहा दिला — खूप बरे वाटले.',
    'मार्केट रोडजवळ आता चांगले ऑर्डर्स आहेत, आणि पेट्रोल पंपाबाहेर पिण्याचे स्वच्छ पाणी आहे.',
  ],
  'bn-IN': [
    'ফ্লাইওভারের নিচে জল জমে আছে — বাঁ দিকের লেন পরিষ্কার, ধীরে চালান।',
    'বৃষ্টিতে দীর্ঘ শিফট। সিকিউরিটি আঙ্কেল গরম চা দিলেন — মনটা ভালো হয়ে গেল।',
    'মার্কেট রোডে এখন ভালো অর্ডার আসছে, আর পেট্রোল পাম্পের বাইরে পানীয় জল আছে।',
  ],
  'gu-IN': [
    'ફ્લાયઓવર નીચે પાણી ભરાયું છે — ડાબી લેન સાફ છે, ધીમે ચલાવો.',
    'વરસાદમાં લાંબી શિફ્ટ હતી. સિક્યુરિટી અંકલે ગરમ ચા આપી — દિલ ખુશ થઈ ગયું.',
    'માર્કેટ રોડ પર અત્યારે સારા ઓર્ડર છે, અને પેટ્રોલ પંપ બહાર પીવાનું પાણી છે.',
  ],
  'pa-IN': [
    'ਫਲਾਈਓਵਰ ਹੇਠਾਂ ਪਾਣੀ ਭਰਿਆ ਹੈ — ਖੱਬੀ ਲੇਨ ਸਾਫ਼ ਹੈ, ਹੌਲੀ ਚੱਲੋ।',
    'ਮੀਂਹ ਵਿੱਚ ਲੰਬੀ ਸ਼ਿਫਟ ਸੀ। ਸੁਰੱਖਿਆ ਅੰਕਲ ਨੇ ਗਰਮ ਚਾਹ ਦਿੱਤੀ — ਮਨ ਖੁਸ਼ ਹੋ ਗਿਆ।',
    'ਮਾਰਕੀਟ ਰੋਡ ਤੇ ਹੁਣ ਵਧੀਆ ਆਰਡਰ ਹਨ, ਤੇ ਪੈਟਰੋਲ ਪੰਪ ਬਾਹਰ ਪੀਣ ਦਾ ਸਾਫ਼ ਪਾਣੀ ਹੈ।',
  ],
};

const MOODS = [
  { id: 'good', emoji: '☀️', color: '#F4B95F', deep: '#C26C21' },
  { id: 'busy', emoji: '🔥', color: '#E97D32', deep: '#9D3B12' },
  { id: 'tough', emoji: '🌧️', color: '#6AA7CF', deep: '#2F5F87' },
  { id: 'tired', emoji: '😮‍💨', color: '#B98C6A', deep: '#6D452A' },
];

// Keyword auto-classifier (English + Hinglish + major Indic scripts)
const ALERT_RE = /waterlog|water\s*log|flood|puddle|paani|pani\s*bhara|pothole|gadda|traffic|jam\b|block|closed|accident|police\s*check|nakabandi|checking|slippery|rain\s*water|slow\s*rest|waiting\s*\d+|wait\s*time|delay|late\s*order|gate\s*closed|जलभराव|पानी|गड्ढा|जाम|ट्रैफिक|बंद|हादसा|வெள்ளம்|தண்ணீர்|குழி|போக்குவரத்து|నీరు|గుంట|ట్రాఫిక్|ನೀರು|ಗುಂಡಿ|ಟ್ರಾಫಿಕ್|വെള്ളം|വെള്ളക്കെട്ട|വെള്ളപ്പൊക്ക|കുഴി|ഗതാഗതം|জল|গর্ত|জ্যাম/i;
const FEELING_RE = /tired|exhaust|thak|stress|sad|lonely|alone|happy|grateful|thank|proud|smile|kind|offered|scared|nervous|hard\s*day|long\s*shift|rough|feel|hurt|burnout|bless|peace|rude|yell|shout|miss\s*home|family|थक|खुश|अकेला|तनाव|धन्यवाद|डर|घर|மனம்|சோர்வு|மகிழ்ச்சி|అలసట|సంతోషం|ಸುಸ್ತು|ಖುಷಿ|ക്ഷീണം|സന്തോഷം|കഠിനം|ক্লান্ত|খুশি/i;

export function classifyChaiNote(text) {
  const txt = String(text || '').trim();
  if (!txt) return 'tip';
  if (ALERT_RE.test(txt)) return 'alert';
  if (FEELING_RE.test(txt)) return 'feeling';
  return 'tip';
}

const t = (lang, key, vars = {}) => {
  const pack = I18N[lang] || I18N['en-IN'];
  const raw = pack[key] ?? I18N['en-IN'][key] ?? key;
  return typeof raw === 'string' ? raw.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '') : raw;
};

const apiUrl = (p) => new URL(`./api/${p}`, document.baseURI).href;

function getClientId() {
  try {
    let id = localStorage.getItem(CID_KEY);
    if (!id) {
      id = (globalThis.crypto?.randomUUID?.() || `c-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
      localStorage.setItem(CID_KEY, id);
    }
    return id;
  } catch { return `tmp-${Math.random().toString(36).slice(2, 8)}`; }
}

function loadTrCache() {
  try { return JSON.parse(localStorage.getItem(TR_CACHE_KEY) || '{}') || {}; } catch { return {}; }
}
function saveTrCache(cache) {
  try {
    const keys = Object.keys(cache);
    if (keys.length > 250) keys.slice(0, keys.length - 250).forEach((k) => delete cache[k]);
    localStorage.setItem(TR_CACHE_KEY, JSON.stringify(cache));
  } catch {}
}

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

function sampleNotes(lang) {
  const now = Date.now();
  const texts = SAMPLE_TEXT[lang] || SAMPLE_TEXT['en-IN'];
  return [
    {
      id: 'sample-alert', kind: 'alert', author: 'Arjun', area: 'Main Junction',
      text: texts[0], lang, createdAt: new Date(now - 14 * 60e3).toISOString(),
      react: { safe: 6, same: 2, help: 9 }, sample: true,
    },
    {
      id: 'sample-feeling', kind: 'feeling', author: 'Anonymous Rider', area: '',
      text: texts[1], lang, createdAt: new Date(now - 42 * 60e3).toISOString(),
      react: { safe: 8, same: 11, help: 4 }, sample: true,
    },
    {
      id: 'sample-tip', kind: 'tip', author: 'Meera', area: 'Market Road',
      text: texts[2], lang, createdAt: new Date(now - 68 * 60e3).toISOString(),
      react: { safe: 2, same: 3, help: 7 }, sample: true,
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
  onlineNow: 0,
  nearbyCount: 0,
  onMyRoute: 0,
  myMood: null,
  anon: false,
  kindOverride: null,
  radioPlaying: false,
  radioStop: false,
  activeCardId: null,
  here: null,
  ctx: null,
  trCache: loadTrCache(),
  showOriginal: new Set(),
  translating: new Set(),
  pollTimer: null,
};

function trKey(p, targetLang) {
  return `${targetLang}|${p.id}|${p.text.slice(0, 24)}`;
}

// Text the viewer should read (auto-translated into MY language when available!)
function displayText(p, targetLang) {
  if (p.sample || !p.lang || p.lang === targetLang) return { text: p.text, translated: false };
  if (cp.showOriginal.has(p.id)) return { text: p.text, translated: false, canShowTrans: Boolean(cp.trCache[trKey(p, targetLang)]) };
  const cached = cp.trCache[trKey(p, targetLang)];
  if (cached) return { text: cached, translated: true, fromLang: p.lang };
  return { text: p.text, translated: false, pending: cp.translating.has(trKey(p, targetLang)) };
}

async function translateMissingPosts() {
  const targetLang = cp.ctx?.lang || 'en-IN';
  const list = cp.posts.filter((p) => p.kind !== 'mood' && !p.sample && p.lang && p.lang !== targetLang);
  let changed = false;
  for (const p of list) {
    const k = trKey(p, targetLang);
    if (cp.trCache[k] || cp.translating.has(k)) continue;
    cp.translating.add(k);
    try {
      const r = await fetch(apiUrl('translate'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: p.text, from: p.lang, to: targetLang }),
      });
      if (r.ok) {
        const j = await r.json().catch(() => null);
        if (j?.ok && j.text) {
          cp.trCache[k] = j.text;
          saveTrCache(cp.trCache);
          changed = true;
        }
      }
    } catch { /* offline or no key: keep original text */ }
    finally { cp.translating.delete(k); }
    if (!cp.open) break;
  }
  if (changed && cp.open) renderNotes();
}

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
  const lang = cp.ctx?.lang || 'en-IN';
  const real = cp.posts.filter((p) => p.kind !== 'mood');
  const source = real.length ? real : sampleNotes(lang);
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
  const moodObj = MOODS.find((m) => m.id === dom);
  const topCol = moodObj?.color || '#E09A4F';
  const botCol = moodObj?.deep || '#8B4A1B';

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

  // Live online / nearby / same-route strip
  const meta = document.getElementById('cp-pulse-meta');
  if (meta) {
    const parts = [];
    parts.push(`🟢 ${t(lang, 'onlineNow', { n: Math.max(1, cp.onlineNow || 1) })}`);
    if (cp.nearbyCount > 0) parts.push(t(lang, 'nearYou', { n: cp.nearbyCount }));
    if (cp.onMyRoute > 0) parts.push(t(lang, 'onRoute', { n: cp.onMyRoute }));
    meta.textContent = parts.join(' · ');
  }

  const dom = dominantMood(cp.moods);
  const moodLine = document.getElementById('cp-mood-line');
  if (moodLine) {
    const pack = t(lang, 'moodNote');
    moodLine.textContent = dom ? (pack[dom] || t(lang, 'moodQ')) : t(lang, 'moodQ');
  }

  // 4-color mood mix bar (makes color blending crystal clear!)
  const mixBar = document.getElementById('cp-mix-bar');
  if (mixBar) {
    mixBar.replaceChildren();
    const total = MOODS.reduce((s, m) => s + (cp.moods[m.id] || 0), 0);
    for (const m of MOODS) {
      const val = total === 0 ? 1 : (cp.moods[m.id] || 0);
      if (val <= 0) continue;
      const seg = el('span', 'cp-mix-seg');
      seg.style.flexGrow = String(val);
      seg.style.background = m.color;
      mixBar.append(seg);
    }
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

    const view = displayText(p, lang);
    card.append(el('p', 'cp-note-text', view.text));

    // Auto-translation badge + toggle ("Original" <-> "Translated")
    if (view.translated || view.canShowTrans) {
      const trRow = el('div', 'cp-tr-row');
      if (view.translated) {
        const fromName = LANG_NAMES[view.fromLang] || view.fromLang;
        trRow.append(el('span', 'cp-tr-lbl', `🌐 ${t(lang, 'translatedFrom', { l: fromName })}`));
      }
      const tog = el('button', 'cp-tr-btn', cp.showOriginal.has(p.id) ? t(lang, 'showTrans') : t(lang, 'showOrig'));
      tog.type = 'button';
      tog.onclick = () => {
        if (cp.showOriginal.has(p.id)) cp.showOriginal.delete(p.id);
        else cp.showOriginal.add(p.id);
        renderNotes();
      };
      trRow.append(tog);
      card.append(trRow);
    }

    const who = el('div', 'cp-note-who');
    const anonIcon = p.author === 'Anonymous Rider' || p.author === t(lang, 'anonAuthor') ? '🔒 ' : '☕ ';
    who.append(el('span', '', `${anonIcon}${p.author || 'Rider'}${p.area ? ` · ${p.area}` : ''}`));
    const playBtn = el('button', 'cp-listen', '🔊');
    playBtn.type = 'button';
    playBtn.setAttribute('aria-label', 'Listen');
    playBtn.onclick = async () => {
      stopRadio();
      card.classList.add('speaking');
      // Always speak in viewer's OWN language when translated!
      const sayLang = view.translated ? lang : (p.lang || lang);
      try { await cp.ctx?.talk?.(view.text, sayLang); } finally { card.classList.remove('speaking'); }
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
    // 1-tap "Cleared ✓" for real road alerts (waterlogging/traffic cleared!)
    if (p.kind === 'alert' && !p.sample) {
      const clr = el('button', 'cp-react cp-clear', t(lang, 'cleared'));
      clr.type = 'button';
      clr.onclick = () => clearAlert(p);
      reacts.append(clr);
    }
    card.append(reacts);
    feed.append(card);
  });
}

async function clearAlert(post) {
  const lang = cp.ctx?.lang || 'en-IN';
  cp.posts = cp.posts.filter((x) => x.id !== post.id);
  saveLocal({ posts: cp.posts, moods: cp.moods });
  renderNotes();
  cp.ctx?.toast?.(t(lang, 'clearedToast'));
  try {
    await fetch(apiUrl(`community/${encodeURIComponent(post.id)}/clear`), { method: 'POST' });
  } catch { /* cleared locally */ }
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
    const params = new URLSearchParams();
    params.set('cid', getClientId());
    if (cp.here) {
      params.set('lat', cp.here.lat.toFixed(3));
      params.set('lng', cp.here.lon.toFixed(3));
    }
    if (cp.ctx?.rideTo) params.set('dest', String(cp.ctx.rideTo).slice(0, 80));
    const r = await fetch(apiUrl(`community?${params.toString()}`), { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    if (!j?.ok) return;
    cp.posts = Array.isArray(j.posts) ? j.posts : [];
    if (j.moods) cp.moods = j.moods;
    cp.onlineNow = Number(j.onlineNow) || 1;
    cp.nearbyCount = Number(j.nearbyCount) || 0;
    cp.onMyRoute = Number(j.onMyRoute) || 0;
    saveLocal({ posts: cp.posts, moods: cp.moods });
    updateHero();
    renderNotes();
    translateMissingPosts();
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
        kind: 'mood', mood: moodId, author: cp.ctx?.name || 'Rider', lang,
        lat: cp.here?.lat ?? null, lng: cp.here?.lon ?? null,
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
    id: `local-${Date.now()}`, kind, mood: cp.myMood,
    author: cp.anon ? t(lang, 'anonAuthor') : ((cp.ctx?.name || 'Rider').split(' ')[0] || 'Rider'),
    area: '', text: text.slice(0, 280), lang,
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
        kind, mood: cp.myMood, text: optimistic.text,
        author: cp.ctx?.name || 'Rider', anon: cp.anon, lang,
        lat: cp.anon ? null : cp.here?.lat ?? null, lng: cp.anon ? null : cp.here?.lon ?? null, // anonymous notes never send a location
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
    const view = displayText(p, lang);
    const sayLang = view.translated ? lang : (p.lang || lang);
    const intro = p.kind === 'alert' ? `${t(lang, 'alert')}. ` : p.kind === 'feeling' ? '' : `${t(lang, 'tip')}. `;
    try { await cp.ctx?.talk?.(`${intro}${view.text}`, sayLang); } catch {}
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

  const header = el('header', 'cp-top');
  const backBtn = el('button', 'cp-back', `‹ ${t(lang, 'back')}`);
  backBtn.type = 'button';
  backBtn.onclick = () => closeChaiPoint();
  const titleWrap = el('div', 'cp-title-wrap');
  titleWrap.append(el('h1', 'cp-title', `☕ ${t(lang, 'title')}`));
  titleWrap.append(el('p', 'cp-sub', t(lang, 'sub')));
  header.append(backBtn, titleWrap, el('span', 'cp-spacer'));
  screen.append(header);

  const body = el('div', 'cp-body');

  // 1. Animated Cutting Chai Glass + live presence + 4-color mood bar
  const hero = el('div', 'cp-hero');
  const heroTop = el('div', 'cp-hero-top');
  const glassWrap = el('div', 'cp-glass-wrap');
  glassWrap.id = 'cp-glass-wrap';
  glassWrap.innerHTML = buildChaiGlassSvg(cp.moods);
  const heroCopy = el('div', 'cp-hero-copy');
  const metaEl = el('div', 'cp-pulse-meta', `🟢 ${t(lang, 'onlineNow', { n: 1 })}`);
  metaEl.id = 'cp-pulse-meta';
  const moodLine = el('h2', 'cp-mood-line', t(lang, 'moodQ'));
  moodLine.id = 'cp-mood-line';
  const hint = el('p', 'cp-mood-hint', t(lang, 'moodHint'));
  heroCopy.append(metaEl, moodLine, hint);
  heroTop.append(glassWrap, heroCopy);
  hero.append(heroTop);

  const moodRow = el('div', 'cp-moods');
  for (const m of MOODS) {
    const chip = el('button', 'cp-mood-chip');
    chip.type = 'button';
    chip.dataset.mood = m.id;
    const dot = el('span', 'cp-mc-dot');
    dot.style.background = m.color;
    chip.append(dot, el('span', 'cp-mc-emo', m.emoji), el('span', 'cp-mc-lbl', t(lang, m.id)), el('span', 'cp-mc-cnt', ''));
    chip.onclick = () => submitMood(m.id);
    moodRow.append(chip);
  }
  hero.append(moodRow);

  const mixBar = el('div', 'cp-mix-bar');
  mixBar.id = 'cp-mix-bar';
  hero.append(mixBar);
  body.append(hero);

  // 2. Pocket "Rider Radio" bar
  const radio = el('div', 'cp-radio');
  const radioTag = el('div', 'cp-radio-tag');
  const rDot = el('span', 'cp-radio-dot');
  rDot.id = 'cp-radio-dot';
  const rState = el('span', 'cp-radio-state', t(lang, 'offAir'));
  rState.id = 'cp-radio-state';
  radioTag.append(rDot, rState);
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

  // 4. One bottom voice bar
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
  clearInterval(cp.pollTimer);
  cp.pollTimer = null;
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

  getPosition().then((pos) => {
    if (pos) { cp.here = pos; renderNotes(); fetchCommunity(); }
  }).catch(() => {});
  fetchCommunity();

  clearInterval(cp.pollTimer);
  cp.pollTimer = setInterval(() => {
    if (cp.open) fetchCommunity();
  }, 25e3);
}

export function chaiPointLabel(lang) {
  return t(lang, 'title');
}
