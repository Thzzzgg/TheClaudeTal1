/**
 * Application shell: fetches live area data, paints the map, renders the
 * detail panel and the 10-area overview, and drives retries.
 *
 * Invariant throughout: nothing on screen is generated locally. Every figure
 * is a value the utility published. When a value is absent, the UI says so.
 */

import { mountMap, paintMap, paintLoading, setSelected } from './map.js';
import { renderChart } from './chart.js';
import { AREA_ORDER, BANDS, NO_DATA_COLOR, bandFor, ERROR_KIND_LABEL } from './areas.js';

const POLL_MS = 5 * 60 * 1000; // matches the utilities' own ~5 minute cadence

const els = {
  clock: document.getElementById('jst-clock'),
  feedState: document.getElementById('feed-state'),
  feedText: document.getElementById('feed-text'),
  retryAll: document.getElementById('retry-all'),
  mapWrap: document.getElementById('map-wrap'),
  mapLoading: document.getElementById('map-loading'),
  legend: document.getElementById('legend'),
  detailEmpty: document.getElementById('detail-empty'),
  detailBody: document.getElementById('detail-body'),
  detailName: document.getElementById('detail-name'),
  detailUtility: document.getElementById('detail-utility'),
  detailBand: document.getElementById('detail-band'),
  detailStats: document.getElementById('detail-stats'),
  detailSource: document.getElementById('detail-source'),
  chartWrap: document.getElementById('chart-wrap'),
  areaGrid: document.getElementById('area-grid'),
  listSummary: document.getElementById('list-summary'),
};

const state = {
  areas: new Map(),
  selected: null,
  loading: false,
};

const numberFmt = new Intl.NumberFormat('zh-Hant');

/* ------------------------------------------------------------------ clock */

