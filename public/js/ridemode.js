// Veloce Ride mode: a full-screen voice companion that keeps listening for the whole ride.
// The rider just talks: "petrol pump kahan hai", "kitna bacha", "aaj kitna kamaya", "petrol 200",
// "bachao" (SOS, cancel by voice), "pahunch gaya" (ride done -> asks the earnings).
// Web limits: the screen stays on (Wake Lock) and Veloce must stay open; listening pauses while Veloce speaks.

import { nearbyIntent, answerNearby, getPosition, geocode, routeInfo, sayDist, sayMin, mapsLink, fetchLiveNavigationRoute, noteFix, haversine } from './nearby.js';
import { answerAsk, QUESTION, PLACE_CUE } from './ask.js';
import { startHeadset, stopHeadset } from './headset.js';

// [0 title, 1 listening, 2 speaking, 3 paused, 4 pause mic, 5 resume mic, 6 end ride, 7 hint,
//  8 started (spoken), 9 paused (spoken), 10 cancelled, 11 no mic support]
const R = {
  'en-IN': ['Ride mode', 'Listening… ask anything', 'Speaking…', 'Mic paused', 'Pause mic', 'Resume mic', 'End ride', 'Ask: petrol pump, hospital, how far, or say help', 'Ride started. I am listening. Ask me anything on the way', 'Mic paused. Tap the mic to talk', 'Cancelled', 'This browser can’t listen. Open Veloce in Chrome'],
  'hi-IN': ['राइड मोड', 'सुन रहे हैं… कुछ भी पूछिए', 'बोल रहे हैं…', 'माइक रुका है', 'माइक रोकें', 'माइक चालू करें', 'राइड पूरी करें', 'पूछिए: पेट्रोल पंप, अस्पताल, कितनी दूर, या मदद के लिए बचाओ बोलिए', 'राइड शुरू हो गई। मैं सुन रहा हूँ। रास्ते में कुछ भी पूछिए', 'माइक रुका है। बात करने के लिए माइक दबाइए', 'रद्द कर दिया', 'यह ब्राउज़र सुन नहीं सकता। Veloce को Chrome में खोलें'],
  'mr-IN': ['राइड मोड', 'ऐकत आहे… काहीही विचारा', 'बोलत आहे…', 'माइक थांबला आहे', 'माइक थांबवा', 'माइक सुरू करा', 'राइड पूर्ण करा', 'विचारा: पेट्रोल पंप, रुग्णालय, किती दूर, किंवा मदतीसाठी वाचवा म्हणा', 'राइड सुरू झाली. मी ऐकत आहे. वाटेत काहीही विचारा', 'माइक थांबला आहे. बोलण्यासाठी माइक दाबा', 'रद्द केले', 'हा ब्राउझर ऐकू शकत नाही. Veloce Chrome मध्ये उघडा'],
  'bn-IN': ['রাইড মোড', 'শুনছি… যা খুশি জিজ্ঞেস করুন', 'বলছি…', 'মাইক বন্ধ', 'মাইক বন্ধ করুন', 'মাইক চালু করুন', 'রাইড শেষ করুন', 'জিজ্ঞেস করুন: পেট্রোল পাম্প, হাসপাতাল, কত দূর, বা সাহায্যের জন্য বাঁচাও বলুন', 'রাইড শুরু হয়েছে। আমি শুনছি। পথে যা খুশি জিজ্ঞেস করুন', 'মাইক বন্ধ। কথা বলতে মাইক টিপুন', 'বাতিল করা হয়েছে', 'এই ব্রাউজার শুনতে পারে না। Veloce Chrome-এ খুলুন'],
  'ta-IN': ['சவாரி முறை', 'கேட்கிறேன்… எதையும் கேளுங்கள்', 'பேசுகிறேன்…', 'மைக் நிறுத்தப்பட்டது', 'மைக்கை நிறுத்து', 'மைக்கை இயக்கு', 'சவாரியை முடி', 'கேளுங்கள்: பெட்ரோல் பங்க், மருத்துவமனை, எவ்வளவு தூரம், அல்லது உதவி என்று சொல்லுங்கள்', 'சவாரி தொடங்கியது. நான் கேட்கிறேன். வழியில் எதையும் கேளுங்கள்', 'மைக் நிறுத்தப்பட்டது. பேச மைக்கை அழுத்துங்கள்', 'ரத்து செய்யப்பட்டது', 'இந்த உலாவியால் கேட்க முடியாது. Veloce-ஐ Chrome-இல் திறக்கவும்'],
  'te-IN': ['రైడ్ మోడ్', 'వింటున్నాను… ఏదైనా అడగండి', 'మాట్లాడుతున్నాను…', 'మైక్ ఆపబడింది', 'మైక్ ఆపండి', 'మైక్ ప్రారంభించండి', 'రైడ్ ముగించండి', 'అడగండి: పెట్రోల్ బంక్, ఆసుపత్రి, ఎంత దూరం, లేదా సహాయం కోసం కాపాడండి అనండి', 'రైడ్ మొదలైంది. నేను వింటున్నాను. దారిలో ఏదైనా అడగండి', 'మైక్ ఆపబడింది. మాట్లాడటానికి మైక్ నొక్కండి', 'రద్దు చేయబడింది', 'ఈ బ్రౌజర్ వినలేదు. Veloce ను Chromeలో తెరవండి'],
  'kn-IN': ['ರೈಡ್ ಮೋಡ್', 'ಕೇಳುತ್ತಿದ್ದೇನೆ… ಏನಾದರೂ ಕೇಳಿ', 'ಮಾತನಾಡುತ್ತಿದ್ದೇನೆ…', 'ಮೈಕ್ ನಿಲ್ಲಿಸಲಾಗಿದೆ', 'ಮೈಕ್ ನಿಲ್ಲಿಸಿ', 'ಮೈಕ್ ಆನ್ ಮಾಡಿ', 'ರೈಡ್ ಮುಗಿಸಿ', 'ಕೇಳಿ: ಪೆಟ್ರೋಲ್ ಬಂಕ್, ಆಸ್ಪತ್ರೆ, ಎಷ್ಟು ದೂರ, ಅಥವಾ ಸಹಾಯಕ್ಕೆ ಕಾಪಾಡಿ ಎನ್ನಿ', 'ರೈಡ್ ಶುರುವಾಯಿತು. ನಾನು ಕೇಳುತ್ತಿದ್ದೇನೆ. ದಾರಿಯಲ್ಲಿ ಏನಾದರೂ ಕೇಳಿ', 'ಮೈಕ್ ನಿಲ್ಲಿಸಲಾಗಿದೆ. ಮಾತನಾಡಲು ಮೈಕ್ ಒತ್ತಿ', 'ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ', 'ಈ ಬ್ರೌಸರ್ ಕೇಳಲಾಗದು. Veloce ಅನ್ನು Chrome ನಲ್ಲಿ ತೆರೆಯಿರಿ'],
  'ml-IN': ['റൈഡ് മോഡ്', 'കേൾക്കുന്നു… എന്തും ചോദിക്കൂ', 'സംസാരിക്കുന്നു…', 'മൈക്ക് നിർത്തി', 'മൈക്ക് നിർത്തുക', 'മൈക്ക് ഓണാക്കുക', 'റൈഡ് അവസാനിപ്പിക്കുക', 'ചോദിക്കൂ: പെട്രോൾ പമ്പ്, ആശുപത്രി, എത്ര ദൂരം, അല്ലെങ്കിൽ സഹായത്തിന് രക്ഷിക്കൂ എന്ന് പറയൂ', 'റൈഡ് തുടങ്ങി. ഞാൻ കേൾക്കുന്നുണ്ട്. വഴിയിൽ എന്തും ചോദിക്കൂ', 'മൈക്ക് നിർത്തി. സംസാരിക്കാൻ മൈക്ക് അമർത്തൂ', 'റദ്ദാക്കി', 'ഈ ബ്രൗസറിന് കേൾക്കാനാവില്ല. Veloce Chrome-ൽ തുറക്കൂ'],
  'gu-IN': ['રાઇડ મોડ', 'સાંભળી રહ્યા છીએ… કંઈપણ પૂછો', 'બોલી રહ્યા છીએ…', 'માઇક બંધ છે', 'માઇક બંધ કરો', 'માઇક ચાલુ કરો', 'રાઇડ પૂરી કરો', 'પૂછો: પેટ્રોલ પંપ, હોસ્પિટલ, કેટલું દૂર, અથવા મદદ માટે બચાવો બોલો', 'રાઇડ શરૂ થઈ. હું સાંભળી રહ્યો છું. રસ્તામાં કંઈપણ પૂછો', 'માઇક બંધ છે. બોલવા માટે માઇક દબાવો', 'રદ કર્યું', 'આ બ્રાઉઝર સાંભળી શકતું નથી. Veloce Chrome માં ખોલો'],
  'pa-IN': ['ਰਾਈਡ ਮੋਡ', 'ਸੁਣ ਰਹੇ ਹਾਂ… ਕੁਝ ਵੀ ਪੁੱਛੋ', 'ਬੋਲ ਰਹੇ ਹਾਂ…', 'ਮਾਈਕ ਰੁਕਿਆ ਹੈ', 'ਮਾਈਕ ਰੋਕੋ', 'ਮਾਈਕ ਚਾਲੂ ਕਰੋ', 'ਰਾਈਡ ਪੂਰੀ ਕਰੋ', 'ਪੁੱਛੋ: ਪੈਟਰੋਲ ਪੰਪ, ਹਸਪਤਾਲ, ਕਿੰਨੀ ਦੂਰ, ਜਾਂ ਮਦਦ ਲਈ ਬਚਾਓ ਬੋਲੋ', 'ਰਾਈਡ ਸ਼ੁਰੂ ਹੋ ਗਈ। ਮੈਂ ਸੁਣ ਰਿਹਾ ਹਾਂ। ਰਸਤੇ ਵਿੱਚ ਕੁਝ ਵੀ ਪੁੱਛੋ', 'ਮਾਈਕ ਰੁਕਿਆ ਹੈ। ਗੱਲ ਕਰਨ ਲਈ ਮਾਈਕ ਦਬਾਓ', 'ਰੱਦ ਕੀਤਾ', 'ਇਹ ਬ੍ਰਾਊਜ਼ਰ ਸੁਣ ਨਹੀਂ ਸਕਦਾ। Veloce ਨੂੰ Chrome ਵਿੱਚ ਖੋਲ੍ਹੋ'],
};
const rT = (lang, i) => (R[lang] || R['en-IN'])[i];

