import { fetchJson } from './http.js';

const STATES = '/plumecast/geo/india-states.json';

/** State outlines, loaded once and shared. A failed load can be tried again. */
export function createBoundaryService({ url = STATES, load = fetchJson } = {}) {
  let statesPromise;
  return Object.freeze({
    getStates() {
      statesPromise ||= load(url).catch((error) => {
        statesPromise = null;
        throw error;
      });
      return statesPromise;
    },
  });
}

/** Ray-casting point-in-polygon test for a GeoJSON Polygon/MultiPolygon. */
export function geometryContains(geometry, [lon, lat]) {
  const polygons =
    geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return polygons.some((rings) => {
    let inside = false;
    rings.forEach((ring, ringIndex) => {
      let inRing = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i];
        const [xj, yj] = ring[j];
        if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi)
          inRing = !inRing;
      }
      if (ringIndex === 0) inside = inRing;
      else if (inRing) inside = false;
    });
    return inside;
  });
}
