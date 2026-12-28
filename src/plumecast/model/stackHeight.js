import { findPeak, solvePlume } from './plume.js';
import { POLLUTANTS } from './standards.js';

// How tall should the chimney be? The forecast only covers two days, so the
// height check uses the EPA SCREEN3 worst-case weather table instead: every
// realistic pairing of stability class and wind speed.

const SCREENING_WINDS = {
  A: [1, 1.5, 2, 2.5, 3],
  B: [1, 1.5, 2, 3, 4, 5],
  C: [1, 1.5, 2, 3, 4, 5, 8, 10],
  D: [1, 1.5, 2, 3, 4, 5, 8, 10, 15, 20],
  E: [1, 1.5, 2, 3, 4, 5],
  F: [1, 1.5, 2, 3, 4],
};
/** EPA factor turning a worst single hour into a worst 24-hour average. */
export const HOUR_TO_DAY = 0.4;
const DESIGN_AMBIENT_C = 30;

/** Worst single hour (ug/m3 per kg/h) across the screening weather table. */
export function screeningPeak(stack) {
  let worst = { unit: 0 };
  for (const [cls, winds] of Object.entries(SCREENING_WINDS)) {
    for (const windSpeed10 of winds) {
      const plume = solvePlume(stack, {
        cls,
        windSpeed10,
        windFrom: 0,
        temperatureC: DESIGN_AMBIENT_C,
        mixingHeight: 320 * windSpeed10, // SCREEN3 mechanical mixing height
      });
      const peak = findPeak(plume);
      if (peak.unit > worst.unit) worst = { unit: peak.unit, distance: peak.distance, cls, windSpeed10 };
    }
  }
  return worst;
}

/** Worst-case concentration on the limit's own averaging period. */
export function screeningLevel(stack, pollutantId) {
  const factor = POLLUTANTS[pollutantId].hours === 24 ? HOUR_TO_DAY : 1;
  const worst = screeningPeak(stack);
  return { ...worst, level: worst.unit * (stack.emissions[pollutantId] || 0) * factor };
}

const HEIGHTS = [
  ...Array.from({ length: 19 }, (_, i) => 10 + i * 5), // 10-100 m by 5
  ...Array.from({ length: 20 }, (_, i) => 110 + i * 10), // 110-300 m by 10
];

/**
 * Worst-case level at each candidate height, and the first height that stays
 * within the limit once background pollution is added.
 */
export function heightCheck(stack, pollutantId) {
  const { limit } = POLLUTANTS[pollutantId];
  const background = stack.background?.[pollutantId] || 0;
  const curve = HEIGHTS.map((height) => ({
    height,
    level: background + screeningLevel({ ...stack, height }, pollutantId).level,
  }));
  return {
    limit,
    background,
    curve,
    current: background + screeningLevel(stack, pollutantId).level,
    needed: curve.find((point) => point.level <= limit)?.height ?? null,
    tallest: HEIGHTS.at(-1),
  };
}
