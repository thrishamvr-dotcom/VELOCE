// Veloce ElevenLabs Conversational AI helper (zero dependencies, browser WebSocket).
// Connects to a short-lived signed URL from GET ./api/elevenlabs/session (API key stays on server).
// Supports real-time bidirectional voice + barge-in + client tool calls (log_earning, find_nearby, etc.).

const SESSION_TIMEOUT_MS = 6000;

export async function getElevenAgentStatus() {
  if (globalThis.navigator?.onLine === false) return { configured: false, reason: 'offline' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3000);
  try {
    const r = await fetch('./api/config', { cache: 'no-store', signal: ctrl.signal });
    if (!r.ok) return { configured: false };
    const j = await r.json();
    return {
      configured: j?.elevenAgent === true,
      tts: j?.elevenlabs === true,
      ttsProvider: j?.ttsProvider || 'browser',
    };
  } catch {
    return { configured: false };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchElevenSignedUrl() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), SESSION_TIMEOUT_MS);
  try {
    const r = await fetch('./api/elevenlabs/session', { cache: 'no-store', signal: ctrl.signal });
    const data = await r.json().catch(() => null);
    if (!r.ok || !data?.ok || !data?.signedUrl) {
      return { ok: false, reason: data?.reason || `http_${r.status}` };
    }
    return { ok: true, signedUrl: data.signedUrl };
  } catch (err) {
    return { ok: false, reason: err?.name === 'AbortError' ? 'timeout' : 'network' };
  } finally {
    clearTimeout(timer);
  }
}

function pcm16ToBase64(float32) {
  const buf = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToPcm16(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  const out = new Float32Array(bytes.byteLength / 2);
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true) / 0x8000;
  return out;
}

// Opens a live ElevenLabs Conversational AI WebSocket session.
// handlers: { onTranscript, onAgentText, onState, onError, onToolCall }
// Returns { stop(), sendText(text) }.
export async function startElevenAgentSession(handlers = {}) {
  const {
    onTranscript = () => {},
    onAgentText = () => {},
    onState = () => {},
    onError = () => {},
    onToolCall = async () => ({ ok: false, error: 'not_handled' }),
  } = handlers;

  onState('connecting');
  const sess = await fetchElevenSignedUrl();
  if (!sess.ok) {
    onState('error');
    onError(sess.reason);
    throw new Error(`elevenlabs_session_${sess.reason}`);
  }

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (err) {
    onState('error');
    onError('mic_denied');
    throw err;
  }

  const ws = new WebSocket(sess.signedUrl);
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  const playCtx = AC ? new AC({ sampleRate: 16000 }) : null;
  const micCtx = AC ? new AC({ sampleRate: 16000 }) : null;
  let nextPlayTime = 0;
  let closed = false;
  let activeSources = [];
  let micNode = null;
  let micSource = null;

  const stopPlayback = () => {
    activeSources.forEach((src) => { try { src.stop(); } catch { /* ignore */ } });
    activeSources = [];
    if (playCtx) nextPlayTime = playCtx.currentTime;
  };

  const playChunk = (b64) => {
    if (!playCtx || closed) return;
    if (playCtx.state === 'suspended') playCtx.resume().catch(() => {});
    const samples = base64ToPcm16(b64);
    const buffer = playCtx.createBuffer(1, samples.length, 16000);
    buffer.getChannelData(0).set(samples);
    const src = playCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(playCtx.destination);
    const now = playCtx.currentTime;
    const startAt = Math.max(now, nextPlayTime);
    src.start(startAt);
    nextPlayTime = startAt + buffer.duration;
    activeSources.push(src);
    src.onended = () => { activeSources = activeSources.filter((s) => s !== src); };
  };

  const stop = () => {
    if (closed) return;
    closed = true;
    stopPlayback();
    try { micNode?.disconnect(); micSource?.disconnect(); } catch { /* ignore */ }
    try { stream?.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
    try { micCtx?.close(); playCtx?.close(); } catch { /* ignore */ }
    try { if (ws.readyState <= WebSocket.OPEN) ws.close(); } catch { /* ignore */ }
    onState('closed');
  };

  ws.onopen = () => {
    if (closed) return;
    onState('listening');
    if (micCtx) {
      micSource = micCtx.createMediaStreamSource(stream);
      micNode = micCtx.createScriptProcessor(2048, 1, 1);
      micNode.onaudioprocess = (e) => {
        if (closed || ws.readyState !== WebSocket.OPEN) return;
        const input = e.inputBuffer.getChannelData(0);
        ws.send(JSON.stringify({ user_audio_chunk: pcm16ToBase64(input) }));
      };
      micSource.connect(micNode);
      micNode.connect(micCtx.destination);
    }
  };

  ws.onmessage = async (event) => {
    if (closed) return;
    let msg;
    try { msg = JSON.parse(event.data); } catch { return; }

    if (msg.type === 'ping' && msg.ping_event?.event_id != null) {
      ws.send(JSON.stringify({ type: 'pong', event_id: msg.ping_event.event_id }));
      return;
    }
    if (msg.type === 'user_transcript' && msg.user_transcription_event?.user_transcript) {
      onTranscript(msg.user_transcription_event.user_transcript);
      return;
    }
    if (msg.type === 'agent_response' && msg.agent_response_event?.agent_response) {
      onAgentText(msg.agent_response_event.agent_response);
      return;
    }
    if (msg.type === 'audio' && msg.audio_event?.audio_base_64) {
      onState('speaking');
      playChunk(msg.audio_event.audio_base_64);
      return;
    }
    if (msg.type === 'interruption') {
      // Natural barge-in: stop agent audio immediately when rider speaks.
      stopPlayback();
      onState('listening');
      return;
    }
    if (msg.type === 'client_tool_call' && msg.client_tool_call) {
      const { tool_name: name, tool_call_id: id, parameters } = msg.client_tool_call;
      try {
        const result = await onToolCall(name, parameters || {});
        if (!closed && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            type: 'client_tool_result',
            tool_call_id: id,
            result: typeof result === 'string' ? result : JSON.stringify(result),
            is_error: false,
          }));
        }
      } catch (err) {
        if (!closed && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            type: 'client_tool_result',
            tool_call_id: id,
            result: String(err?.message || 'tool_error'),
            is_error: true,
          }));
        }
      }
    }
  };

  ws.onerror = () => { if (!closed) { onError('ws_error'); onState('error'); } };
  ws.onclose = () => { if (!closed) stop(); };

  return {
    stop,
    sendText(text) {
      if (!closed && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'user_message', text: String(text || '') }));
      }
    },
  };
}
