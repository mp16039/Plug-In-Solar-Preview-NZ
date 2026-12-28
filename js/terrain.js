// Heights from LINZ's open national LiDAR models (CC BY 4.0), read straight
// from cloud-optimised files, plus the horizon scan. Coordinates are NZTM metres.
import { AZ_BINS, AZ_STEP, angleDiff } from './solar.js';
const R = Math.PI / 180;
const BASE = 'https://nz-elevation.s3.ap-southeast-2.amazonaws.com/new-zealand/';
const SURFACE = 'new-zealand/dsm_1m', GROUND = 'new-zealand/dem_1m', HILLS = 'new-zealand-contour/dem_8m';
const LETTERS = (() => {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ', out = [];
  for (const p of 'ABC') for (const q of a) out.push(p + q);
  return out.slice(out.indexOf('AS'));
})();

// LINZ Topo50 sheet that contains a point.
export function sheetAt(E, N) {
  const c = Math.floor((E - 988000) / 24000), r = Math.floor((6234000 - N) / 36000);
  return { name: LETTERS[r] + String(c).padStart(2, '0'), x0: 988000 + c * 24000, y1: 6234000 - r * 36000 };
}

// Angle from true north to grid north, degrees clockwise.
export const convergence = (lat, lon) => Math.atan(Math.tan((lon - 173) * R) * Math.sin(lat * R)) / R;

const open = new Map();
function tiff(GeoTIFF, kind, name) {
  const url = `${BASE}${kind}/2193/${name}.tiff`;
  if (!open.has(url)) open.set(url, GeoTIFF.fromUrl(url).catch(e => { open.delete(url); throw e; }));
  return open.get(url);
}

// Square height grid, `size` cells of `res` metres, centred on E,N. Row 0 is north.
export async function readGrid(GeoTIFF, kind, E, N, size, res) {
  const west = Math.floor(E / res) * res - size / 2 * res, north = Math.ceil(N / res) * res + size / 2 * res;
  const data = new Float32Array(size * size).fill(NaN);
  const sheets = new Map();
  const steps = (from, len, sheet) => { const out = []; for (let d = 1; d < len - 1; d += sheet) out.push(from + d); return [...out, from + len - 1]; };
  for (const x of steps(west, size * res, 24000)) for (const y of steps(north - size * res, size * res, 36000)) {
    const s = sheetAt(x, y); if (s.name.length === 4) sheets.set(s.name, s);
  }
  let failed = 0;
  await Promise.all([...sheets.values()].map(async s => {
    const x0 = Math.max(west, s.x0), x1 = Math.min(west + size * res, s.x0 + 24000);
    const y1 = Math.min(north, s.y1), y0 = Math.max(north - size * res, s.y1 - 36000);
    const w = Math.round((x1 - x0) / res), h = Math.round((y1 - y0) / res);
    if (w < 1 || h < 1) return;
    try {
      const t = await tiff(GeoTIFF, kind, s.name);
      const [band] = await t.readRasters({ bbox: [x0, y0, x1, y1], width: w, height: h, fillValue: -9999 });
      const ox = Math.round((x0 - west) / res), oy = Math.round((north - y1) / res);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const v = band[j * w + i];
        if (v > -500) data[(oy + j) * size + ox + i] = v;
      }
    } catch (e) { failed++; console.warn('Height sheet failed', s.name, e); }
  }));
  if (failed === sheets.size) throw new Error('Height data could not be loaded');
  return { data, size, res, west, north };
}

export function heightAt(g, E, N) {
  const i = Math.floor((E - g.west) / g.res), j = Math.floor((g.north - N) / g.res);
  return i < 0 || j < 0 || i >= g.size || j >= g.size ? NaN : g.data[j * g.size + i];
}

