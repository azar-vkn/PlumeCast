// Ready-made chimneys so the tool can be tried straight away. The locations are
// real industrial areas; the chimney sizes and emission rates are ILLUSTRATIVE
// round numbers, not data about any actual plant. The interface says so.

const example = (id, name, area, lon, lat, details) => ({
  id: `example-${id}`,
  example: true,
  name,
  area,
  lon,
  lat,
  surface: 'rural',
  background: {},
  nearbyBuilding: null,
  ...details,
});

export const EXAMPLE_STACKS = [
  example('manali-heater', 'Manali process heater', 'Manali, Chennai', 80.2759, 13.1745, {
    height: 60, diameter: 2.2, gasTempC: 190, exitVelocity: 12, surface: 'urban', emissions: { so2: 90, no2: 30 },
  }),
  example('manali-boiler', 'Manali small boiler', 'Manali, Chennai', 80.262, 13.166, {
    height: 30, diameter: 0.9, gasTempC: 150, exitVelocity: 9, surface: 'urban', emissions: { pm10: 9, so2: 25 },
  }),
  example('ennore-power', 'Ennore power unit', 'Ennore, Chennai', 80.3097, 13.1993, {
    height: 150, diameter: 5, gasTempC: 135, exitVelocity: 20, emissions: { so2: 900, no2: 420, pm10: 60 },
  }),
  example('tirunelveli-boiler', 'Gangaikondan biomass boiler', 'Tirunelveli', 77.775, 8.861, {
    height: 32, diameter: 1, gasTempC: 160, exitVelocity: 9, emissions: { pm10: 14, no2: 6 },
  }),
  example('thoothukudi-power', 'Thoothukudi power unit', 'Thoothukudi', 78.1759, 8.7628, {
    height: 180, diameter: 5.5, gasTempC: 130, exitVelocity: 21, emissions: { so2: 1100, no2: 500, pm10: 70 },
  }),
  example('mettur-power', 'Mettur power unit', 'Mettur, Salem', 77.8193, 11.7758, {
    height: 160, diameter: 5, gasTempC: 135, exitVelocity: 20, emissions: { so2: 950, no2: 430, pm10: 65 },
  }),
];
