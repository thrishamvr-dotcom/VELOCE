import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const hasSarvamKey = () => Boolean(process.env.SARVAM_API_KEY && process.env.SARVAM_API_KEY.trim());

// Tells the client which voice engine to use. Never exposes the key itself.
app.get('/api/config', (_req, res) => {
  res.json({ sarvam: hasSarvamKey() });
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.use(express.static(path.join(__dirname, 'public')));

app.listen(PORT, HOST, () => {
  console.log(`Veloce running on http://localhost:${PORT} (Sarvam ${hasSarvamKey() ? 'enabled' : 'key not set, browser voice'})`);
});
