/**
 * Hand-rolled SVG line chart for one area's daily demand curve.
 *
 * Deliberately dependency-free. Gaps in the data are drawn as gaps: a null
 * reading breaks the line rather than being interpolated across or pulled down
 * to zero, so the chart never implies a measurement that does not exist.
 */

import { cssColor } from './areas.js';

const W = 660;
const H = 300;
const M = { top: 14, right: 14, bottom: 28, left: 46 };
const PLOT_W = W - M.left - M.right;
const PLOT_H = H - M.top - M.bottom;

const SVG_NS = 'http://www.w3.org/2000/svg';
const DAY_MINUTES = 24 * 60;

/** Series colours come from the active skin; see cssColor() in areas.js. */
function seriesColors() {
  return {
    fiveMin: cssColor('--chart-five', '#4c9aff'),
    hourly: cssColor('--chart-hourly', '#7ee787'),
    forecast: cssColor('--chart-forecast', '#8b94a7'),
    supply: cssColor('--chart-supply', '#d4a017'),
    dotStroke: cssColor('--chart-dot-stroke', '#0b0e14'),
  };
}

/** Split a series into contiguous runs of non-null points. */
function segments(points, accessor) {
  const runs = [];
  let current = [];
  for (const p of points) {
    const value = accessor(p);
    if (value === null || value === undefined || !Number.isFinite(value)) {
      if (current.length) runs.push(current);
      current = [];
    } else {
      current.push({ minutes: p.minutes, value });
    }
  }
  if (current.length) runs.push(current);
  return runs;
}

function pathFor(points, accessor, x, y) {
  return segments(points, accessor)
    .filter((run) => run.length > 1)
    .map((run) => run.map((p, i) => `${i ? 'L' : 'M'}${x(p.minutes).toFixed(1)},${y(p.value).toFixed(1)}`).join(''))
    .join(' ');
}

/** Points that exist as a single reading with no neighbour get a dot. */
function lonePoints(points, accessor) {
  return segments(points, accessor).filter((run) => run.length === 1).map((run) => run[0]);
}

function niceCeil(value) {
  if (value <= 0) return 10;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  return Math.ceil(value / (magnitude / 2)) * (magnitude / 2);
}

/**
 * Render the chart into `container`.
 *
 * @param {HTMLElement} container
 * @param {{hourly: Array, fiveMin: Array}} data
 */
