import { escapeHtml } from './format.js';

// One small line chart: a single series, an optional limit line, a marker for
// the current value, a crosshair tooltip and a table of the same numbers.

const W = 320;
const H = 178;
const PAD = { left: 40, right: 12, top: 18, bottom: 34 };

function niceTicks(max, count = 4) {
  const raw = max / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw);
  const ticks = [];
  for (let v = 0; v < max + step * 0.999; v += step) ticks.push(Number(v.toPrecision(6)));
  return ticks;
}

const plain = (v) => (v >= 10 || Number.isInteger(v) ? Math.round(v).toLocaleString('en-IN') : String(Number(v.toPrecision(2))));

/**
 * @param {HTMLElement} host
 * @param {{points:Array<{x:number,y:number,note?:string}>, xLabel:string, yLabel:string,
 *   limit?:{value:number,label:string}, current?:{x:number,label:string}, table:string}} options
 */
export function lineChart(host, { points, xLabel, yLabel, limit = null, current = null, table }) {
  const xs = points.map((p) => p.x);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const highest = Math.max(...points.map((p) => p.y));
  // Keep the limit visible unless it would flatten the curve to nothing.
  const showLimit = limit && limit.value <= highest * 6;
  const yTicks = niceTicks(Math.max(highest, showLimit ? limit.value : 0, 1e-3) * 1.02);
  const yMax = yTicks.at(-1);
  const px = (x) => PAD.left + ((x - x0) / (x1 - x0)) * (W - PAD.left - PAD.right);
  const py = (y) => H - PAD.bottom - (y / yMax) * (H - PAD.top - PAD.bottom);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${px(p.x).toFixed(1)} ${py(p.y).toFixed(1)}`).join('');
  const xTicks = niceTicks(x1, 4).filter((t) => t >= x0 && t <= x1);
  const at = (x) => points.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a));
  const now = current && current.x >= x0 && current.x <= x1 ? at(current.x) : null;

  host.innerHTML = `
    <div class="pc-chart">
      <div class="pc-chart-y">${escapeHtml(yLabel)}</div>
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(`${yLabel} against ${xLabel}. The same numbers are in the table below.`)}">
        ${yTicks.map((t) => `<line class="grid" x1="${PAD.left}" x2="${W - PAD.right}" y1="${py(t)}" y2="${py(t)}"/><text x="${PAD.left - 6}" y="${py(t) + 3.5}" text-anchor="end">${plain(t)}</text>`).join('')}
        ${xTicks.map((t) => `<text x="${px(t)}" y="${H - PAD.bottom + 15}" text-anchor="middle">${plain(t)}</text>`).join('')}
        <text x="${(PAD.left + W - PAD.right) / 2}" y="${H - 4}" text-anchor="middle">${escapeHtml(xLabel)}</text>
        <line class="axis" x1="${PAD.left}" x2="${W - PAD.right}" y1="${py(0)}" y2="${py(0)}"/>
        ${showLimit ? `<line class="limit" x1="${PAD.left}" x2="${W - PAD.right}" y1="${py(limit.value)}" y2="${py(limit.value)}"/><text class="limit-label" x="${W - PAD.right}" y="${py(limit.value) - 5}" text-anchor="end">${escapeHtml(limit.label)}</text>` : ''}
        <path class="area" d="${path}L${px(x1)} ${py(0)}L${px(x0)} ${py(0)}Z"/>
        <path class="line" d="${path}"/>
        ${now ? `<circle class="dot" cx="${px(now.x)}" cy="${py(now.y)}" r="5"/><text class="now" x="${Math.min(W - PAD.right - 4, Math.max(PAD.left + 4, px(now.x)))}" y="${Math.max(11, py(now.y) - 10)}" text-anchor="${px(now.x) > W * 0.66 ? 'end' : px(now.x) < W * 0.3 ? 'start' : 'middle'}">${escapeHtml(current.label)}</text>` : ''}
        <line class="cross" x1="0" x2="0" y1="${PAD.top}" y2="${py(0)}" visibility="hidden"/>
        <circle class="dot hover" r="5" visibility="hidden"/>
        <rect class="hit" x="${PAD.left}" y="0" width="${W - PAD.left - PAD.right}" height="${H - PAD.bottom}"/>
      </svg>
      <div class="pc-chart-tip" hidden></div>
    </div>
    <details class="pc-details"><summary>Show as a table</summary>${table}</details>`;

  const svg = host.querySelector('svg');
  const tip = host.querySelector('.pc-chart-tip');
  const cross = host.querySelector('.cross');
  const dot = host.querySelector('.hover');
  svg.addEventListener('pointermove', (event) => {
    const box = svg.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * W;
    const point = at(x0 + ((x - PAD.left) / (W - PAD.left - PAD.right)) * (x1 - x0));
    cross.setAttribute('x1', px(point.x));
    cross.setAttribute('x2', px(point.x));
    dot.setAttribute('cx', px(point.x));
    dot.setAttribute('cy', py(point.y));
    cross.setAttribute('visibility', 'visible');
    dot.setAttribute('visibility', 'visible');
    tip.hidden = false;
    tip.innerHTML = point.note || '';
    tip.style.left = `${Math.min(74, Math.max(26, (px(point.x) / W) * 100))}%`;
  });
  svg.addEventListener('pointerleave', () => {
    tip.hidden = true;
    cross.setAttribute('visibility', 'hidden');
    dot.setAttribute('visibility', 'hidden');
  });
}

/** Every few points of a study as a plain table. */
export function pointTable(headings, rows) {
  return `<table class="pc-table"><thead><tr>${headings.map((h) => `<th scope="col">${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;
}
