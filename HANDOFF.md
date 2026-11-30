# Veloce handoff

State as of v35 (`c090be1`, 2026-11-30). Read this first, then `README.md` for the full API table and deploy steps.

## What Veloce does

Veloce is a voice-first, offline-first PWA for Indian gig delivery and bike-taxi riders. The rider talks and
Veloce answers in their language (10 Indian languages including English). It is built for use with hands on
the handlebars:

- **Earnings log by voice:** "Swiggy 120", "petrol 200". Today's total, a 7-day summary, and a shareable
  "Verified by Veloce" income receipt (`/r/<id>`).
- **Ride mode:** a full-screen companion that listens for the whole ride. It gives live GPS turn-by-turn
  navigation (OSRM) with spoken turns and handles "how far is left", "petrol pump kahan hai" and
  "pahunch gaya" (ride done, then it asks what the rider earned).
- **Nearby help:** petrol pump, hospital, ATM, toilet, puncture shop and police, looked up on OpenStreetMap.
- **Ask anything:** questions the built-in rules don't understand go to Sarvam (`/api/ask`). Sarvam only
  works out what the rider means; real place names and distances always come from OpenStreetMap.
- **Pending deliveries from screenshots:** OCR runs on the phone (Tesseract) and pulls out name, phone and
  address. Veloce geocodes the stops, sorts them into a nearest-first route and runs the route by voice
  ("call", "navigate", "done"). Customer details never leave the phone.
- **Order profit check:** "45 rupees, 6 km, pickup 2" gives net profit (after petrol and bike wear), profit
  per km and per hour, compared with the rider's own target.
- **SOS:** the "bachao" voice word (or the button) starts a countdown and asks "are you okay?", which the
  rider can answer by voice. If they don't answer, it calls or WhatsApps the emergency contact with live
  GPS, and the server texts the contacts.
- **Helmet headset button:** press to talk; next/previous track = next turn / repeat the turn.
- **Account:** phone OTP login, profile (name, age, language, vehicle, optional insurance, contacts),
  dark/light theme (light is the default) and a settings panel.

Data model: the phone's IndexedDB is the source of truth. The server keeps a synced copy so the data
survives a lost or new phone. Without a server (GitHub Pages, offline), everything still works except
sync, OTP SMS, SOS SMS, Sarvam voice and ask-anything.

## Folder structure

```
server.js            Express 5: /api/* (health, config, tts, ask, otp, profile, entries/sync, summary,
                     receipt, sos, session, account), /r/:id receipt page, /admin, static public/
db.js                One DB adapter, two engines: Postgres (DATABASE_URL) or node:sqlite (DATA_DIR/veloce.db)
public/
  index.html         The single-page app shell (all screens)
  css/veloce.css     All styles, dark + light themes
  js/app.js          The UI: onboarding, home, settings, SOS, receipts; wires every module together
  js/voice.js        listen()/speak(): phone speech recogniser first, Sarvam STT/TTS as fallback
  js/parser.js       Rule-based voice command parser (Hindi + English, roman or Devanagari, number words)
  js/storage.js      IndexedDB entries + settings (offline source of truth)
  js/sync.js         Pushes/pulls entries and profile to the server; never throws, quiet no-op offline
  js/ridemode.js     Ride mode: continuous listening, GPS navigation, SOS by voice, wake lock
  js/nearby.js       Nearby places (Nominatim, Overpass backup), geocoding, OSRM routes and distances
  js/ask.js          "Ask anything" client for /api/ask
  js/deliveries.js   Screenshot OCR, address geocoding, nearest-first route, Leaflet map (CARTO tiles)
  js/profit.js       Order profit check (parse spoken order, cost math, verdict)
  js/headset.js      Bluetooth headset media keys through the Media Session API (Android Chrome)
  sw.js              Service worker: offline cache, VERSION = 'v35' (bump it on every release)
  manifest.json      PWA manifest
  dev.html           Developer test page
  fonts/, img/       Anek fonts for every script, icons, backgrounds
test/                node --test suites (parser, storage, sync, voice, ask, server)
Dockerfile, docker-compose.yml   Container run with no keys needed
.github/workflows/pages.yml      Publishes public/ to GitHub Pages on every push to master (no backend there)
```

All paths in `public/` are relative (`./api/...`, `./js/...`) so the app works both from the Express
server and under the GitHub Pages sub-path.

## Run on localhost

Needs Node 20 or newer.

```sh
npm install
cp .env.example .env    # optional; every value can stay empty
npm start               # http://localhost:3000
npm test                # node --test against a throwaway SQLite database
```

With no `.env` you get the browser's own voice, a demo OTP (the code shows on screen) and SQLite in
`./data`. Check the server with `http://localhost:3000/api/health`, which should return `{"ok":true,"db":"sqlite"}`.

Docker: `docker compose up --build`.

Mic, GPS and the service worker need a secure context. `localhost` counts as one; to test on a phone use
the deployed HTTPS URL or a tunnel. On a phone's LAN IP over plain http, the mic and GPS won't work.

## Environment variables

Names only. Never commit `.env` (it is in `.gitignore`, as are `data/` and `.claude/`). `.env.example` lists
the same names with empty values.

