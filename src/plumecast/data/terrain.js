import { toLonLat } from '../model/geo.js';
import { DOMAIN_M } from '../model/plume.js';

// Ground elevation from the open "Terrain Tiles" set on AWS, which is SRTM over
// India. Each PNG pixel encodes a height; zoom 11 is about 75 m per pixel here,
// close to SRTM's own 90 m.
const TILE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const ZOOM = 11;
const SIZE = 256;

/** Terrarium pixel -> metres above sea level (sea floor counts as sea level). */
export function decodeTerrarium(r, g, b) {
  return Math.max(0, r * 256 + g + b / 256 - 32768);
}

function tilePixel(lon, lat) {
  const n = 2 ** ZOOM * SIZE;
  const rad = (lat * Math.PI) / 180;
  return {
    x: ((lon + 180) / 360) * n,
    y: ((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * n,
  };
}

async function loadTile(x, y, signal) {
  const response = await fetch(`${TILE_URL}/${ZOOM}/${x}/${y}.png`, { signal });
  if (!response.ok) throw new Error(`Elevation tile HTTP ${response.status}`);
  // Colour management would corrupt the encoded heights.
  const bitmap = await createImageBitmap(await response.blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const { data } = context.getImageData(0, 0, SIZE, SIZE);
  const heights = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < heights.length; i += 1)
    heights[i] = decodeTerrarium(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
  return heights;
}

/**
 * Load the ground around a site.
 * @returns {Promise<{base:number, at:(east:number,north:number)=>number,
 *   grid:(size:number)=>Float32Array, highest:number}>} heights relative to the
 *   chimney base
 */
export async function loadTerrain(site, { signal } = {}) {
  const corner = (east, north) => {
    const p = toLonLat(site, east, north);
    return tilePixel(p.lon, p.lat);
  };
  const nw = corner(-DOMAIN_M, DOMAIN_M);
  const se = corner(DOMAIN_M, -DOMAIN_M);
  const tiles = new Map();
  const jobs = [];
  for (let x = Math.floor(nw.x / SIZE); x <= Math.floor(se.x / SIZE); x += 1)
    for (let y = Math.floor(nw.y / SIZE); y <= Math.floor(se.y / SIZE); y += 1)
      jobs.push(loadTile(x, y, signal).then((heights) => tiles.set(`${x}/${y}`, heights)));
  await Promise.all(jobs);

  const elevation = (east, north) => {
    const p = corner(east, north);
    const px = Math.floor(p.x);
    const py = Math.floor(p.y);
    const tile = tiles.get(`${Math.floor(px / SIZE)}/${Math.floor(py / SIZE)}`);
    return tile ? tile[(py % SIZE) * SIZE + (px % SIZE)] : base;
  };
  let base = 0;
  base = elevation(0, 0);
  const at = (east, north) => elevation(east, north) - base;
  const grid = (size) => {
    const out = new Float32Array(size * size);
    const cell = (2 * DOMAIN_M) / size;
    for (let row = 0; row < size; row += 1)
      for (let col = 0; col < size; col += 1)
        out[row * size + col] = at((col + 0.5) * cell - DOMAIN_M, DOMAIN_M - (row + 0.5) * cell);
    return out;
  };
  return { base, at, grid, highest: grid(80).reduce((a, b) => Math.max(a, b), 0) };
}
