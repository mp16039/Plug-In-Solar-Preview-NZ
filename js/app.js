import * as S from './solar.js';
import * as T from './terrain.js';
import { selfUse, money } from './savings.js';
import { createMap, toNZTM, toLatLng } from './map.js';
import { drawSky, drawMonths, compass, MONTHS } from './charts.js';
import { drawSetup } from './setup.js';
import { systemOf, panelRects, panelSize, PANEL_W, MAX_PANELS } from './system.js';
import { RULES } from './rules.js';
import { sunScore, levelOf, netZeroShare, CHECKLIST, checklistDone, nextMove } from './game.js';
import { FEEDBACK_URL } from './config.js';

const L = window.L, $ = id => document.getElementById(id);
const ONE = { panelW: PANEL_W, inverterW: Infinity };
const MOUNTS = {
  balcony: { backed: true, tilt: 80, height: 4 }, wall: { backed: true, tilt: 90, height: 2.5 },
  fence: { backed: true, tilt: 90, height: 1.2 }, ground: { backed: false, tilt: 35, height: 0.5 },
  roof: { backed: false, tilt: 20, height: 0.5 }, // slope and height are read from the laser survey
};
const NZ = { w: 166.3, s: -47.4, e: 178.7, n: -34.3 };
// The only area where estimates have been checked against real systems. It keeps the sunlight file they were checked with.
const AUCKLAND = { w: 174.4, s: -37.15, e: 175.3, n: -36.4 };
const within = (a, lat, lng) => lat >= a.s && lat <= a.n && lng >= a.w && lng <= a.e;
// `st` holds the selected panel plus the building's settings. Every panel, including the selected one, is kept in `sets`.
// `count` is 1 for panels placed here; older links could hold several panels in one row.
const st = { lat: null, lng: null, mount: 'roof', facing: 0, tilt: 20, height: 0.5, over: false, overDepth: 1.5, overGap: 1.5, count: 1, bestFor: 0,
  place: 'home', pattern: 'mixed', usage: 18, price: 39, buyback: 0, cost: 1500, costSet: false, setPower: false, socket: 'unsure', edits: [] };
const SET = ['lat', 'lng', 'mount', 'facing', 'tilt', 'height', 'over', 'overDepth', 'overGap', 'count', 'bestFor'];
const pick = o => Object.fromEntries(SET.map(k => [k, o[k]]));
let sets = [], cur = 0, siteNo = 0, busy = false;
// Example buildings to compare with. The app can't tell what a building is or how much power it uses.
const PLACES = { home: { usage: 18, pattern: 'mixed', name: 'an example home' }, flat: { usage: 10, pattern: 'mixed', name: 'an example flat' },
  shop: { usage: 60, pattern: 'work', name: 'an example shop or small office' }, other: { name: 'a building' } };
const total = () => sets.reduce((n, s, i) => n + (i === cur ? st.count : s.count), 0) || st.count;
let site = null, edited = null, weather = null, conv = 0, editing = null, loadId = 0, frame = 0;

const map = createMap($('map'));
map.setView([-36.8594, 174.7518], 18);
const say = m => { $('status').textContent = m || ''; };
// Sunlight comes in one file per 1 degree square, NASA's own resolution. Each is loaded when first needed.
const suns = new Map();
function sunFor(lat, lng) {
  const file = within(AUCKLAND, lat, lng) ? 'auckland-sun' : `sun/${Math.floor(lat)}_${Math.floor(lng)}`;
  if (!suns.has(file)) suns.set(file, fetch(`data/${file}.json`).then(r => { if (!r.ok) throw new Error(`Sunlight ${r.status}`); return r.json(); })
    .then(raw => S.prepareWeather(raw, raw.lat ?? -36.85, raw.lon ?? 174.76)).catch(e => { suns.delete(file); throw e; }));
  return suns.get(file);
}

// ---- rules
$('legalHead').textContent = RULES.headline;
if (FEEDBACK_URL) { $('feedback').href = FEEDBACK_URL; $('feedback').hidden = false; }
$('hero').classList.add('fresh');
$('hero').dataset.rank = 3;
$('legalText').textContent = RULES.text;
// The address bar holds the plan, so scroll without changing it.
$('legalPill').addEventListener('click', e => { e.preventDefault(); $('notice').scrollIntoView({ block: 'center' }); });
$('laws').append('Rules checked ' + RULES.checked + ': ');
RULES.links.forEach(([t, u], i) => { const a = document.createElement('a'); a.href = u; a.textContent = t; a.target = '_blank'; a.rel = 'noopener'; $('laws').append(i ? ', ' : '', a); });

// ---- panels on the map, drawn at real size
const icon = (c, n) => L.divIcon({ className: '', html: `<div class="${c}"></div>`, iconSize: [n, n] });
const grab = L.marker([0, 0], { icon: icon('grab', 30), draggable: true, title: 'Selected panel. Drag to move it.', zIndexOffset: 500 });
const aim = L.marker([0, 0], { icon: icon('aim', 24), draggable: true, title: 'Drag to turn the panel', zIndexOffset: 600 });
const beam = L.polygon([], { color: '#fff', weight: 1.5, fillColor: '#ffd23f', fillOpacity: 0.3, interactive: false });
const panels = L.layerGroup().addTo(map), marks = L.layerGroup().addTo(map);
let spotAt = null, turning = false, moving = false;
const step = (E, N, az, d) => { const a = (az - conv) * Math.PI / 180; return [E + Math.sin(a) * d, N + Math.cos(a) * d]; };
const ll = p => toLatLng(...p);
const corners = (s, E, N) => panelRects(s.mount, s.count, s.tilt, MOUNTS[s.mount].backed)
  .map(rect => rect.map(([side, front]) => step(...step(E, N, s.facing + 90, side), s.facing, front)));