function tickClock() {
  els.clock.textContent = new Intl.DateTimeFormat('zh-Hant', {
    timeZone: 'Asia/Tokyo',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date());
}

/* ----------------------------------------------------------------- legend */

function renderLegend() {
  const items = BANDS.map((band, i) => {
    const lower = i === 0 ? 0 : BANDS[i - 1].max;
    const range = band.max === Infinity ? `${lower}% 以上` : `${lower}–${band.max - 1}%`;
    return `<span class="legend-item">
      <span class="legend-swatch" style="background:${band.color}"></span>
      ${band.labelZh}<span class="legend-range">${range}</span>
    </span>`;
  });
  items.push(`<span class="legend-item">
      <span class="legend-swatch" style="background:${NO_DATA_COLOR};background-image:repeating-linear-gradient(45deg,#525b6b 0 3px,#2b313d 3px 7px)"></span>
      無即時資料／取得失敗
    </span>`);
  els.legend.innerHTML = items.join('');
}

/* ------------------------------------------------------------ data access */

async function loadAll({ refresh = false } = {}) {
  state.loading = true;
  setFeed('loading', refresh ? '重新抓取中…' : '抓取中…');
  els.retryAll.disabled = true;
  els.retryAll.classList.add('busy');

  try {
    const response = await fetch(`/api/areas${refresh ? '?refresh=1' : ''}`, {
      cache: 'no-store',
    });
    if (!response.ok) throw new Error(`API 回應 HTTP ${response.status}`);
    const payload = await response.json();

    state.areas = new Map(payload.areas.map((a) => [a.id, a]));
    render();

    const ok = payload.okCount;
    if (ok === AREA_ORDER.length) setFeed('ok', `10 區資料正常 ・ ${localTimeLabel()}`);
    else if (ok === 0) setFeed('down', `全部區域取得失敗 ・ ${localTimeLabel()}`);
    else setFeed('partial', `${ok}/10 區正常，${10 - ok} 區取得失敗 ・ ${localTimeLabel()}`);
  } catch (err) {
    // The dashboard's own backend is unreachable. Say so plainly and leave any
    // previously shown data alone rather than replacing it with placeholders.
    setFeed('down', `無法連線到本站後端：${err.message}`);
  } finally {
    state.loading = false;
    els.retryAll.disabled = false;
    els.retryAll.classList.remove('busy');
  }
}

async function retryArea(areaId, button) {
  if (button) {
    button.disabled = true;
    button.textContent = '重新抓取中…';
  }
  try {
    const response = await fetch(`/api/areas/${areaId}?refresh=1`, { cache: 'no-store' });
    if (!response.ok) throw new Error(`API 回應 HTTP ${response.status}`);
    const payload = await response.json();
    state.areas.set(areaId, payload.area);
    render();
    const okCount = [...state.areas.values()].filter((a) => a.status === 'ok').length;
    setFeed(
      okCount === AREA_ORDER.length ? 'ok' : okCount === 0 ? 'down' : 'partial',
      `${okCount}/10 區正常 ・ ${localTimeLabel()}`
    );
  } catch (err) {
    if (button) {
      button.disabled = false;
      button.textContent = `重試失敗（${err.message}）・ 再試一次`;
    }
  }
}

function setFeed(stateName, text) {
  els.feedState.dataset.state = stateName;
  els.feedText.textContent = text;
}

function localTimeLabel() {
  return `更新於 ${new Intl.DateTimeFormat('zh-Hant', {
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).format(new Date())}`;
}

/* ------------------------------------------------------------- rendering  */

function render() {
  paintMap(state.areas);
  renderAreaGrid();
  renderDetail();
  renderSummary();
}

function renderSummary() {
  const areas = [...state.areas.values()];
  if (areas.length === 0) {
    els.listSummary.textContent = '—';
    return;
  }
  const ok = areas.filter((a) => a.status === 'ok');
  const failed = areas.length - ok.length;
  const rates = ok.map((a) => a.current.rate).filter(Number.isFinite);
  const peak = rates.length ? Math.max(...rates) : null;
  const peakArea = peak !== null
    ? ok.find((a) => a.current.rate === peak)
    : null;

  const bits = [];
  if (peakArea) bits.push(`目前用電率最高：${peakArea.nameZh} ${peak}%`);
  if (failed > 0) bits.push(`${failed} 區取得失敗`);
  els.listSummary.textContent = bits.join(' ・ ') || '—';
}

function renderAreaGrid() {
  els.areaGrid.innerHTML = '';

  for (const meta of AREA_ORDER) {
    const area = state.areas.get(meta.id);
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'area-card';
    card.setAttribute('aria-pressed', String(state.selected === meta.id));
    card.addEventListener('click', () => selectArea(meta.id));

    if (!area) {
      card.classList.add('skeleton');
      card.innerHTML = `
        <div class="area-card-name">${meta.nameZh}<span class="area-card-ja">${meta.nameJa}</span></div>
        <div class="area-card-rate">—</div>
        <div class="area-card-sub">載入中…</div>`;
      els.areaGrid.appendChild(card);
      continue;
    }

    if (area.status !== 'ok') {
      card.style.borderLeftColor = '#da3633';
      card.innerHTML = `
        <div class="area-card-name">${meta.nameZh}<span class="area-card-ja">${meta.nameJa}</span></div>
        <div class="area-card-fail">數據取得失敗</div>
        <div class="area-card-failsub">${ERROR_KIND_LABEL[area.errorKind] || '未知錯誤'}</div>`;
      els.areaGrid.appendChild(card);
      continue;
    }

    const rate = area.current.rate;
    const band = bandFor(rate);
    card.style.borderLeftColor = band ? band.color : NO_DATA_COLOR;
    card.innerHTML = `
      <div class="area-card-name">${meta.nameZh}<span class="area-card-ja">${meta.nameJa}</span></div>
      <div class="area-card-rate" style="color:${band ? band.color : 'var(--text-faint)'}">
        ${Number.isFinite(rate) ? `${rate}<span class="stat-unit">%</span>` : '無資料'}
      </div>
      <div class="area-card-sub">${
        Number.isFinite(area.current.usage)
          ? `${numberFmt.format(area.current.usage)} 萬kW ・ ${area.current.usageAt}`
          : '無即時用電量'
      }</div>`;
    els.areaGrid.appendChild(card);
  }
}

function statCard(label, value, unit, meta) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return `<div class="stat">
      <div class="stat-label">${label}</div>
      <div class="stat-value missing">無資料</div>
      <div class="stat-meta">${meta || '來源未提供'}</div>
    </div>`;
  }
  return `<div class="stat">
    <div class="stat-label">${label}</div>
    <div class="stat-value">${numberFmt.format(value)}<span class="stat-unit">${unit}</span></div>
    <div class="stat-meta">${meta || ''}</div>
  </div>`;
}

