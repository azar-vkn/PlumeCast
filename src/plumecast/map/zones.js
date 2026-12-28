import * as Cesium from 'cesium';
import { toLonLat } from '../model/geo.js';
import { concentrationRaster, DOMAIN_M } from '../model/plume.js';
import { ZONES } from '../model/zones.js';
import { refreshMap } from './scene.js';

const PIXELS = ZONES.map(({ from, color, alpha }) => {
  const n = Number.parseInt(color.slice(1), 16);
  return { from, rgba: [n >> 16, (n >> 8) & 255, n & 255, Math.round(alpha * 255)] };
});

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
