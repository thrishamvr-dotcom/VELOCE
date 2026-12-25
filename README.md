# Veloce 2

> First built in Nov 2026 by Vice City Compilers. Extended for Craftathon (OSEN) from 25 Dec 2026; new work is listed below.

## New in Veloce 2

**Built during Craftathon (from 25 Dec 2026)**

- Chai Point: a voice community for riders, with road alerts, tips, shift moods and Rider Radio, in 10 languages. Notes are translated into each rider's language, and the screen shows who is online, nearby and on the same route (Swadhiga).
- Anonymous Chai Point notes carry no location.
- Try demo: one tap opens the app with made-up data, no OTP. It never syncs and has no emergency contacts.
- New home screen: a speedometer half-circle with today's earnings in the middle, and a toolbar with a big voice button. SOS is one tap at the top.
- Past deliveries: every finished trip with date, time, place and money earned, for 7 days, 30 days or all. It works offline and opens by voice ("past deliveries") in 10 languages. The place name stays on the phone.

**Done just before the event (24 Dec 2026)**

- 24 Dec 2026: new black and brown pencil-sketch look on every screen (`public/css/veloce2.css`), sketched delivery-rider opening screen, voice button and street backdrop (own artwork, rendered from code).
- Docker now passes every optional setting through.
- Leaving `ASK_DAILY_LIMIT` blank now uses the default of 300 (it used to turn ask-anything off).
- Settings no longer shows "+91" twice.

Voice-first PWA for Indian gig delivery and bike-taxi riders. It works offline: the phone's IndexedDB is
the source of truth, and the server keeps a synced copy so a rider's data survives a lost or new phone.

## Run locally

```sh
npm install
npm start            # http://localhost:3000
npm test             # node --test, against a throwaway SQLite database
```

Or with Docker, no `.env` and no keys needed:

```sh
docker compose up --build
curl http://localhost:3000/api/health   # {"ok":true,"db":"sqlite"}
```

Copy `.env.example` to `.env` to turn things on. Every value is optional:

| Variable | Set | Not set |
| --- | --- | --- |
| `SARVAM_API_KEY` | Sarvam speech and `/api/ask` | browser voice, `/api/ask` returns `no_key` |
| `ASK_DAILY_LIMIT` | Sarvam asks per IST day (default 300) | |
| `SARVAM_STT_MODEL` | speech-to-text model for `/api/stt` (default: Sarvam's) | |
| `SARVAM_CHAT_MODEL` | chat model for `/api/ask` (default `sarvam-105b`) | |
| `SMS_API_KEY` | Fast2SMS OTP and SOS texts | demo OTP (code shown on screen), SOS logged but not texted |
| `DATABASE_URL` | Postgres (Supabase) | SQLite at `DATA_DIR/veloce.db` |
| `ADMIN_TOKEN` | `/admin` page | `/admin` returns 404 |
| `DATA_DIR` | SQLite folder (default `./data`) | |
| `OTP_SECRET` | key for OTP code hashes | random per process (restart drops pending codes) |

The browser never talks to the database. Never commit `.env` or `data/`.

## API

All `/api` errors are JSON `{error}`. Data routes need `Authorization: Bearer <token>` (else 401).

| Method | Path | Body / query | Returns |
| --- | --- | --- | --- |
| GET | `/api/health` | | `{ok, db}` |
| GET | `/api/config` | | `{sarvam}` |
| POST | `/api/tts` | `{text, lang}` | audio/wav |
| POST | `/api/stt?lang=hi-IN` | raw recording (audio/webm, mp4, ogg, wav), max 4 MB | `{transcript, lang}` |
| POST | `/api/ask` | `{q, lang, ctx:{lat, lng, dest, destLat, destLng}}`, no login | `{ok, type, kind, query, near, place, radius_km, reply}` or `{ok:false, reason}` (always HTTP 200) |
| POST | `/api/otp/send` | `{phone:"+91XXXXXXXXXX"}` | `{ok}` or `{ok, demo, code}` |
| POST | `/api/otp/verify` | `{phone, code}` | `{ok, token, profile}` |
| GET / PUT | `/api/profile` | `{name, age, lang, vehicleNo, insurance, contacts}` | `{ok, profile}` |
| POST | `/api/entries/sync` | `{entries:[...], since?}` (max 500) | `{ok, serverTime, changes, accepted, rejected}` |
| GET | `/api/summary?days=7` | 1 to 90 days | `{from, to, days:[...], total}` |
| POST | `/api/receipt` | `{days}` | `{ok, id, url:"/r/<id>"}` |
| GET | `/r/:id` | | public "Verified by Veloce" page |
| POST | `/api/sos` | `{lat, lng}` | `{ok, sent}` or `{ok, sent:false, reason}` |
| DELETE | `/api/session` | | sign out this token |
| DELETE | `/api/account` | | delete the rider and all their data |
| GET | `/admin` | `Bearer` or `?key=` = `ADMIN_TOKEN` | stats and latest 50 riders (masked phones) |

OTP rules: 6 digits, 5 minute expiry, 5 wrong tries, resend after 30 s, 5 sends per phone per hour,
20 sends per IP per 10 minutes. Only hashes of codes and tokens are stored. Sessions last 90 days.

`/api/ask` reasons: `no_key`, `limit` (ASK_DAILY_LIMIT reached, resets at midnight IST), `busy` (15 per IP per
minute, or Sarvam rate limit), `bad_input`, `error` (Sarvam error, 8 s timeout, bad response). Usage (asks, tokens,
failures) is stored per day in `ask_usage` and shown on `/admin` with an estimated rupee cost
(input ₹10, output ₹25 per million tokens) against a ₹100 budget.

## Deploy (Supabase + Render)

1. **Database.** In Supabase: Project Settings → Database → Connection string → **Transaction pooler**
   (port 6543). It looks like
   `postgresql://postgres.<project-ref>:<password>@aws-1-ap-northeast-2.pooler.supabase.com:6543/postgres`.
   The server connects as the `postgres` role with SSL, so row-level security and a disabled Data API
   don't get in its way. Tables are created on first start.
2. **Web service.** On [render.com](https://render.com): New → Web Service → connect this GitHub repo.
   - Runtime: **Docker** (uses the `Dockerfile`), instance type: **Free**
   - Region: **Singapore** (closest to the Seoul database)
   - Health check path: `/api/health`
3. **Environment variables** (Render → Environment):
   - `DATABASE_URL` = the pooler connection string from step 1
   - `ADMIN_TOKEN` = a long random string (e.g. `openssl rand -hex 24`)
   - `SMS_API_KEY` = Fast2SMS key (optional; without it OTP runs in demo mode)
   - `SARVAM_API_KEY` = Sarvam key (optional)
   - `OTP_SECRET` = a long random string (optional, keeps pending codes valid across restarts)

   Render sets `PORT` and `RENDER` itself; `RENDER` makes the server trust its proxy for client IPs.
4. Deploy, then open `https://<service>.onrender.com/api/health` → `{"ok":true,"db":"postgres"}`.
   Admin: `https://<service>.onrender.com/admin?key=<ADMIN_TOKEN>`. Riders show up in Supabase's
   Table Editor under `users`.

The free instance sleeps after 15 minutes idle; the first request after that takes ~30 s. The app keeps
working offline meanwhile and syncs when the server answers.
