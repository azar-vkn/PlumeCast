import { dispersionCurves, gaussianPlume } from './dispersion.js';
import { fromPlumeAxes, toPlumeAxes } from './geo.js';
import { plumeRise } from './plumeRise.js';
import { isStable, MIN_WIND, stabilityClass, windAtHeight } from './stability.js';

/** Distance PlumeCast models around a chimney (m); the curves' upper limit. */
export const DOMAIN_M = 10_000;
/** Lowest plume height allowed over raised ground (m). */
const MIN_TERRAIN_CLEARANCE = 10;
/** kg/h -> micrograms per second. */
export const KG_H_TO_UG_S = 1e9 / 3600;

/**
 * Solve one hour of weather for one chimney.
 *
 * @param {object} stack height, diameter, gasTempC, exitVelocity, surface
 * @param {object} met windSpeed10, windFrom, temperatureC, cloud, radiation,
 *   isDay, mixingHeight; `cls` overrides the classified stability
 * @returns {object} plume with `unitConcentration(x, y, terrain)` for 1 kg/h
 */
export function solvePlume(stack, met) {
  const surface = stack.surface || 'rural';
  const cls = met.cls || stabilityClass(met);
  const us = windAtHeight(met.windSpeed10, stack.height, cls, surface);
  const rise = plumeRise(stack, { us, ambientC: met.temperatureC, cls });
  const [sigmaYAt, sigmaZAt] = dispersionCurves(cls, surface);

  // Stable night air has no useful lid. By day, a plume forecast to climb past
  // the mixing height is kept just inside it: that errs towards more smoke at
  // the ground, never less.
  const lid =
    isStable(cls) || !Number.isFinite(met.mixingHeight)
      ? Infinity
      : Math.max(met.mixingHeight, rise.effectiveHeight, 50);

  const spreadAt = (x) => {
    const induced = rise.riseAt(x) / 3.5; // spreading caused by the rise itself
    return {
      sigmaY: Math.hypot(sigmaYAt(x), induced),
      sigmaZ: Math.hypot(sigmaZAt(x), induced),
    };
  };
  const heightAt = (x) => rise.releaseHeight + rise.riseAt(x);

  /** Ground-level concentration (ug/m3) per kg/h emitted. */
  function unitConcentration(x, y = 0, terrain = 0) {
    if (x <= 1) return 0;
    const { sigmaY, sigmaZ } = spreadAt(x);
    if (Math.abs(y) > 5 * sigmaY) return 0;
    let H = heightAt(x);
    if (terrain > 0) {
      // Raised ground is closer to the plume. As in ISC3, ground above the
      // chimney top is treated as level with it.
      H = Math.min(H, Math.max(H - Math.min(terrain, stack.height), MIN_TERRAIN_CLEARANCE));
    }
    return gaussianPlume({ q: KG_H_TO_UG_S, u: us, sigmaY, sigmaZ, y, H, lid });
  }

  return {
    cls,
    us,
    windFrom: met.windFrom,
    calm: met.windSpeed10 < MIN_WIND,
    lid,
    rise,
    spreadAt,
    heightAt,
    unitConcentration,
    /** Same, at a point `east`, `north` metres from the chimney. */
    unitAt(east, north, terrain = 0) {
      const { x, y } = toPlumeAxes(east, north, met.windFrom);
      return unitConcentration(x, y, terrain);
    },
  };
}

const SCAN = Array.from({ length: 110 }, (_, i) => 50 * (DOMAIN_M / 50) ** (i / 109));
const LATERAL = [0, 0.6, -0.6, 1.2, -1.2];

/**
 * Highest ground-level concentration and where it falls.
 * @param {(east:number, north:number)=>number} [terrainAt] metres above the
 *   chimney base
 * @returns {{unit:number, distance:number, east:number, north:number}}
 */
export function findPeak(plume, terrainAt = null) {
  let best = { unit: 0, x: 0, y: 0 };
  for (const x of SCAN) {
    const sigmaY = terrainAt ? plume.spreadAt(x).sigmaY : 0;
    for (const offset of terrainAt ? LATERAL : [0]) {
      const y = offset * sigmaY;
      let terrain = 0;
      if (terrainAt) {
        const p = fromPlumeAxes(x, y, plume.windFrom);
        terrain = terrainAt(p.east, p.north);
      }
      const unit = plume.unitConcentration(x, y, terrain);
      if (unit > best.unit) best = { unit, x, y };
    }
  }
  const p = fromPlumeAxes(best.x, best.y, plume.windFrom || 0);
  return { unit: best.unit, distance: Math.hypot(best.x, best.y), east: p.east, north: p.north };
}

/**
 * Average several hours over a ring of receptors around the chimney and return
 * the worst spot. 2.5 degree spacing is finer than the narrowest plume.
 */
export function findAveragePeak(plumes, terrainAt = null) {
  let best = { unit: 0, east: 0, north: 0, distance: 0 };
  if (!plumes.length) return best;
  for (let bearingStep = 0; bearingStep < 144; bearingStep += 1) {
    const angle = (bearingStep * 2.5 * Math.PI) / 180;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    for (let i = 0; i < SCAN.length; i += 3) {
      const r = SCAN[i];
      const east = r * sin;
      const north = r * cos;
      const terrain = terrainAt ? terrainAt(east, north) : 0;
      let sum = 0;
      for (const plume of plumes) sum += plume.unitAt(east, north, terrain);
      const unit = sum / plumes.length;
      if (unit > best.unit) best = { unit, east, north, distance: r };
    }
  }
  return best;
}

/**
 * Fill a square raster (row 0 is the northern edge) with the mean unit
 * concentration of the given hours.
 */
export function concentrationRaster(plumes, size, terrainGrid = null, halfWidth = DOMAIN_M) {
  const out = new Float32Array(size * size);
  const cell = (2 * halfWidth) / size;
  for (let row = 0; row < size; row += 1) {
    const north = halfWidth - (row + 0.5) * cell;
    for (let col = 0; col < size; col += 1) {
      const east = (col + 0.5) * cell - halfWidth;
      const index = row * size + col;
      const terrain = terrainGrid ? terrainGrid[index] : 0;
      let sum = 0;
      for (const plume of plumes) sum += plume.unitAt(east, north, terrain);
      out[index] = sum / plumes.length;
    }
  }
  return out;
}
