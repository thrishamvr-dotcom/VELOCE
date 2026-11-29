// Veloce sync: copies the phone's entries and profile to the server so they survive a lost phone.
// IndexedDB (./storage.js) stays the source of truth for the UI. Every function here resolves,
// never rejects: offline, signed out, or no backend (GitHub Pages) is a quiet no-op.
//
//   setToken(token)       save the token from POST ./api/otp/verify, then sync
//   getToken()            -> string | null
//   syncNow()             -> Promise<{ok, pushed?, pulled?, reason?}>
//   pushProfile(profile?) -> Promise<{ok, reason?}>     profile defaults to the saved settings
//   pullProfile()         -> Promise<profile | null>    also merges it into the saved settings
//   sendSos({lat, lng})   -> Promise<{sent, reason?}>   server SMS to the emergency contacts
//   makeReceipt(days)     -> Promise<{id, url} | null>  url is a full shareable link
//   logout({keepData?})   -> Promise<{ok}>              syncs, signs out, wipes this phone's data
//
// Runs syncNow() on load, when the phone comes back online, and every 2 minutes while signed in.

import { getUnsynced, markSynced, applyServerChanges, getSettings, saveSettings, clearAll } from './storage.js';

const TOKEN_KEY = 'veloce.token';
const SINCE_KEY = 'veloce.since';
const PROFILE_DIRTY_KEY = 'veloce.profileDirty';
const PUSH_BATCH = 100; // keeps each request well under the server's 64 kB body limit
const TIMEOUT_MS = 15000;
const EVERY_MS = 2 * 60e3;

const ls = {
  get(k) { try { return globalThis.localStorage?.getItem(k) ?? null; } catch { return null; } },
  set(k, v) { try { globalThis.localStorage?.setItem(k, v); } catch { /* private mode */ } },
  del(k) { try { globalThis.localStorage?.removeItem(k); } catch { /* private mode */ } },
};

const isOffline = () => globalThis.navigator?.onLine === false;
// Relative to the page, like the rest of the app: works at / (Docker) and under /<repo>/.
const apiUrl = (p) => new URL(`./api/${p}`, globalThis.document?.baseURI || globalThis.location?.href).href;

export function getToken() {
  return ls.get(TOKEN_KEY);
}

export function setToken(token) {
  if (typeof token === 'string' && token) {
    ls.set(TOKEN_KEY, token);
    ls.del(SINCE_KEY); // first sync on this phone pulls everything
    syncNow();
  } else {
    ls.del(TOKEN_KEY);
  }
}

// One API call. Returns {status, data} or {reason}; never throws.
async function call(method, path, body) {
  const token = getToken();
  if (!token) return { reason: 'signed out' };
  if (isOffline()) return { reason: 'offline' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(apiUrl(path), {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      signal: ctrl.signal,
    });
    if (!(res.headers.get('content-type') || '').includes('application/json')) return { reason: 'no backend' };
    const data = await res.json();
    if (res.status === 401) {
      ls.del(TOKEN_KEY); // token expired or account deleted elsewhere: the rider signs in again
      return { reason: 'signed out' };
    }
    if (!res.ok) return { reason: data?.error || `server error ${res.status}`, status: res.status };
    return { status: res.status, data };
  } catch (err) {
    return { reason: err?.name === 'AbortError' ? 'timeout' : 'offline' };
  } finally {
    clearTimeout(timer);
  }
}

const toServer = (e) => ({
  cid: e.cid, type: e.type, amount: e.amount, platform: e.platform, category: e.category,
  text: e.text, ts: e.ts, day: e.day, deleted: Boolean(e.deleted), updatedAt: e.updatedAt,
});

let running = null;

export function syncNow() {
  if (!running) running = doSync().finally(() => { running = null; });
  return running;
}