// What the rider may say during a ride (10 languages + English/Hinglish)
export const SOS_WORDS = /\bsos\b|\bhelp\b|bachao|bachaao|emergency|accident|बचाओ|मदद करो|इमरजेंसी|एक्सीडेंट|वाचवा|অ্যাক্সিডেন্ট|বাঁচাও|காப்பாற்று|விபத்து|కాపాడండి|కాపాడు|ప్రమాదం|ಕಾಪಾಡಿ|ಅಪಘಾತ|രക്ഷിക്കൂ|രക്ഷിക്കണേ|അപകടം|બચાવો|અકસ્માત|ਬਚਾਓ|ਹਾਦਸਾ/i;
const CANCEL_WORDS = /cancel|\bstop\b|ruko|\bnahi\b|\bno\b|theek hoon|thik hoon|i'?m ok|रुको|नहीं|ठीक हूँ|रद्द|थांबा|নাহ|বাতিল|ঠিক আছি|வேண்டாம்|நிறுத்து|சரியாக இருக்கிறேன்|వద్దు|ఆపు|బాగున్నాను|ಬೇಡ|ನಿಲ್ಲಿಸಿ|ಚೆನ್ನಾಗಿದ್ದೇನೆ|വേണ്ട|നിർത്തൂ|കുഴപ്പമില്ല|ના|રોકો|ઠીક છું|ਨਹੀਂ|ਰੁਕੋ|ਠੀਕ ਹਾਂ/i;
// "End ride" in every language (the button's own words too): ride word + end/stop word, or plain "end/stop ride"
const END_RIDE_WORDS = new RegExp('(end|stop|finish|close|exit)\\s+(the\\s+)?(ride|trip)|(ride|trip)\\s+(end|over|finish|complete|khatam|band)'
  + '|(ride|trip|राइड|सवारी|রাইড|ரைடு?|ரைட்|சவாரி\\S*|రైడ్|ರೈಡ್|റൈഡ്|യാത്ര\\S*|રાઇડ|સવારી|ਰਾਈਡ|ਸਵਾਰੀ)\\s*'
  + '(पूरी|पूर्ण|खत्म|ख़त्म|बंद|समाप्त|थांबव|শেষ|বন্ধ|முடி|நிறுத்த|ముగి|ఆపు|ఆపం|ಮುಗಿ|ನಿಲ್ಲಿ|ನಿಲ್ಲಿಸ|അവസാനി|നിർത്ത|തീർ|പૂરી|પૂરી|બંધ|ખતમ|ਪੂਰੀ|ਬੰਦ|ਖ਼ਤਮ|ਖਤਮ)', 'i');
const DONE_WORDS = /ride done|ride over|reached|delivered|pahunch gaya|pahuch gaya|ho gaya|पहुँच गया|पहुंच गया|डिलीवर|पोहोचलो|পৌঁছে গেছি|வந்துவிட்டேன்|சேர்ந்தேன்|చేరుకున్నాను|ತಲುಪಿದೆ|എത്തി|ഡെലിവർ ചെയ്തു|પહોંચી ગયો|ਪਹੁੰਚ ਗਿਆ|delivery done|डिलिव्हर|झाली|झाले|ডেলিভারি|হয়ে গেছে|டெலிவரி|முடிந்தது|డెలివరీ|అయిపోయింది|ಡೆಲಿವರಿ|ಆಯಿತು|ഡെലിവറി|കഴിഞ്ഞു|ડિલિવરી|થઈ ગયું|ਡਿਲੀਵਰੀ|ਹੋ ਗਿਆ/i;
const MUTE_WORDS = /mic (off|band)|stop listening|be quiet|chup|माइक बंद|चुप|मायक बंद|মাইক বন্ধ|மைக் ஆஃப்|మైక్ ఆఫ్|ಮೈಕ್ ಆಫ್|മൈക്ക് ഓഫ്|માઇક બંધ|ਮਾਈਕ ਬੰਦ/i;