// On a roof, check each panel has roof under its corners at the height the slope predicts.
const sits = (c, roof) => c.every(p => {
  const x = p[0] * 0.85 + (c[0][0] + c[2][0]) * 0.075, y = p[1] * 0.85 + (c[0][1] + c[2][1]) * 0.075;
  return Math.abs(T.heightAt(edited.surface, x, y) - roof.planeAt(x, y)) <= 0.6;
});
function drawSet(s, E, N, active, roof) {
  for (const c of corners(s, E, N)) {
    const mid = (a, b) => ll([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    L.polygon(c.map(ll), { color: active ? '#fff' : '#b9c9dc', weight: active ? 1.5 : 1, fillColor: roof && !sits(c, roof) ? '#b4530a' : '#173a6b', fillOpacity: 1, interactive: false }).addTo(panels);
    L.polyline([mid(c[0], c[1]), mid(c[3], c[2])], { color: '#8fb4e3', weight: 1, interactive: false }).addTo(panels);
  }
}
function drawAll(E, N, roof) {
  panels.clearLayers();
  sets.forEach((s, i) => { if (i !== cur && edited) { const v = evaluate(s).view; drawSet(s, v.p.E, v.p.N, false, v.roof); } });
  const sloped = roof && roof.tilt >= 4;
  if (sloped) beam.remove(); else beam.setLatLngs([ll([E, N]), ...[-35, -18, 0, 18, 35].map(o => ll(step(E, N, st.facing + o, 5)))]).addTo(map);
  drawSet(st, E, N, true, roof);
}
function drawMarkers(roof) {
  const [E, N] = spotAt || toNZTM(st.lat, st.lng);
  drawAll(E, N, roof);
  if (!moving) grab.setLatLng(ll([E, N])).addTo(map);
  if (roof && roof.tilt >= 4) aim.remove(); else if (!turning) aim.setLatLng(ll(step(E, N, st.facing, 5))).addTo(map);
  marks.clearLayers();
  st.edits.forEach(e => L.circle(toLatLng(e.E, e.N), { radius: e.width / 2, color: e.kind === 'add' ? '#0c120f' : '#fff', dashArray: e.kind === 'add' ? null : '5 5', weight: 2, fillOpacity: 0.25, interactive: false }).addTo(marks));
}
grab.on('drag', () => { const p = grab.getLatLng(); drawAll(...toNZTM(p.lat, p.lng)); });
grab.on('dragstart', () => { moving = true; });
grab.on('dragend', () => { moving = false; const p = grab.getLatLng(); place(p.lat, p.lng, true); });
let pivot = null;
aim.on('dragstart', () => { turning = true; pivot = spotAt || toNZTM(st.lat, st.lng); });
aim.on('drag', () => {
  const p = aim.getLatLng(), a = toNZTM(p.lat, p.lng);
  st.facing = Math.round((Math.atan2(a[0] - pivot[0], a[1] - pivot[1]) * 180 / Math.PI + conv + 360) / 5) * 5 % 360;
  sync(); update();
});
aim.on('dragend', () => { turning = false; update(); });
map.on('click', e => {
  $('hits').hidden = true;
  if (editing) return addEdit(e.latlng);
  const p = toNZTM(e.latlng.lat, e.latlng.lng);
  const hit = edited ? sets.findIndex(s => covers(s, p)) : -1; // clicking a panel picks it up
  if (hit >= 0) return select(hit);
  if (map.getZoom() < 21) map.setView(e.latlng, 21);
  addPanel(e.latlng.lat, e.latlng.lng);
});

// ---- individual panels
const keep = () => { if (sets.length) sets[cur] = pick(st); };
function select(i) { keep(); cur = i; Object.assign(st, sets[i]); spotAt = null; lowered = false; $('bestOut').textContent = ''; sync(); update(); }
const centreOf = s => { const { p } = evaluate(s).view; return [p.E, p.N]; };
function covers(s, p) {
  return corners(s, ...centreOf(s)).some(c => { let inside = false; for (let i = 0, j = 3; i < 4; j = i++) if ((c[i][1] > p[1]) !== (c[j][1] > p[1]) && p[0] < (c[j][0] - c[i][0]) * (p[1] - c[i][1]) / (c[j][1] - c[i][1]) + c[i][0]) inside = !inside; return inside; });
}
// Would a panel at E,N lie on top of one that's already there?
const middle = c => [(c[0][0] + c[2][0]) / 2, (c[0][1] + c[2][1]) / 2];
function overlaps(s, E, N) {
  const mine = corners(s, E, N).map(middle);
  return sets.some((o, i) => {
    if (i === cur || o.mount !== s.mount) return false;
    const { w, deep } = panelSize(o.mount, o.tilt), a = (o.facing - conv) * Math.PI / 180;
    return corners(o, ...centreOf(o)).map(middle).some(c => mine.some(m => {
      const x = m[0] - c[0], y = m[1] - c[1];
      return Math.abs(x * Math.cos(a) - y * Math.sin(a)) < w * 0.95 && Math.abs(x * Math.sin(a) + y * Math.cos(a)) < deep * 0.95;
    }));
  });
}
// The free space beside an existing panel closest to E,N, so panels line up in neat rows. Null if none is within reach.
function besideAt(E, N, reach, from = sets) {
  let best = null;
  for (const o of from) {
    if (o === sets[cur] || o.count !== 1 || (o.mount !== st.mount)) continue;
    const { w, deep } = panelSize(o.mount, o.tilt), [oE, oN] = toNZTM(o.lat, o.lng);
    const slots = [[w, 0], [-w, 0], ...(o.mount === 'roof' ? [[0, deep], [0, -deep]] : [])];
    for (const [side, front] of slots) {
      const [x, y] = step(...step(oE, oN, o.facing + 90, side), o.facing, front), d = Math.hypot(x - E, y - N);
      if (d > reach || (best && d >= best.d)) continue;
      const g = toLatLng(x, y), c = { ...o, lat: g.lat, lng: g.lng, bestFor: 0 }, r = evaluate(c);
      if (!r.bad && !r.off && !overlaps(c, r.view.p.E, r.view.p.N)) best = { c, d };
    }
  }
  return best && best.c;
}
async function addPanel(lat, lng, ready = null) {
  if (busy) return say('Still reading that spot. Try again in a moment.');
  if (sets.length >= MAX_PANELS) return say(`This demo handles up to ${MAX_PANELS} panels.`);
  if (!within(NZ, lat, lng)) return say(OFF_MAP);
  keep(); const before = cur;
  if (sets.length) { sets.push(pick(st)); cur = sets.length - 1; }
  Object.assign(st, { bestFor: 0, over: false, count: 1 });
  busy = true;
  const ok = ready ? (Object.assign(st, ready), await place(ready.lat, ready.lng)) : await place(lat, lng, true);
  busy = false;
  if (!ok) { if (sets.length > 1) { sets.splice(cur, 1); cur = Math.min(before, sets.length - 1); Object.assign(st, sets[cur]); sync(); if (edited) update(); } else sets = []; }
}
$('beside').addEventListener('click', () => {
  keep(); const from = sets[cur], [E, N] = toNZTM(from.lat, from.lng);
  // Look past the selected panel: `cur` must not be skipped or treated as itself here.
  const was = cur; cur = -1; const slot = besideAt(E, N, 12, [from]) || besideAt(E, N, 12); cur = was;
  if (!slot) return say('There’s no room beside that panel. Click another spot on the map.');
  addPanel(slot.lat, slot.lng, slot);
});
$('clearAll').addEventListener('click', () => { sets = []; startOver(); });
function removeSet(i) {
  keep(); sets.splice(i, 1); if (!sets.length) return startOver();
  cur = i < cur ? cur - 1 : Math.min(cur, sets.length - 1); Object.assign(st, sets[cur]); spotAt = null; sync(); update();
}
function startOver() {
  cur = 0; spotAt = null; clearTimeout(saving); cancelAnimationFrame(frame); Object.assign(st, { mount: 'roof', count: 1, bestFor: 0, over: false }); sync();
  panels.clearLayers(); for (const m of [grab, aim, beam]) m.remove();
  $('answer').hidden = $('plan').hidden = $('mapHelp').hidden = true; $('start').hidden = false; $('hero').classList.add('fresh'); $('hero').dataset.rank = 3;
  history.replaceState(null, '', location.pathname + location.search); say('');
}
const NAMES = { roof: 'Roof', balcony: 'Balcony', wall: 'Wall', fence: 'Fence', ground: 'Ground' };
function listSets(parts) {
  const b = (text, label, go) => { const n = document.createElement('button'); n.textContent = text; n.setAttribute('aria-label', label); n.addEventListener('click', go); return n; };
  const focus = document.activeElement?.closest?.('#sets') && document.activeElement.getAttribute('aria-label'); // keep keyboard focus across the rebuild
  $('sets').replaceChildren(...sets.map((s, i) => {
    const li = document.createElement('li'), p = parts[i], n = i + 1; li.className = i === cur ? 'on' : '';
    const what = `${n}. ${NAMES[s.mount]}, faces ${compass(s.facing)}${s.count > 1 ? `, ${s.count} panels` : ''}`, made = p.bad ? 'Not counted: try another spot' : `about ${Math.round(p.r.annual * s.count / 10) * 10} kWh a year`;
    const name = b(what, `Panel ${what}, ${made}`, () => select(i)); name.className = 'name'; name.setAttribute('aria-pressed', i === cur);
    const sub = document.createElement('small'); sub.textContent = made; name.append(sub);
    const x = b('×', `Remove panel ${n}`, () => removeSet(i)); x.className = 'x';
    li.append(name, x); return li;
  }));
  if (focus) [...$('sets').querySelectorAll('button')].find(n => n.getAttribute('aria-label') === focus)?.focus();
  $('beside').hidden = sets.length >= MAX_PANELS;
}

// ---- choosing a spot. Returns true once the panel is in place.
const OFF_MAP = 'This demo covers New Zealand’s main islands only.';
async function place(lat, lng, fresh = false) {
  if (!within(NZ, lat, lng)) { say(OFF_MAP); update(); return false; }
  st.lat = lat; st.lng = lng; conv = T.convergence(lat, lng); spotAt = null;
  const id = ++loadId, [E, N] = toNZTM(lat, lng);
  // A new address starts a new plan: sets left far behind are dropped.
  if (fresh && sets.length > 1) { const near = sets.filter((s, i) => i === cur || Math.hypot(toNZTM(s.lat, s.lng)[0] - E, toNZTM(s.lat, s.lng)[1] - N) < 120); cur = near.indexOf(sets[cur]); sets = near; }
  if (!sets.length) sets.push(pick(st));
  drawMarkers();
  // The loaded grid reaches 250 m, so small moves don't need a new download.
  if (!site || Math.hypot(site.E - E, site.N - N) > 40) {
    say('Reading buildings and trees around you…');
    try {
      const [s, sun] = await Promise.all([T.loadSite(window.GeoTIFF, E, N), sunFor(lat, lng)]);
      if (id !== loadId) return false;
      if (Number.isNaN(T.heightAt(s.ground, E, N))) { say('There’s no height data for that spot. Try somewhere nearby.'); return false; }
      site = s; weather = sun; siteNo++; edited = T.withEdits(site, st.edits);
    } catch (e) { console.error(e); if (id === loadId) say('The data for that spot didn’t load. Check your connection and click the spot again.'); return false; }
  }
  say(''); $('mapHelp').hidden = false; $('start').hidden = true; $('answer').hidden = $('plan').hidden = false; $('hero').classList.remove('fresh');
  if (fresh) { autoMount(E, N); settle(true); sync(); }
  update(); return true;
}

// Roof or ground is read from the height map. A balcony, wall or fence stays as chosen.
function autoMount(E, N) {
  if (st.mount !== 'roof' && st.mount !== 'ground') return;
  const tall = T.heightAt(edited.surface, E, N) - T.heightAt(edited.ground, E, N), next = tall >= 1.8 ? 'roof' : 'ground';
  if (next !== st.mount) { st.mount = next; st.tilt = MOUNTS[next].tilt; st.height = MOUNTS[next].height; if (next === 'ground') st.facing = 0; }
}

// After a drop or a change of mounting, fit the panels to what is really there.
let lowered = false; // the app, not the user, chose the current height
function settle(lineUp = false) {
  if (!edited) return;
  if (lowered) { st.height = MOUNTS[st.mount].height; lowered = false; }
  const [E, N] = toNZTM(st.lat, st.lng), to5 = v => Math.round(v / 5) * 5;
  const row = lineUp && besideAt(E, N, 1.4);
  if (row) { const { lat, lng, facing, tilt, height, over, overDepth, overGap } = row; Object.assign(st, { lat, lng, facing, tilt, height, over, overDepth, overGap }); }
  else if (st.mount === 'roof') {
    const lie = f => (f.tilt < 4 ? { tilt: 10, facing: 0 } : { tilt: Math.min(60, Math.round(f.tilt)), facing: to5(f.facing) % 360 });
    const s = T.snapRoof(edited, E, N, conv, (x, y, f) => { const t = { ...st, ...lie(f) }; return corners(t, x, y).filter(c => !sits(c, f)).length + (overlaps(t, x, y) ? 10 : 0); });
    Object.assign(st, lie(s ? s.roof : T.roofAt(edited, E, N, conv)));
    if (s) { const p = toLatLng(s.E, s.N); st.lat = p.lat; st.lng = p.lng; }
  } else if (st.mount === 'balcony' || st.mount === 'wall') {
    const roof = T.heightAt(edited.surface, E, N) - T.heightAt(edited.ground, E, N);
    if (roof > 1.8 && st.height > roof - 0.5) { st.height = Math.max(1, Math.floor((roof - 0.8) * 2) / 2); lowered = true; } // keep it below the roof edge
    const w = T.nearestWall(edited, E, N, st.height, conv);
    if (w) { st.facing = to5(w.facing) % 360; const p = toLatLng(w.E, w.N); st.lat = p.lat; st.lng = p.lng; }
  }
  $('bestOut').textContent = ''; sync();
}

const setupOf = (s, o = {}) => ({ facing: s.facing, tilt: s.tilt, backed: MOUNTS[s.mount].backed,
  overhang: s.over && MOUNTS[s.mount].backed ? Math.atan2(s.overGap, s.overDepth) * 180 / Math.PI : null, ...o });
const setupNow = o => setupOf(st, o);
function scan(E, N, setup, s = st) {
  if (s.mount === 'roof') {
    const roof = T.roofAt(edited, E, N, conv), p = { E, N, eye: roof.eye, ground: roof.ground, moved: 0, buried: false, covered: false };
    return { p, roof, ...T.scanHorizon(edited, p, setup.facing, false, conv) };
  }
  const p = T.panelPoint(edited, E, N, s.height, setup.facing, setup.backed, conv);
  return { p, ...T.scanHorizon(edited, p, setup.facing, setup.backed, conv) };
}
// Skyline and one panel's output for a set, remembered until something about it changes.
const known = new Map();
function evaluate(s) {
  const key = JSON.stringify([siteNo, s.lat, s.lng, s.mount, s.facing, s.tilt, s.height, s.over, s.overDepth, s.overGap, st.edits]);
  if (!known.has(key)) {
    if (known.size > 150) known.clear();
    const [E, N] = toNZTM(s.lat, s.lng), setup = setupOf(s), view = scan(E, N, setup, s), noRoof = !!view.roof && !(view.roof.height >= 1.5);
    known.set(key, { E, N, setup, view, noRoof, bad: !!(view.p.buried || view.p.covered || noRoof), r: S.simulate(weather, view.angles, setup, ONE, true) });
  }
  const k = known.get(key), roof = !k.noRoof && k.view.roof;
  const off = roof ? corners(s, k.view.p.E, k.view.p.N).filter(c => !sits(c, roof)).length : 0;
  const notRoof = !!roof && (roof.rough > 0.25 || off === s.count); // a treetop, a ridge or thin air
  return { ...k, off, notRoof, bad: k.bad || notRoof };
}

function update() { cancelAnimationFrame(frame); frame = requestAnimationFrame(render); }
// A short fingerprint of the panel's position, so "best angle found" only holds until something moves.
const setupKey = () => { let h = 7; for (const c of JSON.stringify([st.lat, st.lng, st.mount, st.facing, st.tilt, st.height, st.over, st.overDepth, st.overGap, st.edits])) h = (h * 31 + c.charCodeAt(0)) | 0; return h; };
// Browsers limit how often the address can change, so wait until things settle.
let saving = 0;
const saveLink = () => {
  keep(); const shared = Object.fromEntries(Object.entries(st).filter(([k]) => !SET.includes(k)));
  history.replaceState(null, '', '#' + encodeURIComponent(JSON.stringify({ ...shared, cur, sets })));
};
function render() {
  if (!site || !weather) return;
  edited = T.withEdits(site, st.edits); keep();
  const parts = sets.map(evaluate), { E, N, view, setup, noRoof, off, notRoof, bad: here } = parts[cur];
  const counted = parts.reduce((n, p, i) => n + (p.bad ? 0 : sets[i].count), 0), sys = systemOf(counted || total()); // blocked sets don't count
  if (!st.costSet) { st.cost = sys.cost; $('cost').value = st.cost; }
  spotAt = [view.p.E, view.p.N]; drawMarkers(view.roof);
  if (view.roof) st.bestFor = setupKey(); // panels lie on the roof, so there is no angle to search
  keep(); listSets(parts);
  drawSetup($('setupPic'), { ...st, height: view.roof ? view.roof.height : st.height, wired: !sys.plug });
  const good = parts.map((p, i) => ({ ...p, count: sets[i].count })).filter(p => !p.bad), bad = !good.length;
  const r = good.length ? S.combine(weather, good, sys.inverterW) : S.combine(weather, [{ r: parts[cur].r, count: 0 }], 0);
  r.directBlocked = parts[cur].r.directBlocked;
  const share = selfUse(r.hours, st.usage, st.pattern);
  const m = money(r, share, { price: st.price / 100, buyback: st.buyback / 100, cost: st.cost });
  const d5 = v => Math.round(v / 5) * 5, d10 = v => Math.round(v / 10) * 10;
  const yrs = Math.round, score = bad ? 0 : sunScore(weather, sys.n, sys, r.annual), level = levelOf(score);
  $('hero').dataset.rank = level.rank;
  $('scoreBox').hidden = bad; $('score').textContent = score;
  $('level').textContent = bad ? 'Pick an open spot' : level.name;
  $('summary').textContent = bad ? noRoof ? 'There’s no roof here on the height map.' : notRoof ? 'This doesn’t look like a flat piece of roof.' : 'The panel would be inside or under something here.' : `Makes about ${d10(m.kwh.low)} to ${d10(m.kwh.high)} kWh a year.`;
  $('stats').hidden = $('meterBox').hidden = bad; $('best').disabled = here;
  $('saveRange').textContent = m.save.high < 20 ? 'Under $20' : `$${d5(m.save.low)} to $${d5(m.save.high)}`;
  $('payRange').textContent = m.payback.low > 25 ? 'Not in 25 years' : m.payback.high > 25 ? `${yrs(m.payback.low)} years or more` : `${yrs(m.payback.low)} to ${yrs(m.payback.high)} years`;
  const zero = netZeroShare(m.kwh.mid, st.usage), pctZero = Math.round(zero * 100);
  const where = { name: st.setPower ? PLACES[st.place].name.replace('an example', 'a') : PLACES[st.place].name }; // no longer an example once a real figure is typed in
  $('fill').style.width = Math.min(100, zero * 100) + '%';
  $('track').setAttribute('aria-label', `${pctZero}% of ${where.name}’s yearly electricity`);
  $('meterText').textContent = `${sets.length > 1 ? 'These panels' : 'This panel'} would make about ${pctZero}% of the electricity used in a year by ${where.name} using ${st.usage} kWh a day.${zero < 0.5 && st.place !== 'shop' ? ' Getting to 100% takes more panels or using less.' : ''}`;
  const play = { bad: here, triedBest: st.bestFor === setupKey(), blocked: r.directBlocked, setPower: st.setPower, pattern: st.place === 'home' || st.place === 'flat' ? st.pattern : '', score }, done = checklistDone(play);
  $('checklist').replaceChildren(...CHECKLIST.map(([k, t]) => { const li = document.createElement('li'); li.textContent = t; if (done[k]) { li.className = 'done'; const d = document.createElement('span'); d.className = 'sr'; d.textContent = ' (done)'; li.append(d); } return li; }));
  $('checklistCount').textContent = `${Object.values(done).filter(Boolean).length} of ${CHECKLIST.length}`;
  $('nextMove').textContent = nextMove(play);
  const notes = [], tall = T.heightAt(edited.surface, E, N) - T.heightAt(edited.ground, E, N);
  if (view.p.buried) notes.push('This spot is inside a building at that height. Put the panel on the outside edge, or raise it.');
  if (noRoof) notes.push('There’s no roof here on the height map. Put the panel on a roof, or choose Ground.');
  else if (view.roof) {
    const f = view.roof;
    if (notRoof) notes.push('This doesn’t look like a flat piece of roof. It may be a tree, a ridge or the edge. Try the middle of one side of the roof, or a different spot.');
    else if (f.rough > 0.15) notes.push('The surface is uneven here. It may be a ridge, an edge or a tree. Try the middle of one side of the roof.');
    if (off && !notRoof) notes.push('Part of this row (orange) doesn’t sit flat on the roof. Move it.');
    if (f.height > 3.5 && !notRoof) notes.push(`This roof is about ${Math.round(f.height)} m up, so putting a panel there is a job for a solar installer.`);
    if (Math.abs(S.angleDiff(st.facing, 0)) > 120 && f.tilt > 8 && !notRoof) notes.push('This side of the roof faces away from the sun. Try the other side.');
  } else if ((st.mount === 'balcony' || st.mount === 'wall') && tall > 0.8 && tall < 2.7) notes.push(`What’s here is only about ${tall.toFixed(1)} m tall, so it may be a vehicle, awning or hedge. Put the panel on the edge of a building.`);
  else if ((st.mount === 'balcony' || st.mount === 'wall') && !view.p.moved) notes.push('There’s no wall right behind the panel here. Put it on the edge of a building.');
  if (!sys.plug) notes.push(`${sys.n} panels is a full solar system, not a plug-in kit. An electrician wires it in, and that’s already allowed in New Zealand with approval from your lines company.`);
  if (sys.plug && st.socket === 'none') notes.push('With no socket nearby, an electrician would need to add a weatherproof one. That cost isn’t included here.');
  if (view.p.covered) notes.push('Laser mapping shows a roof or tree right over this spot. If that’s wrong, use “Remove something gone”.');
  if (setup.backed && Math.abs(S.angleDiff(st.facing, 0)) > 100) notes.push('This side faces away from the sun for most of the year. A north, east or west side would do much better.');
  $('sysText').textContent = sys.plug ? `${sys.n} panel${sys.n > 1 ? 's' : ''}, ${sys.panelW} W, with one ${sys.inverterW} W plug-in inverter.` : `${sys.n} panels, ${(sys.panelW / 1000).toFixed(1)} kW, wired in by an electrician.`;
  $('socketRow').hidden = !sys.plug;
  $('roofFact').hidden = !view.roof || noRoof || notRoof;
  if (view.roof) $('roofFact').textContent = `Read from the laser survey: roof ${view.roof.height.toFixed(1)} m up, ${view.roof.tilt < 4 ? 'close to flat, so the panels are propped at 10° facing north' : `sloping ${Math.round(view.roof.tilt)}° and facing ${compass(view.roof.facing)}`}. If that’s not the side you meant, drag the panel to the middle of it.`;
  if (!within(AUCKLAND, st.lat, st.lng)) notes.push('These estimates have only been checked against real panels in Auckland, so they may be further off here.');
  $('notes').replaceChildren(...notes.map(t => Object.assign(document.createElement('li'), { textContent: t })));
  drawSky($('sky'), view.angles, setup, st.lat, st.lng);
  $('blocker').textContent = describe(view, setup, r);
  drawMonths($('months'), r.months);
  $('monthRows').replaceChildren(...r.months.map((v, i) => { const tr = document.createElement('tr'); tr.append(Object.assign(document.createElement('td'), { textContent: MONTHS[i] }), Object.assign(document.createElement('td'), { textContent: Math.round(v) })); return tr; }));
  clearTimeout(saving); saving = setTimeout(saveLink, 250);
}

// Name the object that costs the most direct sun.
function describe(view, setup, r) {
  const pct = Math.round(r.directBlocked * 100);
  if (pct < 3) return 'Almost nothing blocks direct sun here.';
  const lost = new Float32Array(S.AZ_BINS), open = S.flatHorizon();
  let byRoof = 0, bySkyline = 0;
  for (const s of weather.samples) for (const p of s.parts) {
    if (p.alt <= 0) continue;
    const b = Math.round(p.az / S.AZ_STEP) % S.AZ_BINS;
    if (setup.backed && Math.cos((p.az - setup.facing) * Math.PI / 180) <= 0) continue;
    if (p.alt < view.angles[b]) { lost[b] += s.dni; bySkyline += s.dni; }
    else if (setup.overhang != null && !S.isVisible(p.az, p.alt, open, setup)) byRoof += s.dni;
  }
  const b = lost.indexOf(Math.max(...lost)), o = view.blockers[b];
  const lead = `About ${pct}% of the direct sun is blocked.`;
  if (byRoof > bySkyline) return `${lead} Most of that is the roof or balcony above.`;
  if (!lost[b] || !o) return lead;
  if (setup.backed && o.distance < 4) return `${lead} The biggest cause is right beside the panel to the ${compass(b * S.AZ_STEP)}, and may be your own building. Turn the panel so it points straight out from its wall.`;
  return o.height == null ? `${lead} The biggest cause is high ground to the ${compass(b * S.AZ_STEP)}.` :
    `${lead} The biggest cause is something ${Math.max(1, Math.round(o.height))} m tall, ${Math.round(o.distance)} m to the ${compass(b * S.AZ_STEP)}.`;
}

// ---- best angle, plus nearby spots for a free-standing panel
$('best').addEventListener('click', () => {
  if (!edited || !weather) return;
  $('bestOut').textContent = 'Trying angles…';
  setTimeout(() => {
    const [E, N] = toNZTM(st.lat, st.lng), setup = setupNow(), kit = ONE, ground = !setup.backed;
    const now = S.simulate(weather, scan(E, N, setup).angles, setup, kit).annual;
    let spot = { E, N };
    if (ground) {
      let top = now;
      for (let y = -8; y <= 8; y += 4) for (let x = -8; x <= 8; x += 4) {
        if (Math.hypot(x, y) > 9) continue;
        const v = scan(E + x, N + y, setup); if (v.p.covered || Number.isNaN(v.p.eye)) continue;
        const a = S.simulate(weather, v.angles, setup, kit).annual;
        if (a > top * 1.03) { top = a; spot = { E: E + x, N: N + y }; }
      }
    }
    const fixed = ground ? scan(spot.E, spot.N, setup).angles : null;
    const best = S.optimise(weather, f => fixed || scan(E, N, setupNow({ facing: f })).angles, setup, kit,
      { facings: ground ? [300, 315, 330, 345, 0, 15, 30, 45, 60] : [st.facing], tilts: [10, 20, 30, 40, 50, 60, 70, 80, 90] });
    const gain = Math.round((best.annual / now - 1) * 100), dist = Math.round(Math.hypot(spot.E - E, spot.N - N));
    if (gain < 2) { $('bestOut').textContent = 'You’re already within 2% of the best angle here.'; st.bestFor = setupKey(); update(); return; }
    st.facing = best.facing; st.tilt = best.tilt;
    if (dist) { const p = toLatLng(spot.E, spot.N); st.lat = p.lat; st.lng = p.lng; }
    st.bestFor = setupKey();
    sync(); update();
    $('bestOut').textContent = `Set to ${best.tilt}° tilt${ground ? ', facing ' + compass(best.facing) : ''}${dist ? `, ${dist} m from where you had it` : ''}: ${gain}% more power.${dist ? ' Check the new spot is on your property.' : ''}${!ground && best.tilt < 70 ? ' Leaning out this far needs a stronger bracket and more care in wind.' : ''}`;
  }, 20);
});

// ---- corrections
document.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => setEditing(editing === b.dataset.edit ? null : b.dataset.edit)));
function setEditing(k) {
  editing = k;
  document.querySelectorAll('[data-edit]').forEach(b => b.setAttribute('aria-pressed', b.dataset.edit === k));
  say(k === 'add' ? 'Click the photo where the tree or building is.' : k === 'clear' ? 'Click the photo where the tree or building used to be.' : '');
}
function addEdit(ll) {
  const [E, N] = toNZTM(ll.lat, ll.lng);
  st.edits.push({ kind: editing, E: Math.round(E), N: Math.round(N), width: 6, height: 6 });
  setEditing(null); listEdits(); update();
}
function listEdits() {
  $('edits').replaceChildren(...st.edits.map((e, i) => {
    const li = document.createElement('li'); li.append(e.kind === 'add' ? 'Added' : 'Removed');
    for (const k of e.kind === 'add' ? ['height', 'width'] : ['width']) {
      const l = document.createElement('label'), n = document.createElement('input');
      Object.assign(n, { type: 'number', min: 1, max: 60, value: e[k] });
      n.addEventListener('change', () => { e[k] = Math.min(60, Math.max(1, +n.value || 1)); n.value = e[k]; update(); });
      l.append(n, ` m ${k === 'height' ? 'tall' : 'wide'}`); li.append(l);
    }
    const x = document.createElement('button'); x.textContent = 'Undo';
    x.addEventListener('click', () => { st.edits.splice(i, 1); listEdits(); update(); });
    li.append(x); return li;
  }));
}

