import * as Cesium from 'cesium';
import { fromPlumeAxes, toLocal, toLonLat, travelVector } from '../model/geo.js';
import { DOMAIN_M } from '../model/plume.js';

// Moving wind streaks and drifting smoke, drawn on two light 2D canvases above
// the map. Cesium itself stays idle, which keeps modest laptops cool.

const PIXELS_PER_MS = 13; // how far a 1 m/s wind moves a streak each second
const SMOKE_TIME_SCALE = 150; // smoke drifts 150x faster than real life
const PUFFS = 420;
const MIN_CHIMNEY_PX = 24;
const MAX_STRETCH = 3;

const gaussian = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

function puffSprite(rgb) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(32, 32, 2, 32, 32, 32);
  gradient.addColorStop(0, `rgba(${rgb},0.9)`);
  gradient.addColorStop(0.5, `rgba(${rgb},0.42)`);
  gradient.addColorStop(1, `rgba(${rgb},0)`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  return canvas;
}

export function createMotion({ map, windCanvas, smokeCanvas }) {
  const { scene } = map;
  const { camera } = scene;
  const wind = windCanvas.getContext('2d');
  const smoke = smokeCanvas.getContext('2d');
  const sprites = { map: puffSprite('70,82,92'), satellite: puffSprite('244,246,248') };
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const scratch = new Cesium.Cartesian3();
  const scratch2 = new Cesium.Cartesian2();

  const state = { windAt: null, site: null, plume: null, showWind: true, showSmoke: true, basemap: 'map' };
  let streaks = [];
  let width = 0;
  let height = 0;
  let frame = 0;
  let last = 0;
  let cameraKey = '';
  let dirty = true;

  const puffs = Array.from({ length: PUFFS }, (_, i) => ({
    x: (i / PUFFS) * DOMAIN_M,
    side: gaussian(),
    lift: gaussian(),
    size: 0.7 + Math.random() * 0.7,
  }));

  const project = (lon, lat, h = 0) => {
    const world = Cesium.Cartesian3.fromDegrees(lon, lat, h, undefined, scratch);
    return Cesium.SceneTransforms.worldToWindowCoordinates(scene, world, scratch2);
  };

  function metresPerPixel(world) {
    const distance = Cesium.Cartesian3.distance(camera.positionWC, world);
    return (2 * distance * Math.tan(camera.frustum.fovy / 2)) / Math.max(1, height);
  }

  function resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    width = scene.canvas.clientWidth;
    height = scene.canvas.clientHeight;
    for (const canvas of [windCanvas, smokeCanvas]) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      canvas.getContext('2d').setTransform(ratio, 0, 0, ratio, 0, 0);
    }
    streaks = Array.from({ length: Math.round(Math.min(620, (width * height) / 1500)) }, () => ({ life: 0 }));
    dirty = true;
  }

  function spawn(streak) {
    streak.life = 0;
    const spot = map.lonLatAt(new Cesium.Cartesian2(Math.random() * width, Math.random() * height));
    if (!spot) return false;
    streak.lon = spot.lon;
    streak.lat = spot.lat;
    streak.life = 1.2 + Math.random() * 2.8;
    streak.age = 0;
    streak.px = null;
    return true;
  }

  function stepWind(dt, moved) {
    if (moved) wind.clearRect(0, 0, width, height);
    else {
      wind.globalCompositeOperation = 'destination-in';
      wind.fillStyle = `rgba(0,0,0,${0.94 ** (dt * 60)})`;
      wind.fillRect(0, 0, width, height);
      wind.globalCompositeOperation = 'source-over';
    }
    if (!state.showWind || !state.windAt) return;
    const centre = map.centre();
    if (!centre) return;
    const reach = metresPerPixel(centre) * PIXELS_PER_MS * dt;
    const ink = state.basemap === 'satellite' ? '255,255,255' : '23,92,138';
    wind.lineWidth = 1.5;
    wind.lineCap = 'round';
    // Fewer streaks once a chimney is open, so they do not crowd the smoke.
    const count = state.site ? Math.round(streaks.length * 0.4) : streaks.length;
    for (const streak of streaks.slice(0, count)) {
      if (streak.life <= 0 && !spawn(streak)) continue;
      const flow = state.windAt(streak.lon, streak.lat);
      if (!flow) {
        streak.life = 0;
        continue;
      }
      if (moved) streak.px = null;
      if (streak.px === null) {
        const from = project(streak.lon, streak.lat);
        if (!from) {
          streak.life = 0;
          continue;
        }
        streak.px = from.x;
        streak.py = from.y;
      }
      const next = toLonLat(streak, flow.east * reach, flow.north * reach);
      streak.lon = next.lon;
      streak.lat = next.lat;
      const to = project(streak.lon, streak.lat);
      streak.age += dt;
      if (!to || streak.age > streak.life || to.x < -20 || to.y < -20 || to.x > width + 20 || to.y > height + 20) {
        streak.life = 0;
        continue;
      }
      const fade = Math.min(1, streak.age * 3, (streak.life - streak.age) * 2);
      wind.strokeStyle = `rgba(${ink},${0.62 * fade})`;
      wind.beginPath();
      wind.moveTo(streak.px, streak.py);
      wind.lineTo(to.x, to.y);
      wind.stroke();
      streak.px = to.x;
      streak.py = to.y;
    }
  }

  function drawChimney(site, stretch) {
    const foot = project(site.lon, site.lat, 0);
    if (!foot) return;
    const fx = foot.x;
    const fy = foot.y;
    const top = project(site.lon, site.lat, site.height * stretch);
    if (!top) return;
    const tall = Math.hypot(top.x - fx, top.y - fy);
    const half = Math.max(3, Math.min(9, tall * 0.13));
    smoke.fillStyle = 'rgba(22,36,47,0.22)';
    smoke.beginPath();
    smoke.ellipse(fx, fy, half * 2, half, 0, 0, Math.PI * 2);
    smoke.fill();
    if (tall < 4) {
      // Straight-down view: show the chimney mouth instead of its side.
      smoke.fillStyle = '#fff';
      smoke.strokeStyle = '#16242f';
      smoke.lineWidth = 3;
      smoke.beginPath();
      smoke.arc(fx, fy, 6, 0, Math.PI * 2);
      smoke.fill();
      smoke.stroke();
      return;
    }
    const bands = 6;
    for (let i = 0; i < bands; i += 1) {
      const a = i / bands;
      const b = (i + 1) / bands;
      const wa = half * (1 - 0.35 * a);
      const wb = half * (1 - 0.35 * b);
      smoke.fillStyle = i % 2 ? '#ffffff' : '#c2362b';
      smoke.strokeStyle = 'rgba(22,36,47,0.55)';
      smoke.lineWidth = 0.75;
      smoke.beginPath();
      smoke.moveTo(fx + (top.x - fx) * a - wa, fy + (top.y - fy) * a);
      smoke.lineTo(fx + (top.x - fx) * a + wa, fy + (top.y - fy) * a);
      smoke.lineTo(fx + (top.x - fx) * b + wb, fy + (top.y - fy) * b);
      smoke.lineTo(fx + (top.x - fx) * b - wb, fy + (top.y - fy) * b);
      smoke.closePath();
      smoke.fill();
      smoke.stroke();
    }
  }

  function stepSmoke(dt) {
    smoke.clearRect(0, 0, width, height);
    const { site, plume } = state;
    if (!site) return;
    const world = Cesium.Cartesian3.fromDegrees(site.lon, site.lat, 0, undefined, scratch);
    const mpp = metresPerPixel(world);
    if (mpp > 90) return; // zoomed out to the state: the pin is enough
    // Real chimneys are a few pixels tall from here, so heights are stretched.
    const stretch = Math.min(MAX_STRETCH, Math.max(1, (MIN_CHIMNEY_PX * mpp) / site.height));
    if (plume && state.showSmoke) {
      const ceiling = Number.isFinite(plume.lid) ? plume.lid : Infinity;
      for (const puff of puffs) {
        puff.x += plume.us * SMOKE_TIME_SCALE * dt * (0.8 + puff.size * 0.25);
        if (puff.x >= DOMAIN_M) {
          puff.x %= DOMAIN_M;
          puff.side = gaussian();
          puff.lift = gaussian();
        }
        const x = Math.max(puff.x, 1);
        const { sigmaY, sigmaZ } = plume.spreadAt(x);
        const z = Math.min(ceiling, Math.max(4, plume.heightAt(x) + puff.lift * sigmaZ * 0.6));
        const local = fromPlumeAxes(x, puff.side * sigmaY * 0.8, plume.windFrom);
        const p = toLonLat(site, local.east, local.north);
        const at = project(p.lon, p.lat, z * stretch);
        if (!at) continue;
        const radius = Math.min(80, Math.max(5, ((sigmaY * 0.8 + sigmaZ * 0.5) * puff.size) / mpp + 4));
        const fade = (1 - x / DOMAIN_M) ** 1.3;
        smoke.globalAlpha = 0.3 * fade * Math.min(1, 16 / radius + 0.2);
        smoke.drawImage(sprites[state.basemap] || sprites.map, at.x - radius, at.y - radius, radius * 2, radius * 2);
      }
      smoke.globalAlpha = 1;
    }
    drawChimney(site, stretch);
  }

  function tick(now) {
    frame = requestAnimationFrame(tick);
    if (document.hidden) return;
    const elapsed = now - last;
    if (elapsed < 15) return;
    last = now;
    const dt = Math.min(0.05, elapsed / 1000);
    if (scene.canvas.clientWidth !== width || scene.canvas.clientHeight !== height) resize();
    const p = camera.positionWC;
    const d = camera.directionWC;
    const key = `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)},${d.x.toFixed(5)},${d.y.toFixed(5)},${d.z.toFixed(5)}`;
    const moved = key !== cameraKey;
    cameraKey = key;
    if (reduced.matches) {
      // No animation wanted: repaint a still picture only when something changes.
      if (!moved && !dirty) return;
      stepWind(0.016, true);
      for (let i = 0; i < 30; i += 1) stepWind(0.016, false);
      stepSmoke(0);
      dirty = false;
      return;
    }
    dirty = false;
    stepWind(dt, moved);
    stepSmoke(dt);
  }
  resize();
  frame = requestAnimationFrame(tick);

  return {
    set(patch) {
      Object.assign(state, patch);
      dirty = true;
    },
    destroy() {
      cancelAnimationFrame(frame);
    },
  };
}

/**
 * Wind for the streaks: the statewide grid, easing into the site's own forecast
 * near the chimney so the streaks and the smoke always agree.
 */
export function blendWind(grid, time, site, hour) {
  const local = hour ? travelVector(hour.windFrom) : null;
  return (lon, lat) => {
    const wide = grid?.at(lon, lat, time) || null;
    if (!local) return wide;
    const here = { east: local.east * hour.windSpeed10, north: local.north * hour.windSpeed10 };
    if (!wide) return here;
    const { east, north } = toLocal(site, lon, lat);
    const mix = Math.min(1, Math.max(0, (Math.hypot(east, north) - 15_000) / 45_000));
    return { east: here.east * (1 - mix) + wide.east * mix, north: here.north * (1 - mix) + wide.north * mix };
  };
}
