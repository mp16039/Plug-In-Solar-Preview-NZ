// Builds data/sun/: NASA POWER hourly sunlight for each 1 degree square of New Zealand that has photos.
// NASA's sunlight is one value per square. Temperature is read near where most of the detailed photos are, so near towns.
// Skips files that already exist: node scripts/sunlight.mjs
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const proj4 = createRequire(import.meta.url)('proj4');
const NZTM = '+proj=tmerc +lat_0=0 +lon_0=173 +k=0.9996 +x_0=1600000 +y_0=10000000 +ellps=GRS80 +units=m +no_defs';
const dir = new URL('../data/sun/', import.meta.url), YEARS = [2021, 2022, 2023, 2024, 2025];
const { sheets } = JSON.parse(readFileSync(new URL('../data/photos.json', import.meta.url)));
const letters = []; for (const p of 'ABC') for (const q of 'ABCDEFGHJKLMNPQRSTUVWXYZ') letters.push(p + q);

const squares = new Map();
for (const [name, list] of Object.entries(sheets)) for (const [, across, b64] of list) {
  const bits = Buffer.from(b64, 'base64'), x0 = 988000 + +name.slice(2) * 24000, y1 = 6234000 - (letters.indexOf(name.slice(0, 2)) - letters.indexOf('AS')) * 36000;
  for (let i = 0; i < across ** 2; i++) if (bits[i >> 3] & (128 >> (i & 7))) {
    const [lon, lat] = proj4(NZTM, 'WGS84', [x0 + (i % across + 0.5) * 24000 / across, y1 - (Math.floor(i / across) + 0.5) * 36000 / across]);
    const key = `${Math.floor(lat)}_${Math.floor(lon)}`, w = across >= 50 ? 1 : 0.001, s = squares.get(key) || { lat: 0, lon: 0, w: 0 };
    s.lat += lat * w; s.lon += lon * w; s.w += w; squares.set(key, s);
  }
}
mkdirSync(dir, { recursive: true });
const list = [...squares].map(([key, s]) => ({ key, lat: +(s.lat / s.w).toFixed(2), lon: +(s.lon / s.w).toFixed(2) })).sort((a, b) => a.key < b.key ? -1 : 1);
console.log(list.length, 'squares');
const queue = list.filter(s => !existsSync(new URL(s.key + '.json', dir)));
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let s; (s = queue.shift());) {
    const url = `https://power.larc.nasa.gov/api/temporal/hourly/point?parameters=ALLSKY_SFC_SW_DNI,ALLSKY_SFC_SW_DIFF,T2M&community=RE&longitude=${s.lon}&latitude=${s.lat}&start=${YEARS[0]}0101&end=${YEARS.at(-1)}1231&format=JSON&time-standard=UTC`;
    let p; for (let i = 0; i < 4 && !p; i++) try { const r = await fetch(url); if (!r.ok) throw new Error(r.status); p = (await r.json()).properties.parameter; } catch (e) { console.log(s.key, 'retry', e.message); await new Promise(r => setTimeout(r, 5000 * (i + 1))); }
    if (!p) { console.log(s.key, 'FAILED'); process.exitCode = 1; continue; }
    const hours = Object.keys(p.T2M).sort(), read = n => hours.map(h => p[n][h]);
    const dni = read('ALLSKY_SFC_SW_DNI'), dhi = read('ALLSKY_SFC_SW_DIFF'), t = read('T2M'), gaps = [...dni, ...dhi, ...t].filter(v => v < -90).length;
    const out = { lat: s.lat, lon: s.lon, source: 'NASA POWER hourly, CERES SYN1deg / MERRA-2', start: `${YEARS[0]}-01-01T00:00Z`, years: YEARS, gaps,
      dni: dni.map(v => Math.max(0, Math.round(v))), dhi: dhi.map(v => Math.max(0, Math.round(v))), t: t.map((v, i) => (dni[i] > 0 || dhi[i] > 0 ? Math.round(v) : 0)) };
    writeFileSync(new URL(s.key + '.json', dir), JSON.stringify(out));
    console.log(s.key, s.lat, s.lon, hours.length, 'hours', gaps ? `${gaps} GAPS` : '');
  }
}));