// ---- controls
let shownMount = null;
function sync() {
  document.querySelector(`[name=mount][value=${st.mount}]`).checked = true;
  for (const k of ['facing', 'tilt', 'height', 'usage', 'price', 'buyback', 'cost', 'pattern', 'overDepth', 'overGap']) $(k).value = st[k];
  $('over').checked = st.over; $('socket').value = st.socket; $('heightRow').hidden = $('best').hidden = st.mount === 'roof'; if (st.mount !== shownMount) { shownMount = st.mount; $('angleBox').open = st.mount !== 'roof'; } $('overBox').hidden = !st.over || !MOUNTS[st.mount].backed; $('overRow').hidden = !MOUNTS[st.mount].backed;
  $('facingOut').textContent = `${compass(st.facing)}, ${st.facing}°`;
  $('tiltOut').textContent = st.tilt === 90 ? 'upright' : st.tilt === 0 ? 'flat' : st.tilt + '°';
  $('heightOut').textContent = st.height + ' m'; $('place').value = st.place;
}
$('mount').addEventListener('change', e => { st.mount = e.target.value; const m = MOUNTS[st.mount]; st.tilt = m.tilt; st.height = m.height; lowered = false; if (st.mount === 'ground') st.facing = 0; $('bestOut').textContent = ''; sync(); settle(); update(); });
for (const k of ['facing', 'tilt', 'height', 'usage', 'price', 'buyback', 'cost', 'overDepth', 'overGap']) $(k).addEventListener('input', () => {
  const n = $(k), v = parseFloat(n.value); if (!Number.isFinite(v)) return;
  st[k] = Math.min(+n.max, Math.max(+n.min, v)); if (k === 'usage') st.setPower = true; if (k === 'height') lowered = false; if (k === 'cost') st.costSet = true; if (n.type === 'range') sync(); $('bestOut').textContent = ''; update();
});
$('pattern').addEventListener('change', () => { st.pattern = $('pattern').value; update(); });
$('place').addEventListener('change', () => { st.place = $('place').value; const { usage, pattern } = PLACES[st.place]; if (usage) Object.assign(st, { usage, pattern, setPower: false }); sync(); update(); });
$('socket').addEventListener('change', () => { st.socket = $('socket').value; update(); });
$('over').addEventListener('change', () => { st.over = $('over').checked; sync(); update(); });
$('copy').addEventListener('click', async () => {
  saveLink();
  try { await navigator.clipboard.writeText(location.href); $('copy').textContent = 'Link copied'; }
  catch { $('copy').textContent = 'Copy the address bar instead'; }
  setTimeout(() => { $('copy').textContent = 'Copy link to this preview'; }, 2500);
});

