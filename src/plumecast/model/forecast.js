import { toLocal, toPlumeAxes } from './geo.js';
import { findAveragePeak, findPeak, solvePlume } from './plume.js';
import { isStable } from './stability.js';
import { POLLUTANTS } from './standards.js';

// Turns hourly weather into the answers people ask for: how bad is each hour,
// when is the best time to do dirty work, and who needs a warning.

const LIGHT_WIND = 2;
/** Share of the limit at which a school, hospital or home gets a warning. */
export const WARN_SHARE = 0.5;
/** In still air direction is uncertain, so nearby places are watched too. */
const WATCH_RADIUS_M = 2000;

/** Rate one hour from the predicted peak and the state of the air. */
export function rateHour({ share, cls, windSpeed10, breakup }) {
  const stagnant = isStable(cls) && windSpeed10 < LIGHT_WIND;
  // The deciding reason comes first, since that is the one people see.
  const reasons = [];
  if (share >= 1) reasons.push('Smoke at the ground would be above the limit level');
  if (stagnant) reasons.push('The air is still and layered, so smoke can linger');
  if (share >= 0.5 && share < 1) reasons.push('Smoke at the ground would pass half the limit level');
  if (stagnant) {
    /* already said */
  } else if (isStable(cls)) reasons.push('Night air spreads smoke slowly');
  else if (windSpeed10 < LIGHT_WIND) reasons.push('Very little wind to carry smoke away');
  if (breakup) reasons.push('Morning sun can pull overnight smoke down to the ground');
  const level =
    share >= 1 || stagnant ? 'avoid' : share >= 0.5 || isStable(cls) || breakup || windSpeed10 < LIGHT_WIND ? 'fair' : 'good';
  if (level === 'good') reasons.push('Wind and mixing spread the smoke out well');
  const score =
    share + (stagnant ? 1 : isStable(cls) ? 0.3 : 0) + (breakup ? 0.4 : 0) + (windSpeed10 < LIGHT_WIND ? 0.2 : 0);
  return { level, reasons, score, stagnant };
}

/** First two sunlit hours after a layered night, when trapped smoke mixes down. */
export function isMorningBreakup(hours, index) {
  if (!hours[index]?.isDay) return false;
  for (let back = 1; back <= 2; back += 1) {
    const before = hours[index - back];
    if (before && !before.isDay) return isStable(before.cls);
  }
  return false;
}

/**
 * Solve every hour for a chimney.
 * @returns {Array<object>} weather plus plume, peak, share of limit and rating
 */
export function solveHours(stack, weatherHours, pollutantId, terrainAt = null) {
  const rate = stack.emissions[pollutantId] || 0;
  const { limit } = POLLUTANTS[pollutantId];
  const hours = weatherHours.map((met) => {
    const plume = solvePlume(stack, met);
    const peak = findPeak(plume, terrainAt);
    const level = peak.unit * rate;
    return { ...met, cls: plume.cls, plume, peak, level, share: level / limit };
  });
  hours.forEach((hour, index) => {
    hour.breakup = isMorningBreakup(hours, index);
    hour.rating = rateHour(hour);
  });
  return hours;
}

/**
 * Quietest run of `length` hours, or null when every run has an "avoid" hour.
 * With `leastBad`, "avoid" hours are allowed, so there is always an answer.
 */
export function bestWindow(hours, length = 3, { leastBad = false } = {}) {
  let best = null;
  for (let start = 0; start + length <= hours.length; start += 1) {
    const run = hours.slice(start, start + length);
    if (!leastBad && run.some((hour) => hour.rating.level === 'avoid')) continue;
    const score = run.reduce((sum, hour) => sum + hour.rating.score, 0) / length;
    // Equal scores: prefer the hours with more moving, deeper air.
    const venting = run.reduce((sum, hour) => sum + hour.windSpeed10 * (hour.mixingHeight || 0), 0);
    if (!best || score < best.score - 1e-6 || (Math.abs(score - best.score) <= 1e-6 && venting > best.venting))
      best = { start, end: start + length - 1, score, venting };
  }
  return best;
}

/** Runs of consecutive "avoid" hours. */
export function avoidWindows(hours) {
  const windows = [];
  hours.forEach((hour, index) => {
    if (hour.rating.level !== 'avoid') return;
    const last = windows.at(-1);
    if (last && last.end === index - 1) last.end = index;
    else windows.push({ start: index, end: index });
  });
  return windows;
}

/** Check the next 24 hours against the national standard at the worst spot. */
export function standardCheck(stack, hours, pollutantId, terrainAt = null) {
  const pollutant = POLLUTANTS[pollutantId];
  const rate = stack.emissions[pollutantId] || 0;
  const background = stack.background?.[pollutantId] || 0;
  let worst;
  if (pollutant.hours === 1) {
    worst = hours.reduce((a, b) => (b.peak.unit > a.unit ? b.peak : a), { unit: 0, east: 0, north: 0, distance: 0 });
  } else {
    worst = findAveragePeak(hours.slice(0, pollutant.hours).map((hour) => hour.plume), terrainAt);
  }
  const added = worst.unit * rate;
  const total = added + background;
  return { added, background, total, limit: pollutant.limit, share: total / pollutant.limit, within: total <= pollutant.limit, spot: worst };
}

/**
 * Hours when a school, hospital or housing area is likely to be affected.
 * @param {Array<{id, name, kind, lon, lat, terrain?:number}>} places
 * @returns {Array<object>} one entry per place and run of hours, worst first
 */
export function placeWarnings(stack, hours, pollutantId, places) {
  const rate = stack.emissions[pollutantId] || 0;
  const { limit } = POLLUTANTS[pollutantId];
  const warnings = [];
  for (const place of places) {
    const { east, north } = toLocal(stack, place.lon, place.lat);
    const distance = Math.hypot(east, north);
    let open = null;
    hours.forEach((hour, index) => {
      const level = hour.plume.unitAt(east, north, place.terrain || 0) * rate;
      const share = level / limit;
      const axes = toPlumeAxes(east, north, hour.windFrom);
      const downwind = axes.x > 0 && Math.abs(axes.y) <= axes.x;
      const kind =
        share >= WARN_SHARE
          ? 'smoke'
          : hour.rating.stagnant && distance <= WATCH_RADIUS_M && downwind
            ? 'still-air'
            : null;
      if (!kind) return;
      if (open && open.end === index - 1 && open.kind === kind) {
        open.end = index;
        if (share > open.share) Object.assign(open, { share, level, peakIndex: index });
      } else {
        open = { place, distance, kind, start: index, end: index, share, level, peakIndex: index };
        warnings.push(open);
      }
    });
  }
  const severity = (w) => (w.kind === 'smoke' ? 1 + w.share : w.share);
  return warnings.sort((a, b) => severity(b) - severity(a) || a.distance - b.distance);
}
