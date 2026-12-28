// Small flat-earth helpers. A site is at most ~20 km across, where treating the
// ground as a local east/north plane is accurate to a few metres.

const RAD = Math.PI / 180;
const M_PER_DEG_LAT = 110_574;
const M_PER_DEG_LON = 111_320;

/** Metres east and north of `origin` for a longitude/latitude. */
export function toLocal(origin, lon, lat) {
  return {
    east: (lon - origin.lon) * M_PER_DEG_LON * Math.cos(origin.lat * RAD),
    north: (lat - origin.lat) * M_PER_DEG_LAT,
  };
}

/** Longitude/latitude of a point `east`, `north` metres from `origin`. */
export function toLonLat(origin, east, north) {
  return {
    lon: origin.lon + east / (M_PER_DEG_LON * Math.cos(origin.lat * RAD)),
    lat: origin.lat + north / M_PER_DEG_LAT,
  };
}

export function distanceM(a, b) {
  const { east, north } = toLocal(a, b.lon, b.lat);
  return Math.hypot(east, north);
}

/**
 * Unit vector of the direction smoke travels TOWARDS. Weather services report
 * the direction the wind blows FROM, so the two are 180 degrees apart.
 */
export function travelVector(windFromDeg) {
  const toward = (windFromDeg + 180) * RAD;
  return { east: Math.sin(toward), north: Math.cos(toward) };
}

/** Rotate local metres into plume axes: x downwind, y crosswind. */
export function toPlumeAxes(east, north, windFromDeg) {
  const t = travelVector(windFromDeg);
  return { x: east * t.east + north * t.north, y: north * t.east - east * t.north };
}

/** Inverse of `toPlumeAxes`. */
export function fromPlumeAxes(x, y, windFromDeg) {
  const t = travelVector(windFromDeg);
  return { east: x * t.east - y * t.north, north: x * t.north + y * t.east };
}

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/** Plain compass word for a bearing, e.g. 230 -> "south-west". */
export function compassWord(deg) {
  return COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

/** Compass bearing in degrees from `a` to `b`. */
export function bearing(a, b) {
  const { east, north } = toLocal(a, b.lon, b.lat);
  return (Math.atan2(east, north) / RAD + 360) % 360;
}