// Navigation panel words in all 10 languages
// [0 badge, 1 calculating, 2 step {a}/{b}, 3 repeat, 4 next turn, 5 maps, 6 hint, 7 GPS route, 8 connecting {p},
//  9 finding road, 10 proceed {p} ({d} · {t}), 11 next: arrive {p}, 12 "Next: " prefix, 13 arrive {p}, 14 trip complete, 15 destination reached]
const NV = {
  'en-IN': ['EYES-FREE VOICE NAV', 'CALCULATING ROUTE…', 'STEP {a} OF {b}', '🔊 Repeat', '➡️ Next Turn', '🗺️ Maps', 'Say "Next turn" or "Repeat". Voice guides you hands-free!', 'GPS route', 'Connecting road route to {p}…', 'Finding the road route…', 'Proceed towards {p} ({d} · {t})', 'Next: Arrive at {p}', 'Next: ', 'Arrive at {p}', 'Trip complete', 'Destination reached'],
  'hi-IN': ['आवाज़ नेविगेशन', 'रास्ता निकाल रहे हैं…', 'कदम {a} / {b}', '🔊 दोहराएँ', '➡️ अगला मोड़', '🗺️ मैप', '"अगला मोड़" या "दोबारा" बोलें। आवाज़ रास्ता बताएगी!', 'GPS रास्ता', '{p} का रास्ता जोड़ रहे हैं…', 'सड़क का रास्ता ढूँढ रहे हैं…', '{p} की ओर चलें ({d} · {t})', 'आगे: {p} पहुँचें', 'आगे: ', '{p} पहुँचें', 'यात्रा पूरी', 'मंज़िल आ गई'],
  'mr-IN': ['आवाज नेव्हिगेशन', 'मार्ग शोधत आहे…', 'पायरी {a} / {b}', '🔊 पुन्हा', '➡️ पुढचे वळण', '🗺️ नकाशा', '"पुढचे वळण" किंवा "पुन्हा" म्हणा. आवाज मार्ग दाखवेल!', 'GPS मार्ग', '{p} चा मार्ग जोडत आहे…', 'रस्त्याचा मार्ग शोधत आहे…', '{p} च्या दिशेने जा ({d} · {t})', 'पुढे: {p} ला पोहोचा', 'पुढे: ', '{p} ला पोहोचा', 'प्रवास पूर्ण', 'ठिकाणी पोहोचलात'],
  'bn-IN': ['ভয়েস নেভিগেশন', 'রাস্তা খোঁজা হচ্ছে…', 'ধাপ {a} / {b}', '🔊 আবার', '➡️ পরের মোড়', '🗺️ ম্যাপ', '"পরের মোড়" বা "আবার" বলুন। ভয়েস পথ দেখাবে!', 'GPS পথ', '{p} যাওয়ার পথ খোঁজা হচ্ছে…', 'রাস্তার পথ খোঁজা হচ্ছে…', '{p} এর দিকে চলুন ({d} · {t})', 'পরে: {p} পৌঁছান', 'পরে: ', '{p} পৌঁছান', 'যাত্রা শেষ', 'গন্তব্যে পৌঁছেছেন'],
  'ta-IN': ['குரல் வழிகாட்டி', 'வழி கணக்கிடப்படுகிறது…', 'படி {a} / {b}', '🔊 மீண்டும்', '➡️ அடுத்த திருப்பம்', '🗺️ வரைபடம்', '"அடுத்து" அல்லது "மீண்டும்" என்று சொல்லுங்கள்!', 'GPS வழி', '{p} வழி இணைக்கப்படுகிறது…', 'சாலை வழி தேடப்படுகிறது…', '{p} நோக்கி செல்லவும் ({d} · {t})', 'அடுத்து: {p} அடையவும்', 'அடுத்து: ', '{p} அடையவும்', 'பயணம் முடிந்தது', 'இலக்கை அடைந்துவிட்டீர்கள்'],
  'te-IN': ['వాయిస్ నావిగేషన్', 'మార్గం లెక్కిస్తోంది…', 'దశ {a} / {b}', '🔊 మళ్లీ', '➡️ తర్వాతి మలుపు', '🗺️ మ్యాప్', '"తర్వాత" లేదా "మళ్లీ" అని చెప్పండి!', 'GPS మార్గం', '{p} కి మార్గం కలుపుతోంది…', 'రోడ్డు మార్గం వెతుకుతోంది…', '{p} వైపు వెళ్ళండి ({d} · {t})', 'తర్వాత: {p} చేరండి', 'తర్వాత: ', '{p} చేరండి', 'ప్రయాణం పూర్తి', 'గమ్యం చేరారు'],
  'kn-IN': ['ಧ್ವನಿ ನ್ಯಾವಿಗೇಷನ್', 'ಮಾರ್ಗ ಲೆಕ್ಕಾಚಾರ…', 'ಹಂತ {a} / {b}', '🔊 ಮತ್ತೊಮ್ಮೆ', '➡️ ಮುಂದಿನ ತಿರುವು', '🗺️ ನಕ್ಷೆ', '"ಮುಂದೆ" ಅಥವಾ "ಮತ್ತೊಮ್ಮೆ" ಎಂದು ಹೇಳಿ!', 'GPS ಮಾರ್ಗ', '{p} ಗೆ ಮಾರ್ಗ ಜೋಡಿಸುತ್ತಿದೆ…', 'ರಸ್ತೆ ಮಾರ್ಗ ಹುಡುಕುತ್ತಿದೆ…', '{p} ಕಡೆಗೆ ಹೋಗಿ ({d} · {t})', 'ಮುಂದೆ: {p} ತಲುಪಿ', 'ಮುಂದೆ: ', '{p} ತಲುಪಿ', 'ಪ್ರಯಾಣ ಮುಗಿಯಿತು', 'ಗಮ್ಯ ತಲುಪಿದಿರಿ'],
  'ml-IN': ['ശബ്ദ നാവിഗേഷൻ', 'റൂട്ട് കണക്കാക്കുന്നു…', 'ഘട്ടം {a} / {b}', '🔊 വീണ്ടും', '➡️ അടുത്ത തിരിവ്', '🗺️ മാപ്പ്', '"അടുത്തത്" അല്ലെങ്കിൽ "വീണ്ടും" എന്ന് പറയൂ!', 'GPS റൂട്ട്', '{p}-ലേക്കുള്ള റൂട്ട് ബന്ധിപ്പിക്കുന്നു…', 'റോഡ് റൂട്ട് കണ്ടെത്തുന്നു…', '{p}-ലേക്ക് പോകുക ({d} · {t})', 'അടുത്തത്: {p}-ൽ എത്തുക', 'അടുത്തത്: ', '{p}-ൽ എത്തുക', 'യാത്ര പൂർത്തിയായി', 'ലക്ഷ്യസ്ഥാനത്ത് എത്തിച്ചേർന്നു'],
  'gu-IN': ['અવાજ નેવિગેશન', 'રસ્તો શોધી રહ્યા છીએ…', 'પગલું {a} / {b}', '🔊 ફરી', '➡️ આગળનો વળાંક', '🗺️ નકશો', '"આગળ" અથવા "ફરી" બોલો!', 'GPS રસ્તો', '{p} નો રસ્તો જોડી રહ્યા છીએ…', 'રોડનો રસ્તો શોધી રહ્યા છીએ…', '{p} તરફ જાઓ ({d} · {t})', 'આગળ: {p} પહોંચો', 'આગળ: ', '{p} પહોંચો', 'મુસાફરી પૂરી', 'મંજિલે પહોંચ્યા'],
  'pa-IN': ['ਆਵਾਜ਼ ਨੈਵੀਗੇਸ਼ਨ', 'ਰਸਤਾ ਲੱਭ ਰਹੇ ਹਾਂ…', 'ਕਦਮ {a} / {b}', '🔊 ਦੁਬਾਰਾ', '➡️ ਅਗਲਾ ਮੋੜ', '🗺️ ਨਕਸ਼ਾ', '"ਅਗਲਾ" ਜਾਂ "ਦੁਬਾਰਾ" ਬੋਲੋ!', 'GPS ਰਸਤਾ', '{p} ਦਾ ਰਸਤਾ ਜੋੜ ਰਹੇ ਹਾਂ…', 'ਸੜਕ ਦਾ ਰਸਤਾ ਲੱਭ ਰਹੇ ਹਾਂ…', '{p} ਵੱਲ ਜਾਓ ({d} · {t})', 'ਅੱਗੇ: {p} ਪਹੁੰਚੋ', 'ਅੱਗੇ: ', '{p} ਪਹੁੰਚੋ', 'ਸਫ਼ਰ ਪੂਰਾ', 'ਮੰਜ਼ਿਲ ਆ ਗਈ'],
};
const nv = (lang, i, v = {}) => String((NV[lang] || NV['en-IN'])[i]).replace(/\{(\w)\}/g, (_, k) => v[k] ?? '');
const NEXT_TURN_WORDS = /\b(next|turn|ahead|forward|after\s*this|agla|kahan\s*mudna)\b|അടുത്തത്|എങ്ങോട്ട്|തിരിയണം|അടുത്ത\s*ടേൺ|आगे|अगला|किधर|कहाँ\s*मुड़ना|அடுத்து|எங்கே\s*திரும்ப|ಮುಂದೆ|తర్వాత|পরের|पुढे|पुढचे|આગળ|ਅਗਲਾ|ਅੱਗੇ/i;
const REPEAT_WORDS = /\b(repeat|again|say\s*again)\b|വീണ്ടും|ഒന്നുകൂടി|പറയൂ|फिरसे|दोबारा|फिर\s*बोलो|மீண்டும்|ಮತ್ತೊಮ್ಮೆ|మళ్లీ|আবার|पुन्हा|ફરી|ਦੁਬਾਰਾ/i;