// ---- address search
$('search').addEventListener('submit', async e => {
  e.preventDefault(); const q = $('q').value.trim(); if (!q) return;
  say('Searching…');
  try {
    const r = await fetch(`https://photon.komoot.io/api/?limit=6&q=${encodeURIComponent(q)}&bbox=${NZ.w},${NZ.s},${NZ.e},${NZ.n}`);
    if (!r.ok) throw new Error(r.status);
    const hits = (await r.json()).features;
    if (!hits.length) { $('hits').hidden = true; return say('No match in New Zealand. Try just the number, street and town.'); }
    say('');
    const go = f => { $('hits').hidden = true; const [lng, lat] = f.geometry.coordinates; map.setView([lat, lng], 20); say('Click where a panel would go.'); };
    const name = p => [...new Set([[p.housenumber, p.street || p.name].filter(Boolean).join(' '), p.locality || p.district, p.city || p.county, p.postcode])].filter(Boolean).join(', ');
    if (hits.length === 1) return go(hits[0]);
    $('hits').replaceChildren(...hits.map(f => { const li = document.createElement('li'), b = document.createElement('button'); b.type = 'button'; b.textContent = name(f.properties); b.onclick = () => go(f); li.append(b); return li; }));
    $('hits').hidden = false; say('Not here? Add the suburb or town to your search.');
  } catch (err) { console.error(err); say('Address search isn’t responding. You can still move the map by hand.'); }
});

