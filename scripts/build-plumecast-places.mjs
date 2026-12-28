// Fetches Tamil Nadu's schools, hospitals and settlements from OpenStreetMap once
// and saves them as 1-degree tiles, so PlumeCast does not query the shared public
// Overpass servers every time someone opens a chimney.
//
//   node scripts/build-plumecast-places.mjs
//
// Data © OpenStreetMap contributors, ODbL.
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { geometryContains } from '../src/agriculture/data/geography/boundaries.js';
import { parsePlaces } from '../src/plumecast/data/surroundings.js';
import { OVERPASS_UPSTREAMS, OVERPASS_USER_AGENT } from '../server/providers/overpass/constants.js';

const root = new URL('../', import.meta.url);
const outDir = fileURLToPath(new URL('public/plumecast/places/', root));
const QUERY = `[out:json][timeout:240][bbox:8,76.1,13.7,80.5];
(nwr["amenity"~"^(school|college|kindergarten|hospital|clinic)$"];
 node["place"~"^(suburb|quarter|neighbourhood|town|village|hamlet)$"];);
out center tags;`;

async function download() {
  let last;
  for (const endpoint of OVERPASS_UPSTREAMS) {
    try {
      console.log(`Asking ${new URL(endpoint).host}…`);
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': OVERPASS_USER_AGENT },
        body: `data=${encodeURIComponent(QUERY)}`,
        signal: AbortSignal.timeout(280_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      if (payload.remark) throw new Error(payload.remark);
      return payload;
    } catch (error) {
      last = error;
      console.log(`  ${error.message}`);
    }
  }
  throw last;
}

const states = JSON.parse(await readFile(new URL('public/agrieye/geo/india-states.json', root), 'utf8'));
const { geometry } = states.features.find((f) => f.properties.id === 'tamil-nadu');
// Keep a margin outside the border: smoke does not stop at the state line.
const near = ({ lon, lat }) =>
  [-0.1, 0, 0.1].some((dx) => [-0.1, 0, 0.1].some((dy) => geometryContains(geometry, [lon + dx, lat + dy])));

const payload = await download();
const places = parsePlaces(payload).filter(near);
if (places.length < 5000) throw new Error(`Only ${places.length} places came back; keeping the existing files.`);

const tiles = new Map();
for (const place of places) {
  const key = `${Math.floor(place.lon)}_${Math.floor(place.lat)}`;
  if (!tiles.has(key)) tiles.set(key, []);
  tiles.get(key).push([place.id, place.kind, Number(place.lon.toFixed(5)), Number(place.lat.toFixed(5)), place.name]);
}
await mkdir(outDir, { recursive: true });
for (const file of await readdir(outDir)) if (/^\d+_\d+\.json$/.test(file)) await rm(outDir + file);
for (const [key, rows] of tiles) await writeFile(`${outDir}${key}.json`, JSON.stringify(rows));
await writeFile(
  `${outDir}index.json`,
  `${JSON.stringify(
    {
      source: 'OpenStreetMap',
      license: 'ODbL 1.0',
      attribution: '© OpenStreetMap contributors',
      snapshot: payload.osm3s?.timestamp_osm_base?.slice(0, 10),
      places: places.length,
      tiles: [...tiles.keys()].sort(),
    },
    null,
    2,
  )}\n`,
);
const count = (kind) => places.filter((p) => p.kind === kind).length;
console.log(`Saved ${places.length} places in ${tiles.size} tiles: ${count('school')} schools, ${count('hospital')} hospitals, ${count('homes')} settlements.`);
