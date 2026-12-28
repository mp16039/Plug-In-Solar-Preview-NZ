// Measured Auckland output against the engine, using sunlight from the same years.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as S from '../js/solar.js';
const read = f => JSON.parse(readFileSync(new URL('./data/' + f, import.meta.url)));
const M = read('measured.json'), wx = y => S.prepareWeather(read(`w${y}.json`), -36.85, 174.76);
const run = (w, facing, tilt, panelW, inverterW) => S.simulate(w, S.flatHorizon(), { facing, tilt, backed: false, overhang: null }, { panelW, inverterW });
const pct = (a, b) => ((a / b - 1) * 100).toFixed(1) + '%';

test('Zero Energy House 2013: year within 6%, months within 20%', () => {
  const z = M.zeroEnergyHouse, total = z.months.reduce((a, b) => a + b, 0);
  const r = run(wx(2013), z.facing, z.assumedTilt, z.panelW, z.assumedInverterW);
  const months = r.months.map((v, i) => pct(v, z.months[i]));
  console.log('ZEH measured', total, 'engine', Math.round(r.annual), pct(r.annual, total), months.join(' '));
  assert.ok(Math.abs(r.annual / total - 1) < 0.06);
  r.months.forEach((v, i) => assert.ok(Math.abs(v / z.months[i] - 1) < 0.2, `month ${i + 1}: ${months[i]}`));
});
test('four homes fall between a west roof and slightly above an ideal north roof', () => {
  const ws = [2017, 2018].map(wx), avg = (f, h) => ws.reduce((a, w) => a + run(w, f, 25, h.panelW, h.inverterW).annual, 0) / ws.length;
  for (const h of M.homes.systems) {
    const north = avg(0, h), west = avg(270, h);
    console.log(h.name, 'measured', h.kwh, 'engine west to north', Math.round(west), Math.round(north), 'vs north', pct(h.kwh, north));
    assert.ok(h.kwh > west * 0.95 && h.kwh < north * 1.05, h.name);
  }
});
test('Berlin test rig: upright panels lose the right share against 35 degree ones', () => {
  const b = M.berlinUpright, w = {}, sum = { m35: 0, m90: 0, e35: 0, e90: 0 };
  for (const y of [2023, 2024]) w[y] = S.prepareWeather(read(`berlin${y}.json`), b.lat, b.lon, () => 1);
  for (const r of b.months) {
    const at = t => run(w[r.year], 180, t, 1000, 1e6).months[r.month - 1], e35 = at(35), e90 = at(90);
    sum.m35 += r.t35; sum.m90 += r.t90; sum.e35 += e35; sum.e90 += e90;
    const err = e90 / e35 / (r.t90 / r.t35) - 1;
    console.log('Berlin', r.year, r.month, 'ratio measured', (r.t90 / r.t35).toFixed(2), 'engine', (e90 / e35).toFixed(2), (err * 100).toFixed(1) + '%');
    assert.ok(Math.abs(err) < 0.05);
  }
  const all = sum.e90 / sum.e35 / (sum.m90 / sum.m35) - 1;
  console.log('Berlin all months', (all * 100).toFixed(1) + '%');
  assert.ok(Math.abs(all) < 0.04);
});
