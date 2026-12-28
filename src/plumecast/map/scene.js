import * as Cesium from 'cesium';
import { createApplicationViewer } from '../../app/viewer.js';
import { MapSourceController } from '../../maps/controller.js';
import { createEsriImagery, createOsmImagery, ESRI_ATTRIBUTION_HTML } from '../../maps/imagery.js';
import {
  governorRequestRender,
  holdContinuousRender,
  installRenderGovernor,
  releaseContinuousRender,
  uninstallRenderGovernor,
} from '../../renderGovernor.js';
import { registerDataCredits } from '../../data/dataCredits.js';
import { toLonLat } from '../model/geo.js';

// The light map: Tamil Nadu in focus, everything else faded back. Reuses the
// viewer factory, map-source controller and idle render governor.

export const TN_BBOX = [76.23, 8.07, 80.35, 13.57];
const OSM_CREDIT =
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>';

const CREDITS = [
  { key: 'open-meteo', html: 'Weather: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a> (CC BY 4.0)' },
  { key: 'osm-places', html: `Schools, hospitals, housing and buildings: ${OSM_CREDIT} (ODbL)` },
  { key: 'terrain-tiles', html: 'Ground height: SRTM via <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Terrain Tiles on AWS</a>' },
  { key: 'datameet', html: 'State boundary: <a href="https://github.com/datameet/maps" target="_blank" rel="noopener">datameet/maps</a> (CC BY 2.5 India)' },
  { key: 'photon', html: 'Place search: <a href="https://photon.komoot.io" target="_blank" rel="noopener">Photon</a>' },
];

const registry = () => ({
  defaultId: 'map',
  unknownId: 'map',
  recoveryId: 'map',
  state: {},
  sources: [
    { descriptor: { id: 'map', label: 'Map' }, imagery: createOsmImagery, credit: OSM_CREDIT },
    {
      descriptor: { id: 'satellite', label: 'Satellite' },
      imagery: createEsriImagery,
      credit: ESRI_ATTRIBUTION_HTML,
      constructionFallback: { id: 'map', message: 'Satellite view is unavailable, so the map is shown instead' },
      tileFailureFallback: { id: 'map', threshold: 3, message: 'Satellite pictures failed to load, so the map is shown instead' },
    },
  ],
});

/** Soften map colours so smoke zones are the strongest thing on screen. */
function softLayer(provider) {
  const layer = new Cesium.ImageryLayer(provider);
  if (provider instanceof Cesium.OpenStreetMapImageryProvider) {
    layer.saturation = 0.3;
    layer.brightness = 1.06;
    layer.contrast = 0.9;
  } else {
    layer.brightness = 1.12;
    layer.saturation = 0.8;
  }
  return layer;
}

/** Draw a few frames after a change, then let the map go idle again. */
let settleTimer = null;
export function refreshMap(ms = 500) {
  holdContinuousRender('plumecast-settle');
  governorRequestRender('plumecast');
  clearTimeout(settleTimer);
  settleTimer = setTimeout(() => releaseContinuousRender('plumecast-settle'), ms);
}

