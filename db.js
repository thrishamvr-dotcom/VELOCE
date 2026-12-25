// Veloce server database: one adapter, two engines.
//   DATABASE_URL set   -> Postgres (Supabase) via `pg`, SSL on, small pool
//   DATABASE_URL unset -> Node's built-in node:sqlite at DATA_DIR/veloce.db (default ./data)
//
// Both engines get the same tables and the same functions below. All times are ISO-8601 strings
// made in JS, so both engines compare them the same way. `day` is the rider's local calendar day
// ('YYYY-MM-DD') as the phone recorded it. Nothing here logs phone numbers, codes or tokens.

import fs from 'node:fs';
import path from 'node:path';

const ENTRY_COLS = ['user_id', 'cid', 'type', 'amount', 'platform', 'category', 'text', 'ts', 'day', 'deleted', 'updated_at', 'synced_at'];

function schema(pg) {
  const T = pg ? 'TIMESTAMPTZ' : 'TEXT'; // timestamps
  const F = pg ? 'DOUBLE PRECISION' : 'REAL'; // money
  return [
    `CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      phone TEXT NOT NULL UNIQUE,
      phone_masked TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      age INTEGER,
      lang TEXT NOT NULL DEFAULT '',
      vehicle_no TEXT NOT NULL DEFAULT '',
      insurance_json TEXT NOT NULL DEFAULT '{}',
      contacts_json TEXT NOT NULL DEFAULT '[]',
      created_at ${T} NOT NULL,
      last_seen_at ${T} NOT NULL,
      updated_at ${T} NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at ${T} NOT NULL,
      expires_at ${T} NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id)`,
    `CREATE TABLE IF NOT EXISTS otps (
      phone TEXT PRIMARY KEY,
      code_hash TEXT NOT NULL,
      expires_at ${T} NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      last_sent_at ${T} NOT NULL,
      sends_hour INTEGER NOT NULL DEFAULT 0,
      hour_start ${T} NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS entries (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      cid TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('earning', 'expense')),
      amount ${F} NOT NULL CHECK (amount > 0),
      platform TEXT,
      category TEXT,
      text TEXT NOT NULL DEFAULT '',
      ts ${T} NOT NULL,
      day TEXT NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0,
      updated_at ${T} NOT NULL,
      synced_at ${T} NOT NULL,
      PRIMARY KEY (user_id, cid)
    )`,
    `CREATE INDEX IF NOT EXISTS entries_user_day ON entries (user_id, day)`,
    `CREATE INDEX IF NOT EXISTS entries_user_synced ON entries (user_id, synced_at)`,
    `CREATE TABLE IF NOT EXISTS sos_events (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      lat ${F},
      lng ${F},
      ts ${T} NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS receipts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      from_day TEXT NOT NULL,
      to_day TEXT NOT NULL,
      earned ${F} NOT NULL,
      spent ${F} NOT NULL,
      trips INTEGER NOT NULL,
      created_at ${T} NOT NULL
    )`,
    // Sarvam /api/ask usage per IST day (all-time = SUM over days).
    `CREATE TABLE IF NOT EXISTS ask_usage (
      day TEXT PRIMARY KEY,
      asks INTEGER NOT NULL DEFAULT 0,
      input_tokens BIGINT NOT NULL DEFAULT 0,
      output_tokens BIGINT NOT NULL DEFAULT 0,
      failures INTEGER NOT NULL DEFAULT 0
    )`,
    // Chai Point: voice-first rider community (route alerts, tips, feelings, shift moods).
    `CREATE TABLE IF NOT EXISTS community_posts (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('alert', 'tip', 'feeling', 'mood')),
      mood TEXT,
      author TEXT NOT NULL DEFAULT 'Rider',
      area TEXT NOT NULL DEFAULT '',
      text TEXT NOT NULL DEFAULT '',
      lang TEXT NOT NULL DEFAULT 'en-IN',
      lat ${F},
      lng ${F},
      created_at ${T} NOT NULL,
      expires_at ${T} NOT NULL,
      react_safe INTEGER NOT NULL DEFAULT 0,
      react_same INTEGER NOT NULL DEFAULT 0,
      react_help INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE INDEX IF NOT EXISTS community_created ON community_posts (created_at DESC)`,
  ];
}

