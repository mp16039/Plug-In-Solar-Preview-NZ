// How much of the output a household uses itself, and what that is worth.
// Load shapes are illustrative, not measured NZ profiles.
const OUT = [2,2,2,2,2,3,6,8,5,3,3,3,3,3,3,3,5,9,11,10,8,6,4,3];
const HOME = [2,2,2,2,2,3,5,7,7,6,6,6,7,6,6,6,7,9,10,9,7,6,4,3];
const WORK = [2,2,2,2,2,2,3,5,8,9,10,10,10,10,10,9,8,6,4,3,2,2,2,2]; // open in the day, treated the same every day
const SEASON = [.85,.85,.9,.95,1.08,1.2,1.25,1.15,1.03,.95,.92,.87];
export const SHAPES = { out: OUT, home: HOME, work: WORK, mixed: OUT.map((v, i) => (v + HOME[i]) / 2) };

export function selfUse(hours, dailyKwh, pattern) {
  const shape = SHAPES[pattern], sum = shape.reduce((a, b) => a + b, 0);
  let made = 0, used = 0;
  for (const h of hours) {
    made += h.kwh;
    used += Math.min(h.kwh, dailyKwh * SEASON[h.month] * shape[h.hour] / sum);
  }
  return made ? used / made : 0;
}

// Ranges: weather spread between years plus model uncertainty. Hourly averages
// hide kettle-style spikes, so self-use is trimmed well below the hourly match.
export function money(result, share, { price, buyback, cost }) {
  const kwh = { low: result.worstYear * 0.88, mid: result.annual * 0.96, high: result.bestYear * 1.05 };
  const use = { low: share * 0.6, mid: share * 0.78, high: share * 0.95 };
  const worth = k => kwh[k] * (use[k] * price + (1 - use[k]) * buyback);
  const save = { low: worth('low'), mid: worth('mid'), high: worth('high') };
  const years = v => (v > 0 ? cost / v : Infinity);
  return { kwh, use, save, payback: { low: years(save.high), mid: years(save.mid), high: years(save.low) } };
}
