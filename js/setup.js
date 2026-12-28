// Side-on picture of the chosen setup, drawn to scale: panel, inverter, cable and socket.
const NS = 'http://www.w3.org/2000/svg', S = 38, GROUND = 205, WALL = 96;
const make = (p, tag, at, text) => { const n = document.createElementNS(NS, tag); for (const k in at) n.setAttribute(k, at[k]); if (text) n.textContent = text; p.append(n); return n; };

export function drawSetup(box, { mount, tilt, height, socket = 'unsure', wired = false }) {
  const svg = document.createElementNS(NS, 'svg'), t = tilt * Math.PI / 180, half = 1.13 * S / 2;
  svg.setAttribute('viewBox', '0 0 400 230'); svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Side view: a panel on a ${mount === 'roof' ? 'roof' : mount}, ${wired ? 'wired to the switchboard' : 'with a cable to a power socket'}.`);
  const cy = GROUND - Math.min(3.4, Math.max(mount === 'ground' ? half * Math.sin(t) / S + 0.1 : 0.6, height)) * S, dx = half * Math.cos(t), dy = half * Math.sin(t);
  const back = { balcony: WALL + 58, wall: WALL + 5, fence: 236 }[mount], cx = back != null ? back + dx + 3 : 256;
  make(svg, 'rect', { class: 'p-sky', width: 400, height: 230 }); make(svg, 'circle', { class: 's-sun', cx: 356, cy: 34, r: 17 });
  make(svg, 'rect', { class: 'p-ground', y: GROUND, width: 400, height: 25 });
  make(svg, 'path', { class: 's-wall', d: `M0 22H${WALL}V${GROUND}H0Z` }); make(svg, 'path', { class: 's-roof', d: `M0 0H60L${WALL + 14} 26H0Z` });
  const floor = mount === 'balcony' ? cy + 24 : GROUND;
  make(svg, 'rect', { class: 's-door', x: 22, y: floor - 74, width: 36, height: 74 });
  if (mount === 'balcony') { make(svg, 'rect', { class: 'p-dark', x: WALL, y: floor, width: 62, height: 6 }); make(svg, 'path', { class: 'p-line', d: `M${WALL + 58} ${floor}v-40M${WALL + 40} ${floor}v-40M${WALL + 22} ${floor}v-40M${WALL} ${floor - 40}h58` }); }
  if (mount === 'fence') make(svg, 'rect', { class: 'p-wood', x: 230, y: GROUND - 68, width: 6, height: 68 });
  if (mount === 'ground') make(svg, 'path', { class: 'p-line', d: `M${cx - dx} ${cy - dy}V${GROUND}M${cx + dx} ${cy + dy}V${GROUND}` });
  if (mount === 'roof') { const w = 62, r = w * Math.tan(t); make(svg, 'path', { class: 'p-wood', d: `M${cx - w} ${cy - r + 5}L${cx + w} ${cy + r + 5}V${GROUND}H${cx - w}Z` }); }
  const sx = WALL - 13, sy = floor - 20;
  make(svg, 'path', { class: 'p-cable', d: `M${cx - dx * 0.3} ${cy - dy * 0.3 + 5}Q${(cx + WALL) / 2} ${Math.min(GROUND - 2, floor + (mount === 'balcony' ? -3 : 0))} ${sx + 6} ${sy + 6}` });
  make(svg, 'rect', { class: socket === 'none' && !wired ? 'p-nosocket' : 'p-socket', x: sx, y: sy, width: 13, height: 13, rx: 2 });
  make(svg, 'rect', { class: 'p-dark', x: cx - dx * 0.3 - 8, y: cy - dy * 0.3 + 1, width: 11, height: 7, rx: 1 });
  make(svg, 'line', { class: 'p-panel', x1: cx - dx, y1: cy - dy, x2: cx + dx, y2: cy + dy });
  make(svg, 'circle', { class: 'p-dark', cx: 366, cy: GROUND - 58, r: 7 }); make(svg, 'path', { class: 'p-person', d: `M366 ${GROUND - 48}V${GROUND - 26}M366 ${GROUND - 26}l-6 25M366 ${GROUND - 26}l6 25M356 ${GROUND - 34}l10 -11l10 11` });
  make(svg, 'text', { class: 'p-lab', x: Math.min(300, cx + dx + 10), y: cy + 4 }, 'Panels');
  make(svg, 'text', { class: 'p-lab', x: 6, y: GROUND + 17 }, wired ? 'Switchboard' : socket === 'none' ? 'Socket needed' : 'Power socket');
  make(svg, 'path', { class: 'p-lead', d: `M48 ${GROUND + 4}L${sx + 4} ${sy + 15}` });
  if (mount === 'roof') make(svg, 'text', { class: 'p-lab', x: cx - 36, y: GROUND - 14 }, `${height.toFixed(1)} m up`);
  box.replaceChildren(svg);
}
