import { findPeak, solvePlume } from './model/plume.js';
import { zoneFor } from './model/zones.js';
import { formatDistance, formatLevel } from './ui/format.js';

// The landing page's side view: a small boiler in a light breeze, solved with
// the same model as the map. Only the chimney height changes.

const LIMIT = 80; // SO2, 24-hour national limit (ug/m3)
const EMISSION = 25; // kg/h
const BOILER = { diameter: 0.9, gasTempC: 150, exitVelocity: 9, surface: 'rural' };
const WEATHER = { windSpeed10: 3, windFrom: 270, temperatureC: 30, cls: 'D', mixingHeight: 1000 };
const LENGTH_M = 3000;
const TOP_M = 230;
const CROSSING_S = 16; // seconds a puff takes to cross the picture

const canvas = document.getElementById('pl-plume');
const slider = document.getElementById('pl-height');
const heightText = document.getElementById('pl-height-value');
const result = document.getElementById('pl-result');
const ctx = canvas.getContext('2d');
const still = matchMedia('(prefers-reduced-motion: reduce)');

const gaussian = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
const puffs = Array.from({ length: 340 }, () => ({ at: Math.random(), offset: gaussian(), size: 0.7 + Math.random() * 0.6 }));

const sprite = document.createElement('canvas');
sprite.width = sprite.height = 64;
{
  const c = sprite.getContext('2d');
  const fill = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  fill.addColorStop(0, 'rgb(74 90 102 / 1)');
  fill.addColorStop(1, 'rgb(74 90 102 / 0)');
  c.fillStyle = fill;
  c.fillRect(0, 0, 64, 64);
}

/** Buildings stand at real distances; their roofs take the colour of the smoke level there. */
const BUILDINGS = [
  { at: 420, kind: 'home' },
  { at: 640, kind: 'home' },
  { at: 1010, kind: 'school', label: 'School' },
  { at: 1460, kind: 'home' },
  { at: 1660, kind: 'home' },
  { at: 2120, kind: 'hospital', label: 'Hospital' },
  { at: 2600, kind: 'home' },
];

let plume;
let peak;
let width = 0;
let height = 0;

const levelAt = (x) => plume.unitConcentration(x) * EMISSION;

function solve() {
  const metres = Number(slider.value);
  plume = solvePlume({ ...BOILER, height: metres }, WEATHER);
  const found = findPeak(plume);
  peak = { distance: found.distance, level: found.unit * EMISSION };
  heightText.textContent = `${metres} m`;
  slider.setAttribute('aria-valuetext', `${metres} metres`);
  const zone = zoneFor(peak.level / LIMIT);
  result.innerHTML = `<i style="background:${zone?.color || '#d9e2e6'}"></i><span><strong>${formatLevel(peak.level)} µg/m³</strong> at the worst spot, ${formatDistance(peak.distance)} away</span>`;
}

function layout() {
  const ground = height - 58;
  const left = Math.max(46, width * 0.09);
  return {
    ground,
    x: (metres) => left + (metres / LENGTH_M) * (width - left - 12),
    y: (metres) => ground - (metres / TOP_M) * (ground - 8),
    metresAt: (px) => ((px - left) / (width - left - 12)) * LENGTH_M,
  };
}

function drawBuilding({ at, kind, label }, view) {
  const x = view.x(at);
  const small = width < 620;
  const w = (kind === 'home' ? 20 : 40) * (small ? 0.72 : 1);
  const h = (kind === 'home' ? 13 : 22) * (small ? 0.72 : 1);
  const y = view.ground - h;
  const roof = zoneFor(levelAt(at) / LIMIT)?.color || '#8fa3ae';
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#8fa3ae';
  ctx.lineWidth = 1;
  ctx.fillRect(x - w / 2, y, w, h);
  ctx.strokeRect(x - w / 2, y, w, h);
  ctx.fillStyle = roof;
  if (kind === 'home') {
    ctx.beginPath();
    ctx.moveTo(x - w / 2 - 3, y);
    ctx.lineTo(x, y - h * 0.75);
    ctx.lineTo(x + w / 2 + 3, y);
    ctx.fill();
  } else {
    ctx.fillRect(x - w / 2 - 2, y - 5, w + 4, 5);
    ctx.fillStyle = '#51616d';
    if (kind === 'hospital') {
      ctx.fillRect(x - 1.5, y + h / 2 - 5, 3, 10);
      ctx.fillRect(x - 5, y + h / 2 - 1.5, 10, 3);
    } else for (const i of [-1, 0, 1]) ctx.fillRect(x + i * w * 0.28 - 2, y + h * 0.32, 4, 5);
  }
  if (label) {
    ctx.fillStyle = '#51616d';
    ctx.textAlign = 'center';
    ctx.fillText(label, x, y - 11);
  }
}

