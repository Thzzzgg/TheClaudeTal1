/**
 * The interactive Japan map.
 *
 * Renders the Geolonia 47-prefecture SVG, groups prefectures into the 10
 * transmission areas, and colours each area by its published usage rate. Areas
 * with no usable data are filled with a distinct hatch pattern -- never with a
 * colour that could be mistaken for a real reading.
 */

import { PREFECTURE_TO_AREA, AREA_ORDER, colorFor, cssColor, noDataColor } from './areas.js';

const HATCH_ID = 'nodata-hatch';

let svgEl = null;
let groupsByArea = new Map();
let labelsByArea = new Map();
let selectedArea = null;
let lastAreasById = null;

/** Inject the hatch pattern used for "no data" areas. */
function installDefs(svg) {
  const svgNs = 'http://www.w3.org/2000/svg';
  const defs = document.createElementNS(svgNs, 'defs');
  defs.innerHTML = `
    <pattern id="${HATCH_ID}" patternUnits="userSpaceOnUse" width="7" height="7"
             patternTransform="rotate(45)">
      <rect width="7" height="7" fill="${cssColor('--hatch-a', '#2b313d')}"></rect>
      <line x1="0" y1="0" x2="0" y2="7" stroke="${cssColor('--hatch-b', '#525b6b')}" stroke-width="3"></line>
    </pattern>`;
  svg.insertBefore(defs, svg.firstChild);
}

/**
 * Place one label per area at the area-weighted centroid of its polygons.
 *
 * A plain bounding-box centre is unusable here: Kagoshima's `<g>` includes the
 * Amami island chain, giving it a box spanning almost the full height of the
 * map and dragging the Kyushu label into the sea north of where Kyushu is.
 * Weighting each polygon by its rendered area makes scattered islets
 * negligible and lands the label on the landmass a reader would point at.
 *
 * Screen rects are used (they already include the whole transform chain) and
 * converted back into viewBox space once, via the root screen CTM.
 */
function installLabels(svg) {
  const svgNs = 'http://www.w3.org/2000/svg';
  const rootCtm = svg.getScreenCTM();
  if (!rootCtm) return;
  const toViewBox = rootCtm.inverse();

  const layer = document.createElementNS(svgNs, 'g');
  layer.setAttribute('class', 'area-label-layer');

  for (const meta of AREA_ORDER) {
    const groups = groupsByArea.get(meta.id) || [];
    if (groups.length === 0) continue;

    let weightedX = 0, weightedY = 0, totalWeight = 0;
    for (const g of groups) {
      for (const shape of g.querySelectorAll('polygon, path')) {
        const rect = shape.getBoundingClientRect();
        const weight = rect.width * rect.height;
        if (!weight) continue;
        weightedX += ((rect.left + rect.right) / 2) * weight;
        weightedY += ((rect.top + rect.bottom) / 2) * weight;
        totalWeight += weight;
      }
    }
    if (!totalWeight) continue;

    const centre = new DOMPoint(weightedX / totalWeight, weightedY / totalWeight)
      .matrixTransform(toViewBox);

    const text = document.createElementNS(svgNs, 'text');
    text.setAttribute('class', 'area-label');
    text.setAttribute('x', centre.x.toFixed(1));
    text.setAttribute('y', centre.y.toFixed(1));
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('dominant-baseline', 'middle');
    text.dataset.name = meta.nameZh;
    text.textContent = meta.nameZh;
    layer.appendChild(text);
    labelsByArea.set(meta.id, text);
  }

  svg.appendChild(layer);

  // Labels are created a frame after mount, so replay the most recent data to
  // pick up rates that arrived first.
  if (lastAreasById) paintMap(lastAreasById);
}

/**
 * Load and mount the map.
 *
 * @param {HTMLElement} container
 * @param {{onSelect: (areaId: string) => void}} handlers
 */
export async function mountMap(container, handlers) {
  const response = await fetch('japan-map.svg');
  if (!response.ok) throw new Error(`地圖載入失敗（HTTP ${response.status}）`);
  container.innerHTML = await response.text();

  svgEl = container.querySelector('svg');
  if (!svgEl) throw new Error('地圖 SVG 格式異常');
  svgEl.setAttribute('preserveAspectRatio', 'xMidYMid meet');

  installDefs(svgEl);

  groupsByArea = new Map();
  for (const g of svgEl.querySelectorAll('g.prefecture[data-code]')) {
    const code = Number(g.getAttribute('data-code'));
    const areaId = PREFECTURE_TO_AREA[code];
    if (!areaId) continue;
    g.setAttribute('data-area', areaId);
    g.style.cursor = 'pointer';
    if (!groupsByArea.has(areaId)) groupsByArea.set(areaId, []);
    groupsByArea.get(areaId).push(g);
  }

  // getBBox/getCTM force layout synchronously, so this needs no rAF -- and must
  // not use one: rAF callbacks do not fire while the tab is hidden or the pane
  // is not compositing, which would leave the map permanently unlabelled.
  installLabels(svgEl);

  const findArea = (evt) => {
    const g = evt.target.closest && evt.target.closest('g.prefecture[data-area]');
    return g ? g.getAttribute('data-area') : null;
  };

  svgEl.addEventListener('click', (evt) => {
    const areaId = findArea(evt);
    if (areaId) handlers.onSelect(areaId);
  });

  svgEl.addEventListener('mouseover', (evt) => {
    const areaId = findArea(evt);
    setHover(areaId);
  });
  svgEl.addEventListener('mouseleave', () => setHover(null));

  return svgEl;
}

function setHover(areaId) {
  for (const [id, groups] of groupsByArea) {
    for (const g of groups) g.classList.toggle('area-hover', id === areaId);
  }
}

/** Mark one area as the selected one. */
export function setSelected(areaId) {
  selectedArea = areaId;
  for (const [id, groups] of groupsByArea) {
    for (const g of groups) g.classList.toggle('area-selected', id === areaId);
  }
}

export function getSelected() {
  return selectedArea;
}

/**
 * Paint the map from API data.
 *
 * @param {Map<string, object>} areasById  area id -> payload; a missing entry
 *        or any non-`ok` status paints the no-data hatch.
 */
export function paintMap(areasById) {
  lastAreasById = areasById;
  if (!svgEl) return;

  for (const [areaId, groups] of groupsByArea) {
    const area = areasById.get(areaId);
    const hasRate =
      area && area.status === 'ok' && area.current && Number.isFinite(area.current.rate);
    const fill = hasRate ? colorFor(area) : `url(#${HATCH_ID})`;

    for (const g of groups) g.setAttribute('fill', fill);

    const label = labelsByArea.get(areaId);
    if (label) {
      label.textContent = hasRate
        ? `${label.dataset.name} ${area.current.rate}%`
        : label.dataset.name;
      label.classList.toggle('dim', !hasRate);
    }
  }
}

/** Placeholder styling used before the first response arrives. */
export function paintLoading() {
  if (!svgEl) return;
  const fill = noDataColor();
  for (const groups of groupsByArea.values()) {
    for (const g of groups) g.setAttribute('fill', fill);
  }
}
