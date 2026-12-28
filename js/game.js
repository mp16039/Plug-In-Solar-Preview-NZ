// The net zero layer. Every number here comes from the solar engine.
import { simulate, flatHorizon } from './solar.js';

const best = new WeakMap(); // one set of scores per area's sunlight
// Sun score: output as a percentage of an open, north-facing 35 degree panel in the same area.
export function sunScore(weather, kitId, kit, annual) {
  if (!best.has(weather)) best.set(weather, new Map());
  const mine = best.get(weather);
  if (!mine.has(kitId)) mine.set(kitId, simulate(weather, flatHorizon(), { facing: 0, tilt: 35, backed: false, overhang: null }, kit).annual);
  return Math.max(0, Math.min(100, Math.round(annual / mine.get(kitId) * 100)));
}
export const LEVELS = [[75, 'Sun magnet'], [50, 'Good spot'], [25, 'Some sun'], [0, 'Shady spot']];
export const levelOf = score => { const i = LEVELS.findIndex(l => score >= l[0]); return { rank: 3 - i, name: LEVELS[i][1] }; };

// Yearly output against yearly household use.
export const netZeroShare = (kwh, dailyUse) => kwh / (dailyUse * 365);

export const CHECKLIST = [
  ['place', 'Place your panel'], ['angle', 'Find the best angle'],
  ['shade', 'Keep shade under 10%'], ['power', 'Enter power usage'], ['score', 'Reach a sun score of 60'],
];
export const checklistDone = ({ bad, triedBest, blocked, setPower, score }) => ({
  place: !bad, angle: !bad && triedBest, shade: !bad && blocked < 0.1, power: setPower, score: !bad && score >= 60,
});
export function nextMove({ bad, triedBest, blocked, setPower, pattern, score }) {
  if (bad) return 'Move the panel to an open spot.';
  if (!triedBest) return 'Press “Find the best angle” to see what this spot can do.';
  if (blocked >= 0.1) return 'Shade is costing you. Try a higher spot, or a side with a clearer view.';
  if (score < 60) return 'This side misses a lot of sun. Try one that faces closer to north.';
  if (!setPower) return 'If you know how much power this building uses, enter it under “Net zero meter”.';
  if (pattern === 'out') return 'Set the dishwasher or washing machine to run around midday to use more of your own power.';
  return 'You’ve got the most out of this spot. Copy the link to keep it.';
}
