// Veloce on-device storage (IndexedDB). The phone is the source of truth and works fully offline;
// ./sync.js copies entries to the server when the rider is signed in and online.
//
//   addEntry(entry)              -> Promise<savedEntry>   entry: { type, amount, platform?, category?, text?, ts? }
//   getToday()                   -> Promise<{ trips, earnings, expenses, net, entries }>
//   getRange(days)               -> Promise<entry[]>       entries from the last `days` days (today included), oldest first
//   getSettings()                -> Promise<object>        ({} until saveSettings is called)
//   saveSettings(obj)            -> Promise<object>        merges obj into the saved settings
//   deleteEntry(cid)             -> Promise<boolean>       soft delete (kept as deleted:true so the delete syncs)
//   getUnsynced()                -> Promise<entry[]>       entries not yet on the server (deleted ones included)
//   markSynced(items)            -> Promise<number>        items: cids, or {cid, updatedAt} to mark only if unchanged since
//   applyServerChanges(entries)  -> Promise<number>        merge server entries, last write (updatedAt) wins
//   clearAll()                   -> Promise<void>          wipe entries and settings (sign out / account deleted)
//
// Every entry has: id (local key), cid (global id), type, amount, platform, category, text, ts, day,
// deleted, updatedAt, synced. getToday() and getRange() skip deleted entries.

const DB_NAME = 'veloce';
const DB_VERSION = 2; // v2: cid, updatedAt, synced, deleted on every entry
const ENTRIES = 'entries';
const SETTINGS = 'settings';
const SETTINGS_KEY = 'settings';
const TRIP_CATEGORIES = new Set(['order', 'ride']);

let dbPromise = null;

// crypto.randomUUID needs a secure context (https or localhost); fall back for plain-http LAN testing.
function newCid() {
  const c = globalThis.crypto;
  if (c?.randomUUID) {
    try { return c.randomUUID(); } catch { /* not a secure context */ }
  }
  const b = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const idb = globalThis.indexedDB;
    if (!idb) {
      reject(new Error('Storage is not available on this browser (IndexedDB missing).'));
      return;
    }
    const req = idb.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      const tx = req.transaction;
      let store;
      if (!db.objectStoreNames.contains(ENTRIES)) {
        store = db.createObjectStore(ENTRIES, { keyPath: 'id', autoIncrement: true });
        store.createIndex('day', 'day');
      } else {
        store = tx.objectStore(ENTRIES);
      }
      if (!db.objectStoreNames.contains(SETTINGS)) db.createObjectStore(SETTINGS);

      if (event.oldVersion < 2) {
        // Give entries saved by v1 a cid etc. Existing entries are kept, nothing is deleted.
        const cur = store.openCursor();
        cur.onsuccess = () => {
          const c = cur.result;
          if (!c) {
            if (!store.indexNames.contains('cid')) store.createIndex('cid', 'cid', { unique: true });
            return;
          }
          const e = c.value;
          if (!e.cid) {
            c.update({ ...e, cid: newCid(), updatedAt: e.updatedAt || e.ts || new Date().toISOString(), synced: false, deleted: Boolean(e.deleted) });
          }
          c.continue();
        };
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // Another tab upgraded the schema: close so it can proceed, reopen on next call.
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Storage is busy in another tab. Close it and try again.'));
  });
  dbPromise.catch(() => { dbPromise = null; }); // allow a retry after failure
  return dbPromise;
}

// Runs fn(store, tx) in a transaction and resolves with fn's result (or a returned request's
// result) once the transaction commits.
async function withStore(name, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, mode);
    const out = fn(tx.objectStore(name), tx);
    let result = out;
    if (out && typeof out === 'object' && 'onsuccess' in out && 'readyState' in out) {
      out.onsuccess = () => { result = out.result; };
    }
    tx.oncomplete = () => resolve(typeof result === 'function' ? result() : result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Storage transaction aborted'));
  });
}

const pad = (n) => String(n).padStart(2, '0');
const round2 = (v) => Math.round(v * 100) / 100;
const live = (e) => !e.deleted;

// Local calendar day on the phone, e.g. '2026-11-29' (not UTC, so late-night IST entries stay on the right day).
function localDay(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export async function addEntry(entry) {
  if (!entry || typeof entry !== 'object') throw new TypeError('addEntry needs an entry object');
  const { type } = entry;
  const amount = Number(entry.amount);
  if (type !== 'earning' && type !== 'expense') throw new TypeError("entry.type must be 'earning' or 'expense'");
  if (!Number.isFinite(amount) || amount <= 0) throw new TypeError('entry.amount must be a positive number');

  const when = entry.ts ? new Date(entry.ts) : new Date();
  if (Number.isNaN(when.getTime())) throw new TypeError('entry.ts is not a valid date');

  const record = {
    cid: newCid(),
    type,
    amount: round2(amount),
    platform: entry.platform || null,
    category: entry.category || (type === 'earning' ? 'order' : 'other'),
    text: typeof entry.text === 'string' ? entry.text : '',
    ...(typeof entry.place === 'string' && entry.place.trim() ? { place: entry.place.trim().slice(0, 80) } : {}), // where it went: stays on this phone
    ts: when.toISOString(),
    day: localDay(when),
    deleted: false,
    updatedAt: new Date().toISOString(),
    synced: false,
  };
  const id = await withStore(ENTRIES, 'readwrite', (store) => store.add(record));
  return { ...record, id };
}

export async function getToday(now = new Date()) {
  const day = localDay(now);
  const entries = ((await withStore(ENTRIES, 'readonly', (store) => store.index('day').getAll(day))) || []).filter(live);
  entries.sort((a, b) => a.ts.localeCompare(b.ts));

  let earnings = 0;
  let expenses = 0;
  let trips = 0;
  for (const e of entries) {
    if (e.type === 'earning') {
      earnings += e.amount;
      if (TRIP_CATEGORIES.has(e.category)) trips += 1;
    } else {
      expenses += e.amount;
    }
  }
  return {
    trips,
    earnings: round2(earnings),
    expenses: round2(expenses),
    net: round2(earnings - expenses),
    entries,
  };
}

// All entries from the last `days` local days, today included (getRange(1) = today, getRange(7) = this week).
export async function getRange(days, now = new Date()) {
  const n = Math.floor(Number(days));
  if (!Number.isFinite(n) || n < 1) throw new TypeError('getRange needs a number of days, 1 or more');
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (n - 1)); // local midnight, DST-safe
  const range = IDBKeyRange.bound(localDay(from), localDay(now)); // 'YYYY-MM-DD' strings sort by date
  const entries = ((await withStore(ENTRIES, 'readonly', (store) => store.index('day').getAll(range))) || []).filter(live);
  return entries.sort((a, b) => a.ts.localeCompare(b.ts));
}

