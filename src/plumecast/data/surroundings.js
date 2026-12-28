import { buildingHeight } from '../model/downwash.js';
import { toLocal } from '../model/geo.js';
import { DOMAIN_M } from '../model/plume.js';

// Schools, hospitals and housing come from a saved OpenStreetMap snapshot of
// Tamil Nadu. Buildings are far too many to save, so those are looked up live
// through the project's own cached Overpass proxy (/api/overpass).
const BUILDING_RADIUS_M = 700;

const RETRY_AFTER_MS = 6000;

// The public OpenStreetMap servers are shared and often busy, so ask one thing
// at a time and try a failed question once more after a pause.
let queue = Promise.resolve();
function overpass(query, signal) {
  const run = async () => {
    signal?.throwIfAborted();
    try {
      return await ask(query, signal);
    } catch (error) {
      if (signal?.aborted) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
      signal?.throwIfAborted();
      return ask(query, signal);
    }
  };
  const result = queue.then(run, run);
  queue = result.catch(() => {});
  return result;
}

async function ask(query, signal) {
  const response = await fetch('/api/overpass', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `data=${encodeURIComponent(query)}`,
    signal,
  });
  if (!response.ok) throw new Error(`OpenStreetMap lookup failed (HTTP ${response.status})`);
  const payload = await response.json();
  // Overpass reports a timeout as a normal 200 with a remark and partial data.
  if (/timed out|out of memory/i.test(payload.remark || '')) throw new Error('OpenStreetMap lookup timed out');
  return payload;
}

const KINDS = {
  school: 'school',
  college: 'school',
  kindergarten: 'school',
  hospital: 'hospital',
  clinic: 'hospital',
};

export const KIND_LABEL = { school: 'School', hospital: 'Hospital', homes: 'Housing area' };

export function parsePlaces(payload) {
  const places = [];
  for (const element of payload.elements || []) {
    const { tags = {} } = element;
    const kind = KINDS[tags.amenity] || (tags.place ? 'homes' : null);
    const lat = element.lat ?? element.center?.lat;
    const lon = element.lon ?? element.center?.lon;
    if (!kind || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const name = tags['name:en'] || tags.name;
    if (kind === 'homes' && !name) continue;
    places.push({ id: `${element.type}/${element.id}`, kind, name: name || `Unnamed ${kind}`, lon, lat });
  }
  return places;
}

/** 1-degree tiles that a circle of `radius` metres around the site can touch. */
export function placeTiles(site, radius = DOMAIN_M) {
  const dLat = radius / 111_000;
  const dLon = dLat / Math.cos((site.lat * Math.PI) / 180);
  const keys = new Set();
  for (const lon of [site.lon - dLon, site.lon + dLon])
    for (const lat of [site.lat - dLat, site.lat + dLat]) keys.add(`${Math.floor(lon)}_${Math.floor(lat)}`);
  return [...keys];
}

/**
 * Places within 10 km, from the snapshot built by
 * scripts/build-plumecast-places.mjs.
 */
export async function fetchPlaces(site, { signal } = {}) {
  const load = async (path) => {
    const response = await fetch(`/plumecast/places/${path}.json`, { signal });
    if (!response.ok) throw new Error(`Nearby places could not be loaded (HTTP ${response.status})`);
    return response.json();
  };
  const { tiles } = await load('index');
  const rows = await Promise.all(placeTiles(site).filter((key) => tiles.includes(key)).map(load));
  return rows
    .flat()
    .map(([id, kind, lon, lat, name]) => ({ id, kind, lon, lat, name }))
    .filter((place) => {
      const { east, north } = toLocal(site, place.lon, place.lat);
      return Math.hypot(east, north) <= DOMAIN_M;
    });
}

export function parseBuildings(payload, site) {
  return (payload.elements || [])
    .filter((element) => element.geometry?.length >= 4)
    .map((element) => {
      const ring = element.geometry.map((p) => ({ lon: p.lon, lat: p.lat, ...toLocal(site, p.lon, p.lat) }));
      let width = 0;
      for (const a of ring) for (const b of ring) width = Math.max(width, Math.hypot(a.east - b.east, a.north - b.north));
      const distance = Math.min(...ring.map((p) => Math.hypot(p.east, p.north)));
      return {
        id: element.id,
        name: element.tags?.name || null,
        ...buildingHeight(element.tags),
        width,
        distance,
        ring: ring.map((p) => [p.lon, p.lat]),
      };
    });
}

export async function fetchBuildings(site, { signal } = {}) {
  const payload = await overpass(
    `[out:json][timeout:25];way["building"](around:${BUILDING_RADIUS_M},${site.lat.toFixed(4)},${site.lon.toFixed(4)});out tags geom qt 700;`,
    signal,
  );
  return parseBuildings(payload, site);
}
