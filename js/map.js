// Leaflet in NZTM with LINZ aerial photos read directly from open files (CC BY 4.0).
import { sheetAt } from './terrain.js';
const L = window.L, proj4 = window.proj4, GeoTIFF = window.GeoTIFF;
const PHOTOS = 'https://nz-imagery.s3.ap-southeast-2.amazonaws.com/';
// Which photo files exist where, best first. Built by scripts/photo-index.mjs.
const index = fetch('data/photos.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
const SCALE = { 5: 10000, 10: 5000, 25: 2000, 50: 1000, 100: 500 }; // files across a sheet -> map scale in the file name
proj4.defs('EPSG:2193', '+proj=tmerc +lat_0=0 +lon_0=173 +k=0.9996 +x_0=1600000 +y_0=10000000 +ellps=GRS80 +units=m +no_defs');

export const toNZTM = (lat, lng) => proj4('EPSG:4326', 'EPSG:2193', [lng, lat]);
export const toLatLng = (E, N) => { const [x, y] = proj4('EPSG:2193', 'EPSG:4326', [E, N]); return L.latLng(y, x); };
const OX = 1000000, OY = 10000000, TOP = 20, RES = 0.075;
const pxPerM = z => 2 ** (z - TOP) / RES;

const NZTM = L.extend({}, L.CRS, {
  code: 'EPSG:2193', infinite: true,
  projection: {
    project: ll => L.point(...toNZTM(ll.lat, ll.lng)),
    unproject: p => toLatLng(p.x, p.y),
    bounds: L.bounds([OX, 4700000], [2100000, 6300000]),
  },
  transformation: new L.Transformation(1, -OX, -1, OY),
  scale: pxPerM, zoom: s => Math.log2(s * RES) + TOP,
  distance: (a, b) => { const p = toNZTM(a.lat, a.lng), q = toNZTM(b.lat, b.lng); return Math.hypot(p[0] - q[0], p[1] - q[1]); },
});

const files = new Map();
function photo(name) {
  if (!files.has(name)) {
    files.set(name, GeoTIFF.fromUrl(`${PHOTOS}${name}.tiff`, { cacheSize: 60 }).catch(() => null));
    if (files.size > 160) files.delete(files.keys().next().value);
  }
  return files.get(name);
}

// Photo files touching a square, grouped into layers: the best set first, then fallbacks for its gaps.
const unpacked = new Map();
function bitsOf(b64) {
  if (!unpacked.has(b64)) unpacked.set(b64, Uint8Array.from(atob(b64), c => c.charCodeAt(0)));
  return unpacked.get(b64);
}
function layersFor(idx, x0, y1, span) {
  const layers = [], seen = new Set(), pad = n => String(n + 1).padStart(2, '0');
  for (const x of [x0, x0 + span - 1e-6]) for (const y of [y1 - 1e-6, y1 - span]) {
    const s = sheetAt(x, y); if (seen.has(s.name)) continue; seen.add(s.name);
    let depth = 0;
    for (const [set, across, b64] of idx.sheets[s.name] || []) {
      const w = 24000 / across, h = 36000 / across, bits = bitsOf(b64), found = [];
      const lim = v => Math.max(0, Math.min(across - 1, v));
      for (let r = lim(Math.floor((s.y1 - y1) / h)); r <= lim(Math.floor((s.y1 - y1 + span - 1e-6) / h)); r++)
        for (let c = lim(Math.floor((x0 - s.x0) / w)); c <= lim(Math.floor((x0 + span - 1e-6 - s.x0) / w)); c++) {
          const i = r * across + c; if (!(bits[i >> 3] & (128 >> (i & 7)))) continue;
          const part = across === 100 ? pad(r).padStart(3, '0') + pad(c).padStart(3, '0') : pad(r) + pad(c);
          found.push({ name: `${idx.sets[set]}/rgb/2193/${s.name}_${SCALE[across]}_${part}`, w: s.x0 + c * w, n: s.y1 - r * h, wide: w, tall: h });
        }
      if (found.length) (layers[depth++] ||= []).push(...found);
    }
  }
  return layers;
}

async function draw(canvas, x0, y1, span) {
  const px = canvas.width, ctx = canvas.getContext('2d', { willReadFrequently: true }), k = px / span;
  ctx.globalCompositeOperation = 'destination-over'; // later layers only fill what is still empty
  for (const layer of layersFor(await index, x0, y1, span)) {
    await Promise.all(layer.map(async j => {
      const a = Math.max(x0, j.w), b = Math.min(x0 + span, j.w + j.wide), n = Math.min(y1, j.n), s = Math.max(y1 - span, j.n - j.tall);
      const left = Math.round((a - x0) * k), right = Math.round((b - x0) * k), top = Math.round((y1 - n) * k), bot = Math.round((y1 - s) * k);
      const w = right - left, h = bot - top; if (w < 1 || h < 1) return;
      const t = await photo(j.name); if (!t) return;
      const d = await t.readRasters({ bbox: [a, s, b, n], width: w, height: h, samples: [0, 1, 2, 3], interleave: true });
      const part = document.createElement('canvas'); part.width = w; part.height = h;
      part.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(d), w, h), 0, 0);
      ctx.drawImage(part, left, top);
    }));
    const { data } = ctx.getImageData(0, 0, px, px); let full = true;
    for (let i = 3; i < data.length && full; i += 4) full = data[i] === 255;
    if (full) break;
  }
}

const Aerial = L.GridLayer.extend({
  createTile(c, done) {
    const t = document.createElement('canvas'); t.width = t.height = 256;
    const span = 256 / pxPerM(c.z);
    draw(t, OX + c.x * span, OY - c.y * span, span).then(() => done(null, t), e => { console.warn('Photo tile', e); done(null, t); });
    return t;
  },
});

export function createMap(el) {
  const map = L.map(el, { crs: NZTM, minZoom: 16, maxZoom: 21, zoomControl: false, zoomSnap: 1 });
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);
  map.attributionControl.setPrefix(false);
  new Aerial({ minZoom: 16, maxZoom: 21, maxNativeZoom: 20, keepBuffer: 1, updateWhenIdle: true,
    attribution: 'Photos and heights: LINZ and regional councils, CC BY 4.0. Addresses: OpenStreetMap contributors' }).addTo(map);
  return map;
}
