import { bearing, compassWord, distanceM, toLocal } from './geo.js';
import { solvePlume } from './plume.js';

// Reverse mode: given a place and an hour when the air was bad, which of the
// listed chimneys was most likely upwind?

/** Forecast wind direction is only good to about 10 degrees, so test a fan. */
const FAN = [-20, -15, -10, -5, 0, 5, 10, 15, 20].map((offset) => ({
  offset,
  weight: Math.exp(-0.5 * (offset / 10) ** 2),
}));
const FAN_TOTAL = FAN.reduce((sum, f) => sum + f.weight, 0);
export const SEARCH_RADIUS_M = 25_000;

/**
 * @param {Array<object>} stacks
 * @param {Array<object>} hours the reported hour and the one before it, since
 *   smoke takes time to arrive
 * @param {{lon:number, lat:number}} point
 * @returns {Array<{stack, level, share, distance, direction}>} likeliest first
 */
export function rankSources(stacks, hours, point, pollutantId) {
  const results = stacks
    .map((stack) => {
      const distance = distanceM(stack, point);
      const rate = stack.emissions[pollutantId] || 0;
      let level = 0;
      if (distance <= SEARCH_RADIUS_M && rate > 0) {
        const { east, north } = toLocal(stack, point.lon, point.lat);
        for (const met of hours) {
          for (const { offset, weight } of FAN) {
            const plume = solvePlume(stack, { ...met, windFrom: met.windFrom + offset });
            level += plume.unitAt(east, north) * rate * weight;
          }
        }
        level /= FAN_TOTAL * hours.length;
      }
      return { stack, level, distance, direction: compassWord(bearing(point, stack)), emits: rate > 0 };
    })
    .filter((r) => r.distance <= SEARCH_RADIUS_M);
  const total = results.reduce((sum, r) => sum + r.level, 0);
  // Below a tenth of a microgram the ranking is noise, not evidence.
  const meaningful = total > 0.1;
  return results
    .map((r) => ({ ...r, share: meaningful ? r.level / total : 0 }))
    .sort((a, b) => b.level - a.level || a.distance - b.distance);
}
