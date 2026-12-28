import { sunPosition, angleDiff, AZ_BINS, AZ_STEP, nzOffset } from './solar.js';
const NS = 'http://www.w3.org/2000/svg';
const el = (n, a = {}, t) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); if (t != null) e.textContent = t; return e; };
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const compass = az => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round((((az % 360) + 360) % 360) / 45) % 8];

function tip(svg, box) {
  svg.addEventListener('pointermove', e => {
    const m = e.target.closest('[data-tip]');
    if (!m) { box.hidden = true; return; }
    box.textContent = m.dataset.tip; box.hidden = false;
    const r = svg.parentElement.getBoundingClientRect();
    box.style.left = Math.min(Math.max(e.clientX - r.left, 60), r.width - 60) + 'px';
    box.style.top = e.clientY - r.top - 12 + 'px';
  });
  svg.addEventListener('pointerleave', () => { box.hidden = true; });
}

// Panorama from the panel: skyline silhouette with the sun's path across it.
export function drawSky(host, horizon, setup, lat, lon) {
  const W = 400, H = 196, B = 172, T = 8, span = setup.backed ? 90 : 180;
  const x = rel => W / 2 + rel / span * W / 2, y = alt => B - alt / 82 * (B - T);
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Skyline seen from the panel with the sun’s path in June, September and December' });
  svg.append(el('rect', { x: 0, y: 0, width: W, height: B, class: 'sky' }));
  if (setup.overhang != null) {
    let d = `M0 0`;
    for (let r = -90; r <= 90; r += 3) {
      const a = Math.atan(Math.tan(setup.overhang * Math.PI / 180) * Math.max(0, Math.cos(r * Math.PI / 180))) * 180 / Math.PI;
      d += `L${x(r)} ${Math.max(0, y(a))}`;
    }
    svg.append(el('path', { d: d + `L${W} 0Z`, class: 'overhang' }));
  }
  let d = `M0 ${B}`;
  for (let r = -span; r <= span; r += AZ_STEP) {
    const b = Math.round((((setup.facing + r) % 360) + 360) % 360 / AZ_STEP) % AZ_BINS;
    d += `L${x(r).toFixed(1)} ${Math.max(0, y(horizon[b])).toFixed(1)}`;
  }
  svg.append(el('path', { d: d + `L${W} ${B}Z`, class: 'skyline' }));
  for (const [name, date] of [['Dec', '2025-12-21'], ['Sep', '2025-09-22'], ['Jun', '2025-06-21']]) {
    const t0 = Date.parse(date + 'T00:00Z') - 12 * 36e5; let path = '', prev = null, top = null;
    for (let m = 0; m < 1440; m += 5) {
      const ms = t0 + m * 6e4, p = sunPosition(ms, lat, lon);
      if (p.alt < 0) { prev = null; continue; }
      const rel = angleDiff(p.az, setup.facing);
      if (Math.abs(rel) > span) { prev = null; continue; }
      path += `${prev != null && Math.abs(rel - prev) < 90 ? 'L' : 'M'}${x(rel).toFixed(1)} ${y(p.alt).toFixed(1)}`;
      prev = rel;
      if (!top || p.alt > top.alt) top = { alt: p.alt, rel };
      const loc = new Date(ms + nzOffset(ms) * 36e5);
      if (loc.getUTCMinutes() === 0 && loc.getUTCHours() % 3 === 0) {
        const h = loc.getUTCHours(), lab = `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;
        svg.append(el('circle', { cx: x(rel), cy: y(p.alt), r: 3.5, class: 'sun', 'data-tip': `21 ${name}, ${lab}` }));
      }
    }
    if (path) svg.insertBefore(el('path', { d: path, class: 'path' }), svg.querySelector('.sun'));
    if (top) svg.append(el('text', { x: Math.min(W - 16, Math.max(16, x(top.rel))), y: y(top.alt) - 7, class: 'lab halo' }, name));
  }
  for (const r of [-span, -span / 2, 0, span / 2, span]) {
    const t = el('text', { x: x(r) + (r === -span ? 2 : r === span ? -2 : 0), y: H - 8, class: 'lab' }, compass(setup.facing + r).replace(/^./, c => c.toUpperCase()));
    t.style.textAnchor = r === -span ? 'start' : r === span ? 'end' : 'middle'; // set in code so a strict CSP allows it
    svg.append(t);
  }
  const box = document.createElement('div'); box.className = 'tip'; box.hidden = true;
  tip(svg, box); host.replaceChildren(svg, box);
}

export function drawMonths(host, months) {
  const W = 400, H = 150, B = 126, T = 20, max = Math.max(...months, 1), step = W / 12;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Expected output by month in kilowatt-hours' });
  const hi = months.indexOf(Math.max(...months)), lo = months.indexOf(Math.min(...months));
  months.forEach((v, i) => {
    const h = Math.max(v / max * (B - T), 1), x = i * step + 5, w = step - 10, r = Math.min(4, h);
    svg.append(el('path', { d: `M${x} ${B}v${-(h - r)}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - r}z`, class: 'bar-mark' }));
    if (i === hi || i === lo) svg.append(el('text', { x: x + w / 2, y: B - h - 6, class: 'lab strong' }, Math.round(v)));
    svg.append(el('text', { x: x + w / 2, y: H - 8, class: 'lab' }, MONTHS[i]));
    svg.append(el('rect', { x: i * step, y: 0, width: step, height: H, fill: 'transparent', 'data-tip': `${MONTHS[i]}: ${Math.round(v)} kWh` }));
  });
  svg.append(el('line', { x1: 0, x2: W, y1: B, y2: B, class: 'base' }));
  const box = document.createElement('div'); box.className = 'tip'; box.hidden = true;
  tip(svg, box); host.replaceChildren(svg, box);
}
