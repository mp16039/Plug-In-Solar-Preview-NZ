import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as S from '../js/solar.js';
import * as G from '../js/game.js';
const W = S.prepareWeather(JSON.parse(readFileSync(new URL('../data/auckland-sun.json', import.meta.url))), -36.85, 174.76);
const kit = { panelW: 880, inverterW: 800 };
const out = (facing, tilt) => S.simulate(W, S.flatHorizon(), { facing, tilt, backed: false, overhang: null }, kit).annual;
test('sun score runs from 0 to 100 and ranks spots sensibly', () => {
  const s = (f, t) => G.sunScore(W, '800', kit, out(f, t));
  assert.equal(s(0, 35), 100);
  assert.ok(s(0, 90) > s(90, 90) && s(90, 90) > s(180, 90), 'north, east, south');
  assert.equal(G.sunScore(W, '800', kit, 0), 0);
  assert.deepEqual([0, 24, 25, 50, 75, 100].map(v => G.levelOf(v).rank), [0, 0, 1, 2, 3, 3]);
});
test('net zero share is output over yearly use', () => assert.ok(Math.abs(G.netZeroShare(657, 18) - 0.1) < 1e-9));
test('a blocked spot earns no placement ticks', () => {
  const d = G.checklistDone({ bad: true, triedBest: true, blocked: 0, setPower: false, score: 90 });
  assert.ok(Object.values(d).every(v => !v));
});