export function renderChart(container, data) {
  const hourly = data.hourly || [];
  const fiveMin = data.fiveMin || [];

  const values = [];
  for (const r of hourly) {
    for (const v of [r.actual, r.forecast, r.supply]) if (Number.isFinite(v)) values.push(v);
  }
  for (const r of fiveMin) if (Number.isFinite(r.actual)) values.push(r.actual);

  container.innerHTML = '';
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('role', 'img');

  if (values.length === 0) {
    const text = document.createElementNS(SVG_NS, 'text');
    text.setAttribute('class', 'chart-empty');
    text.setAttribute('x', String(W / 2));
    text.setAttribute('y', String(H / 2));
    text.setAttribute('text-anchor', 'middle');
    text.textContent = '本日尚無可繪製的實績資料';
    svg.appendChild(text);
    container.appendChild(svg);
    return;
  }

  const COLORS = seriesColors();
  const yMax = niceCeil(Math.max(...values) * 1.06);
  const x = (minutes) => M.left + (minutes / DAY_MINUTES) * PLOT_W;
  const y = (value) => M.top + PLOT_H - (value / yMax) * PLOT_H;

  const yTicks = 5;
  const gridLines = [];
  for (let i = 0; i <= yTicks; i++) {
    const value = (yMax / yTicks) * i;
    const py = y(value).toFixed(1);
    gridLines.push(
      `<line x1="${M.left}" y1="${py}" x2="${M.left + PLOT_W}" y2="${py}"></line>`
    );
  }

  const yLabels = [];
  for (let i = 0; i <= yTicks; i++) {
    const value = (yMax / yTicks) * i;
    yLabels.push(
      `<text x="${M.left - 7}" y="${(y(value) + 3.5).toFixed(1)}" text-anchor="end">${Math.round(value)}</text>`
    );
  }

  const xLabels = [];
  for (let hour = 0; hour <= 24; hour += 3) {
    xLabels.push(
      `<text x="${x(hour * 60).toFixed(1)}" y="${H - 9}" text-anchor="middle">${hour}時</text>`
    );
  }

  const supplyPath = pathFor(hourly, (r) => r.supply, x, y);
  const forecastPath = pathFor(hourly, (r) => r.forecast, x, y);
  const hourlyPath = pathFor(hourly, (r) => r.actual, x, y);
  const fiveMinPath = pathFor(fiveMin, (r) => r.actual, x, y);

  const dots = [
    ...lonePoints(hourly, (r) => r.actual).map((p) => ({ p, c: COLORS.hourly })),
    ...lonePoints(fiveMin, (r) => r.actual).map((p) => ({ p, c: COLORS.fiveMin })),
  ]
    .map(({ p, c }) => `<circle cx="${x(p.minutes).toFixed(1)}" cy="${y(p.value).toFixed(1)}" r="2.4" fill="${c}"></circle>`)
    .join('');

  svg.innerHTML = `
    <g class="chart-grid">${gridLines.join('')}</g>
    <g class="chart-axis">${yLabels.join('')}${xLabels.join('')}</g>
    <text class="chart-axis-title" x="${M.left - 38}" y="${M.top - 3}">萬kW</text>
    <path d="${supplyPath}" fill="none" stroke="${COLORS.supply}" stroke-width="1.5"
          stroke-dasharray="5 4" opacity="0.85"></path>
    <path d="${forecastPath}" fill="none" stroke="${COLORS.forecast}" stroke-width="1.5"
          stroke-dasharray="4 4" opacity="0.8"></path>
    <path d="${hourlyPath}" fill="none" stroke="${COLORS.hourly}" stroke-width="2"
          stroke-linejoin="round" stroke-linecap="round"></path>
    <path d="${fiveMinPath}" fill="none" stroke="${COLORS.fiveMin}" stroke-width="1.4"
          stroke-linejoin="round" stroke-linecap="round" opacity="0.95"></path>
    ${dots}
    <line class="chart-hover-line" x1="0" y1="${M.top}" x2="0" y2="${M.top + PLOT_H}"
          style="display:none"></line>
    <circle class="chart-hover-dot" r="3.5" fill="${COLORS.fiveMin}" stroke="${COLORS.dotStroke}"
            stroke-width="1.5" style="display:none"></circle>
    <rect x="${M.left}" y="${M.top}" width="${PLOT_W}" height="${PLOT_H}"
          fill="transparent" class="chart-hit"></rect>
  `;

  container.appendChild(svg);
  attachHover(container, svg, { hourly, fiveMin, x, y });
}

/** Vertical scrubber showing the reading nearest the cursor. */
function attachHover(container, svg, ctx) {
  const readout = document.createElement('div');
  readout.className = 'chart-readout';
  readout.hidden = true;
  container.appendChild(readout);

  const line = svg.querySelector('.chart-hover-line');
  const dot = svg.querySelector('.chart-hover-dot');
  const hit = svg.querySelector('.chart-hit');

  const measured = ctx.fiveMin.filter((r) => Number.isFinite(r.actual));
  const hourlyByMinute = new Map(ctx.hourly.map((r) => [r.minutes, r]));
  if (measured.length === 0) return;

  hit.addEventListener('mousemove', (evt) => {
    const rect = svg.getBoundingClientRect();
    const scale = W / rect.width;
    const svgX = (evt.clientX - rect.left) * scale;
    const minutes = ((svgX - M.left) / PLOT_W) * DAY_MINUTES;

    let nearest = measured[0];
    for (const r of measured) {
      if (Math.abs(r.minutes - minutes) < Math.abs(nearest.minutes - minutes)) nearest = r;
    }

    const px = ctx.x(nearest.minutes);
    line.setAttribute('x1', px.toFixed(1));
    line.setAttribute('x2', px.toFixed(1));
    line.style.display = '';
    dot.setAttribute('cx', px.toFixed(1));
    dot.setAttribute('cy', ctx.y(nearest.actual).toFixed(1));
    dot.style.display = '';

    // Rate/supply are only published hourly, so show the containing hour's.
    const hour = hourlyByMinute.get(Math.floor(nearest.minutes / 60) * 60);
    const parts = [`<b>${nearest.time}</b>`, `${nearest.actual.toLocaleString()} 萬kW`];
    if (hour && Number.isFinite(hour.rate)) parts.push(`用電率 ${hour.rate}%`);

    readout.innerHTML = parts.join(' ・ ');
    readout.hidden = false;
    const leftPct = (px / W) * 100;
    readout.style.left = `${Math.min(Math.max(leftPct, 12), 88)}%`;
  });

  const hide = () => {
    line.style.display = 'none';
    dot.style.display = 'none';
    readout.hidden = true;
  };
  hit.addEventListener('mouseleave', hide);
}