// ---- restore a shared plan, accepting only known fields and sane values
function restore() {
  if (location.hash.length < 3) return;
  try {
    const p = JSON.parse(decodeURIComponent(location.hash.slice(1)));
    const num = (from, to, keys) => { for (const k of keys) if (Number.isFinite(from[k])) to[k] = Math.min(+$(k).max, Math.max(+$(k).min, from[k])); };
    const readSet = o => {
      if (!o || !Number.isFinite(o.lat) || !Number.isFinite(o.lng) || !within(NZ, o.lat, o.lng)) return null;
      const s = { ...pick(st), lat: o.lat, lng: o.lng, over: o.over === true, count: Number.isInteger(o.count) ? Math.min(MAX_PANELS, Math.max(1, o.count)) : o.kit === '400' ? 1 : 2 };
      if (Object.hasOwn(MOUNTS, o.mount)) s.mount = o.mount;
      num(o, s, ['facing', 'tilt', 'height', 'overDepth', 'overGap']); if (Number.isInteger(o.bestFor)) s.bestFor = o.bestFor;
      return s;
    };
    num(p, st, ['usage', 'price', 'buyback', 'cost']);
    if (['out', 'mixed', 'home', 'work'].includes(p.pattern)) st.pattern = p.pattern;
    if (Object.hasOwn(PLACES, p.place)) st.place = p.place;
    if (['near', 'none', 'unsure'].includes(p.socket)) st.socket = p.socket;
    st.setPower = p.setPower === true; st.costSet = p.costSet === true;
    if (Array.isArray(p.edits)) st.edits = p.edits.slice(0, 30).filter(e => ['E', 'N', 'width', 'height'].every(k => Number.isFinite(e[k])))
      .map(e => ({ kind: e.kind === 'add' ? 'add' : 'clear', E: e.E, N: e.N, width: Math.min(60, Math.max(1, e.width)), height: Math.min(60, Math.max(1, e.height)) }));
    sets = (Array.isArray(p.sets) ? p.sets : [p]).slice(0, MAX_PANELS).map(readSet).filter(Boolean); // older links hold one set
    if (sets.length) {
      cur = Number.isInteger(p.cur) && sets[p.cur] ? p.cur : 0;
      sets = sets.filter(s => map.distance([s.lat, s.lng], [sets[cur].lat, sets[cur].lng]) < 120 || s === sets[cur]); cur = Math.max(0, Math.min(cur, sets.length - 1));
      Object.assign(st, sets[cur]);
    }
    sync(); listEdits();
    if (sets.length) { map.setView([st.lat, st.lng], 21); place(st.lat, st.lng); }
  } catch { /* not a plan link */ }
}
sync(); restore();
