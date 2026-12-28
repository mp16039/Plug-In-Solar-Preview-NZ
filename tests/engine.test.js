import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { systemOf, panelRects } from '../js/system.js';
import * as S from '../js/solar.js';
import * as T from '../js/terrain.js';
import { selfUse, money } from '../js/savings.js';

const raw = JSON.parse(readFileSync(new URL('../data/auckland-sun.json', import.meta.url)));
const LAT = -36.85, LON = 174.76;
const W = S.prepareWeather(raw, LAT, LON);
const kit = { panelW: 1000, inverterW: 1e6 };
const run = (facing, tilt, extra = {}, h = S.flatHorizon()) => S.simulate(W, h, { facing, tilt, backed: false, overhang: null, ...extra }, kit);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a / b - 1) <= tol, `${msg}: got ${a.toFixed(1)}, expected about ${b}`);

test('midday sun is due north at the right height', () => {
  for (const [date, alt] of [['2025-06-21', 29.7], ['2025-12-21', 76.6]]) {
    let top = { alt: -90 };
    for (let m = 0; m < 1440; m += 2) { const p = S.sunPosition(Date.parse(date + 'T00:00Z') + (m - 300) * 6e4, LAT, LON); if (p.alt > top.alt) top = p; }
    assert.ok(Math.abs(top.alt - alt) < 0.3, `${date} ${top.alt}`);
    assert.ok(Math.abs(S.angleDiff(top.az, 0)) < 2, `az ${top.az}`);
  }
});
test('morning sun is in the east', () => {
  const p = S.sunPosition(Date.parse('2025-03-20T21:00Z'), LAT, LON); // 10am NZDT
  assert.ok(p.az > 40 && p.az < 90, String(p.az));
});
test('daylight saving switches on the right days', () => {
  assert.equal(S.nzOffset(Date.parse('2025-04-05T13:59Z')), 13);
  assert.equal(S.nzOffset(Date.parse('2025-04-05T14:01Z')), 12);
  assert.equal(S.nzOffset(Date.parse('2025-09-27T13:59Z')), 12);
  assert.equal(S.nzOffset(Date.parse('2025-09-27T14:01Z')), 13);
});
test('weather file covers five whole years', () => assert.equal(raw.dni.length, 43824));
// Independent reference: Open-Meteo ERA5 global_tilted_irradiance, 2021-2025 mean.
// Theirs has no glass-reflection loss, so ours should sit a little below.
for (const [name, f, t, ref] of [['north 35', 0, 35, 1783], ['north upright', 0, 90, 1141], ['west upright', 270, 90, 927], ['east upright', 90, 90, 957]])
  test(`sunlight on panel agrees with ERA5: ${name}`, () => near(run(f, t).poa, ref, 0.12, name));