| Variable | Purpose |
| --- | --- |
| `SARVAM_API_KEY` | Sarvam speech (STT/TTS) and `/api/ask`; unset = browser voice only, ask is off |
| `SARVAM_API_BASE` | Override the Sarvam API base URL |
| `SARVAM_TTS_MODEL` | Sarvam TTS model (empty = Sarvam's default) |
| `SARVAM_TTS_SPEAKER` | Sarvam TTS voice (empty = the model's default) |
| `SARVAM_CHAT_MODEL` | Chat model for `/api/ask` |
| `ASK_DAILY_LIMIT` | Max Sarvam asks per IST day |
| `SMS_API_KEY` | Fast2SMS for OTP and SOS texts; unset = demo OTP, SOS logged but not texted |
| `OTP_SECRET` | Key for OTP hashes; unset = random per process (a restart drops pending codes) |
| `DATABASE_URL` | Postgres (Supabase transaction pooler); unset = SQLite |
| `DB_SSL` | `off` disables SSL for Postgres |
| `DB_POOL_MAX` | Postgres pool size |
| `DATA_DIR` | SQLite folder |
| `PORT` | HTTP port |
| `ADMIN_TOKEN` | Turns on `/admin`; unset = 404 |
| `TRUST_PROXY` | Trust the proxy for the client IP (Render sets `RENDER`, which has the same effect) |

## What's done

| Version | Feature |
| --- | --- |
| up to v8 | Voice onboarding, voice earnings log, home screen, receipts, vehicle and insurance, offline cache, Anek fonts |
| backend | OTP login, entry and profile sync, verified receipts, server SOS, admin page (Postgres or SQLite) |
| v11 to v22 | Voice greeting and route weather, optional insurance, SOS with call + WhatsApp + SMS + 112, siren |
| v23 to v26 | Live GPS turn-by-turn navigation with OSRM, hospital and emergency voice actions, ride mode from the route card |
| v25 | Sarvam ask-anything, deliveries from screenshots with a route map |
| v28 to v29 | Continuous voice without cutting itself off; SOS cancelled by "I'm okay"; SOS and "delivered" in all 10 languages |
| v30 to v31 | Dark/light theme (light is the default), settings panel, barge-in, the mic no longer hears the app's own voice, questions no longer start a ride |
| v32 | Helmet headset button |
| v33 | Order profit check by voice |
| v34 | Phone recogniser first, old menu voice stopped, one mic at a time |
| v35 | CARTO map tiles (OpenStreetMap's tile server returns 403 to apps) |

Test suite: 85 tests, 84 pass (see Known bugs).

## What's next (suggested order)

These are proposals based on the gaps listed below. Reorder them as the team decides.

1. **Fix the two real bugs below**: add `/api/stt` and update the voice export test. Both are small, and the
   first one stops Sarvam speech-to-text from silently never working.
2. **Real-device voice QA in all 10 languages**: ride mode, SOS cancel and order check on a cheap Android
   phone with a Bluetooth helmet headset. Voice is where most past regressions happened (v28, v31, v34).
3. **Deploy hardening**: set `OTP_SECRET` and `SMS_API_KEY` on Render, and add a keep-alive or a paid
   instance so the first request isn't ~30 s.
4. **Self-hosted or keyed map/geo services**: Nominatim, Overpass and OSRM public servers are rate-limited
   and not meant for production traffic.
5. **Earnings insights**: weekly profit per platform and per hour, built on the profit check's cost settings.
6. **Split `app.js`** (about 2,760 lines) into per-screen modules before it gets harder to change.

## Known bugs

- **`/api/stt` is missing on the server.** `public/js/voice.js` posts recordings to `./api/stt` when
  `/api/config` says `sarvam: true`, but `server.js` has no such route. The request returns 404, voice.js
  sets `sttBroken`, and the session falls back to the phone recogniser. Phones with their own recogniser
  barely notice. Phones without one get no speech-to-text when a Sarvam key is set.
- **Test failure:** `test/voice.test.js` "exports exactly listen and speak" fails. `voice.js` now also
  exports `stopListening` and `stopSpeaking` (used by `app.js`), so the test needs updating to match.
- **docker-compose.yml** passes only `SARVAM_API_KEY`, `SMS_API_KEY`, `DATABASE_URL`, `ADMIN_TOKEN`,
  `DATA_DIR` and `PORT`. `OTP_SECRET`, `ASK_DAILY_LIMIT`, `SARVAM_CHAT_MODEL` and the other optional
  variables are ignored in Docker.
- **Free Render instance** sleeps after 15 minutes idle, so the first request takes ~30 s. The app keeps
  working offline and syncs afterwards.
- **GitHub Pages build** has no backend: login falls back to the on-device demo, sync does nothing, there is
  no Sarvam voice and no ask-anything.
- **Web platform limits:** ride mode needs Veloce open with the screen on (Wake Lock), because browsers
  don't allow background listening. Headset buttons only work where the Media Session API delivers media
  keys (mainly Android Chrome).
- **Third-party dependencies at runtime:** Tesseract.js is loaded from jsDelivr, so the first screenshot
  read needs internet. Weather comes from Open-Meteo. Places, geocoding and routes come from public OSM
  services. Any of these can rate-limit or go down; the app says "couldn't search right now" rather
  than staying silent.