async function doSync() {
  try {
    if (!getToken()) return { ok: false, reason: 'signed out' };
    if (isOffline()) return { ok: false, reason: 'offline' };
    if (ls.get(PROFILE_DIRTY_KEY)) await pushProfile();

    const unsynced = await getUnsynced();
    let pushed = 0;
    let pulled = 0;
    let since = ls.get(SINCE_KEY);
    let i = 0;
    do {
      const batch = unsynced.slice(i, i + PUSH_BATCH);
      const r = await call('POST', 'entries/sync', { entries: batch.map(toServer), ...(since ? { since } : {}) });
      if (!r.data) return { ok: false, reason: r.reason, pushed, pulled };
      pulled += await applyServerChanges(r.data.changes || []);
      const rejected = new Set(r.data.rejected || []);
      // Rejected entries are marked too, so one bad record can't block syncing forever.
      await markSynced(batch.map((e) => ({ cid: e.cid, updatedAt: e.updatedAt })));
      pushed += batch.filter((e) => !rejected.has(e.cid)).length;
      since = r.data.serverTime;
      ls.set(SINCE_KEY, since);
      i += PUSH_BATCH;
    } while (i < unsynced.length);
    return { ok: true, pushed, pulled };
  } catch (err) {
    return { ok: false, reason: err?.message || 'sync failed' };
  }
}

const PROFILE_KEYS = ['name', 'age', 'lang', 'vehicleNo', 'insurance', 'contacts'];

function pickProfile(s) {
  const p = {};
  for (const k of PROFILE_KEYS) if (s[k] !== undefined) p[k] = s[k];
  if (p.age === '' || (typeof p.age === 'number' && !Number.isFinite(p.age))) p.age = null;
  if (Array.isArray(p.contacts)) p.contacts = p.contacts.filter((c) => c && c.phone).slice(0, 2).map((c) => ({ name: c.name || '', phone: c.phone }));
  return p;
}

export async function pushProfile(profile) {
  try {
    const p = pickProfile(profile && typeof profile === 'object' ? profile : await getSettings());
    if (!Object.keys(p).length) return { ok: true };
    ls.set(PROFILE_DIRTY_KEY, '1'); // retried by the next syncNow if this call doesn't get through
    const r = await call('PUT', 'profile', p);
    if (r.data || (r.status && r.status < 500)) ls.del(PROFILE_DIRTY_KEY); // saved, or rejected for good (bad data)
    return r.data ? { ok: true } : { ok: false, reason: r.reason };
  } catch (err) {
    return { ok: false, reason: err?.message || 'failed' };
  }
}

export async function pullProfile() {
  try {
    const r = await call('GET', 'profile');
    const p = r.data?.profile;
    if (!p) return null;
    // Only fill in what the server has, so an empty server field never wipes the phone's copy.
    const update = {};
    if (p.name) update.name = p.name;
    if (p.age != null) update.age = p.age;
    if (p.lang) update.lang = p.lang;
    if (p.vehicleNo) update.vehicleNo = p.vehicleNo;
    if (p.insurance && Object.keys(p.insurance).length) update.insurance = p.insurance;
    if (Array.isArray(p.contacts) && p.contacts.length) {
      update.contacts = p.contacts;
      update.contactName = p.contacts[0].name; // the UI's SOS reads these two
      update.contactPhone = p.contacts[0].phone;
    }
    if (Object.keys(update).length && !ls.get(PROFILE_DIRTY_KEY)) await saveSettings(update);
    return p;
  } catch {
    return null;
  }
}

export async function sendSos({ lat, lng } = {}) {
  try {
    const r = await call('POST', 'sos', { lat: lat ?? null, lng: lng ?? null });
    if (!r.data) return { sent: false, reason: r.reason };
    return { sent: Boolean(r.data.sent), ...(r.data.sent ? {} : { reason: r.data.reason || 'not sent' }) };
  } catch {
    return { sent: false, reason: 'failed' };
  }
}

export async function makeReceipt(days = 7) {
  try {
    await syncNow(); // the receipt is built from the server's copy, so send the latest entries first
    const r = await call('POST', 'receipt', { days });
    if (!r.data?.id) return null;
    const base = globalThis.document?.baseURI || globalThis.location?.href;
    return { id: r.data.id, url: new URL(`./r/${r.data.id}`, base).href };
  } catch {
    return null;
  }
}

export async function logout({ keepData = false } = {}) {
  try {
    await syncNow(); // don't lose entries that were only on this phone
    await call('DELETE', 'session');
  } catch { /* best effort */ }
  ls.del(TOKEN_KEY);
  ls.del(SINCE_KEY);
  ls.del(PROFILE_DIRTY_KEY);
  if (!keepData) { try { await clearAll(); } catch { /* storage unavailable */ } }
  return { ok: true };
}

// ---------- automatic sync ----------
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  setTimeout(syncNow, 0);
  window.addEventListener('online', () => syncNow());
  setInterval(() => { if (getToken()) syncNow(); }, EVERY_MS);
}
