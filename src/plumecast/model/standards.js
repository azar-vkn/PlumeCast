// Limits PlumeCast checks against.

/**
 * National Ambient Air Quality Standards (CPCB notification, 18 Nov 2009) for
 * industrial, residential and rural areas. `hours` is the averaging period the
 * limit applies to. Sulphur dioxide, nitrogen dioxide and particles have no
 * hourly standard, so a single hour above the number is a warning, not a breach.
 */
export const POLLUTANTS = {
  so2: { id: 'so2', name: 'Sulphur dioxide', short: 'SO₂', limit: 80, hours: 24 },
  no2: { id: 'no2', name: 'Nitrogen dioxide', short: 'NO₂', limit: 80, hours: 24 },
  pm10: { id: 'pm10', name: 'Dust (PM10)', short: 'PM10', limit: 100, hours: 24 },
  pm25: { id: 'pm25', name: 'Fine dust (PM2.5)', short: 'PM2.5', limit: 60, hours: 24 },
  co: { id: 'co', name: 'Carbon monoxide', short: 'CO', limit: 4000, hours: 1 },
};

export const POLLUTANT_ORDER = ['so2', 'no2', 'pm10', 'pm25', 'co'];

export const CPCB_MINIMUM_HEIGHT = 30;

/**
 * CPCB guideline stack height: H = 14 Q^0.3 for SO2 (Q in kg/h) and
 * H = 74 Q^0.27 for particles (Q in tonnes/h), never below 30 m.
 */
export function cpcbStackHeight(emissions) {
  const so2 = emissions.so2 > 0 ? 14 * emissions.so2 ** 0.3 : 0;
  const dust = Math.max(emissions.pm10 || 0, emissions.pm25 || 0);
  const particles = dust > 0 ? 74 * (dust / 1000) ** 0.27 : 0;
  const height = Math.max(CPCB_MINIMUM_HEIGHT, so2, particles);
  const basis = height === CPCB_MINIMUM_HEIGHT ? 'minimum' : so2 >= particles ? 'so2' : 'particles';
  return { height, so2, particles, basis };
}
