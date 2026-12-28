// Solar engine: sun position, sunlight on a tilted panel, shading and output.
// Pure functions, no browser APIs. Azimuths are degrees clockwise from true north.
const R = Math.PI / 180;
export const AZ_STEP = 2;                 // horizon resolution, degrees
export const AZ_BINS = 360 / AZ_STEP;

export const LOSSES = 0.14;               // wiring, dirt, mismatch, inverter
// Before this factor the model read about 10% above a measured Auckland house and
// 7-17% above EECA's model, but only slightly above the best of four other homes.
// 6% is a judgement between them. See tests/measured.test.js.
export const CALIBRATION = 0.94;
const ALBEDO = 0.2;
const TEMP_COEFF = -0.0035;               // per C above 25
const HEAT = 0.03;                        // cell C above air per W/m2
const SOLAR_CONST = 1361;

export function sunPosition(ms, lat, lon) {
  const n = (ms - Date.UTC(2000, 0, 1, 12)) / 864e5;
  const g = (357.528 + 0.9856003 * n) * R;
  const l = (280.46 + 0.9856474 * n + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * R;
  const e = 23.439 * R;
  const dec = Math.asin(Math.sin(e) * Math.sin(l));
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l));
  const ha = (280.46061837 + 360.98564737 * n + lon) * R - ra;
  const p = lat * R;
  const sinAlt = Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(ha);
  const east = -Math.cos(dec) * Math.sin(ha);
  const north = Math.sin(dec) * Math.cos(p) - Math.cos(dec) * Math.sin(p) * Math.cos(ha);
  return { alt: Math.asin(sinAlt) / R, az: (Math.atan2(east, north) / R + 360) % 360 };
}

export const angleDiff = (a, b) => ((a - b + 540) % 360) - 180;

// New Zealand clock offset in hours: NZDT from last Sunday in September
// to first Sunday in April (both change at 14:00 UTC the day before).
export function nzOffset(ms) {
  const y = new Date(ms).getUTCFullYear();
  const apr1 = new Date(Date.UTC(y, 3, 1)).getUTCDay();
  const endDay = 1 + ((7 - apr1) % 7);
  const sep30 = new Date(Date.UTC(y, 8, 30)).getUTCDay();
  const startDay = 30 - sep30;
  const end = Date.UTC(y, 3, endDay) - 10 * 36e5;
  const start = Date.UTC(y, 8, startDay) - 10 * 36e5;
  return ms >= end && ms < start ? 12 : 13;
}

// Turn the hourly weather file into daylight samples with sun positions.
export function prepareWeather(raw, lat, lon, offsetAt = nzOffset) {
  const t0 = Date.parse(raw.start.replace('Z', ':00Z').replace(':00:00:00', ':00:00'));
  const s = [];
  for (let i = 0; i < raw.dni.length; i++) {
    const dni = raw.dni[i], dhi = raw.dhi[i];
    if (dni <= 0 && dhi <= 0) continue;
    const ms = t0 + i * 36e5;
    const parts = [sunPosition(ms + 9e5, lat, lon), sunPosition(ms + 27e5, lat, lon)];
    const local = new Date(ms + offsetAt(ms) * 36e5);
    const doy = Math.floor((ms - Date.UTC(new Date(ms).getUTCFullYear(), 0, 1)) / 864e5);
    s.push({
      dni, dhi, t: raw.t[i], parts,
      ext: SOLAR_CONST * (1 + 0.033 * Math.cos(2 * Math.PI * doy / 365)),
      year: local.getUTCFullYear(), month: local.getUTCMonth(), hour: local.getUTCHours(),
      utcYear: new Date(ms).getUTCFullYear(),
    });
  }
  return { samples: s, years: raw.years, lat, lon };
}

export function flatHorizon() { return new Float32Array(AZ_BINS); }

const horizonAt = (h, az) => {
  const x = ((az % 360) + 360) % 360 / AZ_STEP, i = Math.floor(x), f = x - i;
  return h[i % AZ_BINS] * (1 - f) + h[(i + 1) % AZ_BINS] * f;
};

// setup: {facing, tilt, backed, overhang: angle in degrees or null}
// backed: a wall, fence or building fills everything behind the panel.
// overhang: steepest view upward (measured straight out) before a roof
// or upper balcony gets in the way.
export function isVisible(az, alt, horizon, setup) {
  if (alt <= 0 || alt <= horizonAt(horizon, az)) return false;
  const rel = angleDiff(az, setup.facing) * R;
  const c = Math.cos(rel);
  if (setup.backed && c <= 0) return false;
  if (setup.overhang != null && c > 0) {
    if (Math.atan2(Math.tan(alt * R), c) / R > setup.overhang) return false;
  }
  return true;
}

