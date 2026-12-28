import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bearing, compassWord, fromPlumeAxes, toLocal, toLonLat, toPlumeAxes } from './model/geo.js';
import { stabilityClass, windAtHeight } from './model/stability.js';
import { plumeRise, stackFluxes } from './model/plumeRise.js';
import { dispersionCurves, gaussianPlume } from './model/dispersion.js';
import { concentrationRaster, findAveragePeak, findPeak, KG_H_TO_UG_S, solvePlume } from './model/plume.js';
import { cpcbStackHeight } from './model/standards.js';
import { heightCheck, screeningPeak } from './model/stackHeight.js';
import { buildingHeight, downwashBuildings } from './model/downwash.js';
import { avoidWindows, bestWindow, placeWarnings, solveHours, standardCheck } from './model/forecast.js';
import { rankSources } from './model/sourceFinder.js';
import { sensitivityCurve, stabilityStudy } from './model/sensitivity.js';
import { normalizeWeather, normalizeWindGrid, windGridPoints } from './data/weather.js';
import { decodeTerrarium } from './data/terrain.js';
import { parseBuildings, parsePlaces, placeTiles } from './data/surroundings.js';
import { EXAMPLE_STACKS } from './data/examples.js';
import { validateStack } from './data/stacks.js';
import { geometryContains } from '../agriculture/data/geography/boundaries.js';

