// Builds data/photos.json: which open LINZ aerial photo files cover each Topo50 map sheet, best first.
// Run again when LINZ publishes newer photos: node scripts/photo-index.mjs
import { writeFileSync } from 'node:fs';
const BASE = 'https://nz-imagery.s3.ap-southeast-2.amazonaws.com/';
const ACROSS = { 10000: 5, 5000: 10, 2000: 25, 1000: 50, 500: 100 }; // photo files across a sheet, by map scale
const KEEP = 3; // photo sets kept for any one spot: the best, plus fallbacks where it has gaps
const get = async url => { for (let i = 0; ; i++) try { const r = await fetch(url); if (!r.ok) throw new Error(r.status); return await r.json(); } catch (e) { if (i > 2) throw new Error(`${url}: ${e.message}`); } };

const sets = [];
for (const { href } of (await get(BASE + 'catalog.json')).links) {
  const m = /^\.\/([^/]+)\/([^/]+)\/rgb\/2193\/collection\.json$/.exec(href); if (!m || m[1] === 'new-zealand') continue;
  const q = /_(\d{4})(?:-(\d{4}))?_([\d.]+)m$/.exec(m[2]); if (!q || /flood|cyclone|earthquake|false|winter|coast_202[234]/.test(m[2])) continue;
  const year = +(q[2] || q[1]), size = +q[3]; if (year < 2015 || size > 0.5) continue;
  sets.push({ path: `${m[1]}/${m[2]}`, score: year - size * 25 }); // newer is better, and so is sharper
}
sets.sort((a, b) => b.score - a.score);
const queue = [...sets];
await Promise.all(Array.from({ length: 10 }, async () => {
  for (let s; (s = queue.shift());) {
    const c = await get(`${BASE}${s.path}/rgb/2193/collection.json`);
    if (c.license !== 'CC-BY-4.0') { console.log('Skipped, licence', c.license, s.path); s.files = []; continue; }
    s.files = c.links.filter(l => l.rel === 'item').map(l => /^\.\/([A-Z]{2}\d\d)_(\d+)_(\d+)\.json$/.exec(l.href)).filter(m => m && ACROSS[m[2]])
      .map(([, sheet, scale, n]) => ({ sheet, across: ACROSS[scale], row: +n.slice(0, n.length / 2) - 1, col: +n.slice(n.length / 2) - 1 }));
  }
}));

const depth = new Map(), sheets = {}, used = [];
for (const s of sets) {
  const mine = new Map(), cells = f => { const k = 100 / f.across, out = []; for (let r = 0; r < k; r++) for (let c = 0; c < k; c++) out.push((f.row * k + r) * 100 + f.col * k + c); return out; };
  for (const f of s.files) {
    if (!depth.has(f.sheet)) depth.set(f.sheet, new Uint8Array(10000));
    if (!cells(f).some(i => depth.get(f.sheet)[i] < KEEP)) continue;
    const key = `${f.sheet} ${f.across}`; if (!mine.has(key)) mine.set(key, new Uint8Array(Math.ceil(f.across ** 2 / 8)));
    const i = f.row * f.across + f.col; mine.get(key)[i >> 3] |= 128 >> (i & 7);
  }
  for (const f of s.files) for (const i of cells(f)) depth.get(f.sheet)[i]++;
  if (!mine.size) continue;
  used.push(s.path);
  for (const [key, bits] of mine) { const [sheet, across] = key.split(' '); (sheets[sheet] ||= []).push([used.length - 1, +across, Buffer.from(bits).toString('base64')]); }
}
const json = JSON.stringify({ sets: used, sheets });
writeFileSync(new URL('../data/photos.json', import.meta.url), json);
console.log(`${used.length} photo sets over ${Object.keys(sheets).length} sheets, ${(json.length / 1e3).toFixed(0)} KB`);