const incidence = (az, alt, facing, tilt) =>
  Math.sin(alt * R) * Math.cos(tilt * R) +
  Math.cos(alt * R) * Math.sin(tilt * R) * Math.cos((az - facing) * R);

// Share of the open sky dome's light that reaches the panel (flat, open panel = 1).
export function skyShare(horizon, setup) {
  let sum = 0;
  const dA = 6, dE = 3;
  for (let az = dA / 2; az < 360; az += dA) for (let el = dE / 2; el < 90; el += dE) {
    const c = incidence(az, el, setup.facing, setup.tilt);
    if (c > 0 && isVisible(az, el, horizon, setup)) sum += c * Math.cos(el * R);
  }
  return sum * dA * R * dE * R / Math.PI;
}

// kit: {panelW, inverterW}
export function simulate(weather, horizon, setup, kit, keepHours = false) {
  const { facing, tilt } = setup;
  const sky = skyShare(horizon, setup);
  const openSky = (1 + Math.cos(tilt * R)) / 2;
  const groundShare = (1 - Math.cos(tilt * R)) / 2 * Math.min(1, sky / openSky);
  const byYear = new Map(weather.years.map(y => [y, 0]));
  const byMonth = new Array(12).fill(0);
  const hours = keepHours ? [] : null;
  let poaTotal = 0, beamOpen = 0, beamGot = 0;
  for (const s of weather.samples) {
    const aniso = Math.min(1, s.dni / s.ext);
    let poa = 0;
    for (const p of s.parts) {
      const sinAlt = Math.max(0, Math.sin(p.alt * R));
      const ci = p.alt > 0 ? Math.max(0, incidence(p.az, p.alt, facing, tilt)) : 0;
      const seen = ci > 0 && isVisible(p.az, p.alt, horizon, setup);
      const iam = ci > 0.08 ? Math.max(0, 1 - 0.05 * (1 / ci - 1)) : 0;
      // Hay-Davies: part of the diffuse light comes from around the sun.
      const circ = s.dhi * aniso * Math.min(ci / Math.max(sinAlt, 0.087), 4);
      const direct = (s.dni * ci + circ) * iam;
      beamOpen += direct / 2;
      if (seen) { beamGot += direct / 2; poa += direct / 2; }
      poa += (s.dhi * (1 - aniso) * sky + (s.dni * sinAlt + s.dhi) * ALBEDO * groundShare) / 2;
    }
    poaTotal += poa;
    const cell = s.t + poa * HEAT;
    const w = Math.min(kit.inverterW,
      kit.panelW * poa / 1000 * (1 + TEMP_COEFF * (cell - 25)) * (1 - LOSSES) * CALIBRATION);
    const kwh = w / 1000;
    byYear.set(s.utcYear, byYear.get(s.utcYear) + kwh);
    byMonth[s.month] += kwh;
    if (hours) hours.push({ month: s.month, hour: s.hour, year: s.utcYear, kwh });
  }
  const n = weather.years.length;
  const years = [...byYear.values()];
  return {
    annual: years.reduce((a, b) => a + b, 0) / n,
    worstYear: Math.min(...years), bestYear: Math.max(...years),
    months: byMonth.map(v => v / n),
    poa: poaTotal / n / 1000,
    directBlocked: beamOpen ? 1 - beamGot / beamOpen : 0,
    hours,
  };
}

// Add up several sets of panels that share one inverter. Each part is { r, count }, where r is one panel's
// simulate() result with hours kept and no inverter limit.
export function combine(weather, parts, inverterW) {
  const cap = inverterW / 1000, byYear = new Map(weather.years.map(y => [y, 0])), months = new Array(12).fill(0), first = parts[0].r.hours;
  const hours = first.map((h, i) => {
    let kwh = 0; for (const p of parts) kwh += p.r.hours[i].kwh * p.count;
    kwh = Math.min(cap, kwh); byYear.set(h.year, byYear.get(h.year) + kwh); months[h.month] += kwh;
    return { month: h.month, hour: h.hour, year: h.year, kwh };
  });
  const n = weather.years.length, years = [...byYear.values()];
  return { annual: years.reduce((a, b) => a + b, 0) / n, worstYear: Math.min(...years), bestYear: Math.max(...years), months: months.map(v => v / n), hours };
}

// Try directions and tilts and return the best. Fixed `facing` keeps the wall.
export function optimise(weather, horizonFor, setup, kit, { facings, tilts }) {
  let best = null;
  for (const facing of facings) {
    const horizon = horizonFor(facing);
    for (const tilt of tilts) {
      const r = simulate(weather, horizon, { ...setup, facing, tilt }, kit);
      if (!best || r.annual > best.annual) best = { facing, tilt, annual: r.annual };
    }
  }
  return best;
}
