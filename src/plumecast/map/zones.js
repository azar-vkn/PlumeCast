import * as Cesium from 'cesium';
import { toLonLat } from '../model/geo.js';
import { concentrationRaster, DOMAIN_M } from '../model/plume.js';
import { refreshMap } from './scene.js';

// Coloured ground zones: how much smoke reaches people, as a share of the limit.

export const ZONES = [
  { from: 1, label: 'Over limit', detail: 'Above the limit level', color: '#8f1d14', alpha: 0.78 },
  { from: 0.5, label: 'High', detail: '50% to 100% of the limit', color: '#c9480f', alpha: 0.7 },
  { from: 0.25, label: 'Medium', detail: '25% to 50% of the limit', color: '#ee7426', alpha: 0.62 },
  { from: 0.05, label: 'Low', detail: '5% to 25% of the limit', color: '#f7a35c', alpha: 0.52 },
];

const PIXELS = ZONES.map(({ from, color, alpha }) => {
  const n = Number.parseInt(color.slice(1), 16);
  return { from, rgba: [n >> 16, (n >> 8) & 255, n & 255, Math.round(alpha * 255)] };
});

export function zoneFor(share) {
  return ZONES.find((zone) => share >= zone.from) || null;
}

const HOUR_SIZE = 380;
const AVERAGE_SIZE = 220;

export function createZones(viewer) {
  let canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  let entity = null;
  let siteKey = null;
  const grids = new Map();

  function place(site) {
    const key = `${site.lon},${site.lat}`;
    if (key === siteKey) return;
    siteKey = key;
    grids.clear();
    if (entity) viewer.entities.remove(entity);
    const sw = toLonLat(site, -DOMAIN_M, -DOMAIN_M);
    const ne = toLonLat(site, DOMAIN_M, DOMAIN_M);
    entity = viewer.entities.add({
      rectangle: {
        coordinates: Cesium.Rectangle.fromDegrees(sw.lon, sw.lat, ne.lon, ne.lat),
        material: new Cesium.ImageMaterialProperty({
          image: new Cesium.CallbackProperty(() => canvas, false),
          transparent: true,
        }),
      },
    });
  }

  return {
    /**
     * @param {object} site chimney
     * @param {Array<object>} plumes one plume, or many to average
     * @param {number} scale emission rate divided by the limit
     */
    draw(site, plumes, scale, terrain = null) {
      place(site);
      const size = plumes.length > 1 ? AVERAGE_SIZE : HOUR_SIZE;
      const gridKey = `${size}:${terrain ? 'terrain' : 'flat'}`;
      if (terrain && !grids.has(gridKey)) grids.set(gridKey, terrain.grid(size));
      const raster = concentrationRaster(plumes, size, grids.get(gridKey) || null);
      // A new canvas each time is what tells Cesium the picture changed.
      const next = document.createElement('canvas');
      next.width = next.height = size;
      const context = next.getContext('2d');
      const image = context.createImageData(size, size);
      for (let i = 0; i < raster.length; i += 1) {
        const share = raster[i] * scale;
        const pixel = PIXELS.find((zone) => share >= zone.from);
        if (pixel) image.data.set(pixel.rgba, i * 4);
      }
      context.putImageData(image, 0, 0);
      canvas = next;
      entity.show = true;
      refreshMap();
    },
    hide() {
      if (entity) entity.show = false;
      refreshMap();
    },
  };
}