// pg returns timestamps as Date and COUNT() as a string: make rows look the same as SQLite's.
function normRow(row) {
  if (!row) return row;
  for (const k of Object.keys(row)) {
    if (row[k] instanceof Date) row[k] = row[k].toISOString();
  }
  return row;
}

// '?' placeholders -> '$1, $2, ...' for Postgres. Our SQL never has '?' inside string literals.
const toPg = (sql) => { let i = 0; return sql.replace(/\?/g, () => `$${++i}`); };

async function openPostgres(url) {
  const { default: pg } = await import('pg');
  // We pass SSL settings ourselves: drop sslmode from the URL so pg doesn't override them.
  let conn = url;
  try {
    const u = new URL(url);
    u.searchParams.delete('sslmode');
    conn = u.toString();
  } catch { /* not a URL form: use as is */ }
  const pool = new pg.Pool({
    connectionString: conn,
    // Supabase's pooler cert isn't in Node's default CA list. DB_SSL=off only for a local test Postgres.
    ssl: process.env.DB_SSL === 'off' ? false : { rejectUnauthorized: false },
    max: Number(process.env.DB_POOL_MAX) || 3,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });
  pool.on('error', (err) => console.warn(`Postgres pool error: ${err.code || ''} ${err.message}`));
  const runner = (client) => ({
    all: async (sql, params = []) => (await client.query(toPg(sql), params)).rows.map(normRow),
    run: async (sql, params = []) => ({ changes: (await client.query(toPg(sql), params)).rowCount }),
  });
  return {
    kind: 'postgres',
    ...runner(pool),
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const out = await fn(runner(client));
        await client.query('COMMIT');
        return out;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

async function openSqlite(dir) {
  const { DatabaseSync } = await import('node:sqlite');
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, 'veloce.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const runner = {
    all: async (sql, params = []) => db.prepare(sql).all(...params),
    run: async (sql, params = []) => ({ changes: Number(db.prepare(sql).run(...params).changes) }),
  };
  let chain = Promise.resolve(); // one transaction at a time on the single connection
  return {
    kind: 'sqlite',
    ...runner,
    tx(fn) {
      const next = chain.then(async () => {
        db.exec('BEGIN');
        try {
          const out = await fn(runner);
          db.exec('COMMIT');
          return out;
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
      });
      chain = next.catch(() => {});
      return next;
    },
    close: async () => db.close(),
  };
}

const num = (v) => (v == null ? 0 : Number(v));

function entryOut(r) {
  return {
    cid: r.cid,
    type: r.type,
    amount: num(r.amount),
    platform: r.platform ?? null,
    category: r.category ?? null,
    text: r.text ?? '',
    ts: r.ts,
    day: r.day,
    deleted: num(r.deleted) === 1,
    updatedAt: r.updated_at,
  };
}

// Opens the database and creates any missing tables. Returns the adapter.
export async function openDb({ url = process.env.DATABASE_URL, dataDir = process.env.DATA_DIR } = {}) {
  const dbUrl = (url || '').trim();
  const raw = dbUrl ? await openPostgres(dbUrl) : await openSqlite(path.resolve(dataDir || './data'));
  const pg = raw.kind === 'postgres';
  try {
    for (const stmt of schema(pg)) await raw.run(stmt);
  } catch (err) {
    await raw.close().catch(() => {});
    throw err;
  }
  const { all, run, tx } = raw;
  const one = async (sql, params) => (await all(sql, params))[0];

  return {
    kind: raw.kind,
    close: raw.close,
    _all: all, // tests and admin only
    _run: run,

    // ----- OTP -----
    getOtp: (phone) => one('SELECT * FROM otps WHERE phone = ?', [phone]),
    async putOtp(o) {
      await run(
        `INSERT INTO otps (phone, code_hash, expires_at, attempts, last_sent_at, sends_hour, hour_start)
         VALUES (?, ?, ?, 0, ?, ?, ?)
         ON CONFLICT (phone) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at,
           attempts = 0, last_sent_at = excluded.last_sent_at, sends_hour = excluded.sends_hour, hour_start = excluded.hour_start`,
        [o.phone, o.codeHash, o.expiresAt, o.lastSentAt, o.sendsHour, o.hourStart],
      );
    },
    bumpOtpAttempts: (phone) => run('UPDATE otps SET attempts = attempts + 1 WHERE phone = ?', [phone]),
    // A used code can't be used again; keep the row so the send limits still apply.
    burnOtp: (phone, now) => run('UPDATE otps SET code_hash = ?, expires_at = ? WHERE phone = ?', ['', now, phone]),

    // ----- users -----
    getUser: (id) => one('SELECT * FROM users WHERE id = ?', [id]),
    getUserByPhone: (phone) => one('SELECT * FROM users WHERE phone = ?', [phone]),
    async createUser(u) {
      await run(
        `INSERT INTO users (id, phone, phone_masked, created_at, last_seen_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (phone) DO NOTHING`,
        [u.id, u.phone, u.phoneMasked, u.now, u.now, u.now],
      );
      return one('SELECT * FROM users WHERE phone = ?', [u.phone]);
    },
    touchUser: (id, now) => run('UPDATE users SET last_seen_at = ? WHERE id = ?', [now, id]),
    async updateProfile(id, p, now) {
      const map = { name: 'name', age: 'age', lang: 'lang', vehicleNo: 'vehicle_no', insurance: 'insurance_json', contacts: 'contacts_json' };
      const sets = [];
      const vals = [];
      for (const [k, col] of Object.entries(map)) {
        if (!(k in p)) continue;
        sets.push(`${col} = ?`);
        vals.push(k === 'insurance' || k === 'contacts' ? JSON.stringify(p[k]) : p[k]);
      }
      sets.push('updated_at = ?');
      vals.push(now, id);
      await run(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, vals);
      return one('SELECT * FROM users WHERE id = ?', [id]);
    },
    deleteUser: (id) => tx(async (t) => {
      for (const table of ['entries', 'sessions', 'sos_events', 'receipts']) {
        await t.run(`DELETE FROM ${table} WHERE user_id = ?`, [id]);
      }
      const phone = (await t.all('SELECT phone FROM users WHERE id = ?', [id]))[0]?.phone;
      if (phone) await t.run('DELETE FROM otps WHERE phone = ?', [phone]);
      return (await t.run('DELETE FROM users WHERE id = ?', [id])).changes > 0;
    }),

    // ----- sessions -----
    createSession: (s) => run('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
      [s.tokenHash, s.userId, s.now, s.expiresAt]),
    async getSessionUser(tokenHash, now) {
      return one(
        `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?`,
        [tokenHash, now],
      );
    },
    deleteSession: (tokenHash) => run('DELETE FROM sessions WHERE token_hash = ?', [tokenHash]),
    pruneExpired: async (now) => {
      await run('DELETE FROM sessions WHERE expires_at <= ?', [now]);
      await run('DELETE FROM otps WHERE hour_start <= ? AND expires_at <= ?', [new Date(Date.parse(now) - 3600e3).toISOString(), now]);
    },

    // ----- entries -----
    // rows: validated entries {cid, type, amount, platform, category, text, ts, day, deleted, updatedAt}.
    // Last write wins: an incoming row replaces the stored one only if its updatedAt is newer.
    upsertEntries: (userId, rows, now) => tx(async (t) => {
      let written = 0;
      for (let i = 0; i < rows.length; i += 100) {
        const chunk = rows.slice(i, i + 100);
        const vals = [];
        for (const e of chunk) {
          vals.push(userId, e.cid, e.type, e.amount, e.platform, e.category, e.text, e.ts, e.day, e.deleted ? 1 : 0, e.updatedAt, now);
        }
        const tuple = `(${ENTRY_COLS.map(() => '?').join(', ')})`;
        const res = await t.run(
          `INSERT INTO entries (${ENTRY_COLS.join(', ')}) VALUES ${chunk.map(() => tuple).join(', ')}
           ON CONFLICT (user_id, cid) DO UPDATE SET type = excluded.type, amount = excluded.amount,
             platform = excluded.platform, category = excluded.category, text = excluded.text, ts = excluded.ts,
             day = excluded.day, deleted = excluded.deleted, updated_at = excluded.updated_at, synced_at = excluded.synced_at
           WHERE excluded.updated_at > entries.updated_at`,
          vals,
        );
        written += res.changes;
      }
      return written;
    }),
    async changesSince(userId, since) {
      const rows = since
        ? await all('SELECT * FROM entries WHERE user_id = ? AND synced_at >= ? ORDER BY synced_at, cid', [userId, since])
        : await all('SELECT * FROM entries WHERE user_id = ? ORDER BY synced_at, cid', [userId]);
      return rows.map(entryOut);
    },
    async summary(userId, fromDay, toDay) {
      const rows = await all(
        `SELECT day,
           SUM(CASE WHEN type = 'earning' THEN amount ELSE 0 END) AS earned,
           SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END) AS spent,
           SUM(CASE WHEN type = 'earning' AND category IN ('order', 'ride') THEN 1 ELSE 0 END) AS trips
         FROM entries WHERE user_id = ? AND deleted = 0 AND day >= ? AND day <= ?
         GROUP BY day ORDER BY day`,
        [userId, fromDay, toDay],
      );
      return rows.map((r) => ({ day: r.day, earned: num(r.earned), spent: num(r.spent), trips: num(r.trips) }));
    },

    // ----- SOS and receipts -----
    addSos: (e) => run('INSERT INTO sos_events (id, user_id, lat, lng, ts) VALUES (?, ?, ?, ?, ?)', [e.id, e.userId, e.lat, e.lng, e.ts]),
    addReceipt: (r) => run(
      'INSERT INTO receipts (id, user_id, from_day, to_day, earned, spent, trips, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [r.id, r.userId, r.fromDay, r.toDay, r.earned, r.spent, r.trips, r.createdAt],
    ),
    async getReceipt(id) {
      const r = await one(
        `SELECT r.*, u.name, u.phone_masked FROM receipts r JOIN users u ON u.id = r.user_id WHERE r.id = ?`, [id]);
      if (!r) return null;
      return { ...r, earned: num(r.earned), spent: num(r.spent), trips: num(r.trips) };
    },

    // ----- Sarvam ask usage -----
    async getAskDay(day) {
      const r = await one('SELECT * FROM ask_usage WHERE day = ?', [day]);
      return { day, asks: num(r?.asks), inputTokens: num(r?.input_tokens), outputTokens: num(r?.output_tokens), failures: num(r?.failures) };
    },
    // Adds to the day's counters (creates the row on the first ask of the day).
    addAskUsage: (day, u) => run(
      `INSERT INTO ask_usage (day, asks, input_tokens, output_tokens, failures) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (day) DO UPDATE SET asks = ask_usage.asks + excluded.asks,
         input_tokens = ask_usage.input_tokens + excluded.input_tokens,
         output_tokens = ask_usage.output_tokens + excluded.output_tokens,
         failures = ask_usage.failures + excluded.failures`,
      [day, u.asks || 0, u.inputTokens || 0, u.outputTokens || 0, u.failures || 0],
    ),
    async askTotals() {
      const r = await one(`SELECT COALESCE(SUM(asks), 0) AS asks, COALESCE(SUM(input_tokens), 0) AS input_tokens,
        COALESCE(SUM(output_tokens), 0) AS output_tokens, COALESCE(SUM(failures), 0) AS failures FROM ask_usage`);
      return { asks: num(r?.asks), inputTokens: num(r?.input_tokens), outputTokens: num(r?.output_tokens), failures: num(r?.failures) };
    },

    // ----- Chai Point community -----
    addCommunityPost: (p) => run(
      `INSERT INTO community_posts (id, kind, mood, author, area, text, lang, lat, lng, created_at, expires_at, react_safe, react_same, react_help)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0)`,
      [p.id, p.kind, p.mood || null, p.author || 'Rider', p.area || '', p.text || '', p.lang || 'en-IN',
        p.lat ?? null, p.lng ?? null, p.createdAt, p.expiresAt],
    ),
    async listCommunityPosts(nowIso, limit = 40) {
      const rows = await all(
        `SELECT * FROM community_posts WHERE kind <> 'mood' AND expires_at > ?
         ORDER BY created_at DESC LIMIT ?`,
        [nowIso, limit],
      );
      return rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        mood: r.mood || null,
        author: r.author || 'Rider',
        area: r.area || '',
        text: r.text || '',
        lang: r.lang || 'en-IN',
        lat: r.lat == null ? null : num(r.lat),
        lng: r.lng == null ? null : num(r.lng),
        createdAt: r.created_at,
        expiresAt: r.expires_at,
        react: { safe: num(r.react_safe), same: num(r.react_same), help: num(r.react_help) },
      }));
    },
    async communityMoodCounts(nowIso) {
      const rows = await all(
        `SELECT mood, COUNT(*) AS n FROM community_posts
         WHERE kind = 'mood' AND mood IS NOT NULL AND expires_at > ? GROUP BY mood`,
        [nowIso],
      );
      const out = { good: 0, busy: 0, tough: 0, tired: 0 };
      for (const r of rows) {
        if (r.mood in out) out[r.mood] = num(r.n);
      }
      return out;
    },
    async reactCommunityPost(id, reaction) {
      const col = reaction === 'safe' ? 'react_safe' : reaction === 'same' ? 'react_same' : reaction === 'help' ? 'react_help' : null;
      if (!col) return null;
      const res = await run(`UPDATE community_posts SET ${col} = ${col} + 1 WHERE id = ?`, [id]);
      if (!res.changes) return null;
      const r = await one('SELECT * FROM community_posts WHERE id = ?', [id]);
      if (!r) return null;
      return {
        id: r.id,
        kind: r.kind,
        mood: r.mood || null,
        author: r.author || 'Rider',
        area: r.area || '',
        text: r.text || '',
        lang: r.lang || 'en-IN',
        lat: r.lat == null ? null : num(r.lat),
        lng: r.lng == null ? null : num(r.lng),
        createdAt: r.created_at,
        expiresAt: r.expires_at,
        react: { safe: num(r.react_safe), same: num(r.react_same), help: num(r.react_help) },
      };
    },
    async clearCommunityAlert(id, nowIso) {
      const res = await run(`UPDATE community_posts SET expires_at = ? WHERE id = ? AND kind = 'alert'`, [nowIso, id]);
      return res.changes > 0;
    },
    async pruneCommunity(nowIso) {
      await run('DELETE FROM community_posts WHERE expires_at <= ?', [nowIso]);
    },

    // ----- admin edits -----
    // Admin changes get fresh updated_at and synced_at, so the rider's phone takes them on its next sync
    // (last write wins). Deletes are soft for the same reason: a hard delete would be re-uploaded.
    async adminEntries(userId, limit = 200) {
      const rows = await all('SELECT * FROM entries WHERE user_id = ? ORDER BY ts DESC, cid LIMIT ?', [userId, limit]);
      return rows.map(entryOut);
    },
    adminUpdateEntry: async (userId, cid, e, now) => (await run(
      `UPDATE entries SET type = ?, amount = ?, platform = ?, category = ?, text = ?, day = ?, updated_at = ?, synced_at = ?
       WHERE user_id = ? AND cid = ?`,
      [e.type, e.amount, e.platform, e.category, e.text, e.day, now, now, userId, cid],
    )).changes > 0,
    adminDeleteEntry: async (userId, cid, now) => (await run(
      'UPDATE entries SET deleted = 1, updated_at = ?, synced_at = ? WHERE user_id = ? AND cid = ? AND deleted = 0',
      [now, now, userId, cid],
    )).changes > 0,

    // ----- admin -----
    async adminStats(todayStartIso) {
      const count = async (sql, params = []) => num((await one(sql, params))?.n);
      return {
        riders: await count('SELECT COUNT(*) AS n FROM users'),
        signupsToday: await count('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?', [todayStartIso]),
        entries: await count('SELECT COUNT(*) AS n FROM entries WHERE deleted = 0'),
        sos: await count('SELECT COUNT(*) AS n FROM sos_events'),
        receipts: await count('SELECT COUNT(*) AS n FROM receipts'),
      };
    },
    async latestRiders(limit = 50) {
      const rows = await all(
        `SELECT u.id, u.name, u.phone_masked, u.lang, u.created_at, u.last_seen_at,
           (SELECT COUNT(*) FROM entries e WHERE e.user_id = u.id AND e.deleted = 0) AS entry_count
         FROM users u ORDER BY u.created_at DESC LIMIT ?`,
        [limit],
      );
      return rows.map((r) => ({ ...r, entry_count: num(r.entry_count) }));
    },
  };
}
