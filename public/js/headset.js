// Bluetooth helmet button -> talk button (Android Chrome, Media Session API).
// Headset play/pause sends a "media key" to whichever app is playing audio. During a ride Veloce plays a
// silent loop, so the key comes to us: one press = "I'm talking now"; next / previous track = next turn / repeat.
// Unsupported phone or browser: nothing happens and nothing breaks.

let audio = null;
let url = null;
let lastPress = 0;
let onSpeakEnd = null;

// A 10-second silent WAV, built in memory (Chrome shows media controls only for audio longer than ~5 s)
function silentWav(seconds = 10, rate = 8000) {
  const n = seconds * rate;
  const buf = new ArrayBuffer(44 + n);
  const v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i += 1) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  str(36, 'data'); v.setUint32(40, n, true);
  new Uint8Array(buf, 44).fill(128); // 8-bit silence
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}

const keepPlaying = () => { if (audio && audio.paused) audio.play().catch(() => {}); };

export const headsetSupported = () => typeof navigator !== 'undefined' && 'mediaSession' in navigator && typeof Audio !== 'undefined';

// opts = { title, onPress(), onNext(), onPrev() }
export function startHeadset(opts) {
  if (!headsetSupported()) return false;
  stopHeadset();
  try {
    url = silentWav();
    audio = new Audio(url);
    audio.loop = true;
    audio.setAttribute('playsinline', '');
    audio.play().catch(() => {}); // allowed: the rider has already tapped in the app
    const ms = navigator.mediaSession;
    try {
      ms.metadata = new MediaMetadata({
        title: opts.title || 'Veloce',
        artist: 'Veloce',
        artwork: [{ src: new URL('./img/icon-192.png', document.baseURI).href, sizes: '192x192', type: 'image/png' }],
      });
    } catch { /* metadata is optional */ }
    const press = () => {
      const now = Date.now();
      if (now - lastPress < 700) return; // some headsets send pause + play for one press
      lastPress = now;
      keepPlaying();
      opts.onPress?.();
    };
    const set = (action, fn) => { try { ms.setActionHandler(action, fn); } catch { /* action not supported */ } };
    set('play', press);
    set('pause', press);
    set('nexttrack', () => { keepPlaying(); opts.onNext?.(); });
    set('previoustrack', () => { keepPlaying(); opts.onPrev?.(); });
    try { ms.playbackState = 'playing'; } catch { /* ignore */ }
    // Veloce's own voice can take the audio focus: start the silent loop again after each answer
    onSpeakEnd = (e) => { if (!e.detail) setTimeout(keepPlaying, 300); };
    window.addEventListener('veloce-speaking', onSpeakEnd);
    return true;
  } catch {
    stopHeadset();
    return false;
  }
}

export function stopHeadset() {
  if (onSpeakEnd) { window.removeEventListener('veloce-speaking', onSpeakEnd); onSpeakEnd = null; }
  if (headsetSupported()) {
    for (const a of ['play', 'pause', 'nexttrack', 'previoustrack']) { try { navigator.mediaSession.setActionHandler(a, null); } catch { /* ignore */ } }
    try { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = 'none'; } catch { /* ignore */ }
  }
  if (audio) { try { audio.pause(); audio.removeAttribute('src'); audio.load(); } catch { /* ignore */ } audio = null; }
  if (url) { URL.revokeObjectURL(url); url = null; }
}