const near = (actual, expected, tolerance, message) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message || ''} expected ${expected} ± ${tolerance}, got ${actual}`);
const relative = (actual, expected, share, message) => near(actual, expected, Math.abs(expected) * share, message);

const stack = {
  id: 's', name: 'Test', lon: 80.27, lat: 13.17, height: 60, diameter: 2, gasTempC: 180, exitVelocity: 12,
  surface: 'rural', emissions: { so2: 40 },
};
const day = { windSpeed10: 4, windFrom: 45, temperatureC: 30, cloud: 20, radiation: 600, isDay: true, mixingHeight: 1200 };
const night = { windSpeed10: 1.4, windFrom: 45, temperatureC: 24, cloud: 10, radiation: 0, isDay: false, mixingHeight: 60 };

// ── Standard Gaussian plume cases ─────────────────────────────────────────

test('plume equation matches a hand calculation', () => {
  // Q=10 g/s, u=5 m/s, sigma y=80 m, sigma z=40 m, H=50 m, ground, centreline:
  // C = Q/(pi u sy sz) exp(-H^2 / 2 sz^2) = 9.108e-5 g/m3
  relative(gaussianPlume({ q: 10, u: 5, sigmaY: 80, sigmaZ: 40, H: 50 }), 9.108e-5, 1e-3);
  // One sigma off the centreline falls by exp(-1/2).
  const ratio =
    gaussianPlume({ q: 10, u: 5, sigmaY: 80, sigmaZ: 40, y: 80, H: 50 }) / gaussianPlume({ q: 10, u: 5, sigmaY: 80, sigmaZ: 40, H: 50 });
  near(ratio, Math.exp(-0.5), 1e-9);
});

test('smoke is conserved: flux through any crosswind slice equals the emission', () => {
  const flux = ({ sigmaY, sigmaZ, H, lid, top }) => {
    const u = 4;
    let total = 0;
    const dy = sigmaY / 8;
    const dz = top / 400;
    for (let y = -6 * sigmaY; y <= 6 * sigmaY; y += dy)
      for (let z = dz / 2; z < top; z += dz) total += gaussianPlume({ q: 1, u, sigmaY, sigmaZ, y, z, H, lid }) * u * dy * dz;
    return total;
  };
  relative(flux({ sigmaY: 80, sigmaZ: 40, H: 60, top: 400 }), 1, 0.01, 'open sky');
  relative(flux({ sigmaY: 80, sigmaZ: 150, H: 100, lid: 300, top: 300 }), 1, 0.01, 'under a mixing lid');
  relative(flux({ sigmaY: 80, sigmaZ: 700, H: 100, lid: 300, top: 300 }), 1, 0.01, 'fully mixed layer');
});

test('Briggs curves give the published spread at 1 km in neutral air', () => {
  const [sy, sz] = dispersionCurves('D', 'rural');
  relative(sy(1000), 80 / Math.sqrt(1.1), 1e-9);
  relative(sz(1000), 60 / Math.sqrt(2.5), 1e-9);
});

test('buoyancy and momentum flux match a hand calculation', () => {
  // d=2.5 m, v=25 m/s, Ts=450 K, Ta=293 K -> Fb=133.65 m4/s3, Fm=635.85 m4/s2
  const flux = stackFluxes({ diameter: 2.5, exitVelocity: 25, gasTempC: 176.85 }, 19.85);
  near(flux.buoyancy, 133.65, 0.05);
  near(flux.momentum, 635.85, 0.05);
});

test('Briggs final rise matches a hand calculation for neutral and stable air', () => {
  const s = { height: 100, diameter: 2.5, exitVelocity: 25, gasTempC: 176.85 };
  // Neutral, Fb>=55: 38.71 * 133.65^0.6 / 5 = 146.0 m
  near(plumeRise(s, { us: 5, ambientC: 19.85, cls: 'D' }).finalRise, (38.71 * 133.65 ** 0.6) / 5, 0.1);
  // Class F: s = g*0.035/293; 2.6 (Fb/(u s))^(1/3)
  const stabilityS = (9.80665 * 0.035) / 293;
  near(plumeRise(s, { us: 3, ambientC: 19.85, cls: 'F' }).finalRise, 2.6 * (133.65 / (3 * stabilityS)) ** (1 / 3), 0.1);
  // The plume climbs gradually and never overshoots its final height.
  const rise = plumeRise(s, { us: 5, ambientC: 19.85, cls: 'D' });
  assert.ok(rise.riseAt(100) < rise.riseAt(500));
  near(rise.riseAt(5000), rise.finalRise, 1e-9);
});

test('peak follows the textbook solution when both spreads grow with distance', () => {
  // No rise and class A spread: C_max = 2Q/(pi e u H^2) * (sz/sy), at sz = H/sqrt2
  const cold = { height: 60, diameter: 0.5, gasTempC: 30, exitVelocity: 7.5, emissions: {} };
  const met = { ...day, cls: 'A', windSpeed10: 3, mixingHeight: Infinity };
  const plume = solvePlume(cold, met);
  const H = plume.rise.effectiveHeight;
  const peak = findPeak(plume);
  const { sigmaY, sigmaZ } = plume.spreadAt(peak.distance);
  relative(sigmaZ, H / Math.SQRT2, 0.06);
  relative(peak.unit, ((2 * KG_H_TO_UG_S) / (Math.PI * Math.E * plume.us * H * H)) * (sigmaZ / sigmaY), 0.03);
});

// ── Weather and direction ─────────────────────────────────────────────────

test('stability follows the Pasquill table', () => {
  const at = (windSpeed10, radiation, cloud, isDay) => stabilityClass({ windSpeed10, radiation, cloud, isDay });
  assert.equal(at(1.5, 950, 0, true), 'A');
  assert.equal(at(4, 600, 0, true), 'C');
  assert.equal(at(7, 950, 0, true), 'C');
  assert.equal(at(4, 100, 90, true), 'D');
  assert.equal(at(1.5, 0, 10, false), 'F');
  assert.equal(at(2.5, 0, 80, false), 'E');
  assert.equal(at(4, 0, 10, false), 'E');
  assert.equal(at(6, 0, 10, false), 'D');
  assert.ok(windAtHeight(3, 100, 'F') > windAtHeight(3, 100, 'A'));
  assert.equal(windAtHeight(0.2, 10, 'D'), 1, 'calm wind is floored');
});

test('smoke travels away from where the wind comes from', () => {
  const north = solvePlume(stack, { ...day, windFrom: 0 });
  assert.ok(north.unitAt(0, -2000) > 0, 'north wind carries smoke south');
  assert.equal(north.unitAt(0, 2000), 0);
  const west = solvePlume(stack, { ...day, windFrom: 270 });
  assert.ok(west.unitAt(2000, 0) > 0, 'west wind carries smoke east');
  const p = fromPlumeAxes(1500, 200, 63);
  const back = toPlumeAxes(p.east, p.north, 63);
  near(back.x, 1500, 1e-6);
  near(back.y, 200, 1e-6);
  const here = toLonLat(stack, 3000, -1200);
  const local = toLocal(stack, here.lon, here.lat);
  near(local.east, 3000, 1e-6);
  near(local.north, -1200, 1e-6);
  assert.equal(compassWord(bearing(stack, toLonLat(stack, 1000, 1000))), 'north-east');
});

test('raised ground sees more smoke, and never less than flat ground', () => {
  const plume = solvePlume(stack, night);
  assert.ok(plume.unitConcentration(3000, 0, 50) > plume.unitConcentration(3000, 0, 0));
  assert.equal(plume.unitConcentration(3000, 0, -20), plume.unitConcentration(3000, 0, 0));
});

test('raster, ring search and centreline search agree on the worst spot', () => {
  const plume = solvePlume(stack, day);
  const peak = findPeak(plume);
  const raster = concentrationRaster([plume], 400);
  relative(raster.reduce((a, b) => Math.max(a, b), 0), peak.unit, 0.03, 'raster');
  relative(findAveragePeak([plume]).unit, peak.unit, 0.05, 'ring');
});

// ── Decisions ─────────────────────────────────────────────────────────────

test('CPCB guideline height', () => {
  relative(cpcbStackHeight({ so2: 100 }).height, 14 * 100 ** 0.3, 1e-9); // 55.7 m
  relative(cpcbStackHeight({ pm10: 50 }).height, 74 * 0.05 ** 0.27, 1e-9);
  assert.equal(cpcbStackHeight({ so2: 1 }).height, 30);
  assert.equal(cpcbStackHeight({ no2: 500 }).basis, 'minimum');
});

test('taller chimneys lower the worst case, and the check finds the first safe height', () => {
  assert.ok(screeningPeak({ ...stack, height: 120 }).unit < screeningPeak({ ...stack, height: 40 }).unit);
  const check = heightCheck({ ...stack, emissions: { so2: 400 } }, 'so2');
  const index = check.curve.findIndex((p) => p.height === check.needed);
  assert.ok(check.curve[index].level <= check.limit);
  assert.ok(index === 0 || check.curve[index - 1].level > check.limit);
  assert.equal(heightCheck({ ...stack, emissions: { so2: 40 }, background: { so2: 500 } }, 'so2').needed, null);
});

test('downwash flags only buildings that are both close and tall enough', () => {
  const near40 = { height: 40, width: 50, distance: 100 };
  assert.equal(downwashBuildings(60, [near40]).length, 1); // needs 100 m
  assert.equal(downwashBuildings(120, [near40]).length, 0);
  assert.equal(downwashBuildings(60, [{ ...near40, distance: 400 }]).length, 0); // reach 200 m
  assert.deepEqual(buildingHeight({ 'building:levels': '4' }), { height: 12, assumed: false });
  assert.equal(buildingHeight({}).assumed, true);
});

const forecast = [
  ...Array.from({ length: 6 }, () => ({ ...night })),
  ...Array.from({ length: 2 }, () => ({ ...day, radiation: 120 })),
  ...Array.from({ length: 10 }, () => ({ ...day })),
  ...Array.from({ length: 6 }, () => ({ ...night, windSpeed10: 3.5 })),
];

test('still nights are avoided and the best window is in moving daytime air', () => {
  const hours = solveHours(stack, forecast, 'so2');
  assert.equal(hours[0].rating.level, 'avoid');
  assert.ok(hours[6].breakup && hours[7].breakup && !hours[8].breakup);
  const best = bestWindow(hours);
  assert.ok(best.start >= 8 && best.end <= 17, `window ${best.start}-${best.end}`);
  assert.deepEqual(avoidWindows(hours)[0], { start: 0, end: 5 });
});

test('the 24-hour check adds background and compares with the standard', () => {
  const hours = solveHours(stack, forecast, 'so2');
  const clean = standardCheck(stack, hours, 'so2');
  const dirty = standardCheck({ ...stack, background: { so2: 79.9 } }, hours, 'so2');
  relative(dirty.total, clean.added + 79.9, 1e-9);
  assert.equal(dirty.within, dirty.total <= 80);
  assert.ok(clean.added <= Math.max(...hours.map((h) => h.level)) * 1.05, 'a daily mean cannot beat the worst hour');
});

test('places downwind are warned and places upwind are not', () => {
  const dirty = { ...stack, height: 20, emissions: { so2: 300 } };
  const hours = solveHours(dirty, forecast, 'so2');
  const downwind = toLonLat(stack, -900, -900); // wind from north-east
  const upwind = toLonLat(stack, 900, 900);
  const warnings = placeWarnings(dirty, hours, 'so2', [
    { id: 'a', name: 'Down School', kind: 'school', ...downwind },
    { id: 'b', name: 'Up School', kind: 'school', ...upwind },
  ]);
  assert.ok(warnings.length > 0);
  assert.ok(warnings.every((w) => w.place.id === 'a'));
});

test('source finder points at the upwind chimney', () => {
  const upwind = { ...stack, id: 'up' };
  const aside = { ...stack, id: 'side', ...toLonLat(stack, 4000, -4000) };
  const point = toLonLat(stack, -2000, -2000);
  const ranked = rankSources([aside, upwind], [day], point, 'so2');
  assert.equal(ranked[0].stack.id, 'up');
  assert.ok(ranked[0].share > 0.95);
  const nobody = rankSources([upwind], [day], toLonLat(stack, 4000, 4000), 'so2');
  assert.equal(nobody[0].share, 0);
});

test('sensitivity curves respond in the expected direction', () => {
  const height = sensitivityCurve(stack, day, 'so2', 'height');
  assert.ok(height[0].level > height.at(-1).level);
  const speed = sensitivityCurve(stack, day, 'so2', 'exitVelocity');
  assert.ok(speed[0].level > speed.at(-1).level);
  assert.equal(stabilityStudy(stack, day, 'so2').length, 6);
});

// ── Data adapters ─────────────────────────────────────────────────────────

test('weather payloads become hourly model inputs, and gaps are dropped', () => {
  const hours = normalizeWeather({
    hourly: {
      time: ['2026-12-28T05:00', '2026-12-28T06:00'],
      temperature_2m: [24, null], cloud_cover: [10, 10], shortwave_radiation: [0, 0], wind_speed_10m: [1.2, 2],
      wind_direction_10m: [40, 50], boundary_layer_height: [55, 60], is_day: [0, 0],
    },
  });
  assert.equal(hours.length, 1);
  assert.equal(hours[0].time, '2026-12-28T05:00');
  assert.equal(hours[0].isDay, false);
  assert.throws(() => normalizeWeather({ error: true, reason: 'limit' }), /limit/);
});

test('wind grid interpolates between forecast points', () => {
  const points = windGridPoints();
  const payload = points.map(([lon]) => ({
    hourly: { time: ['2026-12-28T05:00'], wind_speed_10m: [5], wind_direction_10m: [270], lon },
  }));
  const grid = normalizeWindGrid(payload);
  const wind = grid.at(78.3, 11.1, '2026-12-28T05:00');
  near(wind.east, 5, 1e-6, 'west wind blows east');
  near(wind.north, 0, 1e-6);
  assert.equal(grid.at(78.3, 11.1, '2030-01-01T00:00'), null);
});

test('elevation tiles decode to metres', () => {
  near(decodeTerrarium(128, 10, 128), 10.5, 1e-9);
  assert.equal(decodeTerrarium(127, 255, 0), 0, 'sea floor is treated as sea level');
});

test('OpenStreetMap elements become places and buildings', () => {
  const places = parsePlaces({
    elements: [
      { type: 'node', id: 1, lat: 13.1, lon: 80.2, tags: { amenity: 'school', name: 'Govt School' } },
      { type: 'way', id: 2, center: { lat: 13.2, lon: 80.2 }, tags: { amenity: 'hospital' } },
      { type: 'node', id: 3, lat: 13.2, lon: 80.3, tags: { place: 'suburb', name: 'Manali' } },
      { type: 'node', id: 4, lat: 13.2, lon: 80.3, tags: { shop: 'yes' } },
    ],
  });
  assert.deepEqual(places.map((p) => p.kind), ['school', 'hospital', 'homes']);
  assert.equal(places[1].name, 'Unnamed hospital');
  const ring = [[0, 0], [40, 0], [40, 30], [0, 30], [0, 0]].map(([e, n]) => {
    const p = toLonLat(stack, 100 + e, n);
    return { lon: p.lon, lat: p.lat };
  });
  const [building] = parseBuildings({ elements: [{ type: 'way', id: 9, geometry: ring, tags: { height: '25 m' } }] }, stack);
  assert.equal(building.height, 25);
  near(building.width, 50, 0.5);
  near(building.distance, 100, 0.5);
});

test('every example chimney is valid and stands inside Tamil Nadu', () => {
  const states = JSON.parse(readFileSync(new URL('../../public/agrieye/geo/india-states.json', import.meta.url), 'utf8'));
  const tamilNadu = states.features.find((f) => f.properties.id === 'tamil-nadu');
  for (const example of EXAMPLE_STACKS) {
    assert.deepEqual(validateStack(example), {}, example.name);
    assert.ok(geometryContains(tamilNadu.geometry, [example.lon, example.lat]), example.name);
  }
  assert.ok(validateStack({ ...stack, height: -4 }).height);
  assert.ok(validateStack({ ...stack, emissions: {} }).emissions);
});

test('place lookup reads every tile a 10 km circle can touch', () => {
  assert.deepEqual(placeTiles({ lon: 78.5, lat: 10.5 }), ['78_10']);
  assert.deepEqual(placeTiles({ lon: 78.02, lat: 9.98 }).sort(), ['77_10', '77_9', '78_10', '78_9']);
});

test('the saved places snapshot is complete and credited', () => {
  const read = (name) => JSON.parse(readFileSync(new URL(`../../public/plumecast/places/${name}.json`, import.meta.url), 'utf8'));
  const index = read('index');
  assert.match(index.attribution, /OpenStreetMap/);
  assert.match(index.license, /ODbL/);
  const rows = index.tiles.flatMap(read);
  assert.equal(rows.length, index.places);
  assert.equal(new Set(rows.map(([id]) => id)).size, rows.length, 'no duplicates');
  assert.ok(rows.every(([, kind, lon, lat, name]) => ['school', 'hospital', 'homes'].includes(kind) && lon > 76 && lat > 7 && name));
});

test('a chimney with impossible optional values is refused', () => {
  assert.deepEqual(validateStack(stack), {});
  assert.ok(validateStack({ ...stack, background: { so2: -50 } }).background);
  assert.ok(validateStack({ ...stack, nearbyBuilding: -3 }).nearbyBuilding);
  assert.deepEqual(validateStack({ ...stack, background: { so2: 12 }, nearbyBuilding: 20 }), {});
});

test('when every hour is bad there is still a least-bad window', () => {
  const hour = (score) => ({ windSpeed10: 2, mixingHeight: 500, rating: { level: 'avoid', score, reasons: [] } });
  const hours = [3, 3, 1.2, 1.1, 1.3, 3].map(hour);
  assert.equal(bestWindow(hours), null);
  const { start, end } = bestWindow(hours, 3, { leastBad: true });
  assert.deepEqual([start, end], [2, 4]);
});