export async function loadSite(GeoTIFF, E, N) {
  const [surface, ground, far, hills] = await Promise.all([
    readGrid(GeoTIFF, SURFACE, E, N, 500, 1),
    readGrid(GeoTIFF, GROUND, E, N, 500, 1),
    readGrid(GeoTIFF, SURFACE, E, N, 400, 16).catch(() => null),
    readGrid(GeoTIFF, HILLS, E, N, 320, 128).catch(() => null), // mountains, out to 20 km
  ]);
  return { E, N, surface, ground, far, hills };
}

// Apply the user's corrections: things LiDAR missed ('add') or that are gone ('clear').
export function withEdits(site, edits) {
  if (!edits.length) return site;
  const s = site.surface, data = s.data.slice();
  for (const e of edits) {
    const r = e.width / 2, base = heightAt(site.ground, e.E, e.N);
    for (let y = -Math.ceil(r); y <= Math.ceil(r); y++) for (let x = -Math.ceil(r); x <= Math.ceil(r); x++) {
      if (Math.hypot(x, y) > r) continue;
      const i = Math.floor((e.E + x - s.west) / s.res), j = Math.floor((s.north - e.N - y) / s.res);
      if (i < 0 || j < 0 || i >= s.size || j >= s.size) continue;
      const k = j * s.size + i;
      data[k] = e.kind === 'add' ? Math.max(data[k] || -Infinity, base + e.height) : site.ground.data[k];
    }
  }
  return { ...site, surface: { ...s, data } };
}

// A click on a balcony usually lands on the roof in LiDAR. Step outward along
// the facing direction until clear of the building.
export function panelPoint(site, E, N, height, facing, backed, conv) {
  const a = (facing - conv) * R, dx = Math.sin(a), dy = Math.cos(a);
  const ground = heightAt(site.ground, E, N);
  const eye = ground + height;
  let moved = 0;
  if (backed) {
    while (moved < 20 && heightAt(site.surface, E + dx * moved, N + dy * moved) > eye - 0.3) moved += 0.5;
    if (moved >= 20) return { E, N, eye, ground, moved: 0, buried: true };
    if (moved) moved += 0.5;
  }
  const covered = !backed && heightAt(site.surface, E, N) > eye + 1;
  return { E: E + dx * moved, N: N + dy * moved, eye, ground, moved, buried: false, covered };
}

// Skyline seen from the panel: angle in degrees per compass bin, and what makes it.
export function scanHorizon(site, point, facing, backed, conv) {
  const angles = new Float32Array(AZ_BINS), blockers = new Array(AZ_BINS).fill(null);
  for (let b = 0; b < AZ_BINS; b++) {
    const az = b * AZ_STEP, a = (az - conv) * R, sx = Math.sin(a), sy = Math.cos(a);
    const out = Math.cos(angleDiff(az, facing) * R);
    let best = 0;
    for (let d = 1.5; d < 245; d += d < 60 ? 0.7 : 1) {
      if (backed && d * out < 1.2) { if (out <= 0) break; continue; }  // the panel's own wall
      const E = point.E + sx * d, N = point.N + sy * d;
      const h = heightAt(site.surface, E, N) - point.eye;
      if (h > 0 && h / d > best) {
        best = h / d;
        blockers[b] = { distance: d, height: heightAt(site.surface, E, N) - heightAt(site.ground, E, N) };
      }
    }
    if (site.far || site.hills) for (let d = 250; d < 20000; d += d < 3100 ? 16 : 100) {
      const E = point.E + sx * d, N = point.N + sy * d;
      let top = d < 3100 && site.far ? heightAt(site.far, E, N) : NaN;
      if (Number.isNaN(top) && site.hills) top = heightAt(site.hills, E, N); // beyond, or missing from, the laser survey
      const h = top - point.eye - d * d * 6.8e-8; // the Earth curves away, less a little bending of light
      if (h > 0 && h / d > best) { best = h / d; blockers[b] = { distance: d, height: null }; }
    }
    angles[b] = Math.atan(best) / R;
  }
  return { angles, blockers };
}

