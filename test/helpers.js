// Starts the real server on a random port for a test file.
// SQLite in a fresh temp folder by default; TEST_PG=1 uses DATABASE_URL from the environment/.env instead.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export async function startServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veloce-test-'));
  if (!process.env.TEST_PG) process.env.DATABASE_URL = ''; // set before dotenv runs, so .env can't override it
  process.env.DATA_DIR = dir;
  process.env.SMS_API_KEY = '';
  process.env.SARVAM_API_KEY = '';
  process.env.ELEVENLABS_API_KEY = '';
  process.env.ELEVENLABS_AGENT_ID = '';
  process.env.ADMIN_TOKEN = 'test-admin-token';
  process.env.TRUST_PROXY = '1';
  const { start } = await import('../server.js');
  const srv = await start({ port: 0, host: '127.0.0.1' });
  const base = `http://127.0.0.1:${srv.port}`;
  let ipN = 0;

  // Each helper call can pretend to be a different client IP, so the per-IP limits don't leak between tests.
  async function req(method, url, { body, token, ip, headers = {}, redirect = 'follow' } = {}) {
    const res = await fetch(base + url, {
      method,
      redirect,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        'X-Forwarded-For': ip || `10.0.0.${(ipN++ % 250) + 1}`,
        ...headers,
      },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data, headers: res.headers };
  }

  const made = new Set(); // every phone the tests used, so a real database can be cleaned exactly
  const randomPhone = () => {
    const p = `+919${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
    made.add(p);
    return p;
  };

  async function login(phone = randomPhone()) {
    const sent = await req('POST', '/api/otp/send', { body: { phone } });
    const ver = await req('POST', '/api/otp/verify', { body: { phone, code: sent.data.code } });
    return { phone, token: ver.data.token, profile: ver.data.profile };
  }

  async function stop() {
    for (const phone of made) {
      const u = await srv.db.getUserByPhone(phone);
      if (u) await srv.db.deleteUser(u.id);
      await srv.db._run('DELETE FROM otps WHERE phone = ?', [phone]);
    }
    await srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }

  return { base, db: srv.db, req, login, randomPhone, stop };
}

// Today's day as the server counts it (IST).
export const istToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
