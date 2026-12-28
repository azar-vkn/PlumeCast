// Atmospheric stability (Pasquill-Gifford classes A-F) and the wind profile.
//
// Daytime uses the EPA solar-radiation form of the Pasquill table, because
// Open-Meteo gives measured-unit radiation rather than "strong/moderate/slight"
// (EPA-454/R-99-005, table 6-7). Night uses Pasquill's cloud-cover columns.

const DAY_TABLE = [
  // [max wind speed at 10 m, classes for radiation >=925, >=675, >=175, <175 W/m2]
  [2, ['A', 'A', 'B', 'D']],
  [3, ['A', 'B', 'C', 'D']],
  [5, ['B', 'B', 'C', 'D']],
  [6, ['C', 'C', 'D', 'D']],
  [Infinity, ['C', 'D', 'D', 'D']],
];

/**
 * @param {{windSpeed10:number, radiation:number, cloud:number, isDay:boolean}} met
 * @returns {'A'|'B'|'C'|'D'|'E'|'F'}
 */
export function stabilityClass({ windSpeed10, radiation, cloud, isDay }) {
  if (isDay) {
    const column = radiation >= 925 ? 0 : radiation >= 675 ? 1 : radiation >= 175 ? 2 : 3;
    return DAY_TABLE.find(([limit]) => windSpeed10 < limit)[1][column];
  }
  const cloudy = cloud >= 50;
  if (windSpeed10 < 3) return cloudy ? 'E' : 'F';
  if (windSpeed10 < 5) return cloudy ? 'D' : 'E';
  return 'D';
}

export const isStable = (cls) => cls === 'E' || cls === 'F';

/** What each class means for someone who has never heard of Pasquill. */
export const STABILITY_WORDS = {
  A: { short: 'Very turbulent', text: 'Strong sun is churning the air, so smoke mixes quickly but can loop down close to the chimney.' },
  B: { short: 'Turbulent', text: 'Sun-warmed air is mixing the smoke well.' },
  C: { short: 'Slightly turbulent', text: 'The air is mixing smoke fairly well.' },
  D: { short: 'Neutral', text: 'Wind or cloud is keeping the air evenly mixed.' },
  E: { short: 'Calm layers', text: 'Night air is settling into layers, so smoke spreads slowly.' },
  F: { short: 'Very still layers', text: 'The air is still and layered. Smoke stays together and travels far.' },
};

// Wind-profile exponents used by the EPA ISC3 model.
const PROFILE = {
  rural: { A: 0.07, B: 0.07, C: 0.1, D: 0.15, E: 0.35, F: 0.55 },
  urban: { A: 0.15, B: 0.15, C: 0.2, D: 0.25, E: 0.3, F: 0.3 },
};

/** Slowest wind a Gaussian plume may use; below it the direction is unreliable. */
export const MIN_WIND = 1;

/** Wind speed at stack top, from the 10 m forecast. */
export function windAtHeight(windSpeed10, height, cls, surface = 'rural') {
  const base = Math.max(windSpeed10, MIN_WIND);
  return base * (Math.max(height, 10) / 10) ** PROFILE[surface][cls];
}