function renderDetail() {
  if (!state.selected) {
    els.detailEmpty.hidden = false;
    els.detailBody.hidden = true;
    return;
  }

  const meta = AREA_ORDER.find((a) => a.id === state.selected);
  const area = state.areas.get(state.selected);
  els.detailEmpty.hidden = true;
  els.detailBody.hidden = false;

  els.detailName.textContent = `${meta.nameZh}電力區域`;
  els.detailUtility.textContent = area ? area.utility : '';

  if (!area) {
    els.detailBand.textContent = '載入中';
    els.detailBand.style.cssText = '';
    els.detailStats.innerHTML = '';
    els.chartWrap.innerHTML = '';
    els.detailSource.textContent = '';
    return;
  }

  if (area.status !== 'ok') {
    els.detailBand.textContent = '無資料';
    els.detailBand.style.cssText =
      'color:#ff8080;border-color:#5c2a2d;background:rgba(218,54,51,0.14)';
    els.detailStats.innerHTML = '';
    els.detailSource.innerHTML = '';
    els.chartWrap.innerHTML = `
      <div class="failure">
        <p class="failure-title">數據取得失敗</p>
        <span class="failure-kind">${ERROR_KIND_LABEL[area.errorKind] || '未知錯誤'}</span>
        <p class="failure-msg">${escapeHtml(area.message || '')}</p>
        <p class="failure-url">${escapeHtml(area.sourceUrl || '')}</p>
        <button type="button" class="btn-retry-inline" id="retry-one">重試此區域</button>
      </div>`;
    const button = document.getElementById('retry-one');
    button.addEventListener('click', () => retryArea(area.id, button));
    return;
  }

  const { current } = area;
  const band = bandFor(current.rate);
  els.detailBand.textContent = band ? `${band.labelZh}（${band.labelJa}）` : '用電率無資料';
  els.detailBand.style.cssText = band
    ? `color:${band.color};border-color:${band.color}55;background:${band.color}1c`
    : 'color:var(--text-faint);border-color:var(--border)';

  els.detailStats.innerHTML = [
    statCard(
      '即時用電量',
      current.usage,
      '萬kW',
      current.usageAt
        ? `${current.usageAt} ・ ${current.usageGranularity === '5min' ? '5 分鐘值' : '整點值'}`
        : ''
    ),
    statCard('最大供給量', current.supply, '萬kW', current.rateAt ? `${current.rateAt} 整點值` : ''),
    statCard('用電率', current.rate, '%', current.rateAt ? `${current.rateAt} ・ 電力公司公布值` : ''),
  ].join('');

  renderChart(els.chartWrap, area);

  const updated = area.sourceUpdatedAt
    ? `來源更新時間 ${area.sourceUpdatedAt.date} ${area.sourceUpdatedAt.time} JST`
    : '';
  els.detailSource.innerHTML = `
    ${updated}<br>
    資料來源：<a href="${escapeHtml(area.site)}" target="_blank" rel="noopener">${escapeHtml(area.utility)} でんき予報</a><br>
    CSV：<a href="${escapeHtml(area.sourceUrl)}" target="_blank" rel="noopener">${escapeHtml(area.sourceUrl)}</a>`;
}

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );
}

function selectArea(areaId) {
  state.selected = areaId;
  setSelected(areaId);
  renderDetail();
  renderAreaGrid();
}

/* --------------------------------------------------------------- bootstrap */

async function init() {
  renderLegend();
  tickClock();
  setInterval(tickClock, 1000);

  els.retryAll.addEventListener('click', () => loadAll({ refresh: true }));

  try {
    await mountMap(els.mapWrap, { onSelect: selectArea });
    paintLoading();
  } catch (err) {
    els.mapWrap.innerHTML = `<div class="map-loading">地圖載入失敗：${escapeHtml(err.message)}</div>`;
  }
  if (els.mapLoading) els.mapLoading.remove();

  renderAreaGrid();
  await loadAll();

  setInterval(() => loadAll(), POLL_MS);
}

init();