test('shading, walls and overhangs only reduce output', () => {
  const open = run(0, 90).annual;
  const h = S.flatHorizon().fill(30);
  assert.ok(run(0, 90, {}, h).annual < open * 0.8);
  assert.ok(run(0, 90, { overhang: 45 }).annual < open);
  assert.ok(run(0, 90, { backed: true }).annual <= open);
  near(run(0, 90, {}, S.flatHorizon().fill(90)).annual + 1, 1, 0.01, 'fully enclosed');
});
test('optimiser finds a north-facing mid tilt in the open', () => {
  const b = S.optimise(W, () => S.flatHorizon(), { backed: false, overhang: null }, kit, { facings: [0, 90, 180, 270], tilts: [0, 30, 60, 90] });
  assert.deepEqual([b.facing, b.tilt], [0, 30]);
});
test('map sheet naming', () => {
  assert.equal(T.sheetAt(1756161, 5919296).name, 'BA32');
  assert.equal(T.sheetAt(1749000, 5428000).name, 'BQ31'); // Wellington
});
test('every photo sheet has a sunlight file for the land it covers', () => {
  const { sets, sheets } = JSON.parse(readFileSync(new URL('../data/photos.json', import.meta.url)));
  assert.ok(Object.keys(sheets).length > 400);
  for (const list of Object.values(sheets)) for (const [set, across] of list) assert.ok(sets[set] && [5, 10, 25, 50, 100].includes(across));
  for (const [town, lat, lon] of [['Kaitaia', -35.11, 173.26], ['Wellington', -41.29, 174.78], ['Queenstown', -45.03, 168.66], ['Invercargill', -46.41, 168.35]]) {
    const raw = JSON.parse(readFileSync(new URL(`../data/sun/${Math.floor(lat)}_${Math.floor(lon)}.json`, import.meta.url)));
    assert.equal(raw.gaps, 0, town); assert.equal(raw.dni.length, 43824, town);
    const a = S.simulate(S.prepareWeather(raw, raw.lat, raw.lon), S.flatHorizon(), { facing: 0, tilt: 35, backed: false, overhang: null }, { panelW: 1000, inverterW: 1e9 }).annual;
    assert.ok(a > 1100 && a < 1500, `${town} ${a}`);
  }
});
test('horizon scan sees a mountain 10 km away', () => {
  const size = 320, res = 128, half = size * res / 2, data = new Float32Array(size * size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) data[j * size + i] = Math.abs(half - j * res - 10000) < 300 ? 2000 : 0;
  const site = { ground: grid(() => 0), surface: grid(() => 0), far: null, hills: { data, size, res, west: -half, north: half } };
  const { angles, blockers } = T.scanHorizon(site, T.panelPoint(site, 0, 0, 1, 0, false, 0), 0, false, 0);
  assert.ok(Math.abs(angles[0] - Math.atan(0.2) * 180 / Math.PI) < 0.6, String(angles[0]));
  assert.equal(angles[90], 0); assert.equal(blockers[0].height, null);
});
const grid = (f, size = 500) => { const data = new Float32Array(size * size); for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) data[j * size + i] = f(i - 250 + .5, 250 - j - .5); return { data, size, res: 1, west: -250, north: 250 }; };
test('horizon scan sees a wall at the right angle and direction', () => {
  const site = { ground: grid(() => 10), surface: grid((x, y) => (y > 20 && y < 25 ? 20 : 10)), far: null };
  const p = T.panelPoint(site, 0, 0, 1, 0, false, 0);
  const { angles, blockers } = T.scanHorizon(site, p, 0, false, 0);
  assert.ok(Math.abs(angles[0] - Math.atan(9 / 20) * 180 / Math.PI) < 1.5, String(angles[0]));
  assert.equal(angles[90], 0);
  assert.ok(Math.abs(blockers[0].height - 10) < .01);
});
test('a click on the roof moves out to the balcony edge and ignores its own wall', () => {
  const site = { ground: grid(() => 0), surface: grid((x, y) => (Math.abs(x) < 6 && Math.abs(y) < 6 ? 9 : 0)), far: null };
  const p = T.panelPoint(site, 0, 0, 4, 0, true, 0);
  assert.ok(p.N > 6 && p.N < 7.5, String(p.N));
  assert.equal(Math.max(...T.scanHorizon(site, p, 0, true, 0).angles), 0);
});
test('user corrections add and clear objects', () => {
  const site = { ground: grid(() => 0), surface: grid((x, y) => (Math.hypot(x, y - 20) < 3 ? 8 : 0)), far: null };
  const p = T.panelPoint(site, 0, 0, 1, 0, false, 0);
  const a = s => T.scanHorizon(s, p, 0, false, 0).angles[0];
  assert.ok(a(site) > 15);
  assert.equal(a(T.withEdits(site, [{ kind: 'clear', E: 0, N: 20, width: 8 }])), 0);
  assert.ok(a(T.withEdits(site, [{ kind: 'add', E: 0, N: 10, width: 4, height: 12 }])) > 45);
});
test('money ranges are ordered and being home helps', () => {
  const r = S.simulate(W, S.flatHorizon(), { facing: 0, tilt: 35, backed: false, overhang: null }, { panelW: 800, inverterW: 800 }, true);
  const home = selfUse(r.hours, 18, 'home'), out = selfUse(r.hours, 18, 'out');
  assert.ok(home > out && home <= 1 && out > 0.2, `${home} ${out}`);
  const m = money(r, home, { price: .39, buyback: 0, cost: 1500 });
  assert.ok(m.save.low < m.save.mid && m.save.mid < m.save.high && m.payback.low < m.payback.high);
  console.log('800W open north 35:', Math.round(r.annual), 'kWh; upright:', Math.round(run(0, 90).annual * .8), 'self-use', out.toFixed(2), home.toFixed(2));
});
test('panels dropped on or beside a building face away from the nearest wall', () => {
  const site = { ground: grid(() => 0), surface: grid((x, y) => (Math.abs(x) < 6 && Math.abs(y) < 6 ? 6 : 0)), far: null };
  for (const [E, N, want] of [[0, 5, 0], [5, 0, 90], [0, -5, 180], [-5, 0, 270], [8, 0, 90], [0, 8, 0]]) {
    const w = T.nearestWall(site, E, N, 3, 0);
    assert.ok(Math.abs(S.angleDiff(w.facing, want)) <= 10, `${E},${N}: ${w.facing}`);
    const p = T.panelPoint(site, w.E, w.N, 3, w.facing, true, 0);
    assert.ok(!p.buried && Math.max(Math.abs(p.E), Math.abs(p.N)) > 6 && Math.max(Math.abs(p.E), Math.abs(p.N)) < 8);
  }
  assert.equal(T.nearestWall(site, 40, 40, 3, 0), null);
});
test('panels on a street awning face the street, not the building behind it', () => {
  const site = { ground: grid(() => 0), surface: grid((x, y) => (Math.abs(x) < 8 && y < -3 ? 8 : Math.abs(x) < 8 && y > 0 && y < 4 ? 3 : 0)), far: null };
  assert.ok(Math.abs(S.angleDiff(T.nearestWall(site, 0, 1, 2, 0).facing, 0)) <= 10);
});
test('roof slope and direction come from the heights', () => {
  const slope = Math.tan(20 * Math.PI / 180), site = f => ({ ground: grid(() => 0), surface: grid(f), far: null });
  const north = T.roofAt(site((x, y) => 5 - y * slope), 0, 0, 0), west = T.roofAt(site(x => 5 + x * slope), 0, 0, 0);
  assert.ok(Math.abs(north.tilt - 20) < .5 && Math.abs(S.angleDiff(north.facing, 0)) < 1 && north.rough < .01);
  assert.ok(Math.abs(west.tilt - 20) < .5 && Math.abs(S.angleDiff(west.facing, 270)) < 1);
  assert.ok(T.roofAt(site(() => 3), 0, 0, 0).tilt < .01);
  assert.ok(T.roofAt(site((x, y) => 5 - Math.abs(y) * 0.8), 0, 0, 0).rough > .15, 'a ridge reads as uneven');
});
test('several sets add up, and share one inverter limit', () => {
  const at = (f, t, kit) => S.simulate(W, S.flatHorizon(), { facing: f, tilt: t, backed: false, overhang: null }, kit, true), one = { panelW: 440, inverterW: Infinity };
  const n = at(0, 20, one), e = at(90, 20, one), w = at(270, 20, one);
  const pair = S.combine(W, [{ r: n, count: 2 }], 800), direct = at(0, 20, { panelW: 880, inverterW: 800 });
  assert.ok(Math.abs(pair.annual - direct.annual) < 1e-6 && Math.abs(pair.worstYear - direct.worstYear) < 1e-6);
  const free = S.combine(W, [{ r: e, count: 2 }, { r: w, count: 2 }], Infinity), capped = S.combine(W, [{ r: e, count: 2 }, { r: w, count: 2 }], 800), same = S.combine(W, [{ r: n, count: 4 }], 800);
  assert.ok(Math.abs(free.annual - 2 * e.annual - 2 * w.annual) < 1e-6);
  assert.ok(capped.annual < free.annual && capped.annual / free.annual > same.annual / (4 * n.annual), 'east plus west wastes less than four facing north');
});
test('panel counts map to a plug-in kit or a wired system', () => {
  assert.deepEqual([1, 2, 4, 5].map(n => [systemOf(n).plug, systemOf(n).inverterW]), [[true, 400], [true, 800], [true, 800], [false, 2200]]);
  for (const n of [1, 5, 13, 24]) assert.equal(panelRects('roof', n, 20, false).length, n);
  const xs = panelRects('roof', 4, 0, false).flat(); // centred on the spot
  assert.ok(Math.abs(xs.reduce((a, p) => a + p[0], 0) / 16) < 0.05 && Math.abs(xs.reduce((a, p) => a + p[1], 0) / 16) < 0.05);
});
test('panels dropped on a ridge slide onto one side of it', () => {
  const k = Math.tan(25 * Math.PI / 180), site = { ground: grid(() => 0), surface: grid((x, y) => (Math.abs(y) < 6 ? 7 - Math.abs(y) * k : 0)), far: null };
  const s = T.snapRoof(site, 0, 0, 0);
  assert.ok(Math.abs(s.roof.tilt - 25) < 3 && s.roof.rough < 0.1, `${s.roof.tilt} ${s.roof.rough}`);
  const keep = T.snapRoof(site, 0, 3, 0); assert.ok(Math.hypot(keep.E, keep.N - 3) < 0.6, 'a clean spot barely moves');
});