// Nearest wall at panel height, so a panel dropped on or beside a building sits against it, facing away.
// Returns the true bearing it should face and a point just inside the wall, or null if there is no wall close by.
export function nearestWall(site, E, N, height, conv) {
  const eye = heightAt(site.ground, E, N) + height, solid = (x, y) => heightAt(site.surface, x, y) > eye - 0.3;
  const inside = solid(E, N), reach = inside ? 20 : 4; let hits = [];
  for (let az = 0; az < 360; az += 10) {
    const x = Math.sin(az * R), y = Math.cos(az * R);
    for (let d = 0.25; d <= reach; d += 0.25) if (solid(E + x * d, N + y * d) !== inside) { hits.push({ az, x, y, d }); break; }
  }
  if (!hits.length) return null;
  // From inside, skip sides that open straight onto another wall, such as the back of an awning.
  if (inside) { const open = hits.filter(h => ![1, 2, 3, 4, 5, 6].some(o => solid(E + h.x * (h.d + o), N + h.y * (h.d + o)))); if (open.length) hits = open; }
  const min = Math.min(...hits.map(h => h.d)), near = hits.filter(h => h.d <= min + 0.3);
  let x = near.reduce((a, h) => a + h.x, 0) / near.length, y = near.reduce((a, h) => a + h.y, 0) / near.length;
  if (Math.hypot(x, y) < 0.3) { const h = hits.find(h => h.d === min); x = h.x; y = h.y; }
  const n = Math.hypot(x, y), s = inside ? 1 : -1, facing = (Math.atan2(x * s, y * s) / R + conv + 720) % 360;
  return { facing, E: inside ? E : E + x / n * (min + 0.8), N: inside ? N : N + y / n * (min + 0.8) };
}

// Slope and direction of the roof under a point: a flat plane fitted to the laser heights around it.
// A 5 m patch is steadier, but on small or broken-up roofs a 3 m patch is used instead.
export function roofAt(site, E, N, conv) {
  const wide = fitPlane(site, E, N, 2), p = wide.rough <= 0.12 ? wide : fitPlane(site, E, N, 1);
  const ground = heightAt(site.ground, E, N), top = heightAt(site.surface, E, N);
  return { height: top - ground, eye: top + 0.15, ground, tilt: Math.atan(Math.hypot(p.a, p.b)) / R, facing: (Math.atan2(-p.a, -p.b) / R + conv + 720) % 360,
    rough: p.rough, planeAt: (x, y) => p.mean + p.a * (x - E) + p.b * (y - N) };
}
// Slide a dropped set up to 2 m onto the cleanest nearby side of the roof, so it doesn't straddle a ridge or edge.
// `misfits(E, N, roof)` counts panels that wouldn't sit flat there.
export function snapRoof(site, E, N, conv, misfits = () => 0) {
  let best = null;
  for (let y = -2; y <= 2; y += 0.5) for (let x = -2; x <= 2; x += 0.5) {
    const d = Math.hypot(x, y); if (d > 2) continue;
    const roof = roofAt(site, E + x, N + y, conv); if (!(roof.height >= 1.5)) continue;
    const cost = Math.max(roof.rough, 0.06) + misfits(E + x, N + y, roof) * 0.15 + d * 0.04;
    if (!best || cost < best.cost - 1e-9) best = { E: E + x, N: N + y, roof, cost };
  }
  return best;
}
function fitPlane(site, E, N, r) {
  let xx = 0, xz = 0, yz = 0, sum = 0; const pts = [];
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) { const z = heightAt(site.surface, E + x, N + y); pts.push([x, y, z]); sum += z; }
  const mean = sum / pts.length;
  for (const [x, y, z] of pts) { xx += x * x; xz += x * (z - mean); yz += y * (z - mean); } // the grid is square, so x and y separate
  const a = xz / xx, b = yz / xx;
  return { a, b, mean, rough: Math.sqrt(pts.reduce((s, [x, y, z]) => s + (z - mean - a * x - b * y) ** 2, 0) / pts.length) };
}
