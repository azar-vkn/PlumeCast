import * as Cesium from 'cesium';
import { refreshMap } from './scene.js';

// HTML labels pinned to map positions, place dots, and simple 3D buildings.

export function createMarkers({ map, layer }) {
  const { scene, viewer } = map;
  const items = new Map();
  const scratch = new Cesium.Cartesian2();

  // Where a label may sit around its point: side name -> top-left corner.
  const SIDES = {
    right: (x, y, w) => [x + 13, y - 13, w],
    left: (x, y, w) => [x - 13 - w, y - 13, w],
    below: (x, y, w) => [x - w / 2, y + 14, w],
    above: (x, y, w) => [x - w / 2, y - 42, w],
  };
  const LABEL_HEIGHT = 27;

  /** Give each label a free side, most important first; hide it if none is free. */
  function placeLabels(shown) {
    const origin = layer.getBoundingClientRect();
    const taken = [...layer.parentElement.querySelectorAll('.pc-controls > *, #pc-legend, .pc-spot div')].map((node) => {
      const r = node.getBoundingClientRect();
      return [r.left - origin.left, r.top - origin.top, r.width, r.height];
    });
    const free = ([x, y, w], h = LABEL_HEIGHT) =>
      x > 0 && x + w < origin.width && taken.every(([a, b, c, d]) => x > a + c || x + w < a || y > b + d || y + h < b);
    for (const { item, x, y } of shown.sort((a, b) => a.item.rank - b.item.rank)) {
      const side = item.sides.find((name) => free(SIDES[name](x, y, item.width)));
      item.element.dataset.side = side || (item.rank < 2 ? item.sides[0] : 'none');
      if (side) taken.push([...SIDES[side](x, y, item.width), LABEL_HEIGHT]);
    }
  }

  function update() {
    const { clientWidth, clientHeight } = scene.canvas;
    const labelled = [];
    for (const item of items.values()) {
      const { element, world } = item;
      const p = Cesium.SceneTransforms.worldToWindowCoordinates(scene, world, scratch);
      const visible = p && p.x > -60 && p.y > -60 && p.x < clientWidth + 60 && p.y < clientHeight + 60;
      element.style.visibility = visible ? 'visible' : 'hidden';
      if (!visible) continue;
      element.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
      if (item.sides) labelled.push({ item, x: p.x, y: p.y });
    }
    if (labelled.length) placeLabels(labelled);
  }
  const stop = scene.postRender.addEventListener(update);

  const dots = scene.primitives.add(new Cesium.PointPrimitiveCollection());
  let buildings = null;

  return {
    /**
     * Add or replace a marker. `html` must already be escaped. With `sides`, its
     * label (the <span>) moves to the first free side; lower `rank` goes first.
     */
    set(id, { lon, lat, html, className = '', label, onClick, sides = null, rank = 9 }) {
      this.remove(id);
      const element = document.createElement(onClick ? 'button' : 'div');
      if (onClick) {
        element.type = 'button';
        element.addEventListener('click', onClick);
      }
      if (label) element.setAttribute('aria-label', label);
      element.className = `pc-marker ${className}`;
      element.innerHTML = html;
      element.style.visibility = 'hidden';
      layer.append(element);
      items.set(id, {
        element,
        world: Cesium.Cartesian3.fromDegrees(lon, lat, 0),
        sides,
        rank,
        width: sides ? element.querySelector('span').offsetWidth : 0,
      });
      refreshMap(200);
    },
    remove(id) {
      items.get(id)?.element.remove();
      items.delete(id);
    },
    removeGroup(prefix) {
      for (const id of [...items.keys()]) if (id.startsWith(prefix)) this.remove(id);
    },
    setPlaces(places) {
      dots.removeAll();
      for (const place of places)
        dots.add({
          position: Cesium.Cartesian3.fromDegrees(place.lon, place.lat, 4),
          pixelSize: place.kind === 'homes' ? 5 : 6,
          color: Cesium.Color.fromCssColorString(place.kind === 'homes' ? '#8a98a2' : '#0f5c7a'),
          outlineColor: Cesium.Color.WHITE,
          outlineWidth: 1.5,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 45_000),
        });
      refreshMap();
    },
    /** Nearby buildings as plain blocks; ones that may pull smoke down stand out. */
    setBuildings(list, flaggedIds) {
      if (buildings) viewer.scene.primitives.remove(buildings);
      buildings = null;
      const instances = [];
      for (const building of list) {
        try {
          instances.push(
            new Cesium.GeometryInstance({
              geometry: new Cesium.PolygonGeometry({
                polygonHierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(building.ring.flat())),
                height: 0,
                extrudedHeight: building.height,
                vertexFormat: Cesium.PerInstanceColorAppearance.VERTEX_FORMAT,
              }),
              attributes: {
                color: Cesium.ColorGeometryInstanceAttribute.fromColor(
                  Cesium.Color.fromCssColorString(flaggedIds.has(building.id) ? '#e0662a' : '#dfe5e9'),
                ),
              },
            }),
          );
        } catch {
          /* A malformed outline is skipped; it is only scenery. */
        }
      }
      if (instances.length)
        buildings = viewer.scene.primitives.add(
          new Cesium.Primitive({
            geometryInstances: instances,
            appearance: new Cesium.PerInstanceColorAppearance({ closed: true, translucent: false }),
          }),
        );
      refreshMap(2500);
    },
    destroy() {
      stop();
      for (const { element } of items.values()) element.remove();
      items.clear();
    },
  };
}