export function createMap({ container, creditContainer, onError }) {
  const viewer = createApplicationViewer({ container, creditContainer });
  const { scene, camera } = viewer;
  scene.skyBox.show = false;
  scene.sun.show = false;
  scene.moon.show = false;
  scene.skyAtmosphere.show = false;
  scene.fog.enabled = false;
  scene.backgroundColor = Cesium.Color.fromCssColorString('#e9eff2');
  scene.globe.baseColor = Cesium.Color.fromCssColorString('#eef2f3');
  scene.globe.showGroundAtmosphere = false;
  scene.globe.enableLighting = false;
  scene.screenSpaceCameraController.minimumZoomDistance = 350;
  scene.screenSpaceCameraController.maximumZoomDistance = 2_400_000;
  if ((navigator.hardwareConcurrency || 8) <= 4) scene.msaaSamples = 1;
  viewer.screenSpaceEventHandler.removeInputAction(Cesium.ScreenSpaceEventType.LEFT_DOUBLE_CLICK);

  // A fixed lamp: with the real sun, buildings would turn black every night.
  const centre = Cesium.Cartesian3.fromDegrees(78.4, 11, 0);
  const frame = Cesium.Matrix4.getMatrix3(Cesium.Transforms.eastNorthUpToFixedFrame(centre), new Cesium.Matrix3());
  scene.light = new Cesium.DirectionalLight({
    direction: Cesium.Matrix3.multiplyByVector(frame, new Cesium.Cartesian3(0.45, 0.35, -0.82), new Cesium.Cartesian3()),
    intensity: 2.4,
  });

  installRenderGovernor(viewer);
  registerDataCredits(viewer, CREDITS);
  const sources = new MapSourceController(viewer, {
    registry: registry(),
    initialStack: 'map',
    requestRender: governorRequestRender,
    onError,
    createImageryLayer: softLayer,
  });

  let pitch = -55;

  function fly(sphere, range, { duration = 1.8, pitchDeg = pitch, headingDeg = 0 } = {}) {
    holdContinuousRender('plumecast-flight');
    const done = () => releaseContinuousRender('plumecast-flight');
    camera.cancelFlight();
    camera.flyToBoundingSphere(sphere, {
      duration,
      offset: new Cesium.HeadingPitchRange(Cesium.Math.toRadians(headingDeg), Cesium.Math.toRadians(pitchDeg), range),
      easingFunction: Cesium.EasingFunction.CUBIC_IN_OUT,
      complete: done,
      cancel: done,
    });
  }

  /** Camera range that fits a circle of `radius` metres in the current window. */
  function rangeFor(radius) {
    const canvas = scene.canvas;
    const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    // Cesium's `fov` spans the wider side of the window.
    const wide = camera.frustum.fov || Cesium.Math.toRadians(60);
    const narrow = 2 * Math.atan(Math.tan(wide / 2) / Math.max(aspect, 1 / aspect));
    return radius / Math.tan(narrow / 2);
  }

  const api = {
    viewer,
    scene,
    sources,
    showState({ duration } = {}) {
      const [west, south, east, north] = TN_BBOX;
      const target = Cesium.Cartesian3.fromDegrees((west + east) / 2, (south + north) / 2, 0);
      fly(new Cesium.BoundingSphere(target, 1), rangeFor(320_000), { duration, pitchDeg: -89 });
    },
    /** Frame a chimney, leaning the view towards where its smoke goes. */
    showSite(site, { lean = null, radius = 4200, duration } = {}) {
      const p = lean ? toLonLat(site, lean.east, lean.north) : site;
      fly(new Cesium.BoundingSphere(Cesium.Cartesian3.fromDegrees(p.lon, p.lat, 0), 1), rangeFor(radius), { duration });
    },
    zoom(factor) {
      const height = camera.positionCartographic.height;
      if (factor > 1) camera.zoomOut(height * (factor - 1));
      else camera.zoomIn(height * (1 - factor));
      refreshMap();
    },
    /** Switch between looking straight down and a tilted 3D view. */
    toggleTilt() {
      pitch = pitch < -80 ? -55 : -89;
      const target = api.centre();
      if (target) {
        const range = Cesium.Cartesian3.distance(camera.positionWC, target);
        fly(new Cesium.BoundingSphere(target, 1), range, { duration: 0.8 });
      }
      return pitch < -80;
    },
    /** Ground point in the middle of the view. */
    centre() {
      const { clientWidth, clientHeight } = scene.canvas;
      return camera.pickEllipsoid(new Cesium.Cartesian2(clientWidth / 2, clientHeight / 2)) || null;
    },
    lonLatAt(position) {
      const hit = camera.pickEllipsoid(position);
      if (!hit) return null;
      const c = Cesium.Cartographic.fromCartesian(hit);
      return { lon: Cesium.Math.toDegrees(c.longitude), lat: Cesium.Math.toDegrees(c.latitude) };
    },
    onClick(callback) {
      const handler = new Cesium.ScreenSpaceEventHandler(scene.canvas);
      handler.setInputAction((event) => {
        const spot = api.lonLatAt(event.position);
        if (spot) callback(spot);
      }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
      return () => handler.destroy();
    },
    /** Fade everything outside Tamil Nadu and draw the state line. */
    setBoundary(geometry) {
      const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
      const flat = (ring) => Cesium.Cartesian3.fromDegreesArray(ring.flat());
      viewer.entities.add({
        polygon: {
          hierarchy: new Cesium.PolygonHierarchy(
            Cesium.Cartesian3.fromDegreesArray([66, 1, 90, 1, 90, 22, 66, 22]),
            polygons.map((rings) => new Cesium.PolygonHierarchy(flat(rings[0]))),
          ),
          material: Cesium.Color.fromCssColorString('#f3f6f7').withAlpha(0.72),
        },
      });
      for (const rings of polygons)
        viewer.entities.add({
          polyline: {
            positions: flat(rings[0]),
            width: 2,
            clampToGround: true,
            material: Cesium.Color.fromCssColorString('#0f5c7a').withAlpha(0.75),
          },
        });
      refreshMap(1500);
    },
    destroy() {
      clearTimeout(settleTimer);
      sources.destroy();
      uninstallRenderGovernor(viewer);
      if (!viewer.isDestroyed()) viewer.destroy();
    },
  };

  // Keep the state in view: drift back if the map is dragged far away.
  camera.moveEnd.addEventListener(() => {
    const c = camera.positionCartographic;
    const lon = Cesium.Math.toDegrees(c.longitude);
    const lat = Cesium.Math.toDegrees(c.latitude);
    const [west, south, east, north] = TN_BBOX;
    if (lon < west - 5 || lon > east + 5 || lat < south - 7 || lat > north + 5) api.showState();
  });

  camera.setView({
    destination: Cesium.Cartesian3.fromDegrees(78.4, 10.8, 1_500_000),
    orientation: { heading: 0, pitch: -Cesium.Math.PI_OVER_TWO, roll: 0 },
  });
  return api;
}