export async function getSettings() {
  const saved = await withStore(SETTINGS, 'readonly', (store) => store.get(SETTINGS_KEY));
  return saved && typeof saved === 'object' ? saved : {};
}

export async function saveSettings(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new TypeError('saveSettings needs an object');
  const merged = { ...(await getSettings()), ...obj, updatedAt: new Date().toISOString() };
  await withStore(SETTINGS, 'readwrite', (store) => store.put(merged, SETTINGS_KEY));
  return merged;
}

// Soft delete: the entry stays (deleted:true, unsynced) so the delete reaches the server.
export async function deleteEntry(cid) {
  if (typeof cid !== 'string' || !cid) throw new TypeError('deleteEntry needs an entry cid');
  return withStore(ENTRIES, 'readwrite', (store) => {
    let found = false;
    const req = store.index('cid').get(cid);
    req.onsuccess = () => {
      const e = req.result;
      if (!e || e.deleted) return;
      found = true;
      store.put({ ...e, deleted: true, updatedAt: new Date().toISOString(), synced: false });
    };
    return () => found;
  });
}

export async function getUnsynced() {
  const all = (await withStore(ENTRIES, 'readonly', (store) => store.getAll())) || [];
  return all.filter((e) => !e.synced).sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
}

// items: ['cid', ...] marks those entries synced. [{cid, updatedAt}, ...] marks an entry synced only if it
// wasn't changed after that version was sent (so an edit made during a sync still gets sent next time).
export async function markSynced(items) {
  if (!Array.isArray(items)) throw new TypeError('markSynced needs a list of cids');
  if (!items.length) return 0;
  return withStore(ENTRIES, 'readwrite', (store) => {
    let n = 0;
    const idx = store.index('cid');
    for (const item of items) {
      const cid = typeof item === 'string' ? item : item?.cid;
      if (!cid) continue;
      const req = idx.get(cid);
      req.onsuccess = () => {
        const e = req.result;
        if (!e || e.synced) return;
        if (typeof item === 'object' && item.updatedAt && item.updatedAt !== e.updatedAt) return;
        store.put({ ...e, synced: true });
        n += 1;
      };
    }
    return () => n;
  });
}

// Merges entries from the server (new phone, or another device). Last write wins on updatedAt;
// a local entry that is newer than the server's copy is kept and stays unsynced.
export async function applyServerChanges(entries) {
  if (!Array.isArray(entries)) throw new TypeError('applyServerChanges needs a list of entries');
  const valid = entries.filter((e) => e && typeof e.cid === 'string' && (e.type === 'earning' || e.type === 'expense')
    && Number(e.amount) > 0 && typeof e.ts === 'string' && typeof e.day === 'string');
  if (!valid.length) return 0;
  return withStore(ENTRIES, 'readwrite', (store) => {
    let n = 0;
    const idx = store.index('cid');
    for (const s of valid) {
      const incoming = {
        cid: s.cid,
        type: s.type,
        amount: round2(Number(s.amount)),
        platform: s.platform || null,
        category: s.category || (s.type === 'earning' ? 'order' : 'other'),
        text: typeof s.text === 'string' ? s.text : '',
        ts: s.ts,
        day: s.day,
        deleted: Boolean(s.deleted),
        updatedAt: s.updatedAt || s.ts,
        synced: true,
      };
      const req = idx.get(s.cid);
      req.onsuccess = () => {
        const local = req.result;
        if (!local) { store.add(incoming); n += 1; return; }
        if (local.updatedAt > incoming.updatedAt) return; // ours is newer: keep it, it will be pushed
        if (local.updatedAt === incoming.updatedAt) {
          if (!local.synced) store.put({ ...local, synced: true });
          return;
        }
        store.put({ ...incoming, id: local.id, ...(local.place ? { place: local.place } : {}) });
        n += 1;
      };
    }
    return () => n;
  });
}

export async function clearAll() {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction([ENTRIES, SETTINGS], 'readwrite');
    tx.objectStore(ENTRIES).clear();
    tx.objectStore(SETTINGS).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Storage transaction aborted'));
  });
}
