// One-tap demo for judges: fills this phone with made-up data and skips the OTP.
// Nothing here is a real person. Demo riders are never signed in, so earnings never sync to the server,
// and there are no emergency contacts, so SOS cannot dial or text anyone by itself.
import { addEntry, clearAll, getRange, getSettings, saveSettings } from './storage.js';
import { haversine } from './nearby.js';

const APPS = ['Swiggy', 'Zomato', 'Rapido', 'Zepto'];
const PLACES = ['Lake View Road', 'Temple Junction', 'Station Road', 'Market Road', 'Hill Garden', 'College Gate', 'River Side Flats'];
export const DEMO_PLACE = { lat: 12.9716, lon: 77.5946 }; // central Bengaluru, used when GPS is off

// 150 days of trips and petrol. Same numbers every time, so a demo video always matches the app.
export function demoEntries(now = new Date()) {
  let seed = 7;
  const rnd = () => { seed = (seed * 73 + 41) % 1009; return seed / 1009; };
  const out = [];
  for (let d = 149; d >= 0; d -= 1) {
    const at = (h, m) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - d, h, m);
    if (d % 7 === 3) continue; // weekly day off
    const add = (e, when) => { if (when <= now) out.push({ ...e, ts: when.toISOString() }); };
    add({ type: 'expense', amount: Math.round(80 + rnd() * 50), category: 'petrol' }, at(0, 5));
    for (let i = 0; i < 9; i += 1) {
      const hour = [0, 9, 11, 12, 13, 17, 19, 20, 21][i];
      const peak = hour >= 19 || hour === 13;
      add({ type: 'earning', amount: Math.round((peak ? 75 : 45) + rnd() * 45), platform: APPS[Math.floor(rnd() * APPS.length)], category: 'order', place: PLACES[(d * 4 + i * 3) % PLACES.length] }, at(hour, 15));
    }
  }
  return out;
}

export function demoDeliveries(here = DEMO_PLACE) {
  let from = here;
  return [['Anjali', 'Lake View Road', 0.014, 0.012], ['Rahul', 'Temple Junction', 0.027, 0.021], ['Meera', 'Station Road', 0.034, 0.033]]
    .map(([name, place, a, b], i) => {
      const at = { lat: here.lat + a, lon: here.lon + b };
      const leg = haversine(from, at) * 1.3; // about the road distance
      from = at;
      return { id: `demo-${i + 1}`, name, phone: '', pin: '', place, address: `House ${12 + i}, ${place}`, ...at, leg, fromYou: i === 0 };
    });
}

// False when this phone already holds a real rider's data (which the demo must never touch).
export async function canStartDemo() {
  const s = await getSettings();
  if (s.demo) return true;
  if (s.name || s.phone) return false;
  return !(await getRange(3650)).length;
}

export async function startDemo({ here, now = new Date() } = {}) {
  if (!(await canStartDemo())) return false;
  await clearAll();
  await Promise.all(demoEntries(now).map((e) => addEntry(e)));
  await saveSettings({ demo: true, name: 'Demo Rider', age: 26, lang: 'en-IN', contacts: [], vehicleNo: 'KL00AB1234', insurance: {}, deliveries: demoDeliveries(here || DEMO_PLACE) });
  return true;
}

export async function endDemo() {
  if ((await getSettings()).demo) await clearAll();
}