function playNavChime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

    osc.frequency.setValueAtTime(587.33, now); // D5
    osc.frequency.setValueAtTime(880.00, now + 0.12); // A5

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.35);
    setTimeout(() => { try { ctx.close(); } catch {} }, 450);
  } catch {}
}

function formatRoadDistance(metres, lang) {
  if (metres < 1000) {
    const m = Math.max(10, Math.round(metres / 10) * 10);
    if (lang === 'ml-IN') return `${m} മീറ്റർ`;
    if (lang === 'hi-IN') return `${m} मीटर`;
    if (lang === 'ta-IN') return `${m} மீட்டர்`;
    return `${m} m`;
  }
  const km = (metres / 1000).toFixed(1);
  if (lang === 'ml-IN') return `${km} കി.മീ`;
  if (lang === 'hi-IN') return `${km} किमी`;
  if (lang === 'ta-IN') return `${km} கி.மீ`;
  return `${km} km`;
}

function formatRoadDuration(seconds, lang) {
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins < 60) {
    if (lang === 'ml-IN') return `${mins} മിനിറ്റ്`;
    if (lang === 'hi-IN') return `${mins} मिनट`;
    if (lang === 'ta-IN') return `${mins} நிமிடம்`;
    return `${mins} min`;
  }
  const hrs = Math.floor(mins / 60);
  const remMin = mins % 60;
  if (lang === 'ml-IN') return `${hrs} മണിക്കൂർ ${remMin ? remMin + ' മി.' : ''}`;
  if (lang === 'hi-IN') return `${hrs} घंटे ${remMin ? remMin + ' मि.' : ''}`;
  if (lang === 'ta-IN') return `${hrs} மணி ${remMin ? remMin + ' நிமி.' : ''}`;
  return `${hrs} hr ${remMin ? remMin + ' min' : ''}`;
}

function getManeuverIcon(maneuver) {
  const type = maneuver?.type || '';
  const mod = maneuver?.modifier || '';
  if (type === 'arrive') return '🏁';
  if (type === 'depart') return '⬆️';
  if (type === 'roundabout' || type === 'rotary') return '🔄';
  if (mod.includes('slight left')) return '↖️';
  if (mod.includes('slight right')) return '↗️';
  if (mod.includes('sharp left')) return '⮌';
  if (mod.includes('sharp right')) return '⮎';
  if (mod.includes('left')) return '↰';
  if (mod.includes('right')) return '↱';
  if (mod.includes('u-turn') || mod.includes('uturn')) return '↩️';
  return '⬆️';
}

function describeManeuver(maneuver, roadName, distStr, lang, isLast, place, totalDistStr) {
  const type = maneuver?.type || '';
  const mod = maneuver?.modifier || '';
  const road = roadName ? roadName.trim() : '';

  if (isLast || type === 'arrive') {
    if (lang === 'ml-IN') return {
      txt: `${place}-ൽ എത്തിച്ചേർന്നു`,
      spoken: `നിങ്ങളുടെ ലക്ഷ്യസ്ഥാനമായ ${place}-ൽ എത്തിച്ചേർന്നു. സുരക്ഷിതമായി പാർക്ക് ചെയ്യുക.`
    };
    if (lang === 'hi-IN') return {
      txt: `${place} पहुंच गए`,
      spoken: `आप अपनी मंजिल ${place} पहुंच चुके हैं। सुरक्षित पार्क करें!`
    };
    if (lang === 'ta-IN') return {
      txt: `${place} அடைந்துவிட்டீர்கள்`,
      spoken: `நீங்கள் ${place} அடைந்துவிட்டீர்கள். பாதுகாப்பாக நிறுத்தவும்!`
    };
    return {
      txt: `Arrived at ${place}`,
      spoken: `You have arrived at your destination, ${place}. Safe parking!`
    };
  }

  if (type === 'depart') {
    if (lang === 'ml-IN') return {
      txt: road ? `${road}-ലൂടെ നേരെ പോവുക` : 'പ്രധാന റോഡിലൂടെ മുന്നോട്ട് പോവുക',
      spoken: `${place}-ലേക്ക് ലൈവ് റൂട്ട് ആരംഭിക്കുന്നു. മൊത്തം ദൂരം ${totalDistStr || distStr}. ${road ? road + '-ലൂടെ ' : ''}${distStr} നേരെ മുന്നോട്ട് പോവുക.`
    };
    if (lang === 'hi-IN') return {
      txt: road ? `${road} पर सीधे चलें` : 'सीधे आगे बढ़ें',
      spoken: `${place} के लिए लाइव नेविगेशन शुरू। कुल दूरी ${totalDistStr || distStr}। ${road ? road + ' पर ' : ''}${distStr} सीधे चलें।`
    };
    if (lang === 'ta-IN') return {
      txt: road ? `${road} சாலையில் நேராக செல்லவும்` : 'நேராக செல்லவும்',
      spoken: `${place} வழிகாட்டல் தொடங்குகிறது. மொத்த தூரம் ${totalDistStr || distStr}. ${road ? road + ' வழியே ' : ''}${distStr} நேராக செல்லவும்.`
    };
    return {
      txt: road ? `Head along ${road}` : 'Head straight on main road',
      spoken: `Starting navigation to ${place}. Total distance is ${totalDistStr || distStr}. ${road ? 'Follow ' + road + ' for ' : 'Head straight for '}${distStr}.`
    };
  }

  let dirWord = 'നേരെ';
  let dirEn = 'straight';
  let dirHi = 'सीधे';
  let dirTa = 'நேராக';

  if (mod.includes('left')) {
    dirWord = mod.includes('slight') ? 'അല്പം ഇടത്തോട്ട്' : 'ഇടത്തോട്ട്';
    dirEn = mod.includes('slight') ? 'slight left' : 'left';
    dirHi = mod.includes('slight') ? 'हल्का बाएं' : 'बाएं';
    dirTa = mod.includes('slight') ? 'சற்று இடதுபுறம்' : 'இடதுபுறம்';
  } else if (mod.includes('right')) {
    dirWord = mod.includes('slight') ? 'അല്പം വലത്തോട്ട്' : 'വലത്തോട്ട്';
    dirEn = mod.includes('slight') ? 'slight right' : 'right';
    dirHi = mod.includes('slight') ? 'हल्का दाएं' : 'दाएं';
    dirTa = mod.includes('slight') ? 'சற்று வலதுபுறம்' : 'வலதுபுறம்';
  } else if (mod.includes('uturn') || mod.includes('u-turn')) {
    dirWord = 'യു-ടേൺ എടുക്കുക';
    dirEn = 'make a U-turn';
    dirHi = 'यू-टर्न लें';
    dirTa = 'யூ-டர்ன் எடுக்கவும்';
  } else if (type === 'roundabout' || type === 'rotary') {
    dirWord = 'റൗണ്ട്എബൗട്ടിലൂടെ പോവുക';
    dirEn = 'enter roundabout';
    dirHi = 'गोलचक्कर पार करें';
    dirTa = 'வட்டப்பாதையில் செல்லவும்';
  }

  if (lang === 'ml-IN') {
    return {
      txt: road ? `${road}-ലേക്ക് ${dirWord} തിരിയുക` : `${dirWord} തിരിയുക`,
      spoken: `${distStr} കഴിഞ്ഞ് ${road ? road + '-ലേക്ക് ' : ''}${dirWord} തിരിയുക.`
    };
  }
  if (lang === 'hi-IN') {
    return {
      txt: road ? `${road} की ओर ${dirHi} मुड़ें` : `${dirHi} मुड़ें`,
      spoken: `${distStr} में ${road ? road + ' की ओर ' : ''}${dirHi} मुड़ें।`
    };
  }
  if (lang === 'ta-IN') {
    return {
      txt: road ? `${road} நோக்கி ${dirTa} திரும்பவும்` : `${dirTa} திரும்பவும்`,
      spoken: `${distStr} இல் ${road ? road + ' வழியே ' : ''}${dirTa} திரும்பவும்.`
    };
  }
  return {
    txt: road ? `Turn ${dirEn} onto ${road}` : `Turn ${dirEn}`,
    spoken: `In ${distStr}, turn ${dirEn}${road ? ' onto ' + road : ''}.`
  };
}

