// What a number of panels adds up to. Up to 4 panels can share one 800 W plug-in inverter,
// the limit Germany uses (2,000 W of panels, 800 VA out). NZ hasn't set its own. More than that is a wired-in system.
export const PANEL_W = 440, PLUG_MAX = 4, MAX_PANELS = 24;
export function systemOf(n) {
  const plug = n <= PLUG_MAX, panelW = n * PANEL_W;
  return { n, plug, panelW, inverterW: plug ? (n === 1 ? 400 : 800) : panelW,
    cost: plug ? [0, 1100, 1500, 1800, 2100][n] : Math.round((1500 + panelW * 2.2) / 100) * 100 }; // guesses, editable in the app
}
// Panels in a set: size across and down the slope, and how they are arranged.
const LONG = 1.76, SHORT = 1.13, GAP = 0.03;
export function layout(mount, n) {
  const roof = mount === 'roof', rows = roof ? (n <= 4 ? 1 : n <= 14 ? 2 : 3) : 1;
  return { w: roof ? SHORT : LONG, d: roof ? LONG : SHORT, rows, cols: Math.ceil(n / rows) };
}
// Space one panel takes up on the map, seen from above, including the gap to the next.
export function panelSize(mount, tilt) {
  const { w, d } = layout(mount, 1); return { w: w + GAP, deep: Math.max(0.5, d * Math.cos(tilt * Math.PI / 180)) + GAP };
}
// Corners of each panel in metres: [across, forward] from the middle of the set (or from the wall if backed).
export function panelRects(mount, n, tilt, backed) {
  const { w, d, rows, cols } = layout(mount, n), deep = Math.max(0.5, d * Math.cos(tilt * Math.PI / 180)), out = [];
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / cols), inRow = Math.min(cols, n - row * cols), l = (i % cols - inRow / 2) * (w + GAP);
    const f = (backed ? 0 : -rows * (deep + GAP) / 2) + row * (deep + GAP);
    out.push([[l, f], [l + w, f], [l + w, f + deep], [l, f + deep]]);
  }
  return out;
}