function drawChimney(view) {
  const x = view.x(0);
  const top = view.y(Number(slider.value));
  const foot = 9;
  const lip = 6;
  const edge = (y) => lip + ((y - top) / (view.ground - top)) * (foot - lip);
  ctx.fillStyle = '#8fa3ae';
  ctx.fillRect(x - 38, view.ground - 18, 34, 18);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#51616d';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x - lip, top);
  ctx.lineTo(x + lip, top);
  ctx.lineTo(x + foot, view.ground);
  ctx.lineTo(x - foot, view.ground);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#e0532f';
  for (let y = top; y < Math.min(top + 44, view.ground - 6); y += 18) {
    const end = Math.min(y + 8, view.ground);
    ctx.beginPath();
    ctx.moveTo(x - edge(y), y);
    ctx.lineTo(x + edge(y), y);
    ctx.lineTo(x + edge(end), end);
    ctx.lineTo(x - edge(end), end);
    ctx.fill();
  }
}

function drawGround(view) {
  const start = view.x(0);
  ctx.fillStyle = '#d3dee3';
  ctx.fillRect(0, view.ground, width, 11);
  // One rectangle per colour: many thin ones would leave visible seams.
  let from = Math.ceil(start);
  let color = null;
  for (let px = from; px <= width + 2; px += 2) {
    const next = px < width ? zoneFor(levelAt(view.metresAt(px)) / LIMIT)?.color || null : null;
    if (next === color) continue;
    if (color) {
      ctx.fillStyle = color;
      ctx.fillRect(from, view.ground, px - from, 11);
    }
    from = px;
    color = next;
  }
  // The worst spot, then the distance scale.
  const at = view.x(Math.min(peak.distance, LENGTH_M));
  ctx.fillStyle = '#16242f';
  ctx.beginPath();
  ctx.moveTo(at, view.ground + 13);
  ctx.lineTo(at - 6, view.ground + 22);
  ctx.lineTo(at + 6, view.ground + 22);
  ctx.fill();
  ctx.font = `600 13px ${FONT}`;
  const text = 'Worst spot';
  const half = ctx.measureText(text).width / 2;
  ctx.textAlign = 'center';
  ctx.fillText(text, Math.min(Math.max(at, half + 6), width - half - 6), view.ground + 36);
  ctx.font = `400 12px ${FONT}`;
  ctx.fillStyle = '#51616d';
  for (const km of [1, 2, 3]) {
    ctx.textAlign = km === 3 ? 'right' : 'center';
    ctx.fillText(`${km} km`, km === 3 ? width - 8 : view.x(km * 1000), view.ground + 53);
  }
}

const FONT = "'IBM Plex Sans', system-ui, sans-serif";

/** Puffs are spread by the model's own thickness, and thinned where the model says smoke is thin. */
function drawSmoke(view) {
  const count = width < 620 ? 190 : puffs.length;
  const scale = (view.ground - 8) / TOP_M;
  for (let i = 0; i < count; i += 1) {
    const puff = puffs[i];
    const metres = Math.max(4, puff.at ** 1.25 * LENGTH_M);
    const { sigmaZ } = plume.spreadAt(metres);
    const z = Math.abs(plume.heightAt(metres) + puff.offset * sigmaZ);
    const r = Math.max(6, sigmaZ * scale * 0.62) * puff.size;
    const fade = Math.min(1, (1 - puff.at) * 6);
    ctx.globalAlpha = (0.34 / (1 + metres / 520)) * fade + 0.035 * fade;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, view.ground);
    ctx.clip();
    ctx.drawImage(sprite, view.x(metres) - r * 1.5, view.y(z) - r, r * 3, r * 2);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

function draw() {
  if (!width) return;
  ctx.clearRect(0, 0, width, height);
  ctx.font = `400 12px ${FONT}`;
  const view = layout();
  for (const building of BUILDINGS) drawBuilding(building, view);
  drawSmoke(view);
  drawChimney(view);
  drawGround(view);
}

function resize() {
  const box = canvas.getBoundingClientRect();
  const ratio = Math.min(devicePixelRatio || 1, 2);
  width = box.width;
  height = box.height;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  draw();
}

let frame = 0;
let last = 0;
let visible = true;

function tick(now) {
  const seconds = Math.min(0.05, (now - last) / 1000);
  last = now;
  for (const puff of puffs) {
    puff.at += seconds / CROSSING_S;
    if (puff.at >= 1) {
      puff.at -= 1;
      puff.offset = gaussian();
    }
  }
  draw();
  frame = requestAnimationFrame(tick);
}

function run() {
  cancelAnimationFrame(frame);
  if (!visible || document.hidden || still.matches) return draw();
  last = performance.now();
  frame = requestAnimationFrame(tick);
}

slider.addEventListener('input', () => {
  solve();
  draw();
});
still.addEventListener('change', run);
document.addEventListener('visibilitychange', run);
new ResizeObserver(resize).observe(canvas);
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  run();
}).observe(canvas);
document.fonts?.ready.then(draw);
solve();
run();
