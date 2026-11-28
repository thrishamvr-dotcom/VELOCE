// Veloce on-device storage (IndexedDB). Works fully offline; nothing leaves the phone.
//
//   addEntry(entry)      -> Promise<savedEntry>   entry: { type, amount, platform?, category?, text?, ts? }
//   getToday()           -> Promise<{ trips, earnings, expenses, net, entries }>
//   getRange(days)       -> Promise<entry[]>       entries from the last `days` days (today included), oldest first
//   getSettings()        -> Promise<object>        ({} until saveSettings is called)
//   saveSettings(obj)    -> Promise<object>        merges obj into the saved settings

const DB_NAME = 'veloce';
const DB_VERSION = 1;
const ENTRIES = 'entries';
const SETTINGS = 'settings';
const SETTINGS_KEY = 'settings';
const TRIP_CATEGORIES = new Set(['order', 'ride']);

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const idb = globalThis.indexedDB;
    if (!idb) {
      reject(new Error('Storage is not available on this browser (IndexedDB missing).'));
      return;
    }
    const req = idb.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(ENTRIES)) {
        const store = db.createObjectStore(ENTRIES, { keyPath: 'id', autoIncrement: true });
        store.createIndex('day', 'day');
      }
      if (!db.objectStoreNames.contains(SETTINGS)) db.createObjectStore(SETTINGS);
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

// Runs fn(store) in a transaction and resolves with the request result once the transaction commits.
async function withStore(name, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, mode);
    const req = fn(tx.objectStore(name));
    let result;
    if (req) req.onsuccess = () => { result = req.result; };
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Storage transaction aborted'));
  });
}

const pad = (n) => String(n).padStart(2, '0');
const round2 = (v) => Math.round(v * 100) / 100;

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
    type,
    amount: round2(amount),
    platform: entry.platform || null,
    category: entry.category || (type === 'earning' ? 'order' : 'other'),
    text: typeof entry.text === 'string' ? entry.text : '',
    ts: when.toISOString(),
    day: localDay(when),
  };
  const id = await withStore(ENTRIES, 'readwrite', (store) => store.add(record));
  return { ...record, id };
}

export async function getToday(now = new Date()) {
  const day = localDay(now);
  const entries = (await withStore(ENTRIES, 'readonly', (store) => store.index('day').getAll(day))) || [];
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
  const entries = (await withStore(ENTRIES, 'readonly', (store) => store.index('day').getAll(range))) || [];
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
