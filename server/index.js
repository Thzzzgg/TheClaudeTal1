'use strict';

const path = require('path');
const express = require('express');

const { AREAS, sourceUrlFor, jstDateIso } = require('../lib/sources');
const { parseDenkiYoho } = require('../lib/parser');
const { SourceError } = require('../lib/errors');
const { fetchCsv } = require('./fetcher');
const cache = require('./cache');

const app = express();
const PORT = process.env.PORT || 3000;

/**
 * Load one area's live data.
 *
 * Never throws and never substitutes placeholder values: an area that cannot
 * be fetched or parsed comes back with `status: "error"` and the reason, which
 * the UI renders as an explicit failure.
 */
async function loadArea(area, { refresh = false } = {}) {
  const url = sourceUrlFor(area);
  const identity = {
    id: area.id,
    nameZh: area.nameZh,
    nameJa: area.nameJa,
    utility: area.utility,
    site: area.site,
    sourceUrl: url,
  };

  if (!refresh) {
    const hit = cache.get(area.id);
    if (hit) {
      return { ...hit.value, cachedAt: new Date(hit.storedAt).toISOString() };
    }
  }

  try {
    const text = await fetchCsv(url);
    const parsed = parseDenkiYoho(text, jstDateIso());

    const payload = {
      ...identity,
      status: 'ok',
      fetchedAt: new Date().toISOString(),
      sourceUpdatedAt: parsed.updatedAt,
      dataDate: parsed.dataDate,
      current: parsed.current,
      hourly: parsed.hourly,
      fiveMin: parsed.fiveMin,
    };

    cache.set(area.id, payload);
    return { ...payload, cachedAt: null };
  } catch (err) {
    const isSourceError = err instanceof SourceError;
    if (!isSourceError) {
      console.error(`[${area.id} ${area.nameZh}] unexpected error:`, err);
    }
    // Deliberately not cached, and deliberately not backfilled from a previous
    // successful response -- showing the last known numbers as if they were
    // current is the failure mode this project exists to avoid.
    return {
      ...identity,
      status: 'error',
      errorKind: isSourceError ? err.kind : 'parse',
      message: isSourceError ? err.message : `未預期的錯誤：${err.message}`,
      attemptedAt: new Date().toISOString(),
    };
  }
}

app.get('/api/areas', async (req, res) => {
  const refresh = req.query.refresh === '1';
  // All ten in parallel; one area's failure must not affect the other nine.
  const areas = await Promise.all(AREAS.map((area) => loadArea(area, { refresh })));

  res.set('Cache-Control', 'no-store');
  res.json({
    jstDate: jstDateIso(),
    servedAt: new Date().toISOString(),
    okCount: areas.filter((a) => a.status === 'ok').length,
    areas,
  });
});

app.get('/api/areas/:id', async (req, res) => {
  const area = AREAS.find((a) => a.id === req.params.id);
  if (!area) {
    return res.status(404).json({ error: `未知的區域代碼：${req.params.id}` });
  }
  const refresh = req.query.refresh === '1';
  const result = await loadArea(area, { refresh });

  res.set('Cache-Control', 'no-store');
  res.json({ jstDate: jstDateIso(), servedAt: new Date().toISOString(), area: result });
});

app.use(express.static(path.join(__dirname, '..', 'public')));

app.listen(PORT, () => {
  console.log(`全日本 10 大區域電力監控  ->  http://localhost:${PORT}`);
  console.log(`資料來源：各電力公司「でんき予報」公開 CSV（JST ${jstDateIso()}）`);
});
