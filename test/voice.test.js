// voice.js runs in browsers; here we fake the browser APIs it uses.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

let n = 0;
const freshVoice = () => import(`../public/js/voice.js?case=${++n}`); // new module = no cached config

const setGlobal = (name, value) =>
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

// --- fakes ---
let spoken;
class FakeUtterance { constructor(text) { this.text = text; } }
const fakeSynth = (voices = [{ lang: 'hi-IN', name: 'Hindi', localService: true }]) => ({
  getVoices: () => voices,
  cancel() {},
  resume() {},
  speak(u) { spoken.push(u); setTimeout(() => u.onend?.(), 5); },
});

let recognizers;
class FakeRecognition {
  constructor() { recognizers.push(this); }
  start() {
    if (FakeRecognition.silent) return;
    setTimeout(() => {
      if (FakeRecognition.error) { this.onerror?.({ error: FakeRecognition.error }); this.onend?.(); return; }
      this.onresult?.({ results: [Object.assign([{ transcript: FakeRecognition.say }], { isFinal: true })] });
      this.onend?.();
    }, 5);
  }
  stop() {}
  abort() {}
}

let fetchCalls;
const fetchReturning = (routes) => async (url, opts = {}) => {
  fetchCalls.push({ url, opts });
  const handler = Object.entries(routes).find(([prefix]) => url.startsWith(prefix))?.[1];
  if (!handler) throw new TypeError('fetch failed');
  return handler(opts);
};

beforeEach(() => {
  spoken = [];
  recognizers = [];
  fetchCalls = [];
  FakeRecognition.say = 'Swiggy order 45 rupaye';
  FakeRecognition.error = null;
  FakeRecognition.silent = false;
  setGlobal('navigator', { onLine: true });
  setGlobal('fetch', fetchReturning({})); // no server: every fetch fails
  setGlobal('speechSynthesis', fakeSynth());
  setGlobal('SpeechSynthesisUtterance', FakeUtterance);
  setGlobal('webkitSpeechRecognition', FakeRecognition);
  setGlobal('SpeechRecognition', undefined);
  setGlobal('MediaRecorder', undefined);
  setGlobal('Audio', undefined);
});

test('exports exactly listen, speak, stopListening and stopSpeaking', async () => {
  const voice = await freshVoice();
  assert.deepEqual(Object.keys(voice).sort(), ['listen', 'speak', 'stopListening', 'stopSpeaking']);
});

test('no server (fetch fails): speak uses the browser voice in hi-IN', async () => {
  const { speak } = await freshVoice();
  await speak('₹45 from Swiggy. Save?', { lang: 'hi' });
  assert.equal(spoken.length, 1);
  assert.equal(spoken[0].text, '₹45 from Swiggy. Save?');
  assert.equal(spoken[0].lang, 'hi-IN');
});

test('config is HTML (GitHub Pages 404): treated as sarvam:false', async () => {
  setGlobal('fetch', fetchReturning({
    './api/config': () => new Response('<!doctype html><h1>404</h1>', { status: 404, headers: { 'Content-Type': 'text/html' } }),
  }));
  const { speak } = await freshVoice();
  await speak('hello', { lang: 'en' });
  assert.equal(spoken.length, 1);
  assert.equal(spoken[0].lang, 'en-IN');
  assert.ok(!fetchCalls.some((c) => c.url.startsWith('./api/tts')));
});

test('config 200 but not JSON: treated as sarvam:false', async () => {
  setGlobal('fetch', fetchReturning({ './api/config': () => new Response('not json', { status: 200 }) }));
  const { speak } = await freshVoice();
  await speak('hello');
  assert.equal(spoken.length, 1);
});

test('listen uses browser recognition and returns the transcript', async () => {
  const { listen } = await freshVoice();
  const text = await listen({ lang: 'en-IN' });
  assert.equal(text, 'Swiggy order 45 rupaye');
  assert.equal(recognizers[0].lang, 'en-IN');
});

test('listen defaults to hi-IN', async () => {
  const { listen } = await freshVoice();
  await listen();
  assert.equal(recognizers[0].lang, 'hi-IN');
});

test('listen offline rejects with code "offline" and a type-instead message', async () => {
  setGlobal('navigator', { onLine: false });
  const { listen } = await freshVoice();
  await assert.rejects(listen({ lang: 'hi' }), (err) => err.code === 'offline' && /type instead/i.test(err.message));
});

test('no speech recognition in this browser rejects with "unsupported"', async () => {
  setGlobal('webkitSpeechRecognition', undefined);
  const { listen } = await freshVoice();
  await assert.rejects(listen(), { code: 'unsupported' });
});

test('recognition errors map to codes', async () => {
  const { listen } = await freshVoice();
  FakeRecognition.error = 'not-allowed';
  await assert.rejects(listen(), { code: 'permission' });
  FakeRecognition.error = 'no-speech';
  await assert.rejects(listen(), { code: 'no-speech' });
  FakeRecognition.error = 'network';
  await assert.rejects(listen(), { code: 'offline' });
});

test('no speechSynthesis rejects with "no-tts" so the UI shows text', async () => {
  setGlobal('speechSynthesis', undefined);
  const { speak } = await freshVoice();
  await assert.rejects(speak('hello'), { code: 'no-tts' });
});

test('empty text resolves without speaking', async () => {
  const { speak } = await freshVoice();
  await speak('   ');
  assert.equal(spoken.length, 0);
});

test('a new listen() aborts the previous one', async () => {
  const { listen } = await freshVoice();
  FakeRecognition.silent = true; // recognizers don't answer
  const first = listen();
  const second = listen();
  await assert.rejects(first, { code: 'aborted' });
  FakeRecognition.silent = false;
  FakeRecognition.say = 'haan';
  recognizers.at(-1).start(); // the second recognizer now hears "haan"
  assert.equal(await second, 'haan');
});

test('sarvam:true: speak plays audio from ./api/tts with the language', async () => {
  let played = 0;
  setGlobal('Audio', class { constructor(src) { this.src = src; } play() { played++; setTimeout(() => this.onended?.(), 5); return Promise.resolve(); } pause() {} });
  setGlobal('fetch', fetchReturning({
    './api/config': () => Response.json({ sarvam: true }),
    './api/tts': () => new Response(new Uint8Array(2000), { status: 200, headers: { 'Content-Type': 'audio/wav' } }),
  }));
  const { speak } = await freshVoice();
  await speak('₹45 from Swiggy. Save?', { lang: 'hi' });
  assert.equal(played, 1);
  assert.equal(spoken.length, 0);
  const tts = fetchCalls.find((c) => c.url === './api/tts');
  assert.deepEqual(JSON.parse(tts.opts.body), { text: '₹45 from Swiggy. Save?', lang: 'hi-IN' });
});

test('sarvam:true but ./api/tts fails (e.g. key not set): falls back to the browser voice', async () => {
  setGlobal('Audio', class { play() { return Promise.resolve(); } });
  setGlobal('fetch', fetchReturning({
    './api/config': () => Response.json({ sarvam: true }),
    './api/tts': () => Response.json({ error: 'SARVAM_API_KEY not set' }, { status: 503 }),
  }));
  const { speak } = await freshVoice();
  await speak('hello');
  assert.equal(spoken.length, 1);
});

test('sarvam:true but no MediaRecorder: listen uses browser recognition', async () => {
  setGlobal('fetch', fetchReturning({ './api/config': () => Response.json({ sarvam: true }) }));
  const { listen } = await freshVoice();
  assert.equal(await listen(), 'Swiggy order 45 rupaye');
});