function buildRealSteps(routeData, place, lang) {
  const destCoords = routeData?.destCoords || null;
  if (!routeData || !routeData.steps || !routeData.steps.length) {
    const totalM = routeData?.totalMetres || 3000;
    const totalDist = formatRoadDistance(totalM, lang);
    const dur = formatRoadDuration(routeData?.totalSeconds || Math.round(totalM / 1000 / 40 * 3600), lang);
    return [
      {
        ico: '⬆️',
        dist: totalDist,
        txt: nv(lang, 10, { p: place, d: totalDist, t: dur }),
        next: nv(lang, 11, { p: place }),
        spoken: lang === 'en-IN' ? `Route to ${place} calculated. ${totalDist}, about ${dur}. Follow the main road straight ahead.` : nv(lang, 10, { p: place, d: totalDist, t: dur }),
        rawDistance: totalM,
        targetCoords: destCoords
      },
      {
        ico: '🏁',
        dist: '0 m',
        txt: nv(lang, 13, { p: place }),
        next: nv(lang, 14),
        spoken: lang === 'en-IN' ? `You have arrived at ${place}. Safe parking!` : nv(lang, 15),
        rawDistance: 0,
        targetCoords: destCoords
      }
    ];
  }

  const raw = routeData.steps;
  const filtered = [raw[0]];

  for (let i = 1; i < raw.length - 1; i++) {
    const s = raw[i];
    const prev = filtered[filtered.length - 1];
    const m = s.maneuver || {};
    const t = m.type || '';
    const mod = m.modifier || '';
    const d = s.distance || 0;
    const name = s.name || '';

    // Skip micro continuations (< 35m) without specific turn maneuvers
    if (d < 35 && !(name && (t === 'turn' || mod.includes('left') || mod.includes('right')))) {
      continue;
    }
    // If same road and continue, merge distance with previous
    if (name && name === prev.name && (t === 'continue' || mod === 'straight' || mod === '')) {
      prev.distance = (prev.distance || 0) + d;
      continue;
    }
    filtered.push(s);
  }
  filtered.push(raw[raw.length - 1]);

  let chosen = filtered;
  if (filtered.length > 20) {
    const head = filtered.slice(0, 6);
    const tail = filtered.slice(-3);
    const middle = filtered.slice(6, -3);
    middle.sort((a, b) => (b.distance || 0) - (a.distance || 0));
    const selectedMid = middle.slice(0, 8);
    selectedMid.sort((a, b) => raw.indexOf(a) - raw.indexOf(b));
    chosen = [...head, ...selectedMid, ...tail];
  }

  const totalDistStr = formatRoadDistance(routeData.totalMetres || 0, lang);
  const out = [];
  for (let i = 0; i < chosen.length; i++) {
    const s = chosen[i];
    const isLast = i === chosen.length - 1;
    const distStr = formatRoadDistance(s.distance || 0, lang);
    const ico = getManeuverIcon(s.maneuver);
    const desc = describeManeuver(s.maneuver, s.name, distStr, lang, isLast, place, totalDistStr);

    let nextTxt = '';
    if (!isLast && i + 1 < chosen.length) {
      const nextS = chosen[i + 1];
      const nextDist = formatRoadDistance(nextS.distance || 0, lang);
      const nextDesc = describeManeuver(nextS.maneuver, nextS.name, nextDist, lang, i + 1 === chosen.length - 1, place, totalDistStr);
      nextTxt = `${nv(lang, 12)}${nextDesc.txt}`;
    } else {
      nextTxt = nv(lang, 15);
    }

    const loc = s.maneuver?.location;
    const targetCoords = (loc && loc.length >= 2) ? { lat: loc[1], lon: loc[0] } : destCoords;

    out.push({
      ico,
      dist: distStr,
      txt: desc.txt,
      next: nextTxt,
      spoken: desc.spoken,
      rawDistance: s.distance || 0,
      targetCoords
    });
  }

  return out;
}

const NAV_STEPS = {
  'ml-IN': (place) => [
    {
      ico: '⬆️',
      dist: '400 m',
      txt: 'പ്രധാന റോഡിലൂടെ നേരെ പോവുക',
      next: `അടുത്തത്: ${place} സിഗ്നൽ ജംഗ്ഷനിൽ ഇടത്തോട്ട് തിരിയുക`,
      spoken: `${place}-ലേക്ക് യാത്ര ആരംഭിക്കുന്നു. പ്രധാന റോഡിലൂടെ 400 മീറ്റർ നേരെ പോവുക.`
    },
    {
      ico: '↰',
      dist: '150 m',
      txt: `${place} റോഡിലേക്ക് ഇടത്തോട്ട് തിരിയുക`,
      next: 'അടുത്തത്: ഹൈവേയിലൂടെ 1.8 കി.മീ നേരെ',
      spoken: `ശ്രദ്ധിക്കുക. അടുത്ത സിഗ്നൽ ജംഗ്ഷനിൽ നിന്ന് ഇടത്തോട്ട് തിരിയുക.`
    },
    {
      ico: '⬆️',
      dist: '1.8 km',
      txt: 'ഹൈവേയിലൂടെ നേരെ മുന്നോട്ട് പോകുക',
      next: 'അടുത്തത്: 200 മീറ്ററിൽ വലത്തോട്ട് തിരിയുക',
      spoken: `റോഡ് ക്ലിയർ ആണ്. 1.8 കിലോമീറ്റർ നേരെ മുന്നോട്ട് പോകുക. വേഗത 45-ൽ താഴെ സൂക്ഷിക്കുക.`
    },
    {
      ico: '↱',
      dist: '200 m',
      txt: `വലത്തോട്ട് തിരിയുക. ${place}-ൽ എത്തിച്ചേരുന്നു`,
      next: 'ലക്ഷ്യസ്ഥാനം എത്തിച്ചേർന്നു',
      spoken: `200 മീറ്ററിനുള്ളിൽ വലത്തോട്ട് തിരിയുക. നിങ്ങളുടെ ലക്ഷ്യസ്ഥാനമായ ${place}-ൽ എത്തിച്ചേർന്നു. സുരക്ഷിതമായി പാർക്ക് ചെയ്യുക.`
    }
  ],
  'en-IN': (place) => [
    {
      ico: '⬆️',
      dist: '400 m',
      txt: 'Head straight on main road',
      next: `Next: Turn left towards ${place}`,
      spoken: `Starting navigation to ${place}. Head straight on the main road for 400 meters.`
    },
    {
      ico: '↰',
      dist: '150 m',
      txt: 'Turn left at upcoming signal',
      next: 'Next: Continue straight for 1.8 km',
      spoken: `In 150 meters, turn left at the upcoming signal junction towards ${place}.`
    },
    {
      ico: '⬆️',
      dist: '1.8 km',
      txt: 'Continue straight on main road',
      next: 'Next: Turn right in 200 meters',
      spoken: 'Continue straight on highway for 1.8 kilometers. Road is clear.'
    },
    {
      ico: '↱',
      dist: '200 m',
      txt: `Turn right. Arrived at ${place}`,
      next: 'Trip completed safely',
      spoken: `In 200 meters, turn right. You have arrived at ${place} on your left. Safe parking!`
    }
  ],
  'hi-IN': (place) => [
    {
      ico: '⬆️',
      dist: '400 m',
      txt: 'मुख्य सड़क पर सीधे चलें',
      next: `आगे: ${place} की ओर बाएं मुड़ें`,
      spoken: `${place} के लिए नेविगेशन शुरू। मुख्य सड़क पर 400 मीटर सीधे चलें।`
    },
    {
      ico: '↰',
      dist: '150 m',
      txt: 'सिग्नल से बाएं मुड़ें',
      next: 'आगे: 1.8 किमी सीधे बढ़ें',
      spoken: `150 मीटर में आगे सिग्नल जंक्शन से ${place} की ओर बाएं मुड़ें।`
    },
    {
      ico: '⬆️',
      dist: '1.8 km',
      txt: 'सड़क साफ़ है। 1.8 किमी सीधे बढ़ें',
      next: 'आगे: 200 मीटर में दाएं मुड़ें',
      spoken: 'रास्ता साफ़ है। 1.8 किलोमीटर सीधे आगे बढ़ें।'
    },
    {
      ico: '↱',
      dist: '200 m',
      txt: `दाएं मुड़ें। ${place} पहुंच गए`,
      next: 'यात्रा संपन्न',
      spoken: `200 मीटर में दाएं मुड़ें। आप ${place} पहुंच चुके हैं। सुरक्षित पार्क करें!`
    }
  ],
  'ta-IN': (place) => [
    {
      ico: '⬆️',
      dist: '400 m',
      txt: 'பிரதான சாலையில் நேராக செல்லவும்',
      next: `அடுத்து: ${place} நோக்கி இடதுபுறம் திரும்பவும்`,
      spoken: `${place} வழிகாட்டல் தொடங்குகிறது. 400 மீட்டர் நேராக செல்லவும்.`
    },
    {
      ico: '↰',
      dist: '150 m',
      txt: 'சிக்னலில் இடதுபுறம் திரும்பவும்',
      next: 'அடுத்து: 1.8 கி.மீ நேராக செல்லவும்',
      spoken: `150 மீட்டரில் சிக்னல் சந்திப்பில் ${place} நோக்கி இடதுபுறம் திரும்பவும்.`
    },
    {
      ico: '⬆️',
      dist: '1.8 km',
      txt: 'நேராக செல்லவும்',
      next: 'அடுத்து: 200 மீட்டரில் வலதுபுறம்',
      spoken: 'நெடுஞ்சாலையில் 1.8 கிலோமீட்டர் நேராக செல்லவும். சாலை சீராக உள்ளது.'
    },
    {
      ico: '↱',
      dist: '200 m',
      txt: `வலதுபுறம் திரும்பவும். ${place} அடைந்துவிட்டீர்கள்`,
      next: 'பயணம் முடிந்தது',
      spoken: `200 மீட்டரில் வலதுபுறம் திரும்பவும். நீங்கள் ${place} அடைந்துவிட்டீர்கள்!`
    }
  ]
};

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

let st = null; // state of the open ride mode

// ctx = { lang, place, talk, el, btn, appRoot, onEnd(), onSos(), onCancelSos(), sosActive(), onEntryText(text) -> bool, onSummary() }
export function openRideMode(ctx) {
  closeRideMode(false);
  const { lang, el, btn } = ctx;
  const root = el('div', 'rm'); root.id = 'ride-mode';
  const top = el('div', 'rm-top');
  const title = el('p', 'rm-kicker', rT(lang, 0));
  const dest = el('h2', 'rm-dest', ctx.place);
  const info = el('p', 'rm-info', '');
  top.append(title, dest, info);

  // Turn-by-turn navigation engine: live GPS road routing
  const fallbackFn = NAV_STEPS[lang] || NAV_STEPS['en-IN'];
  let steps = fallbackFn(ctx.place);
  let stepIdx = 0;

  const navCard = el('div', 'rm-nav-card');
  const navHeader = el('div', 'rm-nav-header');
  navHeader.innerHTML = `<span class="rm-nav-badge"><span class="rm-nav-pulse"></span>${nv(lang, 0)}</span><span class="rm-nav-step-count">${nv(lang, 1)}</span>`;

  const navMain = el('div', 'rm-nav-main');
  const navIco = el('div', 'rm-nav-ico', '🧭');
  const navDetails = el('div', 'rm-nav-details');
  const navDist = el('div', 'rm-nav-dist', nv(lang, 7));
  const navTxt = el('div', 'rm-nav-txt', nv(lang, 8, { p: ctx.place }));
  const navNext = el('div', 'rm-nav-next', nv(lang, 9));
  navDetails.append(navDist, navTxt, navNext);
  navMain.append(navIco, navDetails);

  let reassuranceTimer = null;
  let watchId = null;
  let stepDistCovered = 0;

  function scheduleReassurance() {
    clearTimeout(reassuranceTimer);
    if (stepIdx >= steps.length - 1) return;
    const targetDist = steps[stepIdx].rawDistance || 0;
    // On long highway stretches (> 1.5 km), give a gentle status update after 3 minutes without skipping step
    if (targetDist > 1500) {
      reassuranceTimer = setTimeout(() => {
        if (!st || !st.active || st.speaking || st.paused) return;
        const remaining = Math.max(0, targetDist - stepDistCovered);
        if (remaining > 500) {
          const remStr = formatRoadDistance(remaining, lang);
          let msg = `Continuing straight on route. ${remStr} ahead to the next turn.`;
          if (lang === 'ml-IN') msg = `റൂട്ടിലൂടെ മുന്നോട്ട് പോകുക. അടുത്ത തിരിവിലേക്ക് ${remStr} ബാക്കിയുണ്ട്.`;
          else if (lang === 'hi-IN') msg = `सीधे आगे बढ़ें। अगले मोड़ के लिए ${remStr} बाकी है।`;
          else if (lang === 'ta-IN') msg = `நேராக செல்லவும். அடுத்த திருப்பத்திற்கு ${remStr} உள்ளது.`;
          ctx.talk(msg, lang);
        }
      }, 180000);
    }
  }

  function advanceStep(isAuto = false) {
    if (stepIdx < steps.length - 1) {
      stepIdx += 1;
      stepDistCovered = 0;
      updateNavUI();
      playNavChime();
      setTimeout(() => {
        if (!st || !st.active) return;
        ctx.talk(steps[stepIdx].spoken, lang);
      }, 350);
      scheduleReassurance();
    } else {
      ctx.talk(steps[stepIdx].spoken, lang);
    }
  }

  function updateNavUI() {
    const sc = navHeader.querySelector('.rm-nav-step-count');
    if (sc) sc.textContent = nv(lang, 2, { a: stepIdx + 1, b: steps.length });
    navIco.textContent = steps[stepIdx].ico;
    const targetDist = steps[stepIdx].rawDistance || 0;
    const remaining = Math.max(0, targetDist - stepDistCovered);
    navDist.textContent = remaining > 0 ? formatRoadDistance(remaining, lang) : steps[stepIdx].dist;
    navTxt.textContent = steps[stepIdx].txt;
    navNext.textContent = steps[stepIdx].next;
  }

  const navCtrls = el('div', 'rm-nav-ctrls');
  const repBtn = btn('rm-nav-btn repeat', nv(lang, 3), () => {
    playNavChime();
    setTimeout(() => ctx.talk(steps[stepIdx].spoken, lang), 350);
  });
  const nextBtn = btn('rm-nav-btn next', nv(lang, 4), () => {
    advanceStep(false);
  });
  const mapsBtn = el('a', 'rm-nav-btn maps', nv(lang, 5));
  mapsBtn.href = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(ctx.place)}`;
  mapsBtn.target = '_blank';
  mapsBtn.rel = 'noopener';
  navCtrls.append(repBtn, nextBtn, mapsBtn);

  navCard.append(navHeader, navMain, navCtrls);

  const orb = el('button', 'rm-orb'); orb.type = 'button';
  orb.innerHTML = '<span class="rm-ring" aria-hidden="true"></span><img src="./img/voice-orb.webp" alt="">';
  const state = el('p', 'rm-state', '');
  const heard = el('p', 'rm-heard', '');
  const card = el('div', 'rm-card'); card.hidden = true;
  const hint = el('p', 'rm-hint', nv(lang, 6));
  const row = el('div', 'rm-btns');
  const pauseBtn = btn('rm-b ghost', rT(lang, 4), () => (st?.paused ? resume() : pause(true)));
  const sosBtn = btn('rm-b sos', 'SOS', () => ctx.onSos());
  const endBtn = btn('rm-b end', rT(lang, 6), () => endRide());
  row.append(pauseBtn, sosBtn, endBtn);
  root.append(top, navCard, orb, state, heard, card, hint, row);
  ctx.appRoot.append(root);

  st = { ctx, root, orb, state, heard, card, info, pauseBtn, rec: null, active: true, paused: false, speaking: false, quickEnds: 0, startedAt: 0, wake: null, timer: null, dest: null, reassuranceTimer, watchId: null, advanceStep, repeatStep: () => { playNavChime(); setTimeout(() => ctx.talk(steps[stepIdx].spoken, lang), 350); } };
  orb.addEventListener('click', () => {
    if (st.speaking) { ctx.interrupt?.(); return; } // tap to stop an answer
    if (st.paused) resume();
  });

  // The app tells us when it starts/stops speaking; mic remains active so rider can barge-in and interrupt
  // Half-duplex: the mic is OFF while Veloce speaks (a phone mic hears its own speaker and would cut the
  // answer off / treat it as a new question). It comes back right after. Tap the orb to interrupt an answer.
  st.onSpeak = (e) => {
    if (!st) return;
    st.speaking = !!e.detail;
    if (st.speaking) { stopRec(); setState('speaking'); }
    else if (st.paused) setState('paused');
    else setTimeout(startRec, 350);
  };
  window.addEventListener('veloce-speaking', st.onSpeak);
  // Bluetooth helmet button: press = talk (or stop Veloce talking); next / previous track = next turn / repeat
  startHeadset({
    title: `Veloce · ${ctx.place}`,
    onPress: () => {
      if (!st) return;
      playNavChime(); // a short beep: "I'm listening"
      if (st.speaking) { ctx.interrupt?.(); return; } // the mic comes back by itself when Veloce stops
      if (st.paused) { resume(); return; }
      setState('listening');
      if (!st.rec) startRec();
    },
    onNext: () => st?.advanceStep?.(),
    onPrev: () => st?.repeatStep?.(),
  });
  st.onVis = () => { if (document.visibilityState === 'visible' && st) { keepAwake(); startRec(); } };
  document.addEventListener('visibilitychange', st.onVis);

  keepAwake();
  refreshInfo();
  st.timer = setInterval(refreshInfo, 120000);
  if (!SR) { setState('paused'); heard.textContent = rT(lang, 11); }

  // Fetch real road navigation from OSRM + satellite GPS immediately
  fetchLiveNavigationRoute(ctx.place).then((liveRoute) => {
    if (!st || !st.active) return;
    if (liveRoute && (liveRoute.totalMetres > 0 || (liveRoute.steps && liveRoute.steps.length))) {
      const realSteps = buildRealSteps(liveRoute, ctx.place, lang);
      if (realSteps && realSteps.length) {
        steps = realSteps;
        stepIdx = 0;
        stepDistCovered = 0;
        const distStr = formatRoadDistance(liveRoute.totalMetres, lang);
        const durStr = formatRoadDuration(liveRoute.totalSeconds, lang);
        info.textContent = `${distStr} · ${durStr}`;
        updateNavUI();
        playNavChime();
        setTimeout(() => {
          if (!st || !st.active) return;
          const startAsk = lang === 'ml-IN' ? `${ctx.place}-ലേക്ക് വഴി റെഡി. ${distStr}, ${durStr}. യാത്ര തുടങ്ങിയോ? 'Start ride' എന്ന് പറയുക അല്ലെങ്കിൽ വണ്ടി എടുക്കുക.`
            : lang === 'hi-IN' ? `${ctx.place} का रास्ता तैयार है। ${distStr}, ${durStr}। क्या आपने चलना शुरू किया? 'राइड शुरू' बोलें या चलना शुरू करें।`
            : `Route to ${ctx.place} ready. ${distStr}, ${durStr}. Have you started riding? Say 'Start ride' or begin rolling to follow live.`;
          st.lastPrompt = startAsk;
          ctx.talk(`${startAsk} ${steps[0].spoken}`, lang);
          scheduleReassurance();
        }, 350);
        return;
      }
    }
    // Fallback if no steps parsed
    updateNavUI();
    playNavChime();
    setTimeout(() => {
      if (!st || !st.active) return;
      const startAsk = `Route to ${ctx.place} ready. Have you started riding? Say 'Start ride' or begin rolling to follow live.`;
      st.lastPrompt = startAsk;
      ctx.talk(`${startAsk} ${steps[0].spoken}`, lang);
      scheduleReassurance();
    }, 350);
  }).catch(() => {
    if (!st || !st.active) return;
    updateNavUI();
    playNavChime();
    setTimeout(() => {
      if (!st || !st.active) return;
      ctx.talk(steps[0].spoken, lang);
      scheduleReassurance();
    }, 350);
  });

  // Real-time GPS movement synchronization: advances ONLY when real coordinate distance is covered
  if (navigator.geolocation) {
    let lastLat = null;
    let lastLng = null;
    let lastTime = Date.now();
    let totalTraveled = 0;
    try {
      st.watchId = navigator.geolocation.watchPosition((pos) => {
        const { latitude, longitude, speed } = pos.coords;
        noteFix(latitude, longitude); // keeps answers instant (no waiting for a new GPS fix)
        const now = Date.now();
        const dt = Math.max(0.5, (now - lastTime) / 1000);
        lastTime = now;

        if (lastLat != null && lastLng != null) {
          const dLat = (latitude - lastLat) * 111320;
          const dLng = (longitude - lastLng) * 111320 * Math.cos(latitude * Math.PI / 180);
          const d = Math.sqrt(dLat * dLat + dLng * dLng);

          // Only track actual movement (filters standstill GPS drift < 2.5m, ignores GPS jump errors > 300m)
          if (d >= 2.5 && d < 300) {
            stepDistCovered += d;
            totalTraveled += d;

            const speedKmh = speed != null && speed >= 0 ? (speed * 3.6) : (d / dt * 3.6);

            // Check if rider started moving:
            if (!st.started) {
              if (speedKmh > 4 || totalTraveled > 20) {
                st.started = true;
                playNavChime();
                const startMsg = lang === 'ml-IN' ? 'റൈഡ് തുടങ്ങി! റൂട്ട് ലൈവായി പിന്തുടരുന്നു. സുരക്ഷിതമായി യാത്ര ചെയ്യുക.'
                  : lang === 'hi-IN' ? 'राइड शुरू हो गई! रास्ता लाइव फॉलो कर रहे हैं। सुरक्षित यात्रा करें।'
                  : 'Ride started! Following your route live. Have a safe ride!';
                ctx.talk(startMsg, lang);
              }
            }

            const currentStep = steps[stepIdx];
            let remaining = 0;
            if (currentStep?.targetCoords) {
              // Real coordinate haversine distance to turn waypoint / destination
              remaining = haversine({ lat: latitude, lon: longitude }, currentStep.targetCoords);
            } else {
              const targetDist = currentStep?.rawDistance || 250;
              remaining = Math.max(0, targetDist - stepDistCovered);
            }

            // Update remaining distance in HUD in real-time as the rider travels
            navDist.textContent = formatRoadDistance(remaining, lang);

            // Trigger turn ONLY when the rider arrives within 40m of the actual waypoint!
            if (remaining <= 40) {
              advanceStep(true);
            }
          }
        }
        lastLat = latitude;
        lastLng = longitude;
      }, () => {}, { enableHighAccuracy: true, maximumAge: 2000, timeout: 6000 });
    } catch {}
  }

  setTimeout(() => { if (st && !st.speaking) startRec(); }, 1500);
}

export function isRideModeOpen() { return !!st; }
export const rideTitle = (lang) => rT(lang, 0);

export function closeRideMode() {
  if (!st) return;
  st.active = false;
  clearTimeout(st.reassuranceTimer);
  clearTimeout(st.autoNavTimer);
  if (st.watchId != null && navigator.geolocation) {
    try { navigator.geolocation.clearWatch(st.watchId); } catch {}
  }
  stopRec();
  stopHeadset();
  clearInterval(st.timer);
  window.removeEventListener('veloce-speaking', st.onSpeak);
  document.removeEventListener('visibilitychange', st.onVis);
  try { st.wake?.release(); } catch { /* ignore */ }
  st.root.remove();
  st = null;
}

function endRide() {
  const { ctx } = st;
  closeRideMode();
  ctx.onEnd();
}

function setState(s) {
  if (!st) return;
  const { lang } = st.ctx;
  st.orb.classList.toggle('listening', s === 'listening');
  st.orb.classList.toggle('speaking', s === 'speaking');
  st.orb.classList.toggle('paused', s === 'paused');
  st.state.textContent = s === 'listening' ? rT(lang, 1) : s === 'speaking' ? rT(lang, 2) : rT(lang, 3);
  st.pauseBtn.textContent = st.paused ? rT(lang, 5) : rT(lang, 4);
}

async function keepAwake() {
  try { if (st && 'wakeLock' in navigator && document.visibilityState === 'visible') st.wake = await navigator.wakeLock.request('screen'); } catch { /* not allowed: fine */ }
}

// ---------- the always-on listening loop ----------
function startRec() {
  if (!st || !st.active || st.paused || st.speaking || st.rec || !SR) return;
  // During the "Are you okay?" check (and the emergency screen) that screen owns the mic
  if (st.ctx.sosActive() || st.ctx.emergencyOpen?.()) { setTimeout(startRec, 1000); return; }
  const rec = new SR();
  rec.lang = st.ctx.lang;
  rec.continuous = true;       // longest sessions Chrome allows -> fewer restarts (and fewer beeps)
  rec.interimResults = false;
  rec.maxAlternatives = 1;

  rec.onresult = (e) => {
    if (!st || st.speaking) return; // never act on our own voice
    for (let i = e.resultIndex; i < e.results.length; i += 1) {
      if (e.results[i].isFinal) handle(String(e.results[i][0].transcript || '').trim());
    }
  };
  rec.onerror = (e) => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') pause(false);
  };
  rec.onend = () => {
    if (!st) return;
    st.rec = null;
    const quick = Date.now() - st.startedAt < 1500;
    st.quickEnds = quick ? st.quickEnds + 1 : 0;
    const wait = st.quickEnds > 3 ? 2500 : 250; // back off if Chrome keeps ending immediately
    if (st.active && !st.paused && !st.speaking) setTimeout(startRec, wait);
  };
  try {
    st.rec = rec; st.startedAt = Date.now();
    rec.start();
    setState('listening');
  } catch { st.rec = null; }
}
function stopRec() {
  if (!st?.rec) return;
  const r = st.rec; st.rec = null;
  r.onend = null; r.onresult = null; r.onerror = null;
  try { r.abort(); } catch { /* ignore */ }
}
function pause(say = true) {
  if (!st) return;
  st.paused = true; stopRec(); setState('paused');
  if (say) st.ctx.talk(rT(st.ctx.lang, 9), st.ctx.lang);
}
function resume() {
  if (!st) return;
  st.paused = false; setState('listening'); startRec();
}

// ---------- what to do with each thing the rider says ----------
function showCard(build) {
  if (!st) return;
  st.card.innerHTML = ''; st.card.hidden = false;
  build(st.card);
  requestAnimationFrame(() => { try { st?.card.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch { /* ignore */ } }); // whole card on screen
}
async function handle(text) {
  if (!st || !text) return;
  const { ctx } = st;
  const { lang } = ctx;
  st.heard.textContent = `“${text}”`;
  // An SOS countdown is running: listen for "cancel / main theek hoon"
  if (ctx.sosActive()) return; // the SOS screen listens for "I'm okay" itself
  if (END_RIDE_WORDS.test(text)) { endRide(); return; } // before anything else: "end ride" must always work
  const hasNumber = /\d/.test(text);
  const near = nearbyIntent(text, { rideTo: ctx.place });
  const placeCue = near?.type === 'place' && PLACE_CUE.test(text);
  if (near && !placeCue && !(hasNumber && near.type === 'place')) {
    await answerNearby(near, { lang, talk: ctx.talk, el: ctx.el, panel: showCard });
    return;
  }
  if (placeCue) {
    if (await askRide(text)) return;
    await answerNearby(near, { lang, talk: ctx.talk, el: ctx.el, panel: showCard });
    return;
  }
  if (SOS_WORDS.test(text)) { stopRec(); ctx.onSos(); return; }
  if (MUTE_WORDS.test(text)) { pause(true); return; }
  if (DONE_WORDS.test(text)) { endRide(); return; }
  // "Start ride" confirms the rider is moving (after SOS / mute / done, so those always win)
  const START_RIDE_WORDS = /\b(start\s*ride|start|shuru|chalo|ready|chalao|haan|yes)\b|शुरू|चलो|हाँ|തുടങ്ങൂ/i;
  if (START_RIDE_WORDS.test(text) && !st.started) {
    st.started = true;
    playNavChime();
    const m = lang === 'ml-IN' ? 'റൈഡ് തുടങ്ങി! റൂട്ട് ലൈവായി പിന്തുടരുന്നു. സുരക്ഷിതമായി യാത്ര ചെയ്യുക.'
      : lang === 'hi-IN' ? 'राइड शुरू हो गई! रास्ता लाइव फॉलो कर रहे हैं। सुरक्षित यात्रा करें।'
      : 'Ride started! Following your route live. Have a safe journey!';
    st.lastPrompt = m;
    ctx.talk(m, lang);
    return;
  }
  if (NEXT_TURN_WORDS.test(text)) { st.advanceStep?.(); return; }
  if (REPEAT_WORDS.test(text)) { st.repeatStep?.(); return; }
  if (ctx.onSummaryWords(text)) { ctx.onSummary(); return; }
  // A real question goes to Sarvam ("nearest hotel within 50 km", "helmet compulsory for pillion?")
  if (QUESTION.test(text) && (await askRide(text))) return;
  if (hasNumber && ctx.onOrderText && (await ctx.onOrderText(text))) return; // "45 rupees, 6 km, pickup 1.5"
  if (hasNumber && (await ctx.onEntryText(text))) return;
  // Anything else (traffic noise, a passer-by) is ignored quietly: no "didn't get that" every few seconds
}

// One Sarvam question at a time, at most one every 5 s (noise mustn't spend credits). false = not asked / no backend.
async function askRide(text) {
  if (!st || st.asking || Date.now() - (st.lastAsk || 0) < 5000) return false;
  st.asking = true; st.lastAsk = Date.now();
  const s = st;
  try {
    return await answerAsk(text, {
      lang: s.ctx.lang, talk: s.ctx.talk, el: s.ctx.el, panel: showCard, rideTo: s.ctx.place,
      onThinking: (on) => { s.orb.classList.toggle('thinking', on); },
    });
  } finally { s.asking = false; }
}

// Distance left to the destination, refreshed every 2 minutes
async function refreshInfo() {
  if (!st) return;
  const { lang, place } = st.ctx;
  try {
    const here = await getPosition();
    if (!st) return;
    if (!st.dest) st.dest = await geocode(place, here);
    if (!st || !st.dest) return;
    const { metres, seconds } = await routeInfo(here, st.dest);
    if (!st) return;
    st.info.textContent = `${sayDist(lang, metres)} · ${sayMin(lang, seconds)}`;
    if (!st.info.nextSibling?.classList?.contains('rm-dir')) {
      const a = st.ctx.el('a', 'rm-dir', '↗'); a.href = mapsLink(st.dest); a.target = '_blank'; a.rel = 'noopener'; a.setAttribute('aria-label', 'Directions');
      st.info.after(a);
    }
  } catch { /* no GPS / offline: the info line just stays empty */ }
}
